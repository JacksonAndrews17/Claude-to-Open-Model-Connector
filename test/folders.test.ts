/** Many folders, whole home folders, folders inside folders, and picking files for a job. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createCore } from '../src/core/core.ts';
import { createSources } from '../src/core/sources.ts';
import type { Scans } from '../src/core/sources.ts';
import { Find } from '../src/contract/index.ts';
import { loadConfig } from '../src/core/config.ts';
import { tester } from '../src/core/find.ts';
import { changeLimit } from '../src/private/agreed.ts';
import { startFakeModel } from '../src/fake-model/server.ts';
import { createFolders } from '../src/private/folders.ts';
import { startPage } from '../src/private/page.ts';
import { finish, job, me } from './helpers.ts';
import { call } from './private-helpers.ts';

const names = (words: string[]) => Find.parse({ words, look_in: 'names' });
const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()) };

/** An invented home folder, which counts as the whole home folder of this account. */
async function person(t: TestContext, files: Record<string, string>, o: { wait?: number } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-folders-'))), user = join(base, 'sam'), home = join(user, '.halfdoor');
  mkdirSync(home, { recursive: true });
  const put = (rel: string, text: string) => { const f = join(user, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text) };
  for (const [rel, text] of Object.entries(files)) put(rel, text);
  const old = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: user, USERPROFILE: user });
  const read: string[] = [];
  const fake = await startFakeModel({ answer: q => { read.push(q.user); return 'Fine.' } });
  const config = (sources: object[] = [], more: object = {}) => writeFileSync(join(home, 'config.json'), JSON.stringify({ model: { base_url: fake.url, name: 'fake-model', context_tokens: 8192 }, sources, ...more }));
  config();
  let core = await createCore({ home, offlineProbeMs: 20, offlineGraceMs: 400, pickWaitMs: o.wait ?? 5_000 });
  t.after(async () => {
    await core.close(); await fake.close();
    for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(base, { recursive: true, force: true });
  });
  const p = {
    user, home, config, put, read, at: (rel: string) => join(user, rel),
    get core() { return core },
    async restart() { await core.close(); core = await createCore({ home, offlineProbeMs: 20, pickWaitMs: o.wait ?? 5_000 }) },
    list: async () => (await core.listSources(me)).sources,
    asked: async () => { await until(() => core.asks.waiting().length > 0); return core.asks.waiting()[0]! },
  };
  return p;
}

const HOME_FILES = {
  'Documents/Lease Zanzibar.md': 'lease', 'Documents/Old/Lease 2019.txt': 'old lease', 'Documents/Recipe.md': 'soup', 'Documents/script.py': 'print(1)',
  'Documents/Passwords.txt': 'hunter2', 'Desktop/Invoice.csv': 'a,b', '.secret/Lease.md': 'hidden', 'AppData/Lease.md': 'app', 'Library/Lease.md': 'app', 'Code/node_modules/x/Lease.md': 'code',
};

test('with every limit on files and picking lifted, a whole home folder still leaves out hidden and system places', async t => {
  const p = await person(t, HOME_FILES);
  p.core.folders.add([p.user], { confirm: true });
  changeLimit(p.home, 'picking', 'claude', true); changeLimit(p.home, 'files', 'all', true);
  assert.equal((await p.list())[0]!.person_picks_files, undefined);
  const found = (await createSources(loadConfig(p.home), p.home).list('private-1')).files.map(f => f.rel);
  assert.ok(found.includes('Documents/Passwords.txt'), 'chosen');
  assert.ok(!found.some(f => f.startsWith('.') || f.includes('node_modules')), found.join());
});

