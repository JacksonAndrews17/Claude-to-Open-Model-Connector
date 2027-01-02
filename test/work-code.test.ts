import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CodeStep } from '../src/contract/index.ts';
import type { ModelClient } from '../src/core/api.ts';
import { listShape } from '../src/core/schema.ts';
import { askCheck, askStep, forCheck, notCopied } from '../src/work/ask.ts';
import type { ReadyStep } from '../src/work/ask.ts';
import { gapsIn, runCode } from '../src/work/code.ts';
import type { Out } from '../src/work/code.ts';
import { sayCode } from '../src/work/say.ts';
import { asDate, between, keyOf, same, shift, standsIn, toDay, toNumber, toSpan } from '../src/work/values.ts';

test('numbers are read as people write them, and never guessed', () => {
  for (const [v, n] of [['£1,240.50', 1240.5], ['1.240,50 EUR', 1240.5], ['(45)', -45], ['-£3', -3], ['12 %', 12], ["1'000", 1000], ['GBP 12', 12], [7, 7], ['1,5', 1.5], ['0,050', 50]] as const) assert.equal(toNumber(v), n, String(v));
  for (const v of ['', 'none', '12/03', 'A12', '3 to 5', '1,2345', '12b', null, {}]) assert.equal(toNumber(v), undefined, String(v));
});

test('dates are read unless they could mean two days', () => {
  for (const v of ['2026-03-14', '14 March 2026', 'March 14, 2026', '14/03/2026', '03/14/2026', '14th Mar 2026', 'Saturday, 14 March 2026']) assert.equal(toDay(v), Date.UTC(2026, 2, 14) / 864e5, v);
  for (const v of ['03/04/2026', '31 February 2026', 'soon', '14 March', '30 days']) assert.equal(toDay(v), undefined, v);
  const d = (s: string) => toDay(s)!;
  assert.equal(between(d('2026-01-31'), d('2026-02-28'), 'months'), 1);
  assert.equal(between(d('2026-03-14'), d('2027-03-13'), 'years'), 0);
  assert.equal(between(d('2026-03-14'), d('2026-03-01'), 'days'), -13);
});

const run = (c: object, outs: Record<string, Out>, o: { text?: string; check?: boolean } = {}) => runCode(CodeStep.parse(c), new Map(Object.entries(outs)), o.text, o.check ?? false);
const rows = (o: Out) => 'rows' in o ? o.rows : o.texts;

test('sum adds, groups, counts, and says what it left out', () => {
  const a: Out = { rows: [{ flat: 'A', cost: '£10' }, { flat: 'a', cost: '5' }, { flat: 'B', cost: 'free' }] };
  const r = run({ do: 'sum', of: 'a', field: 'cost', by: 'flat' }, { a });
  assert.deepEqual(rows(r.out), [{ flat: 'A', total: 15 }, { flat: 'B', total: 0 }]);
  assert.match(r.found[0]!.why, /Left out of the total/);
  assert.deepEqual(rows(run({ do: 'sum', of: 'a', by: 'flat', into: 'times' }, { a }).out), [{ flat: 'A', times: 2 }, { flat: 'B', times: 1 }]);
});

test('duplicates, comparing, sorting, joining and filling', () => {
  const a: Out = { rows: [{ no: '7', d: '2026-02-01' }, { no: '' }, { no: '' }, { no: '07', d: '1 January 2026' }] };
  assert.deepEqual(rows(run({ do: 'duplicates', of: 'a', fields: ['no'] }, { a }).out).map(r => (r as { duplicate: boolean }).duplicate), [false, false, false, true]);
  assert.deepEqual(rows(run({ do: 'sort_rows', of: 'a', by: 'd' }, { a }).out).map(r => (r as { no: string }).no), ['07', '7', '', '']);
  const c = run({ do: 'compare', left: { step: 'a', field: 'no' }, is: '<=', right: { value: 5 } }, { a }, { check: true });
  assert.deepEqual(c.found.map(f => [f.row, f.code]), [[0, 'check_failed'], [1, 'unreadable_value'], [2, 'unreadable_value'], [3, 'check_failed']]);
  assert.deepEqual(rows(c.out), a.rows);
  const j = run({ do: 'join', left: 'a', right: 'b', on: 'k' }, { a: { rows: [{ k: 'X', v: 1 }, { k: 'Y', v: 2 }] }, b: { rows: [{ k: 'x', v: 3 }, { k: 'z', w: 4 }] } });
  assert.deepEqual(rows(j.out), [{ k: 'X', v: 1, b_v: 3 }, { k: 'Y', v: 2 }, { k: 'z', w: 4 }]);
  assert.equal(j.found.length, 2);
  const t = run({ do: 'fill_template', of: 'a', template: 'Bill {{no}} of {{day}}' }, { a: { rows: [{ no: '{{day}} $&' }] } });
  assert.deepEqual(rows(t.out), ['Bill {{day}} $& of {{day}}']);
  assert.deepEqual(gapsIn('Bill of {{day}} and {{ day }}'), ['day']);
});

