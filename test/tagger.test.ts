import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bits, loadTagger, marksOf } from '../src/private/tagger-model.ts';
import { fromMarks } from '../src/private/specialist.ts';
import type { Mark } from '../src/private/specialist.ts';
import { calm, gather, pieces, prepare, result } from '../service/src/details.ts';

/** One piece for every three bytes, written as the real tokenizer writes them: one character for each byte. */
const words = { encode: (text: string) => { const b = [...new TextEncoder().encode(text)], tokens: string[] = []; for (let i = 0; i < b.length; i += 3) tokens.push(b.slice(i, i + 3).map(() => 'x').join('')); return { ids: tokens.map((_, i) => i + 5), tokens } } };
const KINDS = 9;
/** Scores that say `value` is a detail of this kind wherever it stands. */
function scores(text: string, all: ReturnType<typeof bits>, said: [value: string, kind: number, score: number][]): Float32Array {
  const out = new Float32Array(all.length * KINDS * 2);
  for (const [value, kind, score] of said) for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + 1)) all.forEach((b, i) => { if (b.start < at + value.length && at < b.end) { out[i * KINDS * 2 + kind] = score; if (b.start <= at) out[i * KINDS * 2 + KINDS + kind] = score } });
  return out;
}
const own = (text: string, value: string, label: string, score: number): Mark => ({ start: text.indexOf(value), end: text.indexOf(value) + value.length, label, score, own: true });

test('every piece knows its place, also behind an emoji and letters of several bytes', () => {
  const text = 'hi 🏡 Zoë\n\n  ok', all = bits(words, text);
  assert.equal(all.at(-1)!.end, text.length);
  assert.ok(all.every((b, i) => b.start <= b.end && (i === 0 || b.start >= all[i - 1]!.start)));
  const at = all.filter(b => b.end > text.indexOf('Zoë') && b.start < text.indexOf('Zoë') + 3);
  assert.ok(text.slice(Math.min(...at.map(b => b.start)), Math.max(...at.map(b => b.end))).includes('Zoë'));
  // Without the pieces' own writing the whole word counts.
  assert.deepEqual(bits({ encode: () => ({ ids: [7, 8] }) }, 'one two').map(b => [b.start, b.end]), [[0, 3], [0, 3], [3, 7], [3, 7]]);
});

test('a mark covers whole words, and two people side by side stay two', () => {
  const text = 'Tell Hana Abara and mum today', all = bits(words, text), marks = marksOf(text, all, scores(text, all, [['Hana Abara', 0, .9], ['mum', 0, .7]]), .08);
  const said = marks.map(m => [text.slice(m.start, m.end), m.label]);
  assert.ok(said.some(([t]) => t!.includes('Hana Abara')) && said.some(([t]) => t!.includes('mum')));
  assert.ok(marks.every(m => m.own && !/\p{L}/u.test(text[m.end] ?? ' ') && !/\p{L}/u.test(text[m.start - 1] ?? ' ')));
});

test('a long text is read in parts that overlap, and nothing is lost between them', async () => {
  let runs = 0;
  const runtime = { InferenceSession: { create: async () => ({ run: async (f: Record<string, BigInt64Array>) => { runs++; const n = f.input_ids!.length, data = new Float32Array(n * 18); for (let i = 1; i < n - 1; i++) data[i * 18] = .9; return { scores: { data } } } }) }, Tensor: function (_: string, d: BigInt64Array) { return d } as unknown as new (t: 'int64', d: BigInt64Array, n: readonly number[]) => BigInt64Array };
  const mark = await loadTagger(runtime, new Uint8Array(), words, { least: .08, sure: .5 }), text = 'word '.repeat(900).trim(), got = await mark(text);
  assert.ok(runs > 1); assert.ok(got.some(m => m.start === 0 && m.end === text.length)); assert.deepEqual(await mark(''), []);
  const wrong = await loadTagger({ ...runtime, InferenceSession: { create: async () => ({ run: async () => ({ scores: { data: new Float32Array(3) } }) }) } }, new Uint8Array(), words, { least: .08, sure: .5 });
  await assert.rejects(wrong('hello'), /wrong size/);
});

test('a sure mark of our own model hides "mum" and a single letter, a doubtful one or the older model does not', () => {
  const text = 'K said that mum is late.', marks = [own(text, 'mum', 'name', .9), own(text, 'K', 'name', .9)];
  assert.deepEqual(fromMarks(text, marks).map(s => s.value), ['mum', 'K']);
  assert.deepEqual(fromMarks(text, marks.map(m => ({ ...m, score: .5 }))), []);
  assert.deepEqual(fromMarks(text, marks.map(({ own: _, ...m }) => m)), []);
  const out = result(pieces(text, { groups: new Set(['names']), words: [], shown: new Set(), found: fromMarks(text, marks) }));
  assert.ok(!/mum|K said/.test(out), out);
});

