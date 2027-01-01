/**
 * The small model that finds the lines a question is about: ms-marco-MiniLM-L6-v2 (Apache 2.0), 23 MB. It gives each
 * line a number and writes nothing, so it can't change a word of the document. The runtime is handed in, as in
 * src/private/specialist-model.ts, so the page and the tests run the same code.
 */
import type { Runtime } from '../../src/private/specialist-model.ts';

interface Pairs { encode(text: string, o: { text_pair: string; return_token_type_ids: true; truncation: true; max_length: number }): { ids: number[]; token_type_ids: number[] } }
const BATCH = 8, LONGEST = 512;

export async function loadRanker<T>(runtime: Runtime<T>, model: Uint8Array, words: Pairs) {
  const session = await runtime.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  /** One row for each thing asked, with one number for each text. */
  return async (asks: readonly string[], texts: readonly string[], step: (done: number) => void = () => {}): Promise<number[][]> => {
    const out: number[][] = [];
    for (const [n, ask] of asks.entries()) {
      const all = texts.map(text_pair => words.encode(ask, { text_pair, return_token_type_ids: true, truncation: true, max_length: LONGEST })), row = new Array<number>(texts.length);
      // Lines of about the same length together, so that short ones don't wait for long ones.
      const order = all.map((_, i) => i).sort((a, b) => all[a]!.ids.length - all[b]!.ids.length);
      for (let i = 0; i < order.length; i += BATCH) {
        const some = order.slice(i, i + BATCH), width = Math.max(...some.map(j => all[j]!.ids.length)), dims = [some.length, width];
        const fill = (of: (e: { ids: number[]; token_type_ids: number[] }) => number[]) => { const a = new BigInt64Array(some.length * width); for (const [k, j] of some.entries()) of(all[j]!).forEach((v, c) => { a[k * width + c] = BigInt(v) }); return new runtime.Tensor('int64', a, dims) };
        const { logits } = await session.run({ input_ids: fill(e => e.ids), attention_mask: fill(e => e.ids.map(() => 1)), token_type_ids: fill(e => e.token_type_ids) });
        for (const [k, j] of some.entries()) row[j] = (logits!.data as Float32Array)[k]!;
        step((n + Math.min(1, (i + BATCH) / order.length)) / asks.length);
      }
      out.push(row);
    }
    return out;
  };
}