test('what stands in a file is found in any way it can be written', () => {
  const has = standsIn('Total: £1,240.50, for Zoë O\u2019Neill of Acme-Works');
  for (const v of [1240.5, 'zoe o neill', 'Acme Works', '£1,240.50']) assert.ok(has(v), String(v));
  for (const v of [124, 'Zoe Neil', 'Acme Ltd']) assert.ok(!has(v), String(v));
});

test('lengths of time are read with their own unit, and never guessed', () => {
  for (const [v, n, unit] of [[30, 30, 'days'], ['30', 30, 'days'], ['three (3) months', 3, 'months'], ['a year', 1, 'years'], ['twenty-eight days', 28, 'days'], ['at least 6 weeks', 6, 'weeks'], ['3-month', 3, 'months']] as const) assert.deepEqual(toSpan(v, 'days'), { n, unit }, String(v));
  for (const v of ['', 'soon', '5 working days', '1-3 months', '1.5 months', 'two (3) months', '1 year and 2 months', 'half a year', '-3 days', '3 sheep', '£90', '5%', '01/02', 2.5, -1, null]) assert.equal(toSpan(v, 'days'), undefined, String(v));
});

test('a date moves by clear rules at the end of a month', () => {
  const at = (d: string, n: number, unit: Parameters<typeof shift>[2], over: 'last_day' | 'next_day' = 'last_day') => asDate(shift(toDay(d)!, n, unit, over)!);
  assert.equal(at('2027-01-31', 1, 'months'), '2027-02-28'); assert.equal(at('2027-01-31', 1, 'months', 'next_day'), '2027-03-01');
  assert.equal(at('2028-02-29', 1, 'years'), '2029-02-28'); assert.equal(at('2028-02-29', 1, 'years', 'next_day'), '2029-03-01');
  assert.equal(at('2027-03-31', -1, 'months'), '2027-02-28'); assert.equal(at('2027-01-15', -3, 'months', 'next_day'), '2026-10-15');
  assert.equal(at('2027-12-30', 2, 'weeks'), '2028-01-13'); assert.equal(at('2027-01-02', -5, 'days'), '2026-12-28');
});

test('shift_date: the last day to give notice, and a doubt where it can\'t be worked out', () => {
  const a: Out = { rows: [{ ends: '31 May 2027', notice: 'three (3) months' }, { ends: '03/04/2027', notice: '30 days' }, { ends: '31 May 2027', notice: '10 working days' }, { ends: '31 May 2027' }] };
  const r = run({ do: 'shift_date', from: { step: 'a', field: 'ends' }, by: { step: 'a', field: 'notice' }, direction: 'earlier', into: 'notice_by' }, { a });
  assert.deepEqual(rows(r.out).map(x => (x as { notice_by: string }).notice_by), ['2027-02-28', null, null, null]);
  assert.deepEqual(r.found.map(f => [f.row, f.code]), [[1, 'unreadable_value'], [2, 'unreadable_value'], [3, 'unreadable_value']]);
});

test('conditions: what settles it counts, and a gap that matters stays open', () => {
  const a: Out = { rows: [{ signed: 'Yes', rent: '£900' }, { signed: 'no' }, { signed: true }, { signed: 'perhaps', rent: 'not stated' }] };
  const of = [{ value: { step: 'a', field: 'signed' }, is: 'yes' }, { value: { step: 'a', field: 'rent' }, is: '<', to: { value: 1000 } }];
  const got = (need: string, check = false) => { const r = run({ do: 'conditions', need, of }, { a }, { check }); return check ? r.found.map(f => [f.row, f.code]) : rows(r.out).map(x => (x as { holds: boolean | null }).holds) };
  assert.deepEqual(got('all'), [true, false, null, null]); assert.deepEqual(got('any'), [true, null, true, null]); assert.deepEqual(got('none'), [false, null, false, null]);
  assert.deepEqual(got('all', true), [[1, 'check_failed'], [2, 'unreadable_value'], [3, 'unreadable_value']]);
  assert.match(run({ do: 'conditions', need: 'all', of }, { a }).found[0]!.why, /rent is not stated/);
  const gone = [{ value: { step: 'a', field: 'rent' }, is: 'not_stated' }];
  assert.deepEqual(rows(run({ do: 'conditions', need: 'all', of: gone }, { a }).out).map(x => (x as { holds: boolean }).holds), [false, true, true, true]);
});

