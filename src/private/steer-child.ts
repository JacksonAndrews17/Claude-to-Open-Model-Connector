/** Runs the small model that looks for text meant to steer an AI, alone in a locked-down process. One JSON line in for each piece of text, one out with how likely it holds such text. */
import { readFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';

const [modelFile, wordsFile] = process.argv.slice(2) as [string, string];
for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) console[k] = () => {};
// Nothing here needs the network. This backs up the permission model where it cannot say so.
Socket.prototype.connect = () => { throw new Error('no network'); };
Object.assign(globalThis, { fetch: undefined, WebSocket: undefined, EventSource: undefined });

const ort = await import('onnxruntime-web/wasm'), { Tokenizer } = await import('@huggingface/tokenizers');
ort.env.wasm.numThreads = 1; // More would need worker threads, which are not allowed here.
ort.env.wasm.wasmBinary = readFileSync(createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'));
const words = new Tokenizer(JSON.parse(readFileSync(wordsFile, 'utf8')), {});
const session = await ort.InferenceSession.create(readFileSync(modelFile), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
/** A piece of 1,200 characters is about 300 of these. Only very strange text has more, and memory grows with them. */
const START = 2, END = 1, MOST = 2000;
async function likely(text: string): Promise<number> {
  let most = 0;
  const all = words.encode(text, { add_special_tokens: false }).ids;
  for (let at = 0; at === 0 || at < all.length; at += MOST) {
    const ids = [START, ...all.slice(at, at + MOST), END], tensor = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [1, v.length]);
    const { logits } = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) }), out = logits?.data as Float32Array;
    if (out?.length !== 2) throw new Error('The model gave an answer of the wrong size.');
    most = Math.max(most, 1 / (1 + Math.exp(out[0]! - out[1]!)));
  }
  return most;
}
const say = (x: object) => process.stdout.write(JSON.stringify(x) + '\n');
say({ ready: true });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, text } = JSON.parse(line) as { id: number; text: string };
  say({ id, marks: await likely(text) });
}