test('a name found in capitals and in small letters is hidden in both', () => {
  const text = prepare('ask Anand. anand knows.'), found = [{ kind: 'name' as const, value: 'Anand' }, { kind: 'name' as const, value: 'anand' }];
  assert.ok(!/anand/i.test(result(pieces(text, { groups: new Set(['names']), words: [], shown: new Set(), found }))));
});

test('a guessed name stays readable only where our own model read it and gave it nothing', () => {
  const text = prepare('The crew fixed the Bycatch hatch. Later the Bycatch lid broke, and Zlatka left.');
  assert.ok(gather(text).some(s => s.value === 'Bycatch'));
  const quiet = calm(text, [own(text, 'Zlatka', 'name', .9)]);
  assert.ok(quiet.has('Bycatch') && !quiet.has('Zlatka'));
  assert.ok(!gather(text, quiet).some(s => s.value === 'Bycatch'));
  // One doubtful place is enough to keep hiding it.
  assert.ok(!calm(text, [own(text, 'Bycatch', 'name', .3)]).has('Bycatch'));
});

test('the desktop model is treated exactly as before: nothing of ours applies to its marks', () => {
  const text = 'K and mum met Priya Raman at Harbour Line. She takes metformin.', plain = (value: string, label: string, score = .9) => { const { own: _, ...m } = own(text, value, label, score); return m };
  assert.deepEqual(fromMarks(text, [plain('K', 'name', 1), plain('mum', 'name', 1), plain('She', 'name', 1), plain('Priya Raman', 'name'), plain('Harbour Line', 'location address'), plain('metformin', 'drug', .7), plain('met', 'name', .6)]), [
    { kind: 'name', value: 'Priya Raman', parts: ['priya', 'raman'] }, { kind: 'address', value: 'Harbour Line' }, { kind: 'health', value: 'metformin' },
  ]);
});

test('an answer that is not a number is an error, never a page with nothing private in it', async () => {
  for (const bad of [NaN, Infinity]) {
    const runtime = { InferenceSession: { create: async () => ({ run: async (f: Record<string, BigInt64Array>) => { const data = new Float32Array(f.input_ids!.length * 18); data[20] = bad; return { scores: { data } } } }) }, Tensor: function (_: string, d: BigInt64Array) { return d } as unknown as new (t: 'int64', d: BigInt64Array, n: readonly number[]) => BigInt64Array };
    const mark = await loadTagger(runtime, new Uint8Array(), { encode: t => ({ ids: [...t].map((_, i) => i) }) }, { least: .08, sure: .6 });
    await assert.rejects(mark('Priya'), /not a number/);
  }
});

test('an ordinary word or a short number is hidden only where it was marked, a name everywhere', () => {
  const text = 'We live at the back of the yard.\nMind the yard gate.\nAs for bells, we are at 12, top bell.\nBring 12 eggs to mum.\nmum is late. Ask brannoch.\nbrannoch knows.';
  const marks = [own(text, 'yard', 'location address', .9), own(text, '12', 'location address', .9), own(text, 'mum', 'name', .9), own(text, 'brannoch', 'name', .9)];
  const out = result(pieces(text, { groups: new Set(['names', 'contact']), words: [], shown: new Set(), found: fromMarks(text, marks) }));
  assert.match(out, /back of the \[address \d\]\.\nMind the yard gate\.\nAs for bells, we are at \[address \d\], top bell\.\nBring 12 eggs/);
  assert.ok(!/mum|brannoch/i.test(out), out);
  // Lines taken out of the document still know their places.
  assert.match(result(pieces('Bring 12 eggs to mum.\n[…]\nAs for bells, we are at 12, top bell.', { groups: new Set(['names', 'contact']), words: [], shown: new Set(), found: fromMarks(text, marks) })), /^Bring 12 eggs to \[name 1\]\.\n\[…\]\nAs for bells, we are at \[address 1\], top bell\.$/);
});

test('a marked word stays hidden when the same word is also a name with a capital', () => {
  const text = 'Invoice from Rose for the fence.\nplease ask for rose at the gate.\nFinished chemo in oct. Back on 8 Oct.';
  const out = result(pieces(text, { groups: new Set(['names', 'health']), words: [], shown: new Set(), found: fromMarks(text, [own(text, 'rose', 'name', .9), own(text, 'oct', 'condition', .9)]) }));
  assert.ok(!/rose/i.test(out), out);
  assert.match(out, /in oct\. Back on 8 Oct\./);
});
