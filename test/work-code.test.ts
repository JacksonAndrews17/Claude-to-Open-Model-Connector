import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CodeStep } from '../src/contract/index.ts';
import type { ModelClient } from '../src/core/api.ts';
import { listShape } from '../src/core/schema.ts';
import { askCheck, askStep, notCopied } from '../src/work/ask.ts';
import type { ReadyStep } from '../src/work/ask.ts';
import { gapsIn, runCode } from '../src/work/code.ts';
import type { Out } from '../src/work/code.ts';
import { between, standsIn, toDay, toNumber } from '../src/work/values.ts';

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

test('copied words that are not in the file are noticed', () => {
  const copy = listShape({ type: 'object', properties: { who: { type: 'string' }, kind: { type: 'string', enum: ['bill'] }, sum: { type: 'number' } } });
  assert.deepEqual(notCopied(step({ shape: copy }), { rows: [{ who: 'Ada', kind: 'bill', sum: 5 }, { who: 'Bob', kind: 'bill', sum: 6 }, { who: 'not stated' }] }, 'Ada pays £5.00').map(f => f.row), [1, 1]);
});
