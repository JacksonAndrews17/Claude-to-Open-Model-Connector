import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { loadConfig } from '../src/core/config.ts';
import { changeStart, changeUnread, readAgreed, startLevel, unreadChars } from '../src/private/agreed.ts';
import { resetChoices } from '../src/private/choices.ts';
import { createFolders } from '../src/private/folders.ts';
import { createOther, modelPlace, otherInUse, parseCard } from '../src/private/other-computer.ts';
import { chooseModel } from '../src/setup.ts';
import { finish, job, me, setup } from './helpers.ts';
import { jobFor, room } from './fake-mail.ts';
import { call, office, signIn } from './private-helpers.ts';

const yes = { confirm: true }, CARD = 'a4:5e:60:01:02:03', THERE = 'http://192.168.77.20:11434';
const edit = (home: string, f: (c: any) => void) => { const p = join(home, 'config.json'), c = JSON.parse(readFileSync(p, 'utf8')); f(c); writeFileSync(p, JSON.stringify(c)) };

/** Another computer at 192.168.77.20 that is really the stand-in model of this test. Counts what reaches it. */
function atHome(t: TestContext, url: string) {
  const real = globalThis.fetch, to = new URL(url).origin, sent: string[] = [], net = { up: true };
  globalThis.fetch = async (u, init) => {
    const s = String(u instanceof Request ? u.url : u);
    if (!s.startsWith('http://192.168.77.')) return real(u, init);
    if (!net.up || !s.startsWith(THERE)) throw new TypeError('fetch failed');
    if (s.endsWith('/chat/completions')) sent.push(String(init?.body));
    return real(s.replace(THERE, to), init);
  };
  t.after(() => { globalThis.fetch = real });
  return { sent, net };
}

test('a relaxed start needs a yes, counts for folders added later, and leaves the others alone', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o);
  const r = await s.post('/api/start-level', { level: 'ask_if_flagged' });
  assert.deepEqual([r.status, r.json.error.code, startLevel(o.home)], [400, 'needs_confirmation', 'ask_every']);
  assert.equal((await s.post('/api/start-level', { level: 'bypass', ...yes })).status, 400, 'a pause always ends, so it is no start');
  assert.equal((await s.post('/api/start-level', { level: 'ask_if_flagged', ...yes })).status, 200);
  assert.equal(o.levels.folders()[0]!.level, 'ask_every', 'the folders that are there stay as they are');
  const folders = createFolders({ home: o.home, levels: o.levels, emit: () => {}, onChange: () => {} });
  folders.add([o.other]);
  assert.equal(o.levels.folders().find(f => f.path === o.other)!.level, 'ask_if_flagged');
  // Back to the careful one needs no question.
  assert.equal((await s.post('/api/start-level', { level: 'ask_every' })).status, 200);
});

