/** The limits a person can lift: careful until they say so, theirs alone to change, and respected once chosen. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as later } from 'node:timers/promises';
import type { ApprovalLevel, LwError, ToolInput } from '../src/contract/index.ts';
import { TOOLS, WITH_PERSON_NOTE, WITH_PERSON_PROGRESS_NOTE } from '../src/contract/index.ts';
import { storedDir } from '../src/core/home.ts';
import { LIMITS, changeFollow, changeLimit, followOf, readAgreed, readLimits } from '../src/private/agreed.ts';
import type { Follow, LimitName } from '../src/private/agreed.ts';
import { resetChoices } from '../src/private/choices.ts';
import { loadConfig } from '../src/core/config.ts';
import { createSources } from '../src/core/sources.ts';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { finish, job, me, setup } from './helpers.ts';
import type { SetupOptions } from './helpers.ts';
import { office, onDisk, redactorModel, signIn, sortPhrases } from './private-helpers.ts';

type M = Awaited<ReturnType<typeof setup>>;
const yes = { confirm: true }, code = (c: string) => (e: unknown) => (e as LwError).code === c;
const careful = Object.fromEntries(Object.entries(LIMITS).map(([k, v]) => [k, v[0]]));
const COPY = { id: 'facts', title: 'Find who', kind: 'copy', instruction: 'Copy the client.', output_schema: { type: 'object', properties: { client: { type: 'string' } }, required: ['client'] } };
const LOOK = { id: 'look', title: 'Check it', kind: 'check', uses: ['file', 'facts'], instruction: 'Does it fit the file?' };
const ALL_OF_THEM = { id: 'sum_up', title: 'One letter', kind: 'write', over: 'all_together', uses: ['facts'], instruction: 'Write one letter about all.' };
const NAMES = ['Ada Quill', 'Bo Marsh', 'Cy Dole', 'Di Trick', 'Ed Flint', 'Fi Stone', 'Gus Holt'];
const files = (n: number) => Object.fromEntries(NAMES.slice(0, n).map((c, i) => [`bill-${i + 1}.md`, `Invoice\nClient: ${c}`]));
/** Copies the client, names it when asked what is private, and doubts Bo's. */
const worker = ({ system, user }: AnswerRequest) => {
  if (system.startsWith('You check another worker\'s answer against')) return '{"supported": true}';
  if (system.startsWith('You check')) return JSON.stringify(system.includes('"wrong"') ? { wrong: [] } : user.includes('Bo Marsh') ? { right: false, why: 'Bo Marsh is not in it.' } : { right: true, why: '' });
  if (system.startsWith('You sort')) return sortPhrases(user);
  const found = NAMES.filter(n => user.includes(n));
  if (system.startsWith('You find')) return JSON.stringify({ items: found.slice(0, 1).map(client => ({ client })) });
  if (system.startsWith('You write')) return `About ${found.join(' and ')}.`;
  return JSON.stringify({ found: found.map(text => ({ kind: 'name', text })), items: [] });
};
async function using(o: SetupOptions, f: (m: M) => Promise<void>) { const m = await setup({ mode: 'private', files: files(3), model: { answer: worker }, parallel: 1, ...o }); try { await f(m) } finally { await m.close() } }
const ask = (steps: object[] | undefined, more: object = {}) => TOOLS.start_job.input.parse({ source: 'docs', label: 'Bills', ...(steps && { steps }), ...more }) as ToolInput<'start_job'>;
const check = (m: M, job_id: string, more: object = {}) => m.core.checkJob(me, TOOLS.check_job.input.parse({ job_id, wait_seconds: 0, ...more }) as ToolInput<'check_job'>);
const state = (m: M, id: string) => m.core.work.jobs().find(j => j.job_id === id)?.state;
async function until(what: () => unknown) { for (let k = 0; k < 800; k++) { if (what()) return; await later(10) } assert.fail('it never happened') }
const settled = (m: M, id: string) => until(() => !['to_start', 'running'].includes(state(m, id)!));
const follow = (m: M, to: Follow) => changeFollow(m.home, 'docs', m.docs, to, true);
const level = (m: M, l: ApprovalLevel) => m.core.levels.change('docs', l, yes);
const clean = (x: unknown) => { for (const n of NAMES.flatMap(n => n.split(' ')).filter(n => n.length > 2)) assert.ok(!JSON.stringify(x).includes(n), `${n} in ${JSON.stringify(x)}`) };

