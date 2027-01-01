/** The preview shows what a real answer would, and Claude can never learn of it. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { LwError } from '../src/contract/index.ts';
import type { LocalCore } from '../src/core/api.ts';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { startPage } from '../src/private/page.ts';
import { job, me, setup } from './helpers.ts';
import type { SetupOptions } from './helpers.ts';
import { call, onDisk, sortPhrases } from './private-helpers.ts';

const PERSON = 'Mira Zanzibarova', FILE = 'Zanzibarova lease.md';
const TEXT = `Tenant: ${PERSON}, mira@zanz.example. Rent is £1,250 from 12 March 2026. Project Bluefinch.`;
const ANSWER = `${PERSON} rents for £1,250 under Project Bluefinch.`;
const code = (c: string) => (e: unknown) => e instanceof LwError && e.code === c;
const on = () => new AbortController().signal;
/** Finds the one name, and answers any task with the same sentence. */
const answer = ({ system, user }: AnswerRequest) => system.startsWith('You mark') ? JSON.stringify({ found: user.includes(PERSON) ? [{ kind: 'name', text: PERSON }] : [] }) : system.startsWith('You sort') ? sortPhrases(user) : ANSWER;

async function make(t: TestContext, o: SetupOptions = {}) {
  const s = await setup({ mode: 'private', files: { 'a.md': 'Nothing here.', [FILE]: TEXT }, model: { answer }, ...o });
  t.after(() => s.close());
  const core = () => s.core as LocalCore;
  const run = (more: object = {}, signal = on()) => core().preview.run({ source: 'docs', file: FILE, ...more }, signal);
  return { ...s, get core() { return core() }, run, asked: () => s.fake.requests.length };
}
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()) };

test('a preview of an answer is word for word what the approval page then offers', async t => {
  const s = await make(t);
  for (const change of [{}, { words: ['blue finch'] }, { file_names: 'shown' as const, hide: ['contact' as const, 'amounts' as const] }]) {
    s.core.levels.changePrivacy('docs', change, { confirm: true });
    const p = await s.run({ instruction: job.instruction });
    const { job_id } = await s.core.startJob(me, job);
    await until(() => s.core.desk.counts(job_id).waiting === 2);
    const real = s.core.desk.jobs().find(j => j.job_id === job_id)!.items.find(i => i.file === FILE)!;
    // A job's numbers carry on from earlier ones. A preview's always start at 1.
    const same = (x: unknown) => JSON.parse(JSON.stringify(x).replace(/\[(\w+) \d+\]/g, '[$1]'));
    assert.equal(p.alias, real.alias === FILE || real.alias.includes('lease') ? real.alias : undefined);
    assert.deepEqual(same([p.text, p.hidden, p.left_visible, p.flags]), same([real.text, real.hidden, real.left_visible, real.flags]));
    assert.ok(p.asked && p.waits && p.complete);
    await s.core.cancelJob(me, { job_id });
  }
});

test('with no question the file itself is shown, with its details hidden', async t => {
  const s = await make(t), p = await s.run();
  assert.doesNotMatch(p.text, /Mira|Zanz/i);
  assert.match(p.text, /^Tenant: \[name 1\], \[email 1\]\. Rent is £1,250 .* Project Bluefinch\.$/);
  assert.equal(p.source.text, TEXT);
  assert.ok(p.source.marks.some(m => TEXT.slice(m.start, m.end) === PERSON));
  assert.deepEqual([p.asked, p.alias, p.file], [false, undefined, FILE]);
});

test('trial words hide more, are counted, are not saved, and need no second look by the model', async t => {
  const s = await make(t);
  s.core.levels.changePrivacy('docs', { words: ['Rent'] });
  await s.run();
  const before = s.asked(), p = await s.run({ words: ['bluefinch', 'Osprey'] });
  assert.doesNotMatch(p.text, /Bluefinch|\bRent\b/);
  assert.deepEqual(p.words, [{ word: 'bluefinch', found: 1 }, { word: 'Osprey', found: 0 }]);
  assert.equal(s.fake.requests.slice(before).filter(r => r.messages).length, 0);
  assert.deepEqual(s.core.levels.privacy('docs').words, ['Rent']);
  assert.match((await s.run()).text, /Bluefinch/, 'the next preview starts from the saved list again');
  assert.ok(!onDisk(s.home, 'bluefinch'));
});

test('nothing about a preview is logged, stored, counted or open to Claude', async t => {
  const s = await make(t);
  const look = async () => { const { server_time: _, ...status } = await s.core.floorStatus(); return JSON.stringify([status, await s.events(), await s.core.listSources(me)]) };
  await look();
  const count = (await s.events()).length;
  await s.run({ instruction: 'Who is the tenant?', words: ['Bluefinch'] });
  assert.equal((await s.events()).length, count);
  for (const word of ['Zanz', 'Who is the tenant', 'Bluefinch']) { assert.ok(!onDisk(s.home, word), word); assert.ok(!(await look()).includes(word), word) }
  assert.deepEqual(s.core.desk.jobs(), []);
  assert.equal(s.core.holding, false, 'its labels are not ones Claude could use');
  const { job_id } = await s.core.startJob(me, job);
  await until(() => s.core.desk.counts(job_id).waiting === 2);
  assert.match(JSON.stringify(s.core.desk.jobs()[0]!.items), /\[name 1\]/, 'and it used up no number');
});

