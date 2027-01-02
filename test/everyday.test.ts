import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { request } from 'node:http';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { START_ERROR_FILE } from '../src/daemon/client.ts';
import { memoryNote, OFFERS } from '../src/guide/models.ts';
import { LETTERS, practicePath, writeLetters } from '../src/guide/practice.ts';
import { createCare } from '../src/private/care.ts';
import type { CareOptions } from '../src/private/care.ts';
import { eraseFiles, eraseFolder, eraseWindow, measure } from '../src/private/erase.ts';
import { removeApp } from '../src/private/install.ts';
import { createNews, isNewer } from '../src/private/news.ts';
import type { NewsOptions } from '../src/private/news.ts';
import { supportText } from '../src/private/support.ts';
import { call, office, signIn } from './private-helpers.ts';

function temp(t: TestContext) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-everyday-')));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return base;
}

/* ---------- new versions ---------- */

const DAY = 86_400_000;
const release = (tag_name: string, o: object = {}) => ({ tag_name, draft: false, prerelease: false, body: 'Faster.', assets: [{ name: 'Halfdoor-Mac.mcpb' }], ...o });
function newsIn(t: TestContext, list: unknown, o: Partial<NewsOptions> & { updates?: 'on' | 'off' } = {}) {
  const home = temp(t), asked: { url: string; init: RequestInit }[] = [], opened: string[] = [], clock = { t: Date.parse('2027-02-01T09:00:00Z') };
  if (o.updates) writeFileSync(join(home, 'choices.json'), JSON.stringify({ updates: o.updates }));
  const make = (version = '1.0.0') => createNews({ home, version, now: () => clock.t, platform: 'darwin', file: true, openSite: u => opened.push(u), fetch: async (url, init) => { asked.push({ url, init }); return new Response(JSON.stringify(list)) }, ...o });
  const news = make();
  t.after(() => news.close());
  return { home, news, make, asked, opened, clock };
}

test('GitHub is asked only after a yes, once a day, and learns nothing about the person', async t => {
  for (const updates of [undefined, 'off'] as const) {
    const n = newsIn(t, [release('v1.1.0')], updates && { updates });
    await n.news.tick();
    assert.equal(n.asked.length, 0);
  }
  const n = newsIn(t, [release('v1.1.0')], { updates: 'on' });
  await n.news.tick(); await n.news.tick();
  assert.equal(n.asked.length, 1);
  n.clock.t += DAY; await n.news.tick();
  assert.equal(n.asked.length, 2);
  const { url, init } = n.asked[0]!;
  assert.equal(url, 'https://api.github.com/repos/JacksonAndrews17/Halfdoor/releases?per_page=30');
  assert.deepEqual(init.headers, { accept: 'application/vnd.github+json', 'user-agent': 'Halfdoor' });
  assert.equal(init.body, undefined);
});

test('a newer version is found, test versions are not, and security fixes are marked', async t => {
  assert.deepEqual([isNewer('1.0.10', '1.0.9'), isNewer('1.0.0', '1.0.0'), isNewer('0.9.9', '1.0.0')], [true, false, false]);
  const n = newsIn(t, [release('v3.0.0', { draft: true }), release('v2.0.0', { prerelease: true }), release('private-details-1'), release('v1.2.0'), release('v1.1.0', { body: 'New.\n\n## Security\n\nA fix.' }), release('v1.0.0', { body: '# Security' })]);
  await n.news.look();
  // The fix is in 1.1.0, so whoever skipped that one still hears of it.
  assert.deepEqual(n.news.state().newer, { version: '1.2.0', security: true, how: 'file' });
  const after = n.make('1.1.0');
  assert.deepEqual(after.state().newer, { version: '1.2.0', security: false, how: 'file' });
  assert.equal(n.make('1.2.0').state().newer, undefined);
});

