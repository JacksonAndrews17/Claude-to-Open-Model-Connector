/** Runs the two small models beside the page, so the page stays quick. Text goes in, and numbers and details come out. Nothing leaves the browser. */
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import { clean } from '../../src/private/redact.ts';
import type { Secret } from '../../src/private/redact.ts';
import { fromMarks } from '../../src/private/specialist.ts';
import type { Mark } from '../../src/private/specialist.ts';
import { loadSpecialist, pieces } from '../../src/private/specialist-model.ts';
import { FLOOR } from '../src/doubts.ts';
import { MODELS } from '../src/files.ts';
import type { ModelFile } from '../src/files.ts';
import { raised } from '../src/spot.ts';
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

async function load() {
  loaded = 0;
  const [r, rw, d, dw] = await Promise.all([get(MODELS.ranker), get(MODELS.rankerWords), get(MODELS.details), get(MODELS.detailsWords)]);
  return { rank: await loadRanker(ort, r, words(rw)), mark: await loadSpecialist(ort, d, words(dw), FLOOR) };
}
let ready: ReturnType<typeof load> | undefined;

type Ask = { id: number } & ({ asks: string[]; texts: string[] } | { text: string } | { start: true });
addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
  const { id } = data, step = (done: number) => postMessage({ id, done });
  try {
    const { rank, mark } = await (ready ??= load()), start = performance.now();
    if ('asks' in data) return postMessage({ id, scores: await rank(data.asks, data.texts, step), ms: Math.round(performance.now() - start) });
    if (!('text' in data)) return postMessage({ id, ms: 0 });
    const text = clean(data.text), high = raised(text), copies = high ? [text, high] : [text], found: Secret[] = [], unsure: Mark[] = [], all = copies.map(t => pieces(t)), total = all.reduce((n, p) => n + p.length, 0);
    let at = 0;
    for (const [c, copy] of copies.entries()) {
      const marks: Mark[] = [];
      for (const [from, to] of all[c]!) {
        for (const m of await mark(copy.slice(from, to))) marks.push({ ...m, start: m.start + from, end: m.end + from });
        step(++at / total);
      }
      found.push(...fromMarks(text, marks)); unsure.push(...marks);
    }
    postMessage({ id, found, marks: unsure, ms: Math.round(performance.now() - start) });
  } catch (e) { ready = undefined; postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
