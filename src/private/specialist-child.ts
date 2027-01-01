/** Runs the small private-detail model alone in a locked-down process. One JSON line in for each piece of text, one out with what it marked. */
import { readFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { loadSpecialist } from './specialist-model.ts';

const [modelFile, wordsFile] = process.argv.slice(2) as [string, string];
for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) console[k] = () => {};
// Nothing here needs the network. This backs up the permission model where it cannot say so.
Socket.prototype.connect = () => { throw new Error('no network'); };
Object.assign(globalThis, { fetch: undefined, WebSocket: undefined, EventSource: undefined });

const ort = await import('onnxruntime-web/wasm'), { Tokenizer } = await import('@huggingface/tokenizers');
ort.env.wasm.numThreads = 1; // More would need worker threads, which are not allowed here.
ort.env.wasm.wasmBinary = readFileSync(createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'));
const find = await loadSpecialist(ort, readFileSync(modelFile), new Tokenizer(JSON.parse(readFileSync(wordsFile, 'utf8')), {}));
const say = (x: object) => process.stdout.write(JSON.stringify(x) + '\n');
say({ ready: true });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, text } = JSON.parse(line) as { id: number; text: string };
  say({ id, marks: await find(text) });
}