test('a whole home folder is private, asks the person for the files, and reads only those', async t => {
  const p = await person(t, HOME_FILES);
  assert.throws(() => p.core.folders.add([p.user]), { code: 'needs_confirmation' });
  assert.equal(p.core.folders.add([p.user], { confirm: true }), 1);
  const [s] = await p.list();
  assert.deepEqual([s!.source, s!.mode, s!.person_picks_files, s!.names], ['private-1', 'private', true, undefined]);
  const left = process.platform === 'linux' ? 2 : 1;
  assert.equal(s!.files, 4 + left, 'app data, hidden files, code and passwords are not counted');
  for (const [to, o] of [['bypass', { confirm: true, minutes: 5 }]] as const) assert.throws(() => p.core.levels.change('private-1', to, o), { code: 'bad_input' });
  assert.throws(() => p.core.levels.setMode('private-1', 'open', { confirm: true }), { code: 'bad_input' });

  const started = p.core.startJob(me, { ...job, source: 'private-1', find: names(['leases']) });
  const ask = await p.asked();
  assert.equal(p.read.length, 0);
  const top = await p.core.asks.look(ask.id, '');
  assert.equal(top.folders[0]!.path === 'Documents' || top.folders[0]!.matching > 0, true);
  const docs = await p.core.asks.look(ask.id, 'Documents');
  assert.deepEqual([docs.files.map(f => [f.path, f.matching]), docs.folders], [
    [['Documents/Lease Zanzibar.md', true], ['Documents/Recipe.md', false]], [{ path: 'Documents/Old', files: 1, matching: 1 }]]);
  await assert.rejects(p.core.asks.pick(ask.id, ['Documents/Passwords.txt']), { code: 'bad_input' });
  await assert.rejects(p.core.asks.pick(ask.id, ['../sam/.secret']), { code: 'bad_input' });
  assert.equal(await p.core.asks.pick(ask.id, ['Documents'], true), 2);
  const made = await started;
  assert.equal(made.units, 2);
  await until(() => p.read.length >= 2);
  assert.ok(!p.read.some(r => r.includes('soup')));
});

test('Claude gets one and the same answer, whatever the names hold, until the person picks', async t => {
  const p = await person(t, HOME_FILES, { wait: 60 });
  p.core.folders.add([p.at('Documents')]);
  const say = (words: string[]) => p.core.startJob(me, { ...job, source: 'private-1', find: names(words) }).then(() => 'started', (e: any) => `${e.code} ${e.message}`);
  const there = await say(['zanzibar']), missing = await say(['quillfeather']);
  assert.match(there, /^needs_confirmation/); assert.equal(there, missing);
  const log = JSON.stringify((await p.core.floorEvents({ after: 0, limit: 500 })).events);
  assert.ok(!/zanzibar|quillfeather|Documents/i.test(log));
  // Picked while Claude was not waiting: the same request then starts at once, and only once.
  const [first, second] = p.core.asks.waiting();
  await p.core.asks.pick(first!.id, [''], true);
  assert.equal(await say(['zanzibar']), 'started');
  p.core.asks.none(second!.id);
  assert.match(await say(['quillfeather']), /^cancelled/);
  assert.match(await say(['zanzibar']), /^needs_confirmation/);
});

test('where names are shown, a match runs on what Claude may see, so it cannot test for a hidden word', async t => {
  const p = await person(t, HOME_FILES);
  p.core.folders.add([p.at('Documents')]);
  p.core.levels.changePrivacy('private-1', { file_names: 'shown', words: ['Zanzibar'] }, { confirm: true });
  const go = (w: string) => p.core.startJob(me, { ...job, source: 'private-1', find: names([w]) });
  await assert.rejects(go('zanzibar'), { code: 'nothing_to_do' });
  await assert.rejects(go('quillfeather'), { code: 'nothing_to_do' });
  assert.equal((await go('lease')).units, 2);
});

test('matching ignores capitals, accents and a plural s, and needs every word of a phrase', () => {
  const t = tester(names(['rental agreements', 'café'])), is = (n: string) => !!t.test(n, n);
  for (const n of ['Rental/Agreement 4.md', 'RENTAL-AGREEMENT.pdf', 'Cafe menu.txt']) assert.ok(is(n), n);
  for (const n of ['Rental.md', 'Agreement.md']) assert.ok(!is(n), n);
});