test('changes: with a list, with fixed values and with another step', () => {
  const a: Out = { rows: [{ who: 'Alder Ltd.', iban: '12 34' }, { who: 'Brook', iban: '99' }, { who: 'Cedar', iban: '5' }, { who: '', iban: '5' }, { who: 'Dale' }], from: ['u1', 'u2', 'u3', 'u4', 'u5'] };
  const list = { rows: [{ who: 'alder ltd', iban: '1234' }, { who: 'Brook', iban: '98' }, { who: 'Dale', iban: 7 }, { who: 'Elm', iban: '1' }] };
  const r = run({ do: 'changes', of: 'a', match: ['who'], fields: ['iban'], against: list, all_expected: true }, { a });
  assert.deepEqual(rows(r.out).map(x => (x as { change: string }).change), ['same', 'different', 'new', null, 'missing', 'missing']);
  assert.equal((rows(r.out)[1] as { change_note: string }).change_note, 'iban is "99", and was "98".');
  assert.deepEqual((r.out as { from: string[] }).from.at(-1), ''); assert.equal(r.found.length, 1);
  const c = run({ do: 'changes', of: 'a', match: ['who'], fields: ['iban'], against: list, all_expected: true }, { a }, { check: true });
  assert.deepEqual(c.found.map(f => f.row), [3, 1, 2, 4, undefined]); assert.deepEqual(rows(c.out), a.rows);
  assert.deepEqual(rows(run({ do: 'changes', of: 'b', fields: ['currency'], against: { rows: [{ currency: 'GBP' }] } }, { b: { rows: [{ currency: 'gbp' }, { currency: 'EUR' }, {}] } }).out).map(x => (x as { change: string }).change), ['same', 'different', 'missing']);
  const two = run({ do: 'changes', of: 'b', fields: ['x'], against: { step: 'a' } }, { a, b: { rows: [{ x: 1 }] } });
  assert.match(two.found[0]!.why, /more than one/);
});

test('changes: what is different since the last time', () => {
  const a: Out = { rows: [{ flat: 'Flat 2', day: '1 March 2027', rent: '£950' }, { flat: 'flat 2', day: '1 March 2026', rent: '900' }, { flat: 'House 2', day: '1 May 2027', rent: '950' }, { flat: 'Flat 2', day: '1 March 2028', rent: '950.00' }, { flat: 'Flat 2', day: '01/02/2028', rent: '1' }], from: ['u1', 'u2', 'u3', 'u4', 'u5'] };
  const c = { do: 'changes', of: 'a', match: ['flat'], fields: ['rent'], against: 'earlier', order_by: 'day' };
  const r = run(c, { a });
  assert.deepEqual(rows(r.out).map(x => (x as { change: string }).change), ['different', 'new', 'new', 'same', null]);
  const k = runCode(CodeStep.parse(c), new Map([['a', a]]), undefined, true, id => `${id}.pdf`);
  assert.deepEqual(k.found.map(f => f.row), [4, 0]); assert.match(k.found[1]!.why, /compared with u2\.pdf/);
  assert.ok(!JSON.stringify(runCode(CodeStep.parse(c), new Map([['a', a]]), undefined, false, id => `${id}.pdf`).out).includes('.pdf'), 'Claude may get these rows');
  const tie = run({ ...c, order_by: 'day' }, { a: { rows: [{ flat: 'A', day: '2027-01-01', rent: 1 }, { flat: 'A', day: '2027-01-01', rent: 2 }] } });
  assert.match(tie.found[0]!.why, /which came first/);
});

test('what counts as the same', () => {
  for (const [a, b] of [['£12', '12.00 GBP'], ['12', '12 EUR'], ['1 March 2027', '2027-03-01'], ['Zoë', 'zoe']] as const) assert.ok(same(a, b), `${a} ${b}`);
  for (const [a, b] of [['12 EUR', '12 USD'], ['Flat 12', 'House 12'], ['INV-7', 'PO-7'], ['', '']] as const) assert.ok(!same(a, b), `${a} ${b}`);
  assert.notEqual(keyOf('Flat 12'), keyOf('House 12')); assert.equal(keyOf('£1,200'), keyOf('1200'));
  assert.deepEqual(run({ do: 'compare', left: { step: 'a', field: 'x' }, is: '<', right: { value: '13 USD' } }, { a: { rows: [{ x: '12 EUR' }] } }).found.map(f => f.code), ['unreadable_value']);
});