test('every limit starts careful, needs a yes to loosen and none to go back', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o);
  assert.deepEqual(readLimits(o.home), careful);
  for (const [name, all] of Object.entries(LIMITS)) for (const value of all.slice(1)) {
    const r = await s.post('/api/limits', { name, value });
    assert.deepEqual([r.status, r.json.error.code], [400, 'needs_confirmation'], name);
    assert.deepEqual(readLimits(o.home), careful, name);
    assert.equal((await s.post('/api/limits', { name, value, ...yes })).status, 200, name);
    assert.deepEqual(readLimits(o.home), { ...careful, [name]: value });
    assert.equal((await s.get('/api/state')).json.limits[name], value);
    assert.equal((await s.post('/api/limits', { name, value: all[0] })).status, 200, name);
  }
  for (const bad of [{ name: 'scans', value: 'never' }, { name: 'nothing', value: 'x' }, { name: '__proto__', value: 'wait' }]) assert.equal((await s.post('/api/limits', { ...bad, ...yes })).status, 400);
  for (const [to, was] of [['progress', 'nothing'], ['answers', 'progress'], ['doubts', 'answers']] as const) {
    assert.equal((await s.post('/api/follow', { source: 'docs', to })).json.error.code, 'needs_confirmation');
    assert.equal(followOf(o.home, 'docs', o.docs), was);
    assert.equal((await s.post('/api/follow', { source: 'docs', to, ...yes })).status, 200);
  }
  assert.equal((await s.post('/api/follow', { source: 'docs', to: 'nothing' })).status, 200);
  assert.ok((await s.post('/api/follow', { source: 'gone', to: 'doubts', ...yes })).status >= 400);
});

test('neither the settings file nor a damaged one loosens a limit, and putting everything back does what it says', async t => {
  const o = await office(); t.after(() => o.close());
  const p = join(o.home, 'config.json'), c = JSON.parse(readFileSync(p, 'utf8'));
  writeFileSync(p, JSON.stringify({ ...c, limits: { scans: 'level' }, follow: { docs: { root: o.docs, to: 'doubts' } } }));
  assert.deepEqual([readLimits(o.home), followOf(o.home, 'docs', o.docs)], [careful, 'nothing']);
  o.writeConfig();
  for (const bad of ['{', '{"limits":[1],"follow":{"docs":"doubts"}}', '{"limits":{"scans":"off","files":"toString"},"follow":{"docs":{"root":"/elsewhere","to":"doubts"}}}']) {
    writeFileSync(join(o.home, 'agreed.json'), bad);
    assert.deepEqual([readLimits(o.home), followOf(o.home, 'docs', o.docs)], [careful, 'nothing'], bad);
  }
  for (const [k, v] of Object.entries(LIMITS)) changeLimit(o.home, k as LimitName, v.at(-1)!, true);
  changeFollow(o.home, 'docs', o.docs, 'doubts', true);
  o.levels.changePrivacy('docs', { codes: 'shown' }, yes);
  resetChoices(o.home, o.levels);
  assert.deepEqual([readLimits(o.home), followOf(o.home, 'docs', o.docs), o.levels.privacy('docs').codes], [careful, 'nothing', 'hidden']);
});

test('what Claude gets from a folder\'s jobs ends when the folder opens, moves or is removed', async t => {
  const o = await office(); t.after(() => o.close());
  const agree = () => changeFollow(o.home, 'docs', o.docs, 'doubts', true), now = () => readAgreed(o.home).follow?.docs;
  agree(); o.levels.setMode('docs', 'open', yes); assert.equal(now(), undefined);
  o.levels.setMode('docs', 'private');
  agree(); assert.equal(followOf(o.home, 'docs', o.other), 'nothing', 'another folder under the same id');
  renameSync(o.docs, `${o.docs}-old`); assert.equal(followOf(o.home, 'docs', o.docs), 'nothing'); renameSync(`${o.docs}-old`, o.docs);
  await using({}, async m => { follow(m, 'doubts'); m.core.folders.remove('docs', yes); assert.equal(readAgreed(m.home).follow?.docs, undefined) });
});