test('"Not now" puts a version off, and a security fix comes back after a week', async t => {
  for (const security of [false, true]) {
    const n = newsIn(t, [release('v1.1.0', { body: security ? '## Security fixes' : '' })]);
    await n.news.look(); n.news.later();
    assert.equal(n.news.state().newer!.later, true);
    n.clock.t += 8 * DAY;
    assert.equal(n.news.state().newer!.later, security ? undefined : true);
  }
});

test('the buttons open only Halfdoor\u2019s own pages, and nothing is downloaded by itself', async t => {
  const n = newsIn(t, [release('v1.1.0', { html_url: 'https://example.com/bad' })]);
  assert.throws(() => n.news.open('get'), { code: 'bad_input' });
  await n.news.look();
  assert.deepEqual(n.opened, []);
  n.news.open('get'); n.news.open('notes');
  assert.deepEqual(n.opened, ['https://github.com/JacksonAndrews17/Halfdoor/releases/download/v1.1.0/Halfdoor-Mac.mcpb', 'https://github.com/JacksonAndrews17/Halfdoor/releases/tag/v1.1.0']);
  assert.equal(n.make().state().newer!.how, 'file');
  assert.equal(createNews({ home: n.home, version: '1.0.0', file: false }).state().newer!.how, 'plugin');
});

test('a strange or missing answer from GitHub is an ordinary message, and changes nothing', async t => {
  for (const fetch of [async () => new Response('<html>'), async () => new Response('[]', { status: 403 }), async () => { throw new Error('secret') }]) {
    const n = newsIn(t, [], { fetch, updates: 'on' });
    await assert.rejects(n.news.look(), (e: Error) => /could not reach GitHub/.test(e.message) && !/secret/.test(e.message));
    await n.news.tick();
    assert.ok(!existsSync(join(n.home, 'news.json')));
  }
});

/* ---------- memory ---------- */

test('a computer with little memory gets advice before the download, and a large one gets none', () => {
  const [light, standard, stronger] = OFFERS as [typeof OFFERS[0], typeof OFFERS[0], typeof OFFERS[0]];
  assert.match(memoryNote(standard!, 7.7)!, /8 GB of memory.*8\.4 GB.*too little.*Light is the better choice/);
  assert.match(memoryNote(light!, 7.7)!, /can be slow/);
  assert.match(memoryNote(light!, 3.8)!, /too little for any model/);
  assert.match(memoryNote(stronger!, 15.6)!, /Standard is the better choice/);
  assert.deepEqual([memoryNote(standard!, 15.6), memoryNote(stronger!, 32), memoryNote(light!, 32)], [undefined, undefined, undefined]);
});

/* ---------- details for support ---------- */

test('the details for support hold no name, path, address or text, whatever those are', () => {
  const S = 'PURPLEWORD', e = (o: object) => ({ v: 1, seq: 1, ts: '2027-02-01T08:00:00Z', ...o }) as never;
  const text = supportText({
    version: '1.0.0', now: Date.parse('2027-02-01T09:00:00Z'), check: true, updates: 'on', platform: 'darwin', arch: 'arm64', system: `6.8.0-${S}-laptop`, node: 'v22.20.0', memoryGb: 16, file: true,
    events: [e({ type: 'job.failed', job_id: S, error_code: 'model_offline', label: S, message: S }), e({ type: 'job.failed', job_id: S, error_code: S }), e({ type: 'job.done', job_id: S })],
    page: { folders: [{ source: S, path: `/Users/${S}`, mode: 'private', level: 'ask_every' }, { source: S, kind: 'mail', mode: 'private', level: 'ask_every' }], jobs: [{ label: S, items: [{ text: S }] }], form_gone: [{ source: S, path: S }], stopped: false, model_off: true, other_computer: S } as never,
    models: { chosen: { name: `${S}:7b`, ready: false }, apps: [{ app: 'Ollama', models: [S, S] }], offers: [] } as never,
  });
  assert.doesNotMatch(text, /PURPLEWORD|Users/);
  for (const line of ['Halfdoor 1.0.0, desktop download', 'Mac', '16 GB', 'Ollama with 2 models', 'not in Halfdoor\'s list, can\'t be reached', 'Model on another computer: yes', 'Private folders: 1, open folders: 0, mailboxes: 1', 'Answers waiting: 1', 'finished 1', 'stopped early 2', 'model_offline 1']) assert.ok(text.includes(line), `${line} in\n${text}`);
});

