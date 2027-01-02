import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createCore } from '../src/core/core.ts';
import { loadConfig } from '../src/core/config.ts';
import { startFakeModel } from '../src/fake-model/server.ts';
import { applyBlock, planBlock } from '../src/guide/block.ts';
import { createGuide } from '../src/guide/guide.ts';
import type { GuideOptions, GuideState } from '../src/guide/guide.ts';
import type { Installed } from '../src/guide/apps.ts';
import { createPuller } from '../src/guide/models.ts';
import { LETTERS, removeLetters, writeLetters } from '../src/guide/practice.ts';
import { starter } from '../src/setup.ts';
import { call } from './private-helpers.ts';

function temp(t: TestContext) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-guide-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return { base, dir: (...n: string[]) => { const d = join(base, ...n); mkdirSync(d, { recursive: true }); return d } };
}
const until = async (ok: () => unknown) => { for (let i = 0; i < 200; i++) { if (await ok()) return; await sleep(25) } assert.fail('took too long') };

/* ---------- Claude Code's settings ---------- */

const settings = (home: string) => JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));

test('the rules are added, other settings stay, and a second click adds nothing', t => {
  const { base, dir } = temp(t), home = dir('user'), a = dir('user', 'My clients'), b = dir('elsewhere');
  dir('user', '.claude');
  const path = join(home, '.claude', 'settings.json'), before = { model: 'x', permissions: { allow: ['Bash(ls)'], deny: ['Read(~/keys/**)'] }, sandbox: { network: { allowedDomains: ['example.com'] } } };
  writeFileSync(path, '\uFEFF' + JSON.stringify(before), { mode: 0o640 });
  const o = { userHome: home, platform: 'darwin' as const };
  assert.equal(planBlock([a, b], o).rules.length, 2);
  applyBlock([a, b], true, o);
  const after = settings(home);
  assert.deepEqual(after.permissions.allow, ['Bash(ls)']); assert.equal(after.model, 'x');
  assert.equal(after.permissions.deny[0], 'Read(~/keys/**)'); assert.equal(after.permissions.deny[1], 'Read(~/My clients/**)'); assert.equal(after.permissions.deny.length, 3);
  assert.deepEqual(after.sandbox, { network: { allowedDomains: ['example.com'] }, enabled: true, allowUnsandboxedCommands: false });
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o640);
  assert.ok(readFileSync(`${path}.before-halfdoor`, 'utf8').includes('"model":"x"'));
  const plan = planBlock([a, b], o);
  assert.deepEqual([plan.rules, plan.covered, plan.sandbox], [[], 2, 'on']);
  const text = readFileSync(path, 'utf8');
  applyBlock([a, b], true, o);
  assert.equal(readFileSync(path, 'utf8'), text);
  assert.ok(!readdirSync(join(base, 'user', '.claude')).some(f => f.endsWith('.tmp')));
});

test('a missing file is made, and the sandbox is left alone unless asked for', t => {
  const { dir } = temp(t), home = dir('user'), a = dir('user', 'a');
  assert.equal(planBlock([a], { userHome: home }).found, false);
  applyBlock([a], false, { userHome: home, platform: 'linux' });
  assert.deepEqual(settings(home), { permissions: { deny: ['Read(~/a/**)'] } });
});

test('a settings file it cannot understand is never changed', t => {
  const { dir } = temp(t), home = dir('user'), a = dir('user', 'a'), path = join(dir('user', '.claude'), 'settings.json');
  for (const text of ['{ "model": "x", ', '[]', '{"permissions":[]}', '{"permissions":{"deny":"Read"}}', '{"sandbox":true}']) {
    writeFileSync(path, text);
    assert.ok(planBlock([a], { userHome: home }).problem, text);
    assert.throws(() => applyBlock([a], true, { userHome: home }), { code: 'config_invalid' });
    assert.equal(readFileSync(path, 'utf8'), text);
  }
});

