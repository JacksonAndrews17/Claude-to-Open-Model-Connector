import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finder } from '../src/private/extras.ts';
import type { ExtraOptions } from '../src/private/extras.ts';

const off: ExtraOptions = { dates: false, amounts: false, words: [], source: '' };
const make = (o: Partial<ExtraOptions>) => finder({ ...off, ...o });
const found = (f: ReturnType<typeof finder>, text: string) => f(text).map(x => text.slice(x.start, x.end));
/** The first, so longest, span at the earliest start. */
const first = (o: Partial<ExtraOptions>, text: string) => { const x = make(o)(text)[0]; return x && [text.slice(x.start, x.end), x.key] };

test('own words are found however they are written', () => {
  const cases: [string, string, string | null][] = [
    ['Zorblat', 'the ZORBLAT file', 'ZORBLAT'], ['Zorblat', 'z.o-r b\u200bl\u00adat', 'z.o-r b\u200bl\u00adat'],
    ['Zorblat', 'superzorblatted', 'zorblat'], ['Zorblat', 'zor    blat', null],
    ['Ann', 'annual planning', null], ['Ann', 'Ann\'s desk', 'Ann'], ['Ann', 'two Anns here', 'Anns'], ['Ann', 'Joann left', null],
    ['trust', 'The TRUST said', 'TRUST'], ['trust', 'trusted', null], ['will', 'We Will go', 'Will'],
    ['Zoe Vantor', 'ZOË   VÁNTOR', 'ZOË   VÁNTOR'], ['Straße', 'STRASSE 4', 'STRASSE'], ['4417', 'ref 4417.', '4417'], ['4417', 'ref 144170', null],
    ['東京', '私は東京に住む', '東京'], ['สมชาย', 'คุณสมชายครับ', 'สมชาย'], ['Ann', 'Ann様へ', 'Ann'], ['Σοφός', 'ο ΣΟΦΟΣ', 'ΣΟΦΟΣ'],
    ['a+b(c)*', 'see A+B(C) now', 'A+B(C'], ['[.*?', 'anything', null], ['', 'anything', null],
  ];
  for (const [word, text, want] of cases) assert.equal(first({ words: [word] }, text)?.[0] ?? null, want, `${word} in ${text}`);
  assert.equal(first({ words: ['Vantor Quill'] }, 'vantor-quill')![1], 'vantorquill');
});

test('## stands for digits and a last * for the rest of the word', () => {
  const cases: [string, string, string | null][] = [
    ['INV-####', 'see inv 0042 today', 'inv 0042'], ['INV-####', 'INV-00421', null], ['INV-####', 'INV-42', null], ['INV-####', 'KINV-0042', null],
    ['###-####', 'call 123 4567 now', '123 4567'], ['###-####', '12 123-4567', '123-4567'], ['###', '4512', null],
    ['Blue*', 'the Bluefinch plan', 'Bluefinch'], ['Blue*', 'blue', 'blue'], ['Blue*', 'True-blue sky', 'blue'], ['Blue*', 'outblued', null],
    ['Project X#', 'Project X', 'Project X'],
  ];
  for (const [word, text, want] of cases) assert.equal(first({ words: [word] }, text)?.[0] ?? null, want, `${word} in ${text}`);
  // Two matches are two details, not one.
  const x = make({ words: ['INV-####'] })('INV-0001 INV-0002 inv0001').map(e => e.key);
  assert.deepEqual(x, ['inv0001', 'inv0002', 'inv0001']);
});

test('indexes point into the original text', () => {
  const lead = '😀 ﬁne cafe\u0301 ';
  for (const [o, hit] of [[{ words: ['Zoe'] }, 'Zoe\u0308'], [{ dates: true }, '12 Fe\u0301vrier 2026'], [{ amounts: true }, '£5'], [{ words: ['fixtor'] }, 'ﬁxtor']] as const)
    assert.deepEqual(found(make(o as Partial<ExtraOptions>), `${lead}${hit} 😀`).slice(0, 1), [hit]);
});

