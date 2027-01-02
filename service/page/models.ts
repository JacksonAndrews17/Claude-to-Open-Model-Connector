/** Runs the two small models beside the page, so the page stays quick. Text goes in, and numbers and details come out. Nothing leaves the browser. */
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import type { Mark } from '../../src/private/specialist.ts';
import { loadSpecialist } from '../../src/private/specialist-model.ts';
import { FLOOR } from '../src/doubts.ts';
import { MODELS } from '../src/files.ts';
import type { ModelFile } from '../src/files.ts';
import { loadRanker } from '../src/ranker.ts';

/** Where the model files are. Set when the page is built. */
declare const FROM: string;
const SHELF = 'halfdoor-models-1';
ort.env.wasm.wasmPaths = new URL('/ort/', self.location.href).href;
ort.env.logLevel = 'error';
// More than four cores bring little and make a laptop hot.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency ?? 2) - 1)) : 1;

let loaded = 0;
/** A file from the browser's own store, or else downloaded once. One that isn't exactly the tested file is thrown away. */
async function get({ name, bytes, sha256 }: ModelFile): Promise<Uint8Array<ArrayBuffer>> {
  const url = new URL(`${FROM}${name}`, self.location.href).href, shelf = await caches.open(SHELF).catch(() => undefined), key = `${url}?${sha256.slice(0, 16)}`;
  const check = async (data: Uint8Array<ArrayBuffer>) => data.length === bytes && [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('') === sha256;
  const kept = await shelf?.match(key).catch(() => undefined);
  if (kept) { const data = new Uint8Array(await kept.arrayBuffer()); if (await check(data)) { postMessage({ loaded: loaded += bytes, kept: true }); return data } await shelf?.delete(key) }
  const res = await fetch(url, { credentials: 'omit' }).catch(() => { throw new Error('download') });
  if (!res.ok || !res.body) throw new Error('download');
  const data = new Uint8Array(bytes); let at = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Error('download') });
    if (done) break;
    if (at + value.length > bytes) throw new Error('wrong-file');
    data.set(value, at); at += value.length; loaded += value.length; postMessage({ loaded });
  }
  if (at !== bytes) throw new Error('download');
  if (!await check(data)) throw new Error('wrong-file');
  await shelf?.put(key, new Response(data)).catch(() => {});
  return data;
}
const words = (b: Uint8Array) => new Tokenizer(JSON.parse(new TextDecoder().decode(b)), {});

/** The small one comes first, so the person sees their lines while the larger one is still on its way. */
const start = {
  ranker: async () => { const [r, rw] = await Promise.all([get(MODELS.ranker), get(MODELS.rankerWords)]); return loadRanker(ort, r, words(rw)) },
  details: async () => { await ranker(); const [d, dw] = await Promise.all([get(MODELS.details), get(MODELS.detailsWords)]); return loadSpecialist(ort, d, words(dw), FLOOR) },
};
/** Loads once. After a failure the next ask tries again. */
const once = <T>(work: () => Promise<T>) => { let now: Promise<T> | undefined; return () => now ??= work().catch(e => { now = undefined; throw e }) };
const ranker = once(start.ranker), details = once(start.details);

type Ask = { id: number } & ({ asks: string[]; texts: string[] } | { copies: string[] } | { start: 'ranker' | 'details' });
addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
  const { id } = data;
  try {
    if ('asks' in data) return postMessage({ id, scores: await (await ranker())(data.asks, data.texts, done => postMessage({ id, done })) });
    if ('start' in data) { await (data.start === 'ranker' ? ranker() : details()); return postMessage({ id }) }
    const mark = await details(), marks: Mark[][] = [];
    for (const c of data.copies) marks.push(await mark(c));
    postMessage({ id, marks });
  } catch (e) { postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