test('scans and unfinished checks: each waits at every level until it is chosen, and then only follows the level', async t => {
  for (const [name, more] of [['scans', { scanned: true }], ['unfinished', { model: redactorModel([], { down: () => true }) }]] as const) for (const l of ['ask_every', 'ask_if_flagged', 'auto', 'bypass'] as const) {
    const o = await office({ level: l }); t.after(() => o.close());
    const sent = () => o.desk.results('job_1').length;
    const unhidden = l === 'bypass' && name === 'unfinished';
    await o.submit({ ...more, answer: { items: [{ days: 90 }] } });
    assert.equal(sent(), unhidden ? 1 : 0, `${name} at ${l}`);
    changeLimit(o.home, name === 'scans' ? 'unfinished' : 'scans', 'level', true);
    await o.submit({ ...more, answer: { items: [{ days: 91 }] } });
    assert.equal(sent(), unhidden ? 2 : 0, `the other choice changes nothing for ${name} at ${l}`);
    changeLimit(o.home, name, 'level', true);
    await o.submit({ ...more, answer: { items: [{ days: 92 }] } });
    const goes = l === 'auto' || l === 'bypass';
    assert.ok(goes ? sent() > (unhidden ? 2 : 0) : sent() === 0, `${name} chosen, at ${l}`);
  }
});

test('passwords and codes show only when chosen, and the person\'s own words never do', async t => {
  const o = await office({ level: 'auto' }); t.after(() => o.close());
  const secret = 'sk-live-4f9a8b7c6d5e4f3a2b1c0d9e', say = () => o.submit({ source_text: `The key is ${secret} for Bluebird.`, answer: { text: `The key is ${secret} for Bluebird.` } });
  o.levels.changePrivacy('docs', { words: ['Bluebird'] });
  await say(); assert.ok(!o.claudeSees().includes(secret));
  assert.throws(() => o.levels.changePrivacy('docs', { codes: 'shown' }), code('needs_confirmation'));
  o.levels.changePrivacy('docs', { codes: 'shown' }, yes);
  await say(); assert.ok(o.claudeSees().includes(secret)); assert.ok(!o.claudeSees().includes('Bluebird'));
});

test('letting Claude pick: a search starts at once, and by default the person still picks', () => using({}, async m => {
  const find = ask(undefined, { instruction: 'Say what this is.', find: { words: ['Quill'], look_in: 'text_and_names' } });
  const waits = m.core.startJob(me, find).then(r => r, (e: LwError) => e), first = await Promise.race([waits, later(300)]);
  assert.ok(!first || !('units' in first) || !first.units, 'nothing about what matched');
  clean(first ?? '');
  changeLimit(m.home, 'picking', 'claude', true);
  assert.equal((await m.core.startJob(me, { ...find, label: 'Second' })).units, 1);
}));

test('files left out: each step of the choice adds what it says, and program folders never count', async () => using({}, async m => {
  for (const d of ['Halfdoor finished copies', '.private', '.git', 'node_modules']) { mkdirSync(join(m.docs, d)); writeFileSync(join(m.docs, d, 'x.md'), 'x') }
  writeFileSync(join(m.docs, 'passwords.md'), 'x');
  const all = async () => (await createSources(loadConfig(m.home), m.home).list('docs')).files.map(f => f.rel).filter(f => !f.startsWith('bill')).sort();
  assert.deepEqual(await all(), []);
  changeLimit(m.home, 'files', 'copies', true); assert.deepEqual(await all(), ['Halfdoor finished copies/x.md']);
  changeLimit(m.home, 'files', 'all', true); assert.deepEqual(await all(), ['.private/x.md', 'Halfdoor finished copies/x.md', 'passwords.md']);
  await createSources(loadConfig(m.home), m.home).read('docs', 'passwords.md');
  changeLimit(m.home, 'files', 'usual');
  await assert.rejects(createSources(loadConfig(m.home), m.home).read('docs', 'passwords.md'), code('path_blocked'));
}));