/* ---------- deleting everything ---------- */

test('every file the program keeps in its folder is listed, so nothing is left behind', t => {
  const home = temp(t), src = fileURLToPath(new URL('../src', import.meta.url)), names = new Set<string>([START_ERROR_FILE]);
  for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' })) if (f.endsWith('.ts')) {
    for (const m of readFileSync(join(src, f), 'utf8').matchAll(/join\((?:o\.)?home, ['`]([^'`]+)['`]/g)) names.add(m[1]!.replace(/\$\{\w+\}/, 'x'));
  }
  // The person's home folder is called home in a few places too. Their own roles stay.
  for (const n of ['.claude', '.DS_Store', 'AppData', 'Library', 'roles', 'daemon.lock', 'run.sock']) names.delete(n);
  assert.ok(names.size > 20, [...names].join());
  const known = (make: (path: string) => void) => (n: string) => { const d = join(temp(t), '.halfdoor'); mkdirSync(d); make(join(d, n)); return !measure(d).others };
  const missed = [...names].filter(n => !known(f => writeFileSync(f, 'x'))(n) && !known(f => mkdirSync(f))(n));
  assert.deepEqual(missed, [], 'add these to KINDS in src/private/erase.ts');
});

const put = (home: string, files: Record<string, string>) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(home, f)), { recursive: true }); writeFileSync(join(home, f), text) } };
const all = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory()).map(f => relative(dir, join(f.parentPath, f.name)).replaceAll('\\', '/')).sort();
const OURS = {
  'events.jsonl': '{"v":1,"seq":1,"ts":"x","type":"server.started"}\n', 'config.json': '\uFEFF{"model":{"base_url":"http://127.0.0.1:1/v1","name":"m"}}', 'records.json': '{"mode":"off","keep_days":30,"kinds":[]}', 'choices.json': '{"look":"dark"}',
  'choices.json.123.tmp': '{"look":"dark"}', 'jobs/job_1.jsonl': '{}', 'receipts/rcpt_1.json': '{}', 'kept-results/job_2.bin': 'x', 'models/details.onnx.part': 'x', 'runtime/node-v22.20.0.exe': 'x', 'mac-app/mac/Halfdoor.app/Contents/x': 'x', 'mac-app/mac/made-from': 'x', 'window/Local State': '{}', 'window/Default/History': 'x',
};

test('all that Halfdoor makes goes, and the folder with it', t => {
  const home = join(temp(t), 'anywhere');
  put(home, OURS);
  assert.equal(measure(home).others, 0);
  assert.deepEqual(eraseFiles(home), { failed: [], linked: false, window: false }); eraseFolder(home);
  assert.ok(!existsSync(home));
});

test('the person\u2019s own files stay, also in a folder with a name Halfdoor uses', t => {
  const home = join(temp(t), 'Work'), mine = { 'roles/a.md': 'x', 'config.json': '{"theme":"blue"}', 'records.json': '[1]', 'scores.json': '{"Ann":3}', 'app.png': 'x', 'numbers.json': '{"Total 1":2}', 'setup.json': 'not json' };
  const own = Object.fromEntries(['jobs', 'receipts', 'models', 'runtime', 'window', 'mac-app', 'kept-results'].map(d => [`${d}/my own.pdf`, 'x']));
  put(home, { ...mine, ...own, 'jobs/job_1.jsonl': '{}' });
  assert.equal(measure(home).others, 14);
  assert.deepEqual(eraseFiles(home).failed, []); eraseFolder(home);
  assert.deepEqual(all(home), Object.keys({ ...mine, ...own }).sort());
  removeApp({ home, platform: 'linux', userHome: temp(t) } as never);
  assert.ok(existsSync(join(home, 'app.png')));
});