test('a code step is explained in a sentence', () => {
  const say = (c: object) => sayCode(CodeStep.parse(c));
  assert.equal(say({ do: 'shift_date', from: { step: 'a', field: 'end_date' }, by: { value: 3 }, unit: 'months', direction: 'earlier' }), 'Works out the date 3 months before “end date”. If a month is too short, its last day counts.');
  assert.equal(say({ do: 'conditions', need: 'any', of: [{ value: { step: 'a', field: 'late' }, is: 'yes' }, { value: { step: 'a', field: 'rent' }, is: '>', to: { value: 900 } }] }), 'Looks whether at least one of these holds: “late” is yes and “rent” is more than 900. What is not stated is left open.');
  assert.equal(say({ do: 'changes', of: 'a', match: ['flat'], fields: ['rent', 'term'], against: 'earlier', order_by: 'day' }), 'Compares “rent” and “term”, for the same “flat”, with the one before it, in order of “day”, and says what is the same, different, missing or new.');
});

const step = (s: Partial<ReadyStep>): ReadyStep => ({ id: 's', title: 'S', kind: 'copy', over: 'each_file', uses: ['file'], asked: 'Do it.', ...s });
const model = (answer: (user: string, system: string) => string): ModelClient & { asked: string[] } => {
  const asked: string[] = [];
  return { asked, async chat({ before = [], user: last, system }) { const user = [...before.map(t => t.content), last].join('\n\n'); asked.push(user); return { text: answer(user, system), cut_off: false } }, async probe() { return { context_tokens: 2000 } } };
};
const with_ = (m: ModelClient, context = 2000) => ({ model: m, context, wishes: '', signal: new AbortController().signal });
const shape = listShape({ type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] });

test('a file that is too long is read in parts, and so are many earlier results', async () => {
  const text = Array.from({ length: 400 }, (_, k) => `Line ${k} has some words in it.`).join('\n');
  const m = model(u => JSON.stringify({ items: [...u.matchAll(/Line (\d+) has some words in it\./g)].map(x => ({ n: +x[1]! })) }));
  const r = await askStep(step({ shape }), with_(m), { text, earlier: [] });
  assert.ok(r.cut && m.asked.length > 1);
  assert.deepEqual(rows(r.out).map(x => (x as { n: number }).n), Array.from({ length: 400 }, (_, k) => k));
  const w = model(u => u.includes('<your-answers>') ? 'All of it.' : 'Part.');
  const all = await askStep(step({ kind: 'write', uses: ['a'] }), with_(w), { earlier: text.split('\n') });
  assert.deepEqual(all, { out: { texts: ['All of it.'] }, cut: true, found: [] });
});

test('a check that gives no clear answer is a doubt, never a pass', async () => {
  const s = step({ kind: 'check' }), i = { text: 'x', earlier: ['{"a":1}'] };
  assert.deepEqual(await askCheck(s, with_(model(() => '{"right":true,"why":""}')), i, false), []);
  assert.equal((await askCheck(s, with_(model(() => '{"right":false,"why":"No."}')), i, false))[0]!.why, 'No.');
  for (const say of ['yes', '{"right":"true"}', '{}', '']) assert.equal((await askCheck(s, with_(model(() => say)), i, false))[0]!.code, 'not_checked', say);
  assert.equal((await askCheck(s, with_(model(() => { throw new Error('x') })), i, false))[0]!.code, 'not_checked');
  assert.deepEqual((await askCheck(s, with_(model(() => '{"wrong":[{"row":2,"why":"Bad."},{"row":"x"}]}')), i, true)).map(f => f.row), [1]);
});

test('a check reads an earlier answer as a person would write it', async () => {
  assert.equal(forCheck({ claim: 'The tap "works".' }), 'The tap "works".');
  assert.equal(forCheck({ due_date: '1 May', items: ['a', 'b'], paid: null, note: 'two\nlines', ok: false }), 'Due date: 1 May\nItems: a, b\nPaid: not given\nNote: two lines\nOk: false');
  assert.equal(forCheck({ total: 5 }), 'Total: 5'); assert.equal(forCheck({ name: '' }), 'Name: not given');
  let saw = '';
  await askCheck(step({ kind: 'check' }), with_(model(u => { saw = u; return '{"right":true,"why":""}' })), { text: 'The file.', earlier: ['One.', 'Two.'] }, false);
  assert.ok(saw.startsWith('Task:')); assert.ok(saw.endsWith('<file>\nThe file.\n</file>\n\n<earlier>\nOne.\n\nTwo.\n</earlier>'));
});

test('copied words that are not in the file are noticed', () => {
  const copy = listShape({ type: 'object', properties: { who: { type: 'string' }, kind: { type: 'string', enum: ['bill'] }, sum: { type: 'number' } } });
  assert.deepEqual(notCopied(step({ shape: copy }), { rows: [{ who: 'Ada', kind: 'bill', sum: 5 }, { who: 'Bob', kind: 'bill', sum: 6 }, { who: 'not stated' }] }, 'Ada pays £5.00').map(f => f.row), [1, 1]);
});