test('saving under the same name keeps both, or replaces once that is chosen', () => using({}, async m => {
  const { job_id } = await m.core.startJob(me, ask([COPY]));
  await m.core.work.start(job_id); await settled(m, job_id);
  const save = async () => (await m.core.saver.save(m.core.work.result(job_id), { as: 'table', format: 'csv' }, 'Bills')).files[0];
  assert.deepEqual([await save(), await save()], ['Bills.csv', 'Bills (2).csv']);
  changeLimit(m.home, 'same_name', 'replace', true);
  const dir = join(m.docs, 'Halfdoor finished copies');
  writeFileSync(join(dir, 'Bills.csv'), 'older');
  assert.equal(await save(), 'Bills.csv');
  assert.match(readFileSync(join(dir, 'Bills.csv'), 'utf8'), /Ada Quill/);
  assert.deepEqual(readdirSync(dir).sort(), ['Bills (2).csv', 'Bills.csv'], 'nothing else is left behind');
}));

test('unsaved results are never on the disk by default, survive a restart when chosen, and go when they should', () => using({}, async m => {
  const run = async () => { const { job_id } = await m.core.startJob(me, ask([COPY])); await m.core.work.start(job_id); await settled(m, job_id); return job_id };
  const gone = await run();
  await m.restart();
  assert.equal(state(m, gone), undefined); assert.ok(!onDisk(m.home, 'Quill'));
  changeLimit(m.home, 'keep_results', 'disk', true);
  const a = await run(), b = await run();
  await m.restart();
  assert.equal(m.core.work.result(a).rows.length, 3); assert.equal(state(m, a), 'done');
  const kept = () => existsSync(storedDir(m.home)) ? readdirSync(storedDir(m.home)) : [];
  assert.equal(kept().length, 2);
  if (process.platform !== 'win32') assert.equal(statSync(join(storedDir(m.home), kept()[0]!)).mode & 0o77, 0);
  clean(await check(m, a).catch((e: LwError) => e.message));
  m.core.work.discard(a); assert.deepEqual(kept(), [`${b}.bin`]);
  changeLimit(m.home, 'keep_results', 'memory');
  await m.core.listSources(me);
  assert.deepEqual(kept(), []); assert.ok(!onDisk(m.home, 'Quill'));
  assert.equal(m.core.work.result(b).rows.length, 3, 'still there until Halfdoor closes');
  changeLimit(m.home, 'keep_results', 'disk', true);
  await m.core.listSources(me); await m.restart();
  assert.equal(m.core.work.result(b).rows.length, 3);
  m.core.folders.remove('docs', yes);
  assert.deepEqual(kept(), []);
}));

test('Claude may have an answer done again a few times, or as often as it likes once chosen', () => using({ mode: 'open' }, async m => {
  const again = async (job_id: string) => (await finish(m.core, (await m.core.startJob(me, ask(undefined, { redo: { job_id, units: ['u1'], note: 'Look again.' } }))).job_id)).job_id;
  let id = (await finish(m.core, (await m.core.startJob(me, ask([COPY]))).job_id)).job_id;
  await assert.rejects(async () => { for (let k = 0; k < 9; k++) id = await again(id) }, code('bad_input'));
  changeLimit(m.home, 'rounds', 'any', true);
  for (let k = 0; k < 4; k++) id = await again(id);
}));

test('progress: Claude can start the job and sees counts, and nothing else', () => using({ model: { answer: worker, delayMs: 20 } }, async m => {
  const before = await m.core.startJob(me, ask([COPY, LOOK]));
  assert.equal(before.say, WITH_PERSON_NOTE);
  follow(m, 'progress');
  assert.equal(state(m, before.job_id), 'to_start');
  await m.core.work.start(before.job_id); await settled(m, before.job_id);
  assert.equal((await check(m, before.job_id)).progress.done, 0, 'a job begun under the stricter choice stays closed');
  const j = await m.core.startJob(me, ask([COPY, LOOK]));
  assert.equal(j.say, WITH_PERSON_PROGRESS_NOTE);
  await settled(m, j.job_id);
  const r = await check(m, j.job_id);
  assert.deepEqual([r.status, r.progress.units, r.progress.done, r.results], ['with_person', 3, 3, []]);
  clean([j, r, await m.events(), await m.core.floorStatus()]);
  await assert.rejects(check(m, j.job_id, { view: 'to_check' }).then(x => { assert.deepEqual(x.results, []); throw Object.assign(new Error(), { code: 'nothing' }) }));
  await assert.rejects(m.core.startJob(me, ask([COPY], { results_to: 'claude' })), code('bad_input'));
  follow(m, 'nothing');
  assert.equal((await check(m, j.job_id)).progress.done, 0, 'stricter counts at once');
}));