test('no rule is offered for a whole home folder, and Windows never gets the sandbox setting', t => {
  const { base, dir } = temp(t), home = dir('user'), a = dir('user', 'a');
  const plan = planBlock([home, base], { userHome: home });
  assert.deepEqual([plan.rules, plan.cannot.length], [[], 2]);
  applyBlock([a], true, { userHome: home, platform: 'win32' });
  assert.equal(settings(home).sandbox, undefined);
});

test('a settings file that is a link stays one', { skip: process.platform === 'win32' }, t => {
  const { dir } = temp(t), home = dir('user'), a = dir('user', 'a'), real = join(dir('dotfiles'), 'claude.json'), path = join(dir('user', '.claude'), 'settings.json');
  writeFileSync(real, '{}'); symlinkSync(real, path);
  applyBlock([a], false, { userHome: home, platform: 'darwin' });
  assert.equal(realpathSync(path), real);
  assert.match(readFileSync(real, 'utf8'), /deny/);
});

/* ---------- the model ---------- */

/** Answers /api/pull the way Ollama does. */
async function ollama(t: TestContext, lines: (object | 'wait')[], status = 200) {
  const asked: unknown[] = [];
  const server = createServer(async (req, res) => {
    let text = ''; for await (const c of req) text += c;
    asked.push([req.url, JSON.parse(text)]);
    res.writeHead(status);
    for (const l of lines) { if (l === 'wait') return; res.write(JSON.stringify(l) + '\n'); await sleep(5) }
    res.end();
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close() });
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
}
const part = (digest: string, total: number, completed: number) => ({ status: 'pulling', digest, total, completed });

test('a download adds its parts together and ends when Ollama says so', async t => {
  const o = await ollama(t, [{ status: 'pulling manifest' }, part('a', 100, 40), part('b', 10, 10), part('a', 100, 100), { status: 'success' }]), p = createPuller();
  let finished = false;
  p.start(o.origin, 'qwen3.5:4b', () => { finished = true });
  assert.ok(p.busy()); assert.throws(() => p.start(o.origin, 'qwen3.5:4b', () => {}), /already/);
  await until(() => finished);
  assert.deepEqual(p.now(), { name: 'qwen3.5:4b', state: 'done', done: 110, total: 110 });
  assert.deepEqual(o.asked, [['/api/pull', { model: 'qwen3.5:4b', stream: true }]]);
});

