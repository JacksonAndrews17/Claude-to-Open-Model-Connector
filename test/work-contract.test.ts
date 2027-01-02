import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Event, KeptJob, KindScore, SaveAs, Steps, TOOLS } from '../src/contract/index.ts';
import { SAMPLE_STEPS, standInKeptJobs, standInSaver, standInScores, standInWork } from '../src/fake-model/work.ts';
import { setup, job, me } from './helpers.ts';

const copy = { id: 'a', title: 'Copy', kind: 'copy', instruction: 'Copy the total.' };
const problem = (...steps: object[]) => { const r = Steps.safeParse(steps); return r.success ? undefined : r.error.issues[0]!.message };

test('steps are refused when they could not run, with a reason', () => {
  assert.equal(problem(copy, { id: 'b', title: 'Add up', kind: 'copy', uses: ['a'], code: { do: 'sum', of: 'a', field: 'total' } }), undefined);
  for (const [steps, why] of [
    [[copy, copy], /same id/],
    [[{ ...copy, instruction: undefined }], /needs an instruction/],
    [[{ ...copy, helper: 'code' }], /needs `code`/],
    [[{ ...copy, uses: ['later'] }], /not an earlier step/],
    [[{ ...copy, kind: 'check' }], /only checks/],
    [[copy, { ...copy, id: 'b', kind: 'check', uses: ['a'] }, { ...copy, id: 'c', uses: ['b'] }], /nothing can use a check/],
    [[{ ...copy, helper: 'claude' }, { ...copy, id: 'b', uses: ['a'] }], /not done on this computer/],
    [[copy, { ...copy, id: 'b', uses: ['a'], over: 'all_together' }, { ...copy, id: 'c' }], /come before/],
    [[copy, { ...copy, id: 'b', over: 'all_together' }], /reads earlier steps/],
    [[copy, { id: 'b', title: 'x', kind: 'check', code: { do: 'compare', left: { step: 'a', field: 'total' }, is: '>', right: { value: '[amount 2]' } } }], /labels/],
    [[copy, { id: 'b', title: 'x', kind: 'write', code: { do: 'fill_template', of: 'a', template: 'Dear [Name 1]' } }], /labels/],
    [[copy, { id: 'b', title: 'x', kind: 'copy', code: { do: 'changes', of: 'a', fields: ['total'], against: 'earlier' } }], /all_together/],
    [[copy, { id: 'b', title: 'x', kind: 'copy', code: { do: 'changes', of: 'a', match: ['name'], fields: ['total'], against: { rows: [{ name: 'A' }] } } }], /no "total"/],
    [[copy, { id: 'b', title: 'x', kind: 'copy', code: { do: 'changes', of: 'a', fields: ['total'], against: { rows: [{ total: 1 }, { total: 2 }] } } }], /match/],
    [[copy, { id: 'b', title: 'x', kind: 'check', code: { do: 'changes', of: 'a', match: ['name'], against: { rows: [{ name: '[name 1]' }] } } }], /labels/],
    [[copy, { id: 'b', title: 'x', kind: 'copy', code: { do: 'conditions', need: 'all', of: [{ value: { step: 'a', field: 'total' }, is: '>' }] } }], /needs `to`/],
    [[copy, { id: 'b', title: 'x', kind: 'copy', code: { do: 'shift_date', from: { value: '2027-01-01' }, by: { value: 3 } } }], /two fixed values/],
    [[copy, { id: 'b', title: 'x', kind: 'copy', code: { do: 'changes', of: 'a', match: ['name'], against: { step: 'later' } } }], /not an earlier step/],
  ] as const) assert.match(problem(...steps) ?? 'accepted', why);
  assert.equal(Steps.safeParse([{ ...copy, id: 'file' }]).success, false);
  assert.equal(Steps.safeParse([{ ...copy, code: { do: 'run', script: 'x' } }]).success, false, 'the list of code is closed');
});

test('a kept job holds no labels, and names a step that makes something', () => {
  const kept = { id: 'kept_1', title: 'Bills', for_what: 'Sorting bills', steps: SAMPLE_STEPS, output: { step: 'table' } };
  assert.ok(KeptJob.safeParse(kept).success);
  assert.equal(KeptJob.safeParse({ ...kept, for_what: 'Bills of [name 3]' }).success, false);
  assert.equal(KeptJob.safeParse({ ...kept, output: { step: 'adds_up' } }).success, false);
  assert.equal(KeptJob.safeParse({ ...kept, source: 'docs' }).success, false);
});

test('a job that stays with the person is logged without a size', () => {
  const e = { v: 1, seq: 1, ts: '2027-01-01T00:00:00.000Z', type: 'job.with_person', job_id: 'job_1', mode: 'private', actor: { kind: 'claude', id: 'x' }, source_id: 'docs', label: 'Bills' };
  Event.parse(e);
  assert.equal(Event.safeParse({ ...e, units: 3 }).success, false);
});

test('the stand-ins keep to the agreed shapes', async () => {
  const scores = standInScores(), saver = standInSaver(), kept = standInKeptJobs(), work = standInWork();
  for (const s of [...scores.forPerson('x'), ...scores.forClaude('x')]) KindScore.parse(s);
  assert.ok(!scores.forClaude('x').some(s => s.basis === 'own_files'));
  assert.equal(kept.keep({ title: 'Bills', for_what: '', steps: SAMPLE_STEPS, output: { step: 'table' } }).id, 'kept_1');
  for (const j of work.jobs()) for (const s of j.steps) assert.ok(s.can.includes(s.who), `${j.job_id} ${s.id}`);
  const bills = work.result('job_2');
  for (const c of saver.choices(bills)) SaveAs.parse(c);
  assert.equal((await saver.save(bills, saver.choices(bills)[0]!, 'Bills')).failed, 1);
  await work.start('job_3');
  await assert.rejects(work.start('job_3'));
  await work.redo('job_2', ['u2'], 'Look at the total again.');
  await assert.rejects(work.redo('job_2', ['u2'], 'And again.'));
});

test('start_job needs something to do', async () => {
  const s = await setup();
  try {
    await assert.rejects(s.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'x' })), { code: 'bad_input' });
    assert.equal((await s.core.startJob(me, TOOLS.start_job.input.parse(job))).units, 3);
    TOOLS.list_scores.output.parse(await s.core.listScores());
  } finally { await s.close() }
});