test('dates', () => {
  const yes: [string, string][] = [
    ['2027-01-10', '2027-01-10'], ['2027-01-10T09:30:00Z', '2027-01-10'], ['13/01/2027', '2027-01-13'], ['10/01/2027', '10/01/2027'],
    ['10.01.27', '10.01.27'], ['10-01-2027', '10-01-2027'], ['12 March 2026', '2026-03-12'], ['12th of March, 2026', '2026-03-12'],
    ['March 12, 2026', '2026-03-12'], ['12 Mar', '--03-12'], ['12-Mar-26', '2026-03-12'], ['March 2026', '2026-03'], ['May 12', '--05-12'],
    ['12 de marzo de 2026', '2026-03-12'], ['1er février 2026', '2026-02-01'], ['3. März 2026', '2026-03-03'], ['12th of march', '--03-12'],
  ];
  for (const [text, key] of yes) assert.deepEqual(first({ dates: true }, `on ${text} then`), [text, key], text);
  assert.deepEqual(found(make({ dates: true }), 'Due 12 Mar.'), ['12 Mar']);
  for (const text of ['may 5 clauses', 'Mar alone', 'in may', 'we march 12 miles', 'version 1.2.3', 'section 10.2.1', '45.13.2027', '3 days ago', 'in 2026', 'Monday', 'a set of 12 set pieces', '10.0.0.1'])
    assert.deepEqual(make({ dates: true })(text), [], text);
});

test('amounts', () => {
  const yes: [string, string][] = [
    ['$ 1,200.00', '1200'], ['£1.2m', '1200000'], ['1.200,50 EUR', '1200.5'], ['EUR 5', '5'], ['1 200 €', '1200'], ['CHF 1\'500', '1500'],
    ['3 million pounds', '3000000'], ['2 millones de euros', '2000000'], ['50 pence', '0.5'], ['US$5k', '5000'], ['₹2 crore', '20000000'], ['5,5 Mrd €', '5500000000'],
  ];
  for (const [text, key] of yes) assert.deepEqual(first({ amounts: true }, `paid ${text} today`), [text, key], text);
  for (const text of ['45%', '1,200 people', 'cad 3 drawings', '5 metres', '£ and $']) assert.deepEqual(make({ amounts: true })(text), [], text);
});

test('bare numbers are matched when the file used them as money', () => {
  const f = make({ amounts: true, source: 'Fee £1,200.00, price £1.2m, tip £5' });
  for (const [text, key] of [['1200', '1200'], ['1200000', '1200000'], ['1.2', '1200000'], [' 5 ', '5']])
    assert.equal(f(text!)[0]?.key, key, text);
  assert.deepEqual(found(f, 'owes 1200 and 1,200,000 but 5 days, 1.2 kg, 1200% and REF1200'), ['1200', '1,200,000']);
  assert.deepEqual(f('7'), []);
});

test('switched off parts find nothing', () => {
  assert.deepEqual(make({})('£5 on 2027-01-10'), []);
  assert.deepEqual(make({ dates: true })('£5'), []);
});

test('a hostile file cannot stall the finder', () => {
  const words = Array.from({ length: 200 }, (_, i) => i % 2 ? `${'a'.repeat(40)}${i}` : `word${i}`);
  const source = '£1,200 '.repeat(5000);
  for (const x of ['a', ' ', '1', '1,', '£', 'a.', '- ', 'March ', '12 ', '1 000', '$1.', '1/']) {
    const text = x.repeat(Math.ceil(60_000 / x.length));
    const t = performance.now();
    make({ dates: true, amounts: true, words, source })(text);
    assert.ok(performance.now() - t < 1_000, `${JSON.stringify(x)} took ${Math.round(performance.now() - t)} ms`);
  }
});
