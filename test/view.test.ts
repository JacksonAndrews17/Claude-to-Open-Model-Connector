/** The live view inside Claude. Its buttons may only do what is harmless if Claude pressed them, and it shows only what Claude can get anyway. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as later } from 'node:timers/promises';
import type { ToolInput, ViewPress } from '../src/contract/index.ts';
import { PAUSED_NOTE, TOOLS, ViewState } from '../src/contract/index.ts';
import { changeFollow, changeLimit } from '../src/private/agreed.ts';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { finish, job, me, setup } from './helpers.ts';
import type { SetupOptions } from './helpers.ts';
import { sortPhrases } from './private-helpers.ts';

type M = Awaited<ReturnType<typeof setup>>;
const STEP = { id: 'facts', title: 'Find who', kind: 'copy', instruction: 'Copy the client.', output_schema: { type: 'object', properties: { client: { type: 'string' } }, required: ['client'] } };
const answer = ({ system, user }: AnswerRequest) => system.startsWith('You sort') ? sortPhrases(user) : system.startsWith('You check') ? '{"wrong":[]}' : '{"items":[{"client":"Ada Quill"}]}';
const bills = { 'bill-1.md': 'Client: Ada Quill', 'bill-2.md': 'Client: Ada Quill', 'bill-3.md': 'Client: Ada Quill' };
async function using(o: SetupOptions, f: (m: M) => Promise<void>) { const m = await setup({ parallel: 1, ...o }); try { await f(m) } finally { await m.close() } }
const held = { mode: 'private', files: bills, model: { answer } } as const;
const full = (m: M) => m.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'Bills', steps: [STEP] }) as ToolInput<'start_job'>);
const press = (m: M, p: ViewPress['press'], id?: string) => m.core.view.press({ press: p, ...(id && { id }) });
const state = (m: M, id: string) => m.core.work.jobs().find(j => j.job_id === id)?.state;
async function until(what: () => unknown) { for (let k = 0; k < 500; k++) { if (what()) return; await later(10) } assert.fail('it never happened') }
const types = async (m: M) => (await m.events()).map(e => e.type).filter(t => t.startsWith('floor.'));

test('pause begins nothing new, loses nothing, survives a restart and ends only when the person goes on', () => using({}, async m => {
  await press(m, 'pause');
  const s = await m.core.startJob(me, job);
  assert.equal(s.say, PAUSED_NOTE);
  // Longer than the time the model app may be away.
  await later(600);
  const held = await m.core.checkJob(me, { job_id: s.job_id, after: 0, wait_seconds: 0, view: 'all' });
  assert.deepEqual([held.progress.queued, held.status, held.say], [3, 'queued', PAUSED_NOTE]);
  assert.equal((await m.core.floorStatus()).paused, true);
  // From the view, going on only opens Halfdoor.
  assert.deepEqual(await press(m, 'go_on'), { open: 'tab:home' });
  assert.equal(m.core.paused, true);
  m.core.goOn();
  const done = await finish(m.core, s.job_id);
  assert.deepEqual([done.status, done.progress.done, done.say], ['done', 3, undefined]);
  m.core.pause(); m.core.pause();
  await m.restart();
  assert.equal(m.core.paused, true);
  await m.core.stopEverything();
  assert.deepEqual([m.core.paused, (await m.core.floorStatus()).stopped], [false, true]);
  m.core.pause();
  assert.equal(m.core.paused, false, 'stopped wins');
  assert.deepEqual(await press(m, 'resume'), { open: 'tab:home' });
  assert.equal((await m.core.floorStatus()).stopped, true);
  assert.deepEqual(await types(m), ['floor.paused', 'floor.went_on', 'floor.paused', 'floor.stopped']);
}));

test('a pause while the model app is away does not end the job', () => using({ parallel: 2 }, async m => {
  await m.fake.close();
  const s = await m.core.startJob(me, job).catch(() => undefined);
  m.core.pause();
  await later(700);
  if (s) assert.equal((await m.core.checkJob(me, { job_id: s.job_id, after: 0, wait_seconds: 0, view: 'all' })).status === 'failed', false);
}));

test('the log says that a press came from the view', () => using({}, async m => {
  m.core.pause();
  const { job_id } = await m.core.startJob(me, job);
  await press(m, 'stop_job', job_id); await press(m, 'stop_job', 'job_99');
  await press(m, 'stop_all');
  const from = (await m.events()).filter(e => e.type === 'job.cancelled' || e.type === 'floor.stopped' || e.type === 'floor.paused').map(e => [e.type, e.actor]);
  assert.deepEqual(from, [['floor.paused', { kind: 'person' }], ['job.cancelled', { kind: 'person', from: 'view' }], ['floor.stopped', { kind: 'person', from: 'view' }]]);
}));

test('a private job: nothing starts from the view, and every press gets the same answer whatever became of the job', () => using(held, async m => {
  const a = (await full(m)).job_id, b = (await full(m)).job_id, c = (await full(m)).job_id;
  const look = async () => { const s = ViewState.parse(await m.core.view.state()); return JSON.stringify(s.with_you) };
  const before = await look();
  assert.equal(before, JSON.stringify([c, b, a].map(job_id => ({ job_id, label: 'Bills' }))));
  for (const id of [a, b, 'job_99']) assert.deepEqual(await press(m, 'start_mine', id), { open: `work:${id}` });
  await later(50);
  assert.deepEqual([state(m, a), state(m, b)], ['to_start', 'to_start']);
  // One finished, one gone, one waiting. In the view they look and answer alike.
  await m.core.work.start(a); await until(() => state(m, a) === 'done');
  m.core.work.discard(b);
  assert.equal(await look(), before);
  for (const p of ['start_mine', 'stop_mine', 'open_job'] as const) {
    const got = await Promise.all([a, b, c, 'job_99'].map(async id => JSON.stringify(await press(m, p, id)).replace(id, 'ID')));
    assert.equal(new Set(got).size, 1, p);
  }
  assert.ok(!JSON.stringify(await m.core.view.state()).match(/Ada|Quill|bill-|docs\//));
}));

test('the person can let the view start work, and the answers still tell nothing', () => using(held, async m => {
  assert.throws(() => changeLimit(m.home, 'in_chat', 'start'), { code: 'needs_confirmation' });
  changeLimit(m.home, 'in_chat', 'start', true);
  const a = (await full(m)).job_id, b = (await full(m)).job_id;
  m.core.work.discard(b);
  assert.deepEqual([await press(m, 'start_mine', a), await press(m, 'start_mine', b), await press(m, 'start_mine', a), await press(m, 'stop_mine', b)], [{}, {}, {}, {}]);
  await until(() => state(m, a) === 'done');
  await press(m, 'stop_all'); assert.deepEqual(await press(m, 'resume'), {});
  await press(m, 'pause'); assert.deepEqual(await press(m, 'go_on'), {});
  const s = await m.core.view.state();
  assert.deepEqual([s.floor.stopped, s.floor.paused, s.may_start], [false, false, true]);
}));

test('a pause holds private jobs too and says nothing of them', () => using(held, async m => {
  const { job_id } = await full(m);
  m.core.pause();
  const before = (await m.events()).length;
  await m.core.work.start(job_id);
  await later(600);
  assert.deepEqual([state(m, job_id), m.core.work.jobs()[0]!.done, (await m.events()).length], ['running', 0, before]);
  m.core.goOn();
  await until(() => state(m, job_id) === 'done');
}));

test('progress of a private job shows only where the person lets Claude follow it, and is what check_job says', () => using(held, async m => {
  changeFollow(m.home, 'docs', m.docs, 'progress', true);
  const { job_id } = await full(m);
  await until(() => state(m, job_id) === 'done');
  const [mine] = (await m.core.view.state()).with_you;
  assert.deepEqual(mine!.progress, (await m.core.checkJob(me, { job_id, after: 0, wait_seconds: 0, view: 'all' })).progress);
  assert.equal(mine!.progress!.done, 3);
  changeFollow(m.home, 'docs', m.docs, 'nothing');
  assert.equal((await m.core.view.state()).with_you[0]!.progress, undefined);
}));

test('a job the person began has no name in the view', () => using(held, async m => {
  await m.core.startJob({ ...me, person: true }, TOOLS.start_job.input.parse({ source: 'docs', label: 'My divorce', steps: [STEP] }) as ToolInput<'start_job'>);
  assert.equal((await m.core.view.state()).with_you[0]!.label, 'A private job');
  await m.restart();
  assert.equal((await m.core.view.state()).with_you[0]!.label, 'A private job');
}));