test('answers: a full run goes through the folder\'s own level, with names hidden and no word of doubts', () => using({ files: files(7) }, async m => {
  follow(m, 'answers');
  const held = await m.core.startJob(me, ask([COPY, LOOK]));
  await until(() => m.core.desk.jobs().flatMap(j => j.items).length === 7);
  assert.deepEqual((await check(m, held.job_id)).results, [], 'at the careful level every one waits');
  for (const i of m.core.desk.jobs().flatMap(j => j.items)) m.core.desk.reject(i.key);
  level(m, 'auto');
  const r = await finish(m.core, (await m.core.startJob(me, ask([COPY, LOOK]))).job_id);
  assert.equal(r.results.length, 7); assert.ok(r.results.every(x => !x.doubts)); clean(r);
  await assert.rejects(check(m, r.job_id, { view: 'to_check' }), code('private_mode_unavailable'));
  // One answer from all of them is held against every file, not only the last few.
  const one = await finish(m.core, (await m.core.startJob(me, ask([COPY, ALL_OF_THEM]))).job_id);
  assert.equal(one.results.length, 1); clean(one);
  // The person's results stay theirs when Claude asks for that.
  assert.equal((await m.core.startJob(me, ask([COPY], { results_to: 'person' }))).say, WITH_PERSON_PROGRESS_NOTE);
}));

test('doubts: Claude hears that an answer is doubtful, never why, can have it done again, and loses it when tightened', () => using({}, async m => {
  follow(m, 'doubts'); level(m, 'auto');
  const r = await finish(m.core, (await m.core.startJob(me, ask([COPY, LOOK]))).job_id);
  assert.deepEqual(r.results.map(x => x.doubts?.length ?? 0), [0, 1, 0]); clean(r);
  const few = await check(m, r.job_id, { view: 'to_check' });
  assert.ok(few.results.some(x => x.doubts)); clean(few);
  const redo = () => m.core.startJob(me, ask(undefined, { redo: { job_id: r.job_id, units: ['u2'], note: 'Look again.' } }));
  const again = await finish(m.core, (await redo()).job_id);
  assert.deepEqual(again.results.map(x => x.unit_id), ['u2']); clean(again);
  follow(m, 'answers');
  assert.ok((await check(m, r.job_id)).results.every(x => !x.doubts));
  await assert.rejects(redo(), code('private_mode_unavailable'));
  clean(await m.events());
}));

test('a plain job is as it was', () => using({}, async m => {
  const j = await m.core.startJob(me, job);
  await until(() => m.core.desk.jobs().flatMap(x => x.items).length === 3);
  assert.deepEqual((await check(m, j.job_id)).results, []);
}));

test('a label in a search never matches a name Claude can see', () => using({ files: { 'Ada Quill bill.md': 'Client: Ada Quill', 'note.md': 'Ada Quill called.', 'other.md': 'Client: Bo Marsh' } }, async m => {
  level(m, 'auto'); m.core.levels.changePrivacy('docs', { file_names: 'shown' }, yes);
  const first = await finish(m.core, (await m.core.startJob(me, ask([COPY], { trial: 3 }))).job_id);
  const label = /\[name \d+\]/.exec(JSON.stringify(first.results.find(r => r.file.includes('bill'))))![0];
  const by = (look_in: string) => m.core.startJob(me, ask(undefined, { instruction: 'Say what this is.', find: { words: [label], look_in } }));
  await assert.rejects(by('names'), code('nothing_to_do'), 'with the person picking');
  changeLimit(m.home, 'picking', 'claude', true);
  await assert.rejects(by('names'), code('nothing_to_do'), 'and with Claude picking');
  assert.equal((await by('text_and_names')).units, 2, 'the text still counts');
}));

test('what the person does after a job they share stays theirs', () => using({}, async m => {
  const look = async (id: string) => { const { results, progress } = await check(m, id); return { results, progress } };
  follow(m, 'doubts'); level(m, 'auto');
  const r = await finish(m.core, (await m.core.startJob(me, ask([COPY, LOOK]))).job_id), was = await look(r.job_id);
  m.core.work.edit(r.job_id, 'u2', 0, { values: { client: 'Someone Else' } });
  await m.core.work.redo(r.job_id, ['u1', 'u2'], 'Look again.'); await settled(m, r.job_id);
  assert.deepEqual(await look(r.job_id), was);
  m.core.work.discard(r.job_id);
  const asked = m.fake.requests.length;
  assert.deepEqual(await look(r.job_id), was);
  const again = await finish(m.core, (await m.core.startJob(me, ask(undefined, { redo: { job_id: r.job_id, units: ['u2'], note: 'Look again.' } }))).job_id);
  assert.equal(again.results.length, 1, 'its own first round is still there');
  assert.ok(!m.fake.requests.slice(asked).some(q => JSON.stringify(q).includes('Someone Else')), 'and starts from what Claude was told about');
}));

