/** Runs the two small models beside the page, so the page stays quick. Text goes in, and numbers and details come out. Nothing leaves the browser. */
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import type { Mark } from '../../src/private/specialist.ts';
import { SURE } from '../../src/private/specialist.ts';
import { loadTagger } from '../../src/private/tagger-model.ts';
import { FLOOR } from '../src/doubts.ts';
import { ALL, LEVELS, RANKER, START, WORDS } from '../src/files.ts';
import type { Level, ModelFile } from '../src/files.ts';
import { loadRanker } from '../src/ranker.ts';

/** Where the model files are. Set when the page is built. */
declare const FROM: string;
const SHELF = 'halfdoor-models-1', address = ({ name, sha256 }: ModelFile) => { const url = new URL(`${FROM}${name}`, self.location.href).href; return { url, key: `${url}?${sha256.slice(0, 16)}` } };
ort.env.wasm.wasmPaths = new URL('/ort/', self.location.href).href;
ort.env.logLevel = 'error';
// More than four cores bring little and make a laptop hot.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency ?? 2) - 1)) : 1;

let loaded = 0;
/** A file from the browser's own store, or else downloaded once. One that isn't exactly the tested file is thrown away. */
async function get(file: ModelFile): Promise<Uint8Array<ArrayBuffer>> {
  const { bytes, sha256 } = file, { url, key } = address(file), shelf = await caches.open(SHELF).catch(() => undefined);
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

/** Files of older versions are taken out of the browser's store. Those of the other levels stay, so changing back is quick. */
async function tidy(): Promise<void> {
  const shelf = await caches.open(SHELF).catch(() => undefined), known = new Set(ALL.map(f => address(f).key));
  for (const r of await shelf?.keys() ?? []) if (!known.has(r.url)) await shelf!.delete(r);
}
/** Set before anything starts. Another level means another worker. */
let level: Level = START;

/** The small one comes first, so the person sees their lines while the larger one is still on its way. */
const start = {
  ranker: async () => { const [r, rw] = await Promise.all([get(RANKER.ranker), get(RANKER.rankerWords)]); return loadRanker(ort, r, words(rw)) },
  details: async () => {
    await ranker();
    const { finder, graphics, sure } = LEVELS[level], [dw, ...parts] = await Promise.all([get(WORDS), ...finder.map(get)]), d = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0; for (const p of parts) { d.set(p, at); at += p.length }
    void tidy();
    if (!graphics) return loadTagger(ort, d, words(dw!), { least: FLOOR, sure });
    // Only this level loads the larger runtime that can use a graphics chip.
    const chip = await import('onnxruntime-web/webgpu');
    chip.env.wasm.wasmPaths = ort.env.wasm.wasmPaths!; chip.env.logLevel = 'error';
    const mark = await loadTagger(chip, d, words(dw!), { least: FLOOR, sure }, 'webgpu');
    // Some chips work out wrong numbers without saying so. One that misses this name isn't used.
    if (!(await mark('Please call Priya Raman on Monday about the boiler.')).some(m => m.label === 'name' && m.start <= 12 && m.end >= 23 && m.score >= SURE.usual)) throw new Error('graphics');
    return mark;
  },
};
/** Loads once. After a failure the next ask tries again. */
const once = <T>(work: () => Promise<T>) => { let now: Promise<T> | undefined; return () => now ??= work().catch(e => { now = undefined; throw e }) };
const ranker = once(start.ranker), details = once(start.details);

type Ask = { id: number } & ({ asks: string[]; texts: string[] } | { copies: string[] } | { start: 'ranker' | 'details'; level: Level });
addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
  const { id } = data;
  try {
    if ('asks' in data) return postMessage({ id, scores: await (await ranker())(data.asks, data.texts, done => postMessage({ id, done })) });
    if ('start' in data) { level = data.level; await (data.start === 'ranker' ? ranker() : details()); return postMessage({ id }) }
    const mark = await details(), marks: Mark[][] = [], from = performance.now();
    for (const c of data.copies) marks.push(await mark(c));
    postMessage({ id, marks, ms: performance.now() - from });
  } catch (e) { postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
