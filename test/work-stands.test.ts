import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CodeStep } from '../src/contract/index.ts';
import { runCode } from '../src/work/code.ts';
import { orderOf, regionOrder } from '../src/core/region.ts';
import { orderFor, orderIn, standing } from '../src/work/stands.ts';

const is = (text: string, v: unknown) => standing(text)(v).is;
const all = (want: 'yes' | 'unclear' | 'no', list: [string, unknown][]) => { assert.deepEqual(list.filter(([text, v]) => is(text, v) !== want).map(([text, v]) => [text, v, is(text, v)]), []) };

test('a date stands in the file however it is written', () => {
  for (const way of ['17 November 2026', '17th November, 2026', '17th of November 2026', 'Tue 17 Nov 2026', '17-Nov-26', '17 Nov 26', 'November 17, 2026', 'Nov. 17th 2026', '17/11/2026', '17.11.2026', '17-11-26', '11/17/2026', '2026/11/17', '17. November 2026', '17 novembre 2026', '17 de noviembre de 2026', '17\nNovember\n2026', '16-17 November 2026', '17 and 19 November 2026', 'November 16-17, 2026', '2026-11-17T09:30:00Z']) {
    all('yes', [[`Seen on ${way}, at home.`, '2026-11-17'], [`Seen on ${way}, at home.`, '17 November 2026'], [`Seen on ${way}, at home.`, 'Tuesday, 17/11/2026']]);
    all('no', [[`Seen on ${way}, at home.`, '2026-11-18'], [`Seen on ${way}, at home.`, '2026-10-17']]);
    // "17 Nov 26" may also be 26 of something, so another year is a doubt there.
    assert.equal(is(`Seen on ${way}, at home.`, '2025-11-17'), way === '17 Nov 26' ? 'unclear' : 'no', way);
  }
  all('yes', [['3. März 2026', '2026-03-03'], ['Report 2026. Seen 17 November.', '2026-11-17'], ['From November 2026', '2026-11'], ['05/05/2026', '2026-05-05'], ['Born 31/05/85', '1985-05-31'], ['From 17/11/2026 to 20/11/2026', '2026-11-17 to 2026-11-20'], ['Due 17.11.2026', 2026]]);
  all('no', [['17 November 2026', 'Monday, 2026-11-17'], ['17 November 2026', 'paid 2026-11-17'], ['From 17/11/2026', '2026-11-17 to 2026-11-20'], ['From 17/11/2026', '17-19 November 2026'], ['November 2026', '2026-11-01'], ['31/02/2026', '2026-03-03'], ['Flat 17, built 2026', '2026-11-17'], ['', '2026-11-17']]);
});

test('a date the file leaves open is called unclear, not wrong', () => {
  all('unclear', [['Due 03/04/2026', '2026-04-03'], ['Due 03/04/2026', '2026-03-04'], ['Due 3.4.26', '3 April 2026'], ['Due 3 April 2026', '03/04/2026'], ['Seen 17 November.', '2026-11-17'], ['2025 and 2026. Seen 17 November.', '2026-11-17'], ['Seen 17/11', '2026-11-17']]);
  all('yes', [['Due 03/04/2026', '03/04/2026'], ['Due 03/04/2026', '3/4/26'], ['Due 03/04/2026, so 3 April 2026', '2026-04-03']]);
  all('no', [['Due 03/04/2026', '2026-05-03'], ['Due 03/04/2026', '2025-04-03']]);
  const s = standing('Due 03/04/2026')('2026-04-03');
  assert.equal(s.is === 'unclear' && s.why, 'The file says "03/04/2026", which could be two dates.');
});

test('a time stands in the file however it is written', () => {
  all('yes', [['At 2pm', '14:00'], ['At 2 p.m.', '14:00'], ['At 2.30 pm', '14:30'], ['At 14:00', '2pm'], ['At 1400 hrs', '14:00'], ['Um 14 Uhr', '14:00'], ['à 14h30', '14:30'], ['at 14.30', '14:30'], ['9:00', '09:00'], ['12am', '00:00'], ['noon', '12:00'], ['12 pm', '12:00'], ['2-4pm', '14:00-16:00'], ['11-1pm', '11:00 to 13:00'], ['17 November 2026, 2pm', '2026-11-17T14:00:00'], ['17/11/2026 at 14:00', '17 November 2026 at 2 pm']]);
  all('unclear', [['At 2:00', '14:00'], ['At 2:00', '2pm'], ['At 2pm', '2:00'], ['at 2 o\'clock', '14:00'], ['half past two', '14:30'], ['quarter to 3', '14:45']]);
  all('no', [['At 2pm', '02:00'], ['At 2pm', '15:00'], ['17/11/2026 at 15:00', '2026-11-17 14:00'], ['2 dogs', '14:00']]);
});

test('an amount stands in the file however it is written', () => {
  all('yes', [['£1,200.00', '1200'], ['£1,200.00', '£1200'], ['£1,200.00', 'GBP 1,200'], ['£1,200.00', 1200], ['1.200,50 EUR', '€1,200.50'], ['1 200,50 kr', 1200.5], ['£1.2k', 1200], ['$1.5 million', '$1,500,000'], ['Total 1200 (all in EUR)', '€1,200'], ['$1,200, in AUD', 'AUD 1200'], ['1,200 kg of sand', '1200 kg'], ['20%', 0.2], ['three visits', 3], ['twenty-one days', 21], ['two hours', '2 hours'], ['£1,200.50 per month', '£1200.50 per month'], ['(45)', -45]]);
  all('unclear', [['Total 1.200', 1200], ['Total 1.200', '1200']]);
  all('no', [['£1,200.00', '€1200'], ['Total 1200', '€1,200'], ['£1,200.50', 1200], ['£1,200.50', '£1205'], ['£1,200 and 1 dog', '£2,400'], ['1,200 kg', '1200 tons'], ['£1,200', '1200 paid by Ada'], ['none', 0.2]]);
});

