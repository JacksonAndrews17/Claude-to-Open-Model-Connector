import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onlyLength } from '../src/core/dates.ts';
import { listShape } from '../src/core/schema.ts';
import { TASKS } from '../src/tasks/tasks.ts';
import { finish, job, me, setup } from './helpers.ts';

// The first three came back from a real job that asked for dates and not periods.
const LENGTHS = ['29 days', 'twelve months', 'ten (10) calendar days', 'twenty-one days\' notice', 'within 30 days of receipt', 'ninety days', 'thirty (30) days', 'a year', '48 hours', '2-week period', 'the preceding twelve months', 'sixty business days'];
const DATES = ['14 March 2026', '2026-03-14', '14/03/2026', '1st of May', 'March 2026', '2026', 'Friday 12 March', 'within 28 days of 3 April 2026', '1st day of each month', '12 months from 1 June', '3 de mayo', 'on signature', 'not stated', 'Michaelmas'];

test('a length of time is told from a date, and anything that could be a date is kept', () => {
  for (const s of LENGTHS) assert.ok(onlyLength(s), s);
  for (const s of DATES) assert.ok(!onlyLength(s), s);
});

const answer = (...dates: string[]) => JSON.stringify({ items: dates.map(date => ({ date })) });
const plain = { type: 'object', properties: { date: { type: 'string' } }, required: ['date'] };
const marked = { ...plain, properties: { date: { type: 'string', format: 'date' } } };

test('durations are left out when the field is marked as a date or the instruction rules them out, and otherwise kept', () => {
  const mixed = answer('29 days', '14 March 2026'), kept = (s: object, i?: string) => listShape(s as never, i).parse(mixed)!.length;
  assert.equal(kept(marked), 1);
  for (const i of ['List the dates. Do not include periods that are not dates.', 'List every date, excluding durations.', 'Dates only. Don’t list notice periods.']) assert.equal(kept(plain, i), 1, i);
  for (const i of ['List the dates.', 'List every date or notice period. Do not work out dates.']) assert.equal(kept(plain, i), 2, i);
  assert.doesNotMatch(JSON.stringify(listShape(marked).schema), /"format"/, 'the mark is turned into words');
  assert.match(JSON.stringify(listShape(marked).one), /Never a length of time/);
  assert.throws(() => listShape({ type: 'object', properties: { d: { type: 'string', format: 'email' } } }), /format/);
});

test('a job for dates gives dates only, and the key dates task still gives notice periods', async t => {
  const s = await setup({ files: { 'a.md': 'x' }, model: { answer: ({ user }) => JSON.stringify({ items: ['29 days', 'twelve months', 'ten (10) calendar days', '14 March 2026'].map(date => ({ date, what: 'x', ...(user.includes('time limit that') && { kind: 'notice_period' }) })) }) } });
  t.after(() => s.close());
  const run = async (id: string) => (await finish(s.core, (await s.core.startJob(me, { ...job, ...TASKS.find(x => x.id === id)!.job })).job_id)).results.flatMap(r => r.items!.map(i => i.date));
  assert.deepEqual(await run('law-calendar-dates'), ['14 March 2026']);
  assert.equal((await run('law-key-dates')).length, 4);
});