test('a folder inside another keeps its own settings, and one taken out of the settings file stays shut', async t => {
  const p = await person(t, { 'Work/a.md': 'A', 'Work/Secret/b.md': 'B', 'Work/Secret/c.md': 'C' });
  p.core.folders.add([p.at('Work')]); p.core.folders.add([p.at('Work/Secret')]);
  assert.deepEqual((await p.list()).map(s => s.files), [1, 2]);
  p.core.levels.changePrivacy('private-1', { words: ['Falcon'] });
  assert.deepEqual(p.core.levels.privacy('private-2').words, ['Falcon'], 'words of the folder around it count too');
  assert.deepEqual(p.core.levels.privacy('private-1').words, ['Falcon']);
  // An edit to the file, such as one Claude Code could make.
  const c = JSON.parse(readFileSync(join(p.home, 'config.json'), 'utf8'));
  c.sources.pop(); writeFileSync(join(p.home, 'config.json'), JSON.stringify(c));
  assert.deepEqual((await p.list()).map(s => s.files), [1]);
  assert.deepEqual(p.core.about('private-1').left_out, [p.at(join('Work', 'Secret'))]);
  const sources = createSources(loadConfig(p.home), p.home);
  await assert.rejects(sources.read('private-1', 'Secret/b.md'), { code: 'path_blocked' });
  assert.throws(() => p.core.folders.include('private-1', p.at('Work/Secret')), { code: 'needs_confirmation' });
  assert.throws(() => p.core.folders.include('private-1', p.user, { confirm: true }), { code: 'bad_input' });
  p.core.folders.include('private-1', p.at('Work/Secret'), { confirm: true });
  assert.deepEqual((await p.list()).map(s => s.files), [3]);
});

test('adding several is all or none, adding again changes nothing, and removing stops the jobs and forgets', async t => {
  const p = await person(t, { 'A/a.md': 'A', 'B/b.md': 'B', 'Passwords/x.md': 'x' });
  assert.throws(() => p.core.folders.add([p.at('A'), p.at('Passwords')]), /passwords or keys/);
  assert.throws(() => p.core.folders.add([p.at('A'), p.at('Nowhere')]), { code: 'path_blocked' });
  assert.throws(() => p.core.folders.add([p.home]), { code: 'path_blocked' });
  assert.equal((await p.list()).length, 0);
  assert.equal(p.core.folders.add([p.at('A'), p.at('B'), p.at('A')]), 2);
  assert.equal(p.core.folders.add([p.at('B')]), 0);
  p.core.levels.changePrivacy('private-2', { words: ['Falcon'] });
  const { job_id } = await p.core.startJob(me, { ...job, source: 'private-2' });
  assert.throws(() => p.core.folders.remove('private-2'), { code: 'needs_confirmation' });
  p.core.folders.remove('private-2', { confirm: true });
  const ended = await p.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 }).catch((e: any) => e.code);
  assert.ok(ended === 'unknown_source' || ended.status === 'cancelled', JSON.stringify(ended));
  assert.ok(existsSync(p.at('B/b.md')) && !readFileSync(join(p.home, 'confirmed.json'), 'utf8').includes('Falcon'));
  assert.deepEqual((await p.list()).map(s => s.source), ['private-1']);
  await p.restart();
  const log = (await p.core.floorEvents({ after: 0, limit: 500 })).events.filter(e => e.type.startsWith('folder.')).map(e => e.type);
  assert.deepEqual(log, ['folder.added', 'folder.added', 'folder.removed']);
});

test('words hidden everywhere count in every private folder, and only the person can take one off', async t => {
  const p = await person(t, { 'A/a.md': 'A', 'B/b.md': 'B' });
  p.core.folders.add([p.at('A')]);
  p.core.levels.changeEverywhere(['Falcon', 'INV-####']);
  p.core.folders.add([p.at('B')]);
  for (const id of ['private-1', 'private-2']) assert.deepEqual([...p.core.levels.privacy(id).words].sort(), ['Falcon', 'INV-####'], id);
  assert.throws(() => p.core.levels.changeEverywhere(['Falcon']), { code: 'needs_confirmation' });
  // Taking them out of the settings file does nothing. Adding one there counts at once.
  const c = JSON.parse(readFileSync(join(p.home, 'config.json'), 'utf8'));
  writeFileSync(join(p.home, 'config.json'), JSON.stringify({ ...c, words_everywhere: ['Osprey'] }));
  await p.list();
  assert.deepEqual([...p.core.levels.everywhere()].sort(), ['Falcon', 'INV-####', 'Osprey']);
  p.core.levels.changeEverywhere(['Falcon'], { confirm: true });
  assert.deepEqual(p.core.levels.everywhere(), ['Falcon']);
});

