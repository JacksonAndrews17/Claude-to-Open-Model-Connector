/**
 * Runs the small model that only finds private details. The desktop version and the web page both use this file,
 * so the runtime and the tokenizer are handed in. The model is GLiNER PII Edge, rebuilt by scripts/specialist-model.py.
 * It is given the names of what to look for and the text, and says for every word and every name how likely it is
 * that a detail of that kind starts, ends or carries on there.
 */
import { LABELS, SURE } from './specialist.ts';
import type { Mark } from './specialist.ts';

/** The parts of onnxruntime-web this needs. */
export interface Runtime<T> {
  InferenceSession: { create(model: Uint8Array, o: { executionProviders: string[]; graphOptimizationLevel: 'all' }): Promise<{ run(feeds: Record<string, T>): Promise<Record<string, { readonly data: unknown }>> }> };
  Tensor: new (type: 'int64', data: BigInt64Array, dims: readonly number[]) => T;
}
export interface Words { encode(text: string, o: { add_special_tokens: boolean }): { ids: number[]; tokens?: string[] } }

const ENT = 50368, SEP = 50369, CLS = 50281, END = 50282;
/** About a page. Longer pieces were no more accurate, and each needs more memory. */
const PIECE_CHARS = 2400;
/** A detail is at most this many words. */
const MOST_WORDS = 30;
/** One piece never has more than this, however strange the text, because memory grows with it. */
const MOST_TOKENS = 2000;
const WORD = /[\p{L}\p{N}\p{M}_\u200c\u200d]+(?:[-_][\p{L}\p{N}\p{M}_\u200c\u200d]+)*|\S/gu;
const likely = (x: number) => 1 / (1 + Math.exp(-x));

/** Cuts text at the end of a line or a sentence where it can. Every character is in exactly one piece. */
export function pieces(text: string, size = PIECE_CHARS): [start: number, end: number][] {
  const out: [number, number][] = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(at + size, text.length);
    if (end < text.length) {
      const cut = Math.max(text.lastIndexOf('\n', end - 1), text.lastIndexOf('. ', end - 1));
      if (cut > at + size / 2) end = cut + 1;
    }
    out.push([at, end]); at = end;
  }
  return out;
}

/** `least` is the lowest score that is kept. Lower ones are only for asking the person: fromMarks() in specialist.ts still drops everything below its own limit. */
export async function loadSpecialist<T>(runtime: Runtime<T>, model: Uint8Array, words: Words, least: number = SURE.usual): Promise<(piece: string) => Promise<Mark[]>> {
  const session = await runtime.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const encode = (w: string) => words.encode(w, { add_special_tokens: false }).ids;
  const labels = Object.keys(LABELS), head = [CLS, ...labels.flatMap(l => [ENT, ...l.split(' ').flatMap(encode)]), SEP];
  const numbers = (a: number[], dims: number[]) => new runtime.Tensor('int64', BigInt64Array.from(a, BigInt), dims);

  /** The words of one run through the model. */
  async function look(found: { at: number; end: number; ids: number[] }[]): Promise<Mark[]> {
    const ids = [...head], mask = head.map(() => 0);
    found.forEach((w, i) => w.ids.forEach((id, j) => { ids.push(id); mask.push(j ? 0 : i + 1) }));
    ids.push(END); mask.push(0);
    const n = ids.length, { logits } = await session.run({
      input_ids: numbers(ids, [1, n]), attention_mask: numbers(ids.map(() => 1), [1, n]), words_mask: numbers(mask, [1, n]), text_lengths: numbers([found.length], [1, 1]),
    });
    const out = logits?.data as Float32Array, C = labels.length;
    if (out?.length !== found.length * C * 3) throw new Error('The model gave an answer of the wrong size.');
    const at = (word: number, label: number, part: 0 | 1 | 2) => likely(out[(word * C + label) * 3 + part]!); // 0 starts, 1 ends, 2 carries on
    const best = new Map<string, Mark>();
    for (let c = 0; c < C; c++) for (let i = 0; i < found.length; i++) {
      let sure = at(i, c, 0);
      for (let e = i; e < found.length && e < i + MOST_WORDS; e++) {
        sure = Math.min(sure, at(e, c, 2));
        if (!(sure >= least)) break;
        const score = Math.min(sure, at(e, c, 1)), key = `${i}:${e}`;
        if (score >= least && score > (best.get(key)?.score ?? 0)) best.set(key, { start: found[i]!.at, end: found[e]!.end, label: labels[c]!, score });
      }
    }
    return [...best.values()];
  }

  return async piece => {
    const marks: Mark[] = [];
    let run: Parameters<typeof look>[0] = [], size = 0;
    for (const m of piece.matchAll(WORD)) {
      const ids = encode(m[0]).slice(0, MOST_TOKENS);
      if (size + ids.length > MOST_TOKENS) { marks.push(...await look(run)); run = []; size = 0 }
      if (ids.length) { run.push({ at: m.index, end: m.index + m[0].length, ids }); size += ids.length }
    }
    if (run.length) marks.push(...await look(run));
    return marks;
  };
}