test('a currency on its own stands in the file as its sign, and a sign that fits several is taken as meant', () => {
  all('yes', [['Total £90', 'GBP'], ['Total £90', 'pounds sterling'], ['Total GBP 90', '£'], ['90 €', 'EUR'], ['Total $90', 'USD'], ['Total $90', 'CAD'], ['Total $90. All prices in AUD', 'AUD'], ['C$90', 'CAD'], ['90 dollars', 'US dollars'], ['90 kr', 'SEK'], ['¥900', 'CNY'], ['₹900', 'INR'], ['Rs. 900', 'INR'], ['R 900', 'ZAR'], ['900 zł', 'PLN'], ['£90 and EUR 5', 'GBP'], ['$90', 'AUD 90'], ['USD 90 or $50, CAD 7', 'CAD'], ['CA$1,200', '1200 CAD'], ['1,200 pounds sterling', '£1200']]);
  all('no', [['Total £90', 'EUR'], ['Total £90', 'USD'], ['Total 90', 'GBP'], ['$90. All prices in USD', 'CAD'], ['US$90', 'AUD'], ['$90, in USD', 'AUD 90'], ['90 kr', 'EUR'], ['£90', '$'], ['Ada paid', 'GBP']]);
});

test('a code step counts what is unclear as there, and says so', () => {
  const rows = [{ d: '2026-11-17' }, { d: '2026-04-03' }, { d: '2026-01-01' }, { d: '' }], go = (check: boolean) => runCode(CodeStep.parse({ do: 'in_file', of: 'a', fields: ['d'] }), new Map([['a', { rows }]]), '17 Nov 2026, then 03/04/2026', check);
  const r = go(false); assert.deepEqual('rows' in r.out && r.out.rows.map(x => x.in_file), [true, true, false, false]);
  assert.deepEqual(r.found.map(f => [f.row, f.code]), [[1, 'unreadable_value']]);
  assert.deepEqual(go(true).found.map(f => [f.row, f.code]), [[1, 'unreadable_value'], [2, 'not_in_file'], [3, 'not_in_file']]);
});

test('a long text is read in a moment', () => {
  const t = Date.now(), long = 'On 17 November 2026 Ada paid 1,200.00 at 2pm for 3 of 12 things, 1 2 3 4 5-6-7. '.repeat(6000) + ' '.repeat(50_000) + '1 '.repeat(50_000), s = standing(long);
  for (let i = 0; i < 20; i++) s(`2026-01-${10 + i}`);
  assert.equal(s('14:00').is, 'yes'); assert.equal(s('£77').is, 'no');
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test('a date that could be two is settled by the file, or else by what is usual', () => {
  for (const [text, own] of [['17/11/2026 and 03/04/2026', 'day'], ['11/17/2026 and 03/04/2026', 'month'], ['17/11/2026 and 11/17/2026', 'mixed'], ['03/04/2026 and 05/05/2026', undefined], ['Sort code 11-22-33, 03/04/2026', undefined], ['2026-11-17', undefined], ['17/11/26', 'day']] as const) assert.equal(orderIn(text), own, text);
  assert.equal(orderFor('mixed', 'day'), undefined); assert.equal(orderFor('month', 'day'), 'month'); assert.equal(orderFor(undefined, 'day'), 'day');
  const day = standing('Due 03/04/2026. Seen 7/8.', 'day'), month = standing('Due 03/04/2026', 'month');
  assert.equal(day('2026-04-03').is, 'yes'); assert.equal(month('2026-03-04').is, 'yes'); assert.equal(day('3 April').is, 'yes');
  assert.deepEqual(day('2026-03-04'), { is: 'unclear', why: 'The file says "03/04/2026", which is more likely 3 April.' });
  assert.equal(day('2026-05-03').is, 'no'); assert.equal(day('2026-08-07').is, 'yes'); assert.equal(day('03/04/2026').is, 'yes');
  assert.equal(standing('Due 3 April 2026', 'day')('03/04/2026').is, 'yes'); assert.equal(standing('Due 3 April 2026', 'month')('03/04/2026').is, 'unclear');
});

test('code steps read such a date the same way', () => {
  const a = { rows: [{ d: '03/04/2026' }] }, go = (order?: 'day' | 'month') => { const r = runCode(CodeStep.parse({ do: 'shift_date', from: { step: 'a', field: 'd' }, by: { value: 1 }, unit: 'days' }), new Map([['a', a]]), '', false, undefined, order).out; return 'rows' in r ? r.rows[0]!.date : 0 };
  assert.equal(go('day'), '2026-04-04'); assert.equal(go('month'), '2026-03-05'); assert.ok(!go());
});

test('the region of the computer says which comes first, and never guesses', () => {
  for (const [l, order] of [['en_GB.UTF-8', 'day'], ['en_US', 'month'], ['de-DE', 'day'], ['en_US@rg=gbzzzz', 'day'], ['sv_SE', undefined], ['C.UTF-8', undefined], ['POSIX', undefined], ['', undefined], ['en', undefined]] as const) assert.equal(orderOf(l), order, l);
  assert.equal(regionOrder({ platform: 'darwin', env: { LANG: 'en_US' }, mac: () => 'en_GB\n' }), 'day'); assert.equal(regionOrder({ platform: 'darwin', mac: () => { throw new Error('x') } }), undefined);
  assert.equal(regionOrder({ platform: 'linux', env: { LANG: 'en_US.UTF-8', LC_TIME: 'en_GB.UTF-8' } }), 'day');
});