test('the preview follows the review level', async t => {
  const s = await make(t), yes = { confirm: true }, q = { instruction: 'Who?' };
  s.core.levels.change('docs', 'ask_if_flagged', yes);
  assert.equal((await s.run(q)).waits, true);
  s.core.levels.change('docs', 'auto', yes);
  const auto = await s.run(q);
  assert.equal(auto.waits, false); assert.doesNotMatch(auto.text, /Zanz/);
  s.core.levels.change('docs', 'bypass', yes);
  const p = await s.run({ ...q, words: ['Bluefinch'] });
  assert.deepEqual([p.text, p.hidden, p.waits, p.level], [ANSWER, [], false, 'bypass']);
});

test('a check that did not finish is said out loud and tried again', async t => {
  let broken = true;
  const s = await make(t, { model: { answer: r => broken ? 'not json' : answer(r) } });
  assert.equal((await s.run()).complete, false);
  broken = false;
  const p = await s.run();
  assert.equal(p.complete, true); assert.doesNotMatch(p.text, /Mira/);
});

test('a long file is shown in parts', async t => {
  const long = 'The garden wall is made of brick. '.repeat(900) + TEXT;
  const s = await make(t, { files: { [FILE]: long } }), p = await s.run(), n = p.part!.of;
  assert.ok(n > 1); assert.equal(p.part!.n, 1);
  const end = await s.run({ part: n });
  assert.match(end.text, /\[name 1\]/); assert.ok(long.endsWith(end.source.text));
  await assert.rejects(s.run({ part: n + 1 }), code('bad_input'));
});

test('it refuses open folders, files outside the folder, and everything after Stop', async t => {
  const s = await make(t);
  for (const file of ['../home/config.json', '/etc/hosts', 'gone.md']) await assert.rejects(s.run({ file }), code('unreadable_file'));
  await assert.rejects(s.core.preview.files('nope', ''), code('unknown_source'));
  await s.core.stopEverything();
  await assert.rejects(s.run(), code('floor_stopped'));
  await s.core.resume();
  s.core.levels.setMode('docs', 'open', { confirm: true });
  await assert.rejects(s.run(), code('bad_input'));
  await assert.rejects(s.core.preview.files('docs', ''), code('bad_input'));
});

test('stopping, closing the request and a newer preview each end a running one', async t => {
  const s = await make(t, { model: { answer, delayMs: 300 } });
  for (const end of [() => s.core.stopEverything(), (a: AbortController) => a.abort(), () => { s.run({ file: 'a.md' }).catch(() => {}) }, () => s.core.preview.forget()]) {
    const a = new AbortController(), r = assert.rejects(s.run({}, a.signal), code('cancelled'));
    await new Promise(done => setTimeout(done, 60));
    assert.equal(s.core.busy(), true);
    await end(a); await r;
    await s.core.resume();
  }
  s.core.preview.forget();
  await until(() => !s.core.busy());
});

test('the page serves previews only to a signed-in tab, and carries the script', async t => {
  const s = await make(t), urls: string[] = [], c = s.core;
  const page = await startPage({ home: s.home, desk: c.desk, levels: c.levels, preview: c.preview, settings: c.settings, stop: c.stopEverything, resume: c.resume, routes: () => [], openBrowser: u => { urls.push(u) } });
  t.after(() => page.close());
  const ask = { source: 'docs', file: FILE, words: ['Bluefinch'] };
  assert.equal((await call(page.port, 'POST', '/api/preview', ask)).status, 401);
  assert.equal((await call(page.port, 'GET', '/api/files?source=docs')).status, 401);
  page.open();
  const { token } = (await call(page.port, 'POST', '/api/session', { code: urls[0]!.split(/[#&]/)[1] })).json, h = { 'x-lw-token': token as string };
  assert.deepEqual((await call(page.port, 'GET', '/api/files?source=docs&find=LEASE', undefined, h)).json, { files: [FILE], total: 1 });
  const r = await call(page.port, 'POST', '/api/preview', ask, h);
  assert.equal(r.status, 200); assert.doesNotMatch(r.json.text, /Zanz|Bluefinch/);
  assert.equal((await call(page.port, 'POST', '/api/preview', { ...ask, level: 'auto' }, h)).status, 400);
  const html = (await call(page.port, 'GET', '/')).body;
  assert.ok(html.includes(readFileSync(join(import.meta.dirname, '../pages/approval/57-preview.js'), 'utf8')));
});