test('a letter from a whole home folder is saved in Documents, is not read back, and goes with its folder', async t => {
  const p = await person(t, { ...HOME_FILES, 'Documents/Halfdoor finished copies/Old letter.md': 'x' });
  p.core.folders.add([p.user], { confirm: true });
  const l = p.core.desk; // A label Claude was sent, without running a whole job.
  const names = l.names.bind(l);
  l.names = id => id === 'private-1' ? new Map([['[name 1]', { label: '[name 1]', values: ['Hana'] } as any]]) : names(id);
  const draft = { source: 'private-1', title: 'Letter', text: 'Dear [name 1]', format: 'md' } as const;
  const { copy_id } = p.core.copies.add(draft);
  const folder = p.core.copies.list()[0]!.folder;
  assert.equal(p.core.copies.save({ copy_id, values: { '[name 1]': 'Hana' }, name: 'Letter', folder }), p.at(join('Documents', 'Halfdoor finished copies', 'Letter.md')));
  assert.ok(!(await createSources(loadConfig(p.home), p.home).list('private-1')).files.some(f => f.rel.includes('etter')));
  p.core.copies.add(draft);
  p.core.folders.remove('private-1', { confirm: true });
  assert.equal(p.core.copies.size, 0);
});

test('a big folder answers at once with what was found so far, and a second look joins the first', async t => {
  const p = await person(t, Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`Big/${i % 50}/${i}.md`, 'x'])));
  p.core.folders.add([p.at('Big')]);
  const scans: Scans = new Map(), sources = createSources(loadConfig(p.home), p.home, scans);
  const now = await sources.list('private-1', 0);
  assert.equal(now.counting, true); assert.ok(now.files.length < 1500);
  const [a, b] = await Promise.all([sources.list('private-1'), sources.list('private-1')]);
  assert.deepEqual([a.files.length, b.files.length, a.counting, scans.size], [1500, 1500, false, 1]);
});

test('on the page: adding, picking and words, each asking before it shows or gives more', async t => {
  const p = await person(t, HOME_FILES), urls: string[] = [], { core } = p;
  const page = await startPage({
    home: p.home, desk: core.desk, levels: core.levels, copies: core.copies, preview: core.preview, records: core.records, asks: core.asks, folders: core.folders, about: core.about, settings: core.settings,
    stop: core.stopEverything, resume: core.resume, routes: () => [], openBrowser: u => { urls.push(u) },
  });
  t.after(() => page.close());
  assert.equal((await call(page.port, 'GET', '/api/places')).status, 401);
  assert.equal((await call(page.port, 'POST', '/api/folder-add', { paths: [p.user], confirm: true })).status, 401);
  page.open();
  const h = { 'x-lw-token': (await call(page.port, 'POST', '/api/session', { code: urls[0]!.split(/[#&]/)[1] })).json.token };
  const get = async (x: string) => (await call(page.port, 'GET', x, undefined, h)).json, post = (x: string, b: object) => call(page.port, 'POST', x, b, h);

  const places = (await get('/api/places')).places as { label: string; broad: boolean }[];
  assert.deepEqual(places.slice(0, 3).map(x => [x.label, x.broad]), [['Documents', false], ['Desktop', false], ['Everything in your home folder', true]]);
  assert.ok(places.at(-1)!.label === 'This whole computer' && places.at(-1)!.broad);
  const seen = (await get('/api/browse')) as { path: string; folders: { name: string }[] };
  assert.equal(seen.path, p.user); assert.ok(seen.folders.some(f => f.name === 'Documents') && !seen.folders.some(f => f.name.startsWith('.')));
  assert.equal((await post('/api/folder-add', { paths: [p.user] })).json.error.code, 'needs_confirmation');
  assert.equal((await post('/api/folder-add', { paths: [p.user], confirm: true })).json.added, 1);

  const started = p.core.startJob(me, { ...job, source: 'private-1', find: names(['lease']) });
  await p.asked();
  const state = await get('/api/state');
  assert.deepEqual([state.asks.length, state.asks[0].find.words, state.folders[0].broad], [1, ['lease'], true]);
  assert.ok((await get(`/api/pick?id=${state.asks[0].id}&at=Documents`)).files.length);
  assert.equal((await post('/api/pick', { id: state.asks[0].id, paths: ['Documents/Recipe.md'] })).json.files, 1);
  assert.equal((await started).units, 1);

  assert.equal((await post('/api/everywhere', { words: ['Falcon'] })).status, 200);
  assert.equal((await post('/api/everywhere', { words: [] })).json.error.code, 'needs_confirmation');
  assert.equal((await post('/api/folder-remove', { source: 'private-1' })).json.error.code, 'needs_confirmation');
  assert.equal((await post('/api/folder-remove', { source: 'private-1', confirm: true })).status, 200);
  assert.deepEqual((await get('/api/state')).folders, []);
});