test('a download that fails, stops short or is cancelled is never called finished', async t => {
  for (const [lines, status] of [[[{ error: 'secret detail' }]], [[part('a', 9, 3)]], [[], 500]] as [object[], number?][]) {
    const o = await ollama(t, lines, status), p = createPuller();
    p.start(o.origin, 'qwen3.5:2b', () => assert.fail('not finished'));
    await until(() => !p.busy());
    assert.equal(p.now()!.state, 'failed'); assert.doesNotMatch(p.now()!.message!, /secret/);
  }
  const o = await ollama(t, [part('a', 9, 3), 'wait']), p = createPuller();
  p.start(o.origin, 'qwen3.5:2b', () => assert.fail('not finished'));
  await until(() => p.now()!.done === 3);
  p.cancel();
  await until(() => !p.busy());
  assert.equal(p.now()!.state, 'cancelled');
  assert.throws(() => p.start(o.origin, 'anything:cloud', () => {}), /isn't a model name/);
  const big = await ollama(t, [part('a', 9e9, 1e9), 'wait']), q = createPuller();
  q.start(big.origin, 'some-model', () => assert.fail('not finished'), 9e9);
  await until(() => !q.busy());
  assert.equal(q.now()!.state, 'failed'); assert.match(q.now()!.message!, /needs 9\.0 GB/);
});

/* ---------- practice letters ---------- */

test('only untouched practice letters are deleted, and a folder with other files is refused', t => {
  const { base } = temp(t), dir = join(base, 'Halfdoor practice'), [first] = Object.keys(LETTERS);
  writeLetters(dir);
  assert.equal(readdirSync(dir).length, 3); assert.equal(removeLetters(dir), true); assert.equal(existsSync(dir), false);
  writeLetters(dir);
  writeFileSync(join(dir, first!), 'my own notes');
  assert.equal(removeLetters(dir), false); assert.deepEqual(readdirSync(dir), [first]);
  writeLetters(dir);
  assert.equal(readFileSync(join(dir, first!), 'utf8'), 'my own notes', 'a changed letter is kept');
  writeFileSync(join(dir, 'mine.txt'), 'x');
  assert.throws(() => writeLetters(dir), { code: 'path_blocked' });
});

/* ---------- the page ---------- */

async function guide(t: TestContext, extra: Partial<GuideOptions> = {}) {
  const { dir, base } = temp(t), home = join(base, 'data'), userHome = dir('user');
  const fake = await startFakeModel({ answer: ({ schema }) => schema ? JSON.stringify(schema.properties?.found ? { found: [{ kind: 'name', text: 'Ferncastle' }] } : { supported: true }) : 'Asks Ms Ferncastle to agree to the rent.' });
  starter(home);
  const core = await createCore({ home }), urls: string[] = [], shown: (string | undefined)[] = [];
  const server = createServer((req, res) => { if (!g.handle(req, res)) res.writeHead(404).end() });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  const g = createGuide({
    home, core, port: () => port, userHome, platform: 'darwin', memoryGb: 16, apps: [['LM Studio', fake.url]],
    openApproval: s => { shown.push(s) }, openFloor: () => { shown.push('floor') }, openBrowser: u => { urls.push(u) },
    privacyCheck: { state: () => 'ready', start() {}, finished: async () => {}, close() {} }, ...extra,
  });
  t.after(async () => { g.close(); await core.close(); await fake.close(); server.close(); server.closeAllConnections() });
  const signIn = async () => { g.open(); return (await call(port, 'POST', '/setup/api/session', { code: urls.at(-1)!.split('#')[1] })).json?.token as string };
  const token = await signIn(), auth = { 'x-lw-token': token };
  return {
    g, core, home, userHome, dir, port, urls, shown, signIn, token,
    state: async () => (await call(port, 'GET', '/setup/api/state', undefined, auth)).json as GuideState,
    post: (p: string, b: object = {}) => call(port, 'POST', `/setup/api/${p}`, b, auth),
  };
}

test('the whole way: model, practice, block', async t => {
  const p = await guide(t);
  let s = await p.state();
  assert.equal(s.model, undefined); assert.equal(s.offers[0]!.name, 'qwen3.5:4b');
  await assert.rejects(p.core.startJob({ app: 'x' }, { source: 'docs', label: 'l', instruction: 'i', role: 'reader', split: 'per_file' }), /setup_status/);
  assert.equal((await p.post('model', { app: 'LM Studio', name: 'nope' })).status, 400);
  assert.equal((await p.post('model', { app: 'LM Studio', name: 'fake-model' })).status, 200);
  s = await p.state();
  assert.deepEqual(s.model, { name: 'fake-model', app: 'LM Studio', ready: true });

  const ran = await p.post('practice');
  assert.equal(ran.status, 200, ran.body);
  await until(async () => (await p.state()).practice.job?.waiting === 3);
  assert.equal((await p.post('practice')).status, 400, 'one at a time');
  const [job] = p.core.desk.jobs();
  assert.doesNotMatch(job!.items.map(i => i.text).join(), /Ferncastle/);
  p.core.desk.approve(job!.items.slice(0, 2).map(({ key, hash }) => ({ key, hash })));
  p.core.desk.reject(job!.items[2]!.key);
  s = await p.state();
  assert.deepEqual([s.practice.done, s.practice.job!.sent, s.practice.job!.held, s.practice.job!.ended], [true, 2, 1, true]);
  assert.deepEqual(s.folders, [], 'practice is not one of your folders');
  assert.deepEqual(s.block.rules, [], 'and gets no rule');
  const { events } = await p.core.floorEvents({ after: 0, limit: 500 });
  assert.equal(events.find(e => e.type === 'job.queued')!.actor.kind, 'person');
  assert.ok(!events.some(e => e.type.startsWith('claude.') && 'job_id' in e), 'the log never says Claude did this');
  await assert.rejects(p.core.checkJob({ app: 'x' }, { job_id: job!.job_id, after: 0, wait_seconds: 0 }), { code: 'unknown_job' }, 'Claude cannot fetch what was approved');

  assert.equal((await p.post('remove-practice')).status, 200);
  assert.deepEqual(loadConfig(p.home).sources, []); assert.equal(existsSync(join(p.userHome, 'Halfdoor practice')), false);
  assert.equal((await p.state()).practice.done, true);
  await p.post('open', { page: 'folders' });
  assert.deepEqual(p.shown, ['tab:folders']);
});

test('folders are added from the setup page, as private, and a large area needs a second yes', async t => {
  const p = await guide(t), clients = p.dir('user', 'clients'), auth = { 'x-lw-token': p.token };
  p.dir('user', '.hidden');
  const get = (path: string, a = auth) => call(p.port, 'GET', `/setup/api/${path}`, undefined, a);
  assert.equal((await get('places', {} as typeof auth)).status, 401);
  assert.ok(((await get('places')).json as any).places.some((x: any) => x.broad));
  assert.deepEqual(((await get(`browse?path=${encodeURIComponent(p.userHome)}`)).json as any).folders.map((f: any) => [f.path, f.added]), [[clients, false]]);
  assert.equal((await p.post('folder-add', { paths: [clients] })).status, 200);
  assert.deepEqual((await p.state()).folders.map(f => [f.path, f.private]), [[clients, true]]);
  const whole = parse(clients).root, no = await p.post('folder-add', { paths: [whole] });
  assert.equal(no.status, 400); assert.equal(no.json?.error.code, 'needs_confirmation');
  assert.equal((await p.post('folder-add', { paths: [whole], confirm: true })).status, 200);
  const { block } = await p.state();
  assert.deepEqual(block.rules, ['Read(~/clients/**)'], 'the folder inside still gets its own rule');
  assert.deepEqual(block.cannot.map(c => c.path), [whole]);
  // The practice folder is now inside a private one, and still gets its own settings.
  await p.post('model', { app: 'LM Studio', name: 'fake-model' });
  const ran = await p.post('practice');
  assert.equal(ran.status, 200, ran.body);
  await until(async () => (await p.state()).practice.job?.waiting === 3);
});

test('a private folder gets a rule, and its settings cannot be loosened from here', async t => {
  const p = await guide(t), path = p.dir('user', 'clients'), file = join(p.home, 'config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), sources: [{ id: 'private-1', path }] }));
  assert.deepEqual((await p.state()).block.rules, ['Read(~/clients/**)']);
  assert.equal((await p.post('block', { sandbox: true })).status, 200);
  assert.deepEqual((await p.state()).folders, [{ source: 'private-1', path, private: true, warnings: [] }]);
  for (const name of ['approve', 'mode', 'level', 'privacy', 'resume', 'stop']) assert.equal((await p.post(name, { source: 'private-1' })).status, 404, name);
});

test('only the opened page gets in', async t => {
  const p = await guide(t), code = p.urls[0]!.split('#')[1];
  assert.equal((await call(p.port, 'POST', '/setup/api/session', { code })).status, 403, 'a link works once');
  assert.equal((await call(p.port, 'GET', '/setup/api/state')).status, 401);
  const auth = { 'x-lw-token': p.token };
  assert.equal((await call(p.port, 'GET', '/setup/api/state', undefined, { ...auth, host: 'evil.example' })).status, 403);
  assert.equal((await call(p.port, 'POST', '/setup/api/block', { sandbox: true }, { ...auth, origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(p.port, 'POST', '/setup/api/block', { sandbox: true }, { ...auth, 'content-type': 'text/plain' })).status, 415);
  const page = await call(p.port, 'GET', '/setup');
  assert.equal(page.status, 200); assert.match(String(page.headers['content-security-policy']), /default-src 'none'/); assert.doesNotMatch(page.body, /__NONCE__/);
  await p.signIn();
  assert.equal((await p.post('cancel-download')).status, 401, 'a newer page ends the old one');
  assert.ok(p.g.busy());
});

test('starter settings never replace existing ones', t => {
  const { base } = temp(t), home = join(base, 'data');
  starter(home);
  writeFileSync(join(home, 'config.json'), '{ broken');
  starter(home);
  assert.equal(readFileSync(join(home, 'config.json'), 'utf8'), '{ broken');
});

/* ---------- setup from the chat ---------- */

/** A computer with no model app, whose folder chooser answers with `pick`. */
async function chatting(t: TestContext, extra: Partial<GuideOptions> = {}) {
  const pc = { app: undefined as Installed | undefined, pick: async (_: AbortSignal): Promise<string[]> => [], sites: [] as string[] };
  const p = await guide(t, { pollMs: 10, openSite: u => { pc.sites.push(u) }, system: { installed: () => pc.app, pickFolders: s => pc.pick(s) }, ...extra });
  return { ...p, pc, chat: p.g.chat, look: () => p.g.chat.status({ wait_seconds: 0 }) };
}

test('from nothing to a first folder, all in the chat', async t => {
  const p = await chatting(t), c = { app: 'claude' };
  let s = await p.look();
  assert.deepEqual([s.next, s.app, s.suggested_models!.at(-1)!.name, s.suggested_models!.at(-1)!.installed], ['get_model', { state: 'open', name: 'LM Studio' }, 'fake-model', true]);
  await assert.rejects(p.chat.step({ step: 'practice' }), { code: 'model_offline' });
  s = await p.chat.step({ step: 'model', model: 'fake-model' });
  assert.deepEqual([s.next, s.model], ['practice', { name: 'fake-model', ready: true }]);

  s = await p.chat.step({ step: 'practice' });
  const { job_id } = await p.core.startJob(c, s.practice_job!);
  await until(() => p.core.desk.jobs()[0]?.items.length === 3);
  s = await p.look();
  assert.deepEqual([s.next, s.practice], ['finish_practice', 'waiting']);
  assert.equal((await p.chat.step({ step: 'practice' })).practice_job, undefined, 'not started twice');
  p.core.desk.approve(p.core.desk.jobs()[0]!.items.map(({ key, hash }) => ({ key, hash })));
  const r = await p.core.checkJob(c, { job_id, after: 0, wait_seconds: 5 });
  assert.equal(r.results.length, 3, 'Claude gets what was approved, as in any job');
  assert.doesNotMatch(JSON.stringify(r), /Ferncastle/);
  s = await p.look();
  assert.deepEqual([s.next, s.practice], ['add_folder', 'done']);

  const clients = p.dir('user', 'Abara divorce');
  p.pc.pick = async () => [clients];
  s = await p.chat.step({ step: 'folder' });
  assert.deepEqual([s.next, s.ready, s.folder, s.folders], ['ready', true, 'added', 1]);
  assert.doesNotMatch(JSON.stringify(s), /Abara/);
  assert.deepEqual(loadConfig(p.home).sources.map(x => [x.path, x.mode, x.approval_level]), [[clients, 'private', 'ask_every']]);
  assert.equal(existsSync(join(p.userHome, 'Halfdoor practice')), false, 'the made-up letters are gone');
  assert.equal((await p.look()).folder, undefined, 'said once');
  assert.equal((await p.chat.step({ step: 'folder' })).folder, 'already_added');
});

test('the folder chooser: every other way it can end, and never a name', async t => {
  const p = await chatting(t), try_ = async (pick: () => Promise<string[]>) => { p.pc.pick = pick; const s = await p.chat.step({ step: 'folder' }); assert.doesNotMatch(JSON.stringify(s), /user|secret-client/); return s.folder };
  assert.equal(await try_(async () => []), 'cancelled');
  assert.equal(await try_(async () => [parse(p.userHome).root]), 'too_broad');
  assert.equal(await try_(async () => [join(p.userHome, 'secret-client')]), 'not_allowed');
  assert.equal(await try_(async () => [p.home]), 'not_allowed');
  assert.equal(await try_(async () => { throw new Error('/secret-client') }), 'no_chooser');
  assert.deepEqual(loadConfig(p.home).sources, []);
});

test('a chooser left open is waited for, opened once, and closed with the helper', async t => {
  const p = await chatting(t);
  let times = 0, pick!: (v: string[]) => void, ended = false;
  p.pc.pick = s => { times++; s.addEventListener('abort', () => { ended = true }); return new Promise(ok => { pick = ok }) };
  const first = p.chat.step({ step: 'folder' });
  await until(() => times === 1);
  assert.equal((await p.look()).folder, 'choosing'); assert.ok(p.g.busy());
  const second = p.chat.step({ step: 'folder' }), waiting = p.chat.status({ wait_seconds: 5 });
  await sleep(50);
  pick([]);
  assert.deepEqual([(await first).folder, times], ['cancelled', 1]);
  await second; assert.notEqual((await waiting).folder, 'choosing');
  const last = p.chat.step({ step: 'folder' }); await until(() => times === 2);
  p.g.close(); assert.ok(ended); pick([]); await last;
});

test('no model app: its page is opened, and an installed one is started', async t => {
  const fake = await startFakeModel({ answer: () => 'x' });
  t.after(() => fake.close());
  const apps: [string, string][] = [['Ollama', 'http://127.0.0.1:9/v1']], p = await chatting(t, { apps });
  let s = await p.chat.step({ step: 'model_app' });
  assert.deepEqual([s.next, s.app.state, p.pc.sites], ['get_app', 'missing', ['https://ollama.com/download']]);
  await assert.rejects(p.chat.step({ step: 'model' }), { code: 'model_offline' });
  p.pc.app = { name: 'Ollama', open: () => { apps[0]![1] = fake.url } };
  assert.equal((await p.look()).next, 'open_app');
  s = await p.chat.step({ step: 'model_app' });
  assert.deepEqual([s.app.state, s.next], ['open', 'get_model']);
});

test('the suggested model is downloaded and then used', async t => {
  const names: string[] = [];
  const server = createServer(async (req, res) => {
    if (req.url !== '/api/pull') return void res.end(JSON.stringify({ data: names.map(id => ({ id })), models: names.map(name => ({ name })) }));
    for (const l of [part('a', 100, 40), part('a', 100, 100)]) { res.write(JSON.stringify(l) + '\n'); await sleep(60) }
    names.push('qwen3.5:4b');
    res.end('{"status":"success"}\n');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close() });
  const p = await chatting(t, { apps: [['Ollama', `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`]], hardware: async () => ({ chip: 'm3' }) });
  for (const model of ['someone/model', 'hf.co/a/b', 'x:cloud']) await assert.rejects(p.chat.step({ step: 'model', model }), { code: 'bad_input' });
  await assert.rejects(p.chat.step({ step: 'model' }), /no default model/);
  let s = await p.look();
  const list = s.suggested_models!, first = list[0]!;
  assert.ok(list.length >= 2 && list.length <= 4); assert.ok(new Set(list.map(m => m.maker)).size >= 2);
  assert.deepEqual([first.name, first.download_gb], ['qwen3.5:4b', 4]);
  assert.match(first.about, /Our tests on invented files: 90% .*caught 35 of 36 wrong answers, but also doubted 25 of 36/); assert.match(first.speed!, /our estimate/); assert.match(first.license!, /Apache 2\.0/);
  assert.doesNotMatch(JSON.stringify(s), /m3|chip/i, 'the parts themselves are not passed on');
  // One that isn't on the list: said once, then done.
  s = await p.chat.step({ step: 'model', model: 'some-model' });
  assert.equal(s.download, undefined); assert.match(s.say, /^Nothing is downloading yet.*not on Halfdoor's list/);
  s = await p.chat.step({ step: 'model', model: 'qwen3.5:4b' });
  assert.equal(s.next, 'wait');
  s = await p.chat.status({ wait_seconds: 10 });
  assert.deepEqual([s.download!.state, s.next, s.model?.name], ['done', 'practice', 'qwen3.5:4b']);
});

test('the Halfdoor app is offered once there is one, before the practice, and not after it is installed', async t => {
  let has = false, opened = 0;
  const p = await chatting(t, { halfdoorApp: () => ({ open: () => { opened++ }, installed: () => has }) });
  let s = await p.chat.step({ step: 'model', model: 'fake-model' });
  assert.equal(s.halfdoor_app, 'not_installed');
  s = await p.chat.step({ step: 'halfdoor_app' });
  assert.deepEqual([opened, s.next], [1, 'practice']);
  has = true;
  assert.equal((await p.look()).halfdoor_app, 'installed');
  const q = await chatting(t);
  assert.equal((await q.look()).halfdoor_app, undefined);
  await assert.rejects(q.chat.step({ step: 'halfdoor_app' }), { code: 'bad_input' });
});

test('in the chat: the small privacy check is offered once, and downloaded only after a yes', async t => {
  let state: 'missing' | 'failed' | 'downloading' | 'ready' = 'missing', started = 0;
  const p = await chatting(t, { privacyCheck: { state: () => state, start: () => { started++; state = 'failed' }, finished: async () => {}, close() {} } });
  await p.chat.step({ step: 'model', model: 'fake-model' });
  let s = await p.look();
  assert.equal(s.privacy_check, 'missing'); assert.match(s.say, /87 MB.*step "privacy_check"/s); assert.equal(started, 0);
  s = await p.chat.step({ step: 'privacy_check' });
  assert.equal(started, 1); assert.match(s.say, /^The extra check could not be downloaded.*Everything else works/);
  assert.doesNotMatch((await p.look()).say, /87 MB/, 'not offered twice');
  state = 'ready';
  assert.match((await p.chat.step({ step: 'privacy_check' })).say, /already on this computer/); assert.equal(started, 1);
});

test('a model that is here already is shown beside the better ones', async t => {
  const server = createServer((_req, res) => void res.end(JSON.stringify({ data: [{ id: 'qwen3.5:2b' }], models: [{ name: 'qwen3.5:2b' }] })));
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close() });
  const p = await chatting(t, { apps: [['Ollama', `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`]] }), list = (await p.look()).suggested_models!;
  assert.equal(list[0]!.name, 'qwen3.5:4b');
  assert.deepEqual(list.filter(m => m.installed).map(m => m.name), ['qwen3.5:2b']);
  await assert.rejects(p.chat.step({ step: 'model' }), /no default model/);
});

test('Claude can name a model that is not on the list only while none is in use', async t => {
  const fake = await startFakeModel({ answer: () => 'x' }); t.after(() => fake.close());
  const pc = await chatting(t, { apps: [['Ollama', fake.url]] }), try_ = (model: string) => pc.chat.step({ step: 'model', model });
  assert.match((await try_('tiny-thing:135m')).say, /^Nothing is downloading yet/);
  await pc.chat.step({ step: 'model', model: 'fake-model' });
  const before = pc.shown.length;
  for (let i = 0; i < 2; i++) {
    const s = await try_('tiny-thing:135m');
    assert.match(s.say, /still the model in use/); assert.equal(s.download, undefined); assert.equal(s.model!.name, 'fake-model');
  }
  assert.deepEqual(pc.shown.slice(before), ['tab:model', 'tab:model']);
});
