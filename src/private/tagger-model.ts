/**
 * Runs the finding models trained for Halfdoor (scripts/finder). The runtime and the tokenizer are handed in, as in
 * specialist-model.ts, and the marks have the same shape. This kind of model reads a text once and says for every piece of
 * a word how likely it is that a private detail of each kind goes on there, and that one starts there.
 */
import { SURE } from './specialist.ts';
import type { Mark } from './specialist.ts';
import type { Words } from './specialist-model.ts';

/** The parts of onnxruntime-web this needs. */
export interface TaggerRuntime<T> {
  InferenceSession: { create(model: Uint8Array, o: { executionProviders: string[]; graphOptimizationLevel: 'all' }): Promise<{ run(feeds: Record<string, T>): Promise<Record<string, { readonly data: unknown }>> }> };
  Tensor: new (type: 'int64', data: BigInt64Array, dims: readonly number[]) => T;
}

/** What the model was trained to find, in its order, under the names specialist.ts knows. */
const FINDS = ['name', 'organization', 'location address', 'account number', 'passport number', 'account number', 'dob', 'account number', 'condition'] as const;
const CLS = 50281, END = 50282;
/** Pieces of words in one look, and how far the next look moves on. What falls in both gets the higher score. */
const LOOK = 700, STEP = 580;
/** A run is read at each of these levels, so a sure name beside a doubtful word stays a detail of its own. */
const LEVELS = [0.5, 0.25];

interface Bit { id: number; start: number; end: number }
const bytes = new TextEncoder(), WORDY = /[\p{L}\p{N}]/u;
/** How many bytes each piece of a word stands for. The tokenizer writes one character for each byte. */
const sizes = (ids: readonly number[], tokens: readonly string[] | undefined) => tokens?.length === ids.length ? tokens.map(t => [...t].length) : undefined;

/** The text as the model reads it, with the place of every piece. A word is encoded with the space before it, which gives the same pieces as the whole text at once. */
export function bits(words: Words, text: string): Bit[] {
  const out: Bit[] = [];
  for (const m of text.matchAll(/\s*\S+|\s+/gu)) {
    const { ids, tokens } = words.encode(m[0], { add_special_tokens: false }), size = sizes(ids, tokens);
    const ends: number[] = [0]; // the place in the word after each byte
    for (let i = 0; i < m[0].length;) { const c = String.fromCodePoint(m[0].codePointAt(i)!), n = bytes.encode(c).length; i += c.length; for (let k = 0; k < n; k++) ends.push(i) }
    if (size && size.reduce((a, b) => a + b, 0) === ends.length - 1) {
      let at = 0;
      ids.forEach((id, i) => { const from = at; at += size[i]!; out.push({ id, start: m.index + ends[from]!, end: m.index + ends[at]! }) });
    } else for (const id of ids) out.push({ id, start: m.index, end: m.index + m[0].length }); // written in an unusual way, so the whole word counts
  }
  return out;
}

/** Turns the scores into marks. `scores` holds, for every piece, one score for each kind and then one for each kind starting. */
export function marksOf(text: string, all: readonly Bit[], scores: Float32Array, least: number): Mark[] {
  const C = FINDS.length, best = new Map<string, Mark>(), inside = (i: number, c: number) => scores[i * C * 2 + c]!, begins = (i: number, c: number) => scores[i * C * 2 + C + c]!;
  for (let c = 0; c < C; c++) for (const level of [...LEVELS.filter(l => l > least), least]) for (let i = 0; i < all.length;) {
    if (!(inside(i, c) >= level)) { i++; continue }
    let j = i + 1, sum = inside(i, c);
    while (j < all.length && inside(j, c) >= level && !(begins(j, c) > Math.max(0.5, level))) sum += inside(j++, c);
    let start = all[i]!.start, end = all[j - 1]!.end;
    while (start < end && /\s/u.test(text[start]!)) start++;
    // Whole words only.
    while (start > 0 && WORDY.test(text[start - 1]!) && WORDY.test(text[start]!)) start--;
    while (end < text.length && WORDY.test(text[end - 1]!) && WORDY.test(text[end]!)) end++;
    const score = sum / (j - i), key = `${start}:${end}:${FINDS[c]}`;
    if (end > start && score > (best.get(key)?.score ?? 0)) best.set(key, { start, end, label: FINDS[c]!, score, own: true });
    i = j;
  }
  return [...best.values()];
}

/** Puts a score on the scale of specialist.ts, where hiding starts at SURE.usual. `sure` is where it starts for this model, chosen by measuring. Health has its own limits there and keeps its score. */
const onScale = (m: Mark, sure: number): Mark => m.label === 'condition' ? m : { ...m, score: m.score < sure ? m.score / sure * SURE.usual : SURE.usual + (m.score - sure) / (1 - sure) * (1 - SURE.usual) };

/** `least` is the lowest score that is kept, as in loadSpecialist(). `provider` is webgpu where the computer has a graphics chip for it. */
export async function loadTagger<T>(runtime: TaggerRuntime<T>, model: Uint8Array, words: Words, { least, sure }: { least: number; sure: number }, provider: 'wasm' | 'webgpu' = 'wasm'): Promise<(piece: string) => Promise<Mark[]>> {
  const session = await runtime.InferenceSession.create(model, { executionProviders: [provider], graphOptimizationLevel: 'all' }), wide = FINDS.length * 2;
  const numbers = (a: number[]) => new runtime.Tensor('int64', BigInt64Array.from(a, BigInt), [1, a.length]);
  return async piece => {
    const all = bits(words, piece), scores = new Float32Array(all.length * wide);
    for (let from = 0; from < all.length; from += STEP) {
      const part = all.slice(from, from + LOOK), ids = [CLS, ...part.map(b => b.id), END];
      const out = (await session.run({ input_ids: numbers(ids), attention_mask: numbers(ids.map(() => 1)) })).scores?.data as Float32Array;
      if (out?.length !== ids.length * wide) throw new Error('The model gave an answer of the wrong size.');
      // A graphics chip can give back no number at all. That must never look like a page with nothing private in it.
      if (!out.every(Number.isFinite)) throw new Error('The model gave an answer that is not a number.');
      for (let i = 0; i < part.length * wide; i++) scores[from * wide + i] = Math.max(scores[from * wide + i]!, out[wide + i]!);
      if (from + LOOK >= all.length) break;
    }
    return marksOf(piece, all, scores, Math.min(least, 0.05)).map(m => onScale(m, sure)).filter(m => m.score >= least);
  };
}
