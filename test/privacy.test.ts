/** What the person chose to show or hide, and every way that choice could be got round. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { LwError, TOOLS } from '../src/contract/index.ts';
import type { Privacy } from '../src/contract/index.ts';
import { confirmSource, readConfirmed } from '../src/core/confirm.ts';
import { looser, safeName, STANDARD, strictest } from '../src/private/rules.ts';
import { job, me, setup } from './helpers.ts';
import { office, redactorModel, signIn, sortPhrases } from './private-helpers.ts';

const code = (c: string) => (e: unknown) => e instanceof LwError && e.code === c;
const yes = { confirm: true };
const make = async (t: TestContext, o?: Parameters<typeof office>[0]) => { const x = await office(o); t.after(() => x.close()); return x };
const items = (o: Awaited<ReturnType<typeof office>>) => o.desk.jobs().flatMap(j => j.items);
const pick = (i: { key: string; hash: string }) => ({ key: i.key, hash: i.hash });
const PERSON = 'Mira Zanzibarova', source_text = `Tenant: ${PERSON}. Rent is £1,250.00 from 12 March 2026. Project Bluefinch.`;
const facts = (more: object = {}) => ({ answer: { items: [{ who: PERSON, rent: 1250, from: '2026-03-12', about: 'Bluefinch' }] }, source_text, model: redactorModel([PERSON]), ...more });
const without = (...g: string[]) => STANDARD.hide.filter(x => !g.includes(x));

test('anything that shows Claude more needs confirming, and anything that hides more does not', async t => {
  const o = await make(t);
  o.levels.changePrivacy('docs', { words: ['Bluefinch'], hide: [...STANDARD.hide, 'dates'] });
  const before = o.levels.privacy('docs');
  const loose: Partial<Privacy>[] = [{ folder_name: 'shown' }, { file_names: 'shown' }, { words: [] }, { words: ['Other'] }, { hide: STANDARD.hide }, { hide: [...without('health'), 'dates', 'amounts'] }, { file_names: 'shown', words: ['Bluefinch', 'More'] }];
  for (const c of loose) assert.throws(() => o.levels.changePrivacy('docs', c), code('needs_confirmation'), JSON.stringify(c));
  assert.deepEqual(o.levels.privacy('docs'), before);
  for (const c of loose) { o.levels.changePrivacy('docs', c, yes); o.levels.changePrivacy('docs', before, yes) }
  assert.throws(() => o.levels.changePrivacy('docs', { words: Array.from({ length: 201 }, (_, i) => `word ${i}`) }), code('bad_input'));
  assert.ok(!JSON.stringify(o.events).includes('Bluefinch'), 'the log never holds the words');
  assert.deepEqual(looser(STANDARD, strictest(STANDARD, before)), false);
});

test('editing the settings file can hide more and never show more', async t => {
  const o = await make(t), open = { folder_name: 'shown', file_names: 'shown', hide: [], words: [] };
  o.writeConfig({ privacy: open });
  assert.deepEqual(o.levels.privacy('docs'), STANDARD);
  assert.equal(o.levels.folders()[0]!.privacy_file_looser, true);

  // Agreeing to something else must not agree to what the file asks for.
  o.levels.change('docs', 'ask_per_job', yes);
  o.levels.changePrivacy('docs', { words: ['Bluefinch'] });
  assert.deepEqual([o.levels.privacy('docs').file_names, readConfirmed(o.home)[0]!.privacy!.file_names], ['hidden', 'hidden']);
  o.writeConfig({ privacy: open });
  assert.deepEqual(o.levels.privacy('docs'), { ...STANDARD, words: ['Bluefinch'] }, 'a word cannot be dropped from the file');
  o.writeConfig();
  assert.deepEqual(o.levels.privacy('docs').words, ['Bluefinch']);

  o.levels.changePrivacy('docs', { file_names: 'shown', hide: without('people') }, yes);
  const file = JSON.parse(readFileSync(join(o.home, 'config.json'), 'utf8')).sources[0].privacy;
  assert.equal(o.levels.privacy('docs').file_names, 'shown');
  o.writeConfig({ privacy: file, path: o.other });
  assert.equal(o.levels.privacy('docs').file_names, 'hidden', 'another folder under the same name');
  o.writeConfig({ privacy: { ...file, file_names: 'hidden' } }); o.levels.privacy('docs');
  o.writeConfig({ privacy: file });
  assert.equal(o.levels.privacy('docs').file_names, 'hidden', 'stricter once means confirming again');
  o.writeConfig({ path: join(o.docs, 'gone') });
  assert.deepEqual(o.levels.privacy('docs').words, ['Bluefinch'], 'a missing folder keeps the words');
  writeFileSync(join(o.home, 'config.json'), 'not json');
  assert.deepEqual(o.levels.privacy('docs'), { ...STANDARD, words: ['Bluefinch'] }, 'broken settings keep the words');
});

test('the person\'s own words survive a new folder id and a confirmation in the terminal, and leave only when removed', async t => {
  const o = await make(t);
  o.levels.changePrivacy('docs', { words: ['Bluefinch', 'Osprey'] });
  o.writeConfig({ id: 'docs2' });
  assert.deepEqual(o.levels.privacy('docs2').words, ['Bluefinch', 'Osprey']);
  o.levels.changePrivacy('docs2', { words: ['Osprey'] }, yes);
  o.levels.change('docs2', 'ask_per_job', yes);
  assert.deepEqual(o.levels.privacy('docs2').words, ['Osprey'], 'a removed word stays removed');

  o.writeConfig({ mode: 'open' });
  confirmSource(o.home, { id: 'docs', path: o.docs, mode: 'open', approval_level: 'ask_every' }, o.docs);
  o.levels.setMode('docs', 'private');
  assert.ok(o.levels.privacy('docs').words.includes('Bluefinch'));
});

test('open and private again goes back to the standard choices and keeps the words', async t => {
  const o = await make(t);
  o.levels.changePrivacy('docs', { file_names: 'shown', folder_name: 'shown', hide: ['dates'], words: ['Bluefinch'] }, yes);
  o.levels.setMode('docs', 'open', yes);
  assert.throws(() => o.levels.changePrivacy('docs', { words: [] }, yes), code('bad_input'));
  o.levels.setMode('docs', 'private');
  assert.deepEqual(o.levels.privacy('docs'), { ...STANDARD, hide: [...STANDARD.hide, 'dates'], words: ['Bluefinch'] });
});

test('a company the model took for a person shows only when both kinds are shown', async t => {
  const o = await make(t, { level: 'ask_if_flagged' }), firm = 'Fox trading ltd';
  const look = async (hide: Privacy['hide']) => {
    o.levels.changePrivacy('docs', { hide }, yes);
    await o.submit({ answer: { items: [{ a: firm, b: 'Trading' , c: PERSON }] }, source_text: `${firm} pays ${PERSON}.`, model: redactorModel([firm, PERSON]) });
    return items(o).at(-1)!;
  };
  let i = await look(without('people'));
  assert.ok(!/fox|trading/i.test(i.text) && i.text.includes(PERSON) && i.flags.includes('left_visible'), i.text);
  i = await look(without('organisations'));
  assert.ok(!/fox|trading|Mira/i.test(i.text), i.text);
  i = await look(without('people', 'organisations'));
  assert.ok(i.text.includes(firm) && i.flags.includes('left_visible'), i.text);
});

test('each kind is hidden or left visible as chosen, and always-hidden kinds stay hidden', async t => {
  const o = await make(t);
  const look = async (hide: Privacy['hide'], words: string[] = []) => { o.levels.changePrivacy('docs', { hide, words }, yes); await o.submit(facts()); return items(o).at(-1)! };
  let i = await look(STANDARD.hide);
  assert.match(i.text, /\[name 1\]/); assert.match(i.text, /1250[\s\S]*2026-03-12[\s\S]*Bluefinch/); assert.deepEqual(i.left_visible, []);
  i = await look([...STANDARD.hide, 'dates', 'amounts'], ['blue finch']);
  assert.doesNotMatch(i.text, /Zanz|1250|2026|Bluefinch/i);
  assert.match(i.text, /\[amount 1\][\s\S]*\[date 1\][\s\S]*\[hidden 1\]/);
  i = await look(without('people'));
  assert.ok(i.text.includes(PERSON) && i.flags.includes('left_visible')); assert.deepEqual(i.left_visible, ['people']);
  i = await look(without('people'), ['zanzibarova']);
  assert.doesNotMatch(i.text, /Zanz/i, 'own words win over a kind that is shown');
  o.levels.changePrivacy('docs', { hide: [], words: [] }, yes);
  await o.submit({ answer: { text: 'Key Ab3dEf6hIj9kLm2nOp5qRs8tUv is live' } });
  assert.doesNotMatch(items(o).at(-1)!.text, /Ab3dEf/);
});

test('a kind left visible still waits at ask_if_flagged, and goes at auto', async t => {
  const o = await make(t, { level: 'ask_if_flagged' });
  o.levels.changePrivacy('docs', { hide: without('people') }, yes);
  await o.submit(facts());
  assert.deepEqual([o.desk.counts('job_1').released, items(o)[0]!.flags], [0, ['left_visible']]);
  o.levels.change('docs', 'auto', yes);
  await o.submit(facts());
  assert.equal(o.desk.counts('job_1').released, 1);
});

test('a change reaches waiting answers, and the old text can no longer be approved', async t => {
  const o = await make(t);
  await o.submit(facts());
  const old = items(o)[0]!;
  o.levels.changePrivacy('docs', { words: ['Bluefinch'] });
  assert.throws(() => o.desk.approve([pick(old)]), code('bad_input'));
  const now = items(o)[0]!;
  assert.ok(!now.text.includes('Bluefinch') && now.expires_at === old.expires_at);
  o.levels.changePrivacy('docs', { file_names: 'shown' }, yes);
  assert.throws(() => o.desk.approve([pick(now)]), code('bad_input'), 'the name on screen counts too');
  assert.equal(items(o)[0]!.alias, 'Client Zanzibarova.md');

  // Changed between the checks and the decision.
  o.levels.change('docs', 'auto', yes);
  const decide = await o.desk.review(o.answer(facts()));
  o.levels.changePrivacy('docs', { words: ['Bluefinch', 'Mira'] });
  decide();
  assert.doesNotMatch(JSON.stringify(o.desk.results('job_1').at(-1)), /Bluefinch|Mira/);
});

test('names show only while chosen, are hidden like text, and stop when hidden again', async t => {
  const o = await make(t, { level: 'auto' }), file = () => o.desk.results('job_1').map(r => r.file);
  await o.submit(facts());
  o.levels.changePrivacy('docs', { file_names: 'shown' }, yes);
  assert.deepEqual(file(), ['file_001'], 'an answer released under the stand-in keeps it');
  await o.submit(facts());
  assert.deepEqual(file(), ['file_001', 'Client Zanzibarova.md']);
  o.levels.changePrivacy('docs', { file_names: 'hidden' });
  assert.deepEqual(file(), ['file_001', 'file_002']);
  assert.ok(!JSON.stringify(o.events).includes('Zanzibarova'));
  const p = { ...STANDARD, words: ['Zanzibarova'] };
  assert.equal(safeName(p, 'a/ZANZIBAROVA for m.z@example.test\u202e.md'), 'a/[hidden] for [email]');
});

test('through the engine: names go only to Claude, are recorded as received, and words go nowhere', async t => {
  const NAME = 'Letter Fennimore.md', files = { [NAME]: 'Fennimore. Bluefinch.', 'Vask.md': 'bad' };
  const s = await setup({ files, mode: 'private', confirm: false, parallel: 1, model: { answer: r => r.system.startsWith('You mark') ? '{"found":[]}' : r.system.startsWith('You sort') ? sortPhrases(r.user) : r.user.includes('bad') ? '' : 'Bluefinch' } });
  t.after(() => s.close());
  const received = () => { try { return readFileSync(join(s.home, 'received.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)) } catch { return [] } };
  const list = async () => { const r = await s.core.listSources(me); TOOLS.list_sources.output.parse(r); return r.sources[0]! };
  const first = await list();
  assert.deepEqual([first.file_names, first.names, first.folder_name, first.hidden_details], ['hidden', undefined, undefined, STANDARD.hide]);
  assert.equal(received().length, 0);
  s.core.levels.changePrivacy('docs', { words: ['Bluefinch', 'Fennimore'] });
  s.core.levels.changePrivacy('docs', { folder_name: 'shown', file_names: 'shown' }, yes);
  const next = await list(); await list();
  assert.deepEqual([next.folder_name, next.names], ['docs', ['Letter [hidden].md', 'Vask.md']]);
  assert.deepEqual(received().map(r => [r.tool, r.job_id, r.results]), [['list_sources', undefined, [{ source: 'docs', folder_name: 'docs', names: next.names }]]]);

  const { job_id } = await s.core.startJob(me, job);
  for (let i = 0; i < 500 && (s.core.desk.counts(job_id).waiting < 1 || s.core.desk.jobs()[0]!.failures.length < 1); i++) await new Promise(r => setTimeout(r, 10));
  s.core.desk.approve(s.core.desk.jobs().flatMap(j => j.items).map(pick));
  const done = await s.core.checkJob(me, { job_id, after: 0, wait_seconds: 5 });
  TOOLS.check_job.output.parse(done);
  assert.deepEqual([done.results[0]!.file, done.results[0]!.text, done.failed_units[0]!.file], ['Letter [hidden].md', '[hidden 1]', 'Vask.md']);
  const floor = await s.core.floorStatus();
  TOOLS.floor_status.output.parse(floor);
  assert.deepEqual(floor.sources[0]!.privacy, { folder_name: 'shown', file_names: 'shown', hide: STANDARD.hide });
  for (const [what, all] of [['log', await s.events()], ['floor', floor]] as const) assert.doesNotMatch(JSON.stringify(all), /Fennimore|Vask|Bluefinch|Letter/, what);
  assert.doesNotMatch(JSON.stringify([next, done, received()]), /Fennimore|Bluefinch/);
  await s.core.stopEverything();
  assert.doesNotMatch(JSON.stringify(await list()), /Letter|Vask|"folder_name"/, 'nothing leaves after Stop everything');
  await s.core.resume();
  s.core.levels.changePrivacy('docs', { file_names: 'hidden' });
  const again = await s.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 });
  assert.doesNotMatch(JSON.stringify(again), /Letter|Vask/);
});

test('the page changes choices, and a looser one without confirmation is refused', async t => {
  const o = await make(t), p = await signIn(o);
  const send = (change: object, confirm = false) => p.post('/api/privacy', { source: 'docs', change, confirm });
  assert.equal((await send({ words: ['Bluefinch'] })).status, 200);
  const no = await send({ file_names: 'shown' });
  assert.deepEqual([no.status, no.json.error.code], [400, 'needs_confirmation']);
  assert.equal((await send({ file_names: 'shown' }, true)).status, 200);
  for (const bad of [{ words: ['a'] }, { words: ['!!'] }, { hide: ['everything'] }, { mode: 'open' }, { words: ['x'.repeat(101)] }]) assert.equal((await send(bad, true)).status, 400, JSON.stringify(bad));
  const f = (await p.get('/api/state')).json.folders[0];
  assert.deepEqual([f.privacy.words, f.privacy.file_names], [['Bluefinch'], 'shown']);
});

test('making a folder open or private is logged once, with only its id and new mode', async t => {
  const o = await make(t), logged = () => o.events.filter(e => e.type === 'gate.mode_changed');
  assert.throws(() => o.levels.setMode('docs', 'open'), code('needs_confirmation'));
  o.levels.setMode('docs', 'private');
  // The settings file asks for open, nobody agrees, and the person turns it down.
  o.writeConfig({ mode: 'open' }); o.levels.setMode('docs', 'private');
  assert.deepEqual(logged(), [], 'nothing changed yet');

  for (const mode of ['open', 'open', 'private', 'private'] as const) o.levels.setMode('docs', mode, yes);
  o.levels.setMode('docs', 'open', yes);
  o.writeConfig({ mode: 'private' }); o.levels.folders(); o.levels.folders();
  o.writeConfig({ mode: 'open' }); assert.equal(o.levels.folders()[0]!.mode, 'private', 'the file cannot open it again');
  const fields = (kind: string, mode: string) => ({ type: 'gate.mode_changed', actor: { kind }, source_id: 'docs', mode });
  assert.deepEqual(logged().map(({ v, seq, ts, ...e }: any) => e), [fields('person', 'open'), fields('person', 'private'), fields('person', 'open'), fields('server', 'private')]);
});