test('a damaged file in Halfdoor\u2019s own folder still goes', t => {
  const home = join(temp(t), '.halfdoor');
  put(home, { 'config.json': '{"mod', 'everywhere.json': '' });
  eraseFiles(home); eraseFolder(home);
  assert.ok(!existsSync(home));
});

test('what is behind a link stays, and the person hears of it', { skip: process.platform === 'win32' }, t => {
  const base = temp(t), home = join(base, '.halfdoor'), moved = join(base, 'moved');
  put(moved, { 'rcpt_1.json': '{}' }); put(home, { 'choices.json': '{}' });
  symlinkSync(moved, join(home, 'receipts'));
  assert.equal(measure(home).linked, true);
  assert.deepEqual(eraseFiles(home), { failed: [], linked: true, window: false });
  assert.deepEqual([readdirSync(home), readdirSync(moved)], [[], ['rcpt_1.json']]);
});

test('an open window keeps its files until it is closed', { skip: process.platform === 'win32' }, async t => {
  const home = join(temp(t), '.halfdoor'), lock = join(home, 'window', 'SingletonLock');
  put(home, { 'window/Local State': '{}' }); symlinkSync(`host-${process.pid}`, lock);
  assert.equal(eraseFiles(home).window, true);
  const done = eraseWindow(home, 20);
  await sleep(60);
  assert.ok(existsSync(join(home, 'window', 'Local State')));
  rmSync(lock);
  await done;
  assert.ok(!existsSync(home));
});

const NEWS = { state: () => ({ version: '1.0.0' }), look: async () => {}, later() {}, open() {}, tick: async () => {}, close() {} };
const careIn = (home: string, o: Partial<CareOptions> = {}) => createCare({ home, userHome: home, version: '1.0.0', news: NEWS, app: { installed: () => false, remove() {} } as never, shut: async () => {}, ended() {}, ...o });

test('deleting needs a yes, and only ticked models go from Ollama', async t => {
  const home = temp(t), removed: string[] = [], order: string[] = [];
  put(home, { 'events.jsonl': OURS['events.jsonl'] });
  const care = careIn(home, { models: { state: async () => ({}) as never, remove: async n => { if (n === 'stuck') throw new Error(); removed.push(n) } }, forgetKey: () => { order.push('key') }, shut: async () => { assert.ok(existsSync(join(home, 'events.jsonl'))); order.push('shut') } });
  assert.throws(() => care.post('erase', {}), { code: 'needs_confirmation' });
  assert.throws(() => care.post('erase', { confirm: true, path: '/' }), { code: 'bad_input' });
  assert.ok(existsSync(join(home, 'events.jsonl')) && !care.over);
  const out = await care.post('erase', { confirm: true, models: ['qwen3.5:4b', 'stuck'] });
  assert.deepEqual(out, { ok: true, files: false, linked: false, window: false, models: ['stuck'], outlook: false, mail: false, app: false });
  assert.deepEqual([removed, order, care.over, existsSync(join(home, 'events.jsonl'))], [['qwen3.5:4b'], ['key', 'shut'], true, false]);
});

test('a practice letter the person changed stays', async t => {
  const home = temp(t), dir = practicePath(home);
  writeLetters(dir);
  const first = Object.keys(LETTERS)[0]!;
  writeFileSync(join(dir, first), 'My own words');
  await careIn(temp(t), { userHome: home }).post('erase', { confirm: true });
  assert.deepEqual(readdirSync(dir), [first]);
});