test('a longer limit needs a yes, and the settings file alone can only lower it', async t => {
  const o = await office(); t.after(() => o.close());
  const now = () => unreadChars(o.home, loadConfig(o.home));
  edit(o.home, c => { c.approval = { max_release_chars: 60_000 } });
  assert.equal(now(), 4000);
  const s = await signIn(o);
  assert.equal((await s.post('/api/unread-chars', { chars: 8000 })).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/unread-chars', { chars: 70_000, ...yes })).status, 400);
  assert.equal((await s.post('/api/unread-chars', { chars: 8000, ...yes })).status, 200);
  assert.equal(now(), 8000);
  edit(o.home, c => { c.approval.max_release_chars = 1000 });
  assert.equal(now(), 1000);
  assert.throws(() => changeUnread(o.home, 2000), { code: 'needs_confirmation' });
  changeUnread(o.home, 1000);
  edit(o.home, c => { c.approval.max_release_chars = 60_000 });
  assert.equal(now(), 4000, 'choosing less takes the longer one back');
});

test('the agreed file: damage counts as never agreed, and putting everything back clears it', async t => {
  const o = await office(); t.after(() => o.close());
  writeFileSync(join(o.home, 'agreed.json'), '{"start_level":"bypass","unread_chars":999999,"other":{"origin":"http://192.168.1.2:1"}}');
  assert.deepEqual(readAgreed(o.home), {});
  changeStart(o.home, 'auto', true); changeUnread(o.home, 16_000, true);
  resetChoices(o.home, o.levels);
  assert.deepEqual([startLevel(o.home), unreadChars(o.home, loadConfig(o.home))], ['ask_every', 4000]);
});

test('only the signed-in page can loosen anything', async t => {
  const o = await office(); t.after(() => o.close());
  for (const p of ['start-level', 'unread-chars', 'limits', 'follow', 'other-look', 'other-use', 'other-stop']) assert.equal((await call(o.page.port, 'POST', `/api/${p}`, {})).status, 401, p);
});

test('a network card is read from the lists of all three systems, for exactly that address', () => {
  assert.equal(parseCard('? (192.168.1.20) at a4:5e:60:1:2:3 on en0 ifscope [ethernet]\n', '192.168.1.20'), CARD);
  assert.equal(parseCard('\r\nInterface: 192.168.1.5 --- 0x5\r\n  Internet Address      Physical Address      Type\r\n  192.168.1.20          a4-5e-60-01-02-03     dynamic   \r\n', '192.168.1.20'), CARD);
  const linux = 'IP address       HW type     Flags       HW address            Mask     Device\n192.168.1.20     0x1         0x2         A4:5E:60:01:02:03     *        eth0\n192.168.1.9      0x1         0x0         00:00:00:00:00:00     *        eth0\n';
  assert.deepEqual([parseCard(linux, '192.168.1.20'), parseCard(linux, '192.168.1.2'), parseCard(linux, '192.168.1.9')], [CARD, undefined, undefined]);
  assert.equal(parseCard('? (192.168.1.20) at (incomplete) on en0', '192.168.1.20'), undefined);
});

test('another computer: named, confirmed, and only ever that one', async t => {
  const found: { card?: string } = { card: CARD }, deps = { card: async () => found.card, resolve: async () => '192.168.77.20' }, other1 = { ...deps };
  const x = await setup({ mode: 'private', files: { 'a.md': 'The rent is 900.' }, core: { other: other1 } }); t.after(() => x.close());
  const { sent, net } = atHome(t, x.fake.url), other = createOther(x.home, deps), before = loadConfig(x.home).model;
  const bare = { ...job, label: 'Rent' };

  for (const bad of ['8.8.8.8', 'example.com', 'http://127.0.0.1:11434', '169.254.1.1', 'http://me:pw@192.168.77.20', '']) await assert.rejects(other.look(bad), { code: 'bad_input' }, bad);
  await assert.rejects(createOther(x.home, { ...deps, resolve: async () => '93.184.216.34' }).look('study-pc'), { code: 'bad_input' }, 'a name that leads to the internet');
  const seen = await other.look('study-pc.local');
  assert.deepEqual([seen.origin, seen.address, seen.encrypted], [THERE, '192.168.77.20', false]);
  assert.ok(!('card' in seen));
  const name = seen.models[0]!;
  await assert.rejects(other.use(seen.origin, name), { code: 'needs_confirmation' });
  assert.deepEqual([loadConfig(x.home).model, otherInUse(x.home)], [before, undefined], 'nothing changed without the yes');

  await other.use(seen.origin, name, true);
  assert.deepEqual(otherInUse(x.home), { address: '192.168.77.20', model: name, encrypted: false, agreed: true });
  const first = await x.core.startJob(me, bare);
  for (let i = 0; i < 300 && !x.core.desk.jobs()[0]?.items.length; i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(sent.length > 0, 'it was read there');
  for (const i of x.core.desk.jobs()[0]!.items) x.core.desk.reject(i.key);
  await finish(x.core, first.job_id);

  // Another network, where someone else has that address: the text stays here.
  const n = sent.length, gone = () => assert.rejects(x.core.startJob(me, bare), { code: 'model_offline' });
  for (const card of ['02:00:00:00:00:09', undefined]) { found.card = card; await gone() }
  // The network changes after the job has started: it ends, and no text goes out.
  let asked = 0; other1.card = async () => asked++ ? '02:00:00:00:00:09' : CARD;
  const lost = await finish(x.core, (await x.core.startJob(me, bare)).job_id);
  assert.deepEqual([sent.length, lost.status], [n, 'failed']);
  other1.card = async () => found.card;

  // Switched off: nothing changes to another model by itself.
  found.card = CARD; net.up = false;
  await gone();
  assert.equal(otherInUse(x.home)?.agreed, true);
  net.up = true;

  // The settings file can't point the agreement at a second computer.
  edit(x.home, c => { c.model.base_url = 'http://192.168.77.21:11434/v1' });
  assert.equal(modelPlace(x.home, loadConfig(x.home)), 'elsewhere');
  await assert.rejects(x.core.startJob(me, bare), { code: 'private_mode_unavailable' });
  edit(x.home, c => { c.model.base_url = `${THERE}/v1` });

  other.stop();
  const back = loadConfig(x.home).model;
  assert.deepEqual([back.base_url, back.name, back.allow_local_network, readAgreed(x.home).other], [before.base_url, before.name, false, undefined]);
  assert.throws(() => other.stop(), { code: 'bad_input' });
});

test('choosing a model on this computer, or putting everything back, ends the use of another one', async t => {
  const x = await setup({ mode: 'private' }); t.after(() => x.close());
  const o = await office(); t.after(() => o.close());
  atHome(t, x.fake.url);
  const deps = { card: async () => CARD };
  for (const end of [() => chooseModel(x.home, x.fake.url, 'fake-model'), () => resetChoices(x.home, { ...o.levels, folders: () => [] } as never)]) {
    const other = createOther(x.home, deps), seen = await other.look('192.168.77.20');
    await other.use(seen.origin, seen.models[0]!, true);
    assert.equal(modelPlace(x.home, loadConfig(x.home)), 'agreed');
    end();
    assert.deepEqual([modelPlace(x.home, loadConfig(x.home)), readAgreed(x.home).other, loadConfig(x.home).model.allow_local_network], ['here', undefined, false]);
  }
  });

test('a relaxed start is not for a whole home folder', async t => {
  const o = await office(), old = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(async () => { for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v; await o.close() });
  Object.assign(process.env, { HOME: o.other, USERPROFILE: o.other });
  changeStart(o.home, 'auto', true);
  createFolders({ home: o.home, levels: o.levels, emit: () => {}, onChange: () => {} }).add([o.other], yes);
  assert.equal(o.levels.folders().find(f => f.path === o.other)!.level, 'ask_every');
});

test('mail is never read on another computer', async t => {
  const r = await room(t); await r.connect('microsoft');
  const { sent } = atHome(t, r.model.url);
  const other = createOther(r.home, { card: async () => CARD }), seen = await other.look('192.168.77.20');
  await other.use(seen.origin, seen.models[0]!, true);
  await assert.rejects(r.core.startJob(me, jobFor()), { code: 'private_mode_unavailable' });
  assert.equal(sent.length, 0);
});
