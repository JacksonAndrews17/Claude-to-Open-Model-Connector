import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOLS } from '../src/contract/index.ts';
import type { ToolInput, WorkResult } from '../src/contract/index.ts';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { JOBS } from '../src/tasks/jobs.ts';
import { finish, me, setup } from './helpers.ts';

/** Invented files, and what a model that makes no mistakes would answer at each step. Text means the step writes. */
type Case = { files: Record<string, string>; answers: Record<string, Record<string, object[] | string>>; expect: (r: WorkResult) => void };
const doubtful = (r: WorkResult) => [...r.rows, ...r.documents].filter(x => x.doubts.length).map(x => x.file);

const CASES: Record<string, Case> = {
  'accounting-bills-table': {
    files: { 'a.md': 'ONE\nAlder Supplies\nInvoice A1\nPaper £40.00\nTax £8.00\nTotal £48.00', 'b.md': 'TWO\nBrook Roofing\nInvoice B7\nRepair £900.00\nTotal £940.00', 'c.md': 'THREE\nMinutes of a meeting', 'd.md': 'FOUR\nCedar Cabs\nRide £10.00\nTotal £10.00', 'e.md': 'FIVE\nCedar Cabs\nRide £12.00\nTotal £12.00' },
    answers: {
      bill: { ONE: [{ supplier: 'Alder Supplies', number: 'A1', total: '£48.00' }], TWO: [{ supplier: 'Brook Roofing', number: 'B7', total: '£940.00' }], THREE: [], FOUR: [{ supplier: 'Cedar Cabs', total: '£10.00' }], FIVE: [{ supplier: 'Cedar Cabs', total: '£12.00' }] },
      group: { ONE: [{ category: 'supplies' }], TWO: [{ category: 'repairs' }], THREE: [], FOUR: [{ category: 'travel' }], FIVE: [{ category: 'travel' }] },
      parts: { ONE: [{ what: 'Paper', amount: '£40.00' }, { what: 'Tax', amount: '£8.00' }], TWO: [{ what: 'Repair', amount: '£900.00' }], THREE: [], FOUR: [{ what: 'Ride', amount: '£10.00' }], FIVE: [{ what: 'Ride', amount: '£12.00' }] },
    },
    expect(r) {
      assert.deepEqual(r.rows.map(x => [x.values.supplier, x.values.category]), [['Alder Supplies', 'supplies'], ['Brook Roofing', 'repairs'], ['Cedar Cabs', 'travel'], ['Cedar Cabs', 'travel']]);
      assert.deepEqual(doubtful(r), ['b.md'], 'only the bill that does not add up. Two bills without a number are not the same bill');
    },
  },
  'law-agreements-table': {
    files: { 'a.md': 'ONE\nEither side may end this agreement on 60 days notice.' },
    answers: { terms: { ONE: [{ notice: '60 days', renews: 'not stated', quote: 'Either side may end this agreement on 60 days notice.' }] }, plain: { ONE: [{ in_plain_words: 'Either side can end it with 60 days notice.' }] } },
    expect(r) { assert.equal(r.rows[0]!.values.notice, '60 days'); assert.ok(r.rows[0]!.values.in_plain_words); assert.deepEqual(doubtful(r), []) },
  },
  'teaching-feedback': {
    files: { 'a.md': 'ONE\nRivers flood when it rains a lot.' },
    answers: { points: { ONE: [{ point: 'answers_the_question', shown: 'yes', quote: 'Rivers flood in the spring.' }] }, comment: { ONE: 'You explain the cause clearly. Next, add an example.' } },
    expect(r) { assert.match(r.documents[0]!.text, /clearly/); assert.deepEqual(doubtful(r), ['a.md'], 'the quote is not in the work') },
  },
  'charity-thank-you-letters': {
    files: { 'a.md': 'ONE\nMs Rowan gave £50 on 3 May 2026\nMr Vale gave £20' },
    answers: { gift: { ONE: [{ name: 'Ms Rowan', amount: '£50', date: '3 May 2026' }, { name: 'Mr Vale', amount: '£20' }] } },
    expect(r) { assert.equal(r.documents.length, 2); assert.match(r.documents[0]!.text, /^Dear Ms Rowan,[^]*£50 on 3 May 2026/); assert.deepEqual(r.documents[1]!.gaps, ['date']) },
  },
  'research-interview-themes': {
    files: { 'a.md': 'ONE\nQ: What helps?\nA: The bus stops right outside.' },
    answers: { quotes: { ONE: [{ quote: 'The bus stops right outside.', theme: 'what_helps' }] } },
    expect(r) { assert.equal(r.rows[0]!.values.theme, 'what_helps'); assert.deepEqual(doubtful(r), []) },
  },
  'home-year-of-bills': {
    files: { 'a.md': 'ONE\nWater £30.00', 'b.md': 'TWO\nWater £32.50', 'c.md': 'THREE\nEnergy £80.00' },
    answers: { bill: { ONE: [{ kind: 'water', amount: '£30.00' }], TWO: [{ kind: 'water', amount: '£32.50' }], THREE: [{ kind: 'energy', amount: '£80.00' }] } },
    expect(r) { assert.deepEqual(Object.fromEntries(r.rows.map(x => [x.values.kind, x.values.total])), { water: 62.5, energy: 80 }); assert.deepEqual(doubtful(r), []) },
  },
  'office-draft-replies': {
    files: { 'a.md': 'ONE\nAre you open on Sunday?' },
    answers: { about: { ONE: [{ kind: 'question', answer: 'this_week' }] }, asks: { ONE: [{ ask: 'Are you open on Sunday?' }] }, reply: { ONE: 'Thank you for asking. On Sunday we are [to fill in].' } },
    expect(r) { assert.match(r.documents[0]!.text, /Sunday/) },
  },
  'office-meeting-actions': {
    files: { 'a.md': 'ONE\nPriya will book the hall by Friday.', 'b.md': 'TWO\nNobody took anything on.' },
    answers: { actions: { ONE: [{ what: 'Book the hall', who: 'Priya', by: 'Friday' }], TWO: [] }, page: { '': 'Priya: book the hall by Friday.' } },
    expect(r) { assert.equal(r.documents.length, 1); assert.match(r.documents[0]!.text, /Priya/) },
  },
};

test('there is a run for every ready-made job with steps', () => assert.deepEqual(Object.keys(CASES).sort(), JOBS.map(j => j.id).sort()));

for (const job of JOBS) test(`${job.id} runs from start to end`, async () => {
  const c = CASES[job.id]!;
  const answer = ({ system, user }: AnswerRequest) => {
    if (system.startsWith('You check')) return JSON.stringify(system.includes('"supported"') ? { supported: true } : system.includes('"wrong"') ? { wrong: [] } : { right: true, why: '' });
    const step = job.steps.find(s => s.instruction && user.includes(s.instruction));
    assert.ok(step, `no step for: ${user.slice(0, 80)}`);
    const [, said] = Object.entries(c.answers[step.id]!).find(([mark]) => user.includes(mark))!;
    return typeof said === 'string' ? said : JSON.stringify({ items: said });
  };
  const m = await setup({ files: c.files, model: { answer }, context: 32_768 });
  try {
    const made = await m.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: job.label, steps: job.steps, result: job.result }) as ToolInput<'start_job'>);
    const end = await finish(m.core, made.job_id);
    assert.deepEqual([end.status, end.progress.failed], ['done', 0]);
    c.expect(m.core.work.result(made.job_id));
  } finally { await m.close() }
});