for (const by of ['Claude', 'the person'] as const) test(`a shared job that ${by} stops early stays as it was for Claude too`, () => using({ files: files(7), model: { answer: worker, delayMs: 15 } }, async m => {
  follow(m, 'doubts'); level(m, 'auto');
  const { job_id } = await m.core.startJob(me, ask([COPY, LOOK]));
  await until(() => m.core.desk.results(job_id).length >= 3);
  if (by === 'Claude') await m.core.cancelJob(me, { job_id }); else m.core.work.stop(job_id);
  assert.equal(state(m, job_id), 'stopped');
  const was = (await check(m, job_id)).results;
  assert.ok(was.length < 7); assert.deepEqual(was.filter(x => x.doubts).map(x => x.unit_id), ['u2']);
  m.core.work.edit(job_id, 'u2', 0, { values: { client: 'Someone Else' } });
  await m.core.work.redo(job_id, ['u2'], 'Look again.');
  assert.deepEqual((await check(m, job_id)).results, was, 'while the person\'s round runs');
  await settled(m, job_id);
  assert.deepEqual((await check(m, job_id)).results, was);
  m.core.work.discard(job_id);
  assert.deepEqual((await check(m, job_id)).results, was);
}));

test('progress is fixed when the first run ends, and Claude can\'t stop what the person starts later', () => using({ model: { answer: worker, delayMs: 40 } }, async m => {
  follow(m, 'progress');
  const { job_id } = await m.core.startJob(me, ask([COPY]));
  await settled(m, job_id);
  const was = (await check(m, job_id)).progress;
  await m.core.work.redo(job_id, ['u1', 'u2', 'u3'], 'Look again.');
  assert.deepEqual((await check(m, job_id)).progress, was);
  await m.core.cancelJob(me, { job_id });
  assert.equal(state(m, job_id), 'running');
  await settled(m, job_id); assert.equal(state(m, job_id), 'done');
  m.core.work.discard(job_id);
  assert.deepEqual((await check(m, job_id)).progress, was);
  // Its own first run it may stop.
  const mine = await m.core.startJob(me, ask([COPY]));
  await m.core.cancelJob(me, { job_id: mine.job_id });
  assert.equal(state(m, mine.job_id), 'stopped');
}));

for (const l of ['auto', 'bypass'] as const) test(`tightening in the middle of a shared job holds every answer still to come, at ${l}`, () => using({ files: files(7), model: { answer: worker, delayMs: 15 } }, async m => {
  follow(m, 'answers'); m.core.levels.change('docs', l, { confirm: true, minutes: 5 });
  const { job_id } = await m.core.startJob(me, ask([COPY]));
  await until(() => m.core.desk.results(job_id).length);
  changeFollow(m.home, 'docs', m.docs, 'nothing');
  const sent = m.core.desk.results(job_id).length;
  await until(() => m.core.desk.results(job_id).length + m.core.desk.jobs().flatMap(j => j.items).length === 7);
  assert.equal(m.core.desk.results(job_id).length, sent);
  assert.ok(sent < 7);
}));

test('deleting results the person kept to themselves leaves no trace Claude could read', () => using({}, async m => {
  changeLimit(m.home, 'keep_results', 'disk', true);
  const { job_id } = await m.core.startJob(me, ask([COPY]));
  await m.core.work.start(job_id); await settled(m, job_id);
  await m.restart();
  await later(20);
  const before = new Date().toISOString(), n = (await m.events()).length;
  assert.equal(m.core.records.plan(0, ['results']).counts.results, 1);
  m.core.records.remove(before, ['results'], true);
  assert.equal(readdirSync(storedDir(m.home)).length, 0); assert.equal(state(m, job_id), undefined);
  assert.ok(!(await m.events()).slice(n).some(e => e.type === 'records.deleted'));
}));