test('only the signed-in window can delete, and after that it answers nothing', async t => {
  let ended = 0;
  const base = temp(t), o = await office({ page: { care: careIn(base, { ended: () => { ended++ } }) } });
  t.after(() => o.close());
  assert.equal((await call(o.page.port, 'POST', '/api/erase', { confirm: true })).status, 401);
  const page = await signIn(o);
  assert.equal((await page.post('/api/erase', {})).json.error.code, 'needs_confirmation');
  const keeps = (await page.get('/api/keeps')).json;
  assert.deepEqual([keeps.folders, keeps.models], [1, []]);
  assert.doesNotMatch((await page.get('/api/support')).json.text, /docs|lw-private/);
  assert.equal((await page.post('/api/erase', { confirm: true })).json.ok, true);
  assert.equal((await page.get('/api/state')).status, 401);
  assert.equal(ended, 1);
});

test('a window that closes while it deletes still ends the helper', async t => {
  let ended!: () => void, began!: () => void, go!: () => void;
  const over = new Promise<void>(ok => { ended = ok }), started = new Promise<void>(ok => { began = ok }), gate = new Promise<void>(ok => { go = ok });
  const o = await office({ page: { care: careIn(temp(t), { ended, shut: () => { began(); return gate } }) } });
  t.after(() => o.close());
  const { token } = await signIn(o), self = `127.0.0.1:${o.page.port}`;
  const r = request({ host: '127.0.0.1', port: o.page.port, method: 'POST', path: '/api/erase', headers: { host: self, origin: `http://${self}`, 'content-type': 'application/json', 'x-lw-token': token } });
  r.on('error', () => {}).end('{"confirm":true}');
  await started; r.destroy(); await sleep(50); go();
  await over;
});

test('a damaged note about versions, or a huge answer, does no harm', async t => {
  const n = newsIn(t, [], { fetch: async () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(500_000)) } })) });
  writeFileSync(join(n.home, 'news.json'), '{"looked_at":1e300,"newer":[]}');
  assert.deepEqual(n.news.state(), { version: '1.0.0' });
  await assert.rejects(n.news.look(), /could not reach GitHub/);
});

test('the real helper deletes its folder, ends, and leaves the person\u2019s files alone', async t => {
  const base = temp(t), home = join(base, 'data'), docs = join(base, 'Letters'), user = join(base, 'user');
  for (const d of [home, docs, user]) mkdirSync(d);
  writeFileSync(join(docs, 'Letter.txt'), 'Invented.');
  writeFileSync(join(home, 'config.json'), JSON.stringify({ model: { base_url: 'http://127.0.0.1:1/v1', name: 'fake-model' }, sources: [{ id: 'docs', path: docs, mode: 'private' }] }));
  const at = (f: string) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
  // In its own process, because it looks at the home folder of whoever runs it.
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { createClient } from ${at('daemon/client.ts')}; import { runDaemon } from ${at('daemon/server.ts')}; import { createCore } from ${at('core/core.ts')};
    const run = runDaemon({ home: ${JSON.stringify(home)}, makeCore: createCore, openBrowser: u => console.log(u) });
    const c = createClient({ home: ${JSON.stringify(home)}, version: (await import(${at('daemon/paths.ts')})).VERSION, spawn() {} });
    await c.openApproval(); await c.close(); await run; console.log('ended'); process.exit(0);
  `], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HOME: user, USERPROFILE: user, HALFDOOR_HOME: home } });
  t.after(() => { child.kill('SIGKILL') });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator](), url = new URL((await lines.next()).value!), port = Number(url.port);
  const token = (await call(port, 'POST', '/api/session', { code: url.hash.slice(1).split('&')[0] })).json.token;
  const r = await call(port, 'POST', '/api/erase', { confirm: true }, { 'x-lw-token': token });
  assert.deepEqual([r.json.ok, r.json.files], [true, false], r.body);
  assert.equal((await lines.next()).value, 'ended');
  assert.ok(!existsSync(home));
  assert.equal(readFileSync(join(docs, 'Letter.txt'), 'utf8'), 'Invented.');
});
