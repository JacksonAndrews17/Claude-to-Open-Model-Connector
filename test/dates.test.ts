import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datesInWords, onlyLength } from '../src/core/dates.ts';
import { listShape } from '../src/core/schema.ts';
import { TASKS } from '../src/tasks/tasks.ts';
import { TOOLS } from '../src/contract/index.ts';
import { finish, job, me, setup } from './helpers.ts';
import { sortPhrases } from './private-helpers.ts';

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

const ONLY = 'List only the calendar dates in this agreement. Nothing else.';
test('a plain job for dates gives no lengths of time in words either', () => {
  // What came back from a real small model on agreements without a date in them.
  for (const s of ['21 days\' notice\n5 days after delivery\n90 days applies', '21 days\' notice 5 days after delivery 90 days applies', '10, 25, 60', '10\n25\n60', '29 days\' notice\nthirty days', '3 days\n60 days\n7 days\n12 months', 'Calendar dates:\n- thirty (30) days', '3 days, 60 days, 7 days'])
    for (const i of [ONLY, 'List the dates in this file. Leave out periods of time.', 'Dates only. Notice periods are not dates.', 'Find every date and what it is for. If it is a length of time (e.g. 30 days), do not list it.']) assert.equal(datesInWords(s, i), 'Nothing found.', `${i} / ${s}`);
  for (const [s, left] of [['14 March 2026\n30 days', '14 March 2026'], ['14 March 2026, 30 days, 1 May 2026', '14 March 2026, 1 May 2026'], ['30 days; 14 March 2026', '14 March 2026'], ['Dates:\n- 1st of May\n- 12 months', 'Dates:\n- 1st of May']] as const) assert.equal(datesInWords(s, ONLY), left);
});

test('a real date is never dropped from an answer in words, and a job that wants periods or more than dates is left alone', () => {
  for (const s of [...DATES, '14, 15 and 16 March 2026', '14\n15\n16 March 2026', 'within 28 days of 3 April 2026', '14 March 2026: start of the 12 month term, which can be renewed for a further 12 months', 'Nothing found', '2026-03-14, 2026-04-01', '10.25.60']) assert.equal(datesInWords(s, ONLY), s);
  const s = '30 days\n14 March 2026\n12 months';
  for (const i of ['List every date or notice period. Do not work out dates.', 'List the dates.', 'List the dates and the notice periods.', 'List the calendar dates and deadlines.', 'Summarise this agreement. Do not mention notice periods.', 'List the parties and dates. Leave out periods.', 'List only the calendar dates and the amounts.', 'List how much notice is needed.', ...TASKS.filter(x => x.id !== 'law-calendar-dates').map(x => x.job.instruction)]) assert.equal(datesInWords(s, i), s, i);
});

test('a date field is known in any shape once the job rules lengths of time out, and other fields are not touched', () => {
  const S = { type: 'string' }, obj = (p: object) => ({ type: 'object', properties: p, required: Object.keys(p) }), one = (s: object, row: object, i = ONLY) => listShape(s as never, i).parse(JSON.stringify({ items: [row] }));
  for (const k of ['date', 'endDate', 'end_date', 'date_text', 'when', 'dateAsWritten']) { assert.deepEqual(one(obj({ [k]: S }), { [k]: '30 days' }), [], k); assert.equal(one(obj({ [k]: S }), { [k]: '1 May 2026' })!.length, 1) }
  assert.deepEqual(one(obj({ dates: { type: 'array', items: S } }), { dates: ['30 days', '1 May 2026'] }), [{ dates: ['1 May 2026'] }]);
  assert.deepEqual(one(obj({ dates: { type: 'array', items: obj({ date: S, what: S }) } }), { dates: [{ date: '30 days', what: 'notice' }, { date: '1 May 2026', what: 'start' }] }), [{ dates: [{ date: '1 May 2026', what: 'start' }] }]);
  assert.deepEqual(one(obj({ dates: { type: 'array', items: { ...S, format: 'date' } } }), { dates: ['30 days'] }, 'Copy them.'), [{ dates: [] }]);
  // Another date in the same entry keeps it, without the length of time.
  assert.deepEqual(one(obj({ start_date: S, end_date: S }), { start_date: '1 May 2026', end_date: '12 months' }), [{ start_date: '1 May 2026', end_date: '' }]);
  for (const k of ['what_the_date_is_for', 'update', 'term', 'mandate']) assert.equal(one(obj({ [k]: S }), { [k]: 'end of the 12 month term' })!.length, 1, k);
  for (const x of TASKS) if (x.job.output_schema && !['law-calendar-dates'].includes(x.id)) for (const k of Object.keys((x.job.output_schema as { properties: object }).properties)) assert.ok(!listShape(x.job.output_schema as never, x.job.instruction).dates.includes(k), `${x.id} ${k} gives what it gave before`);
});

test('A job for dates only, in an open and a private folder, and as a step', async t => {
  for (const mode of ['open', 'private'] as const) {
    const s = await setup({ mode, files: { 'a.md': 'x', 'b.md': 'y' }, model: { answer: ({ user, system }) => system.startsWith('You sort') ? sortPhrases(user) : system.startsWith('You check') ? '{"supported":true}' : system.startsWith('You mark') ? '{"found":[]}' : '21 days\' notice\n5 days after delivery\n90 days applies' } });
    t.after(() => s.close());
    if (mode === 'private') s.core.levels.change('docs', 'auto', { confirm: true });
    const plainJob = await finish(s.core, (await s.core.startJob(me, { ...job, label: 'Dates only', instruction: ONLY })).job_id);
    assert.deepEqual(plainJob.results.map(r => r.text), ['Nothing found.', 'Nothing found.'], mode);
    const stepped = await finish(s.core, (await s.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'Dates', steps: [{ id: 'dates', title: 'Dates', kind: 'copy', instruction: ONLY }], ...(mode === 'private' && { trial: 2 }) }) as never)).job_id);
    assert.deepEqual(stepped.results.map(r => r.text), ['Nothing found.', 'Nothing found.'], mode);
  }
});
