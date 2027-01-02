/** Runs the larger model beside the page. The document and the question come in, and the answer goes back to the page. Nothing leaves the browser. */
import { Engine, loadLiteRtLm } from '@litert-lm/core';
import type { Conversation } from '@litert-lm/core';
import { getDefaultModelCache, prefetchModel } from '@litert-lm/core/model-cache';
import { ANSWER_TOKENS, SYSTEM, TOKENS } from '../src/chat.ts';

type Ask = { id: number } & ({ load: Model } | { ask: string } | { stop: true });
// The model's program writes notes about itself to the console, which nobody here needs.
for (const k of ['log', 'info', 'debug', 'warn', 'error'] as const) console[k] = () => {};
let engine: Engine | undefined, talk: Conversation | undefined, busy: Promise<unknown> = Promise.resolve();
const tell = (id: number, note: object) => postMessage({ id, ...note });

export interface Model { url: string; sha256: string; size: number; head: { bytes: number; sha256: string } }
/**
 * The file starts with a list of its parts and their checksums. The library refuses a part that doesn't match its line in
 * that list, and the list itself has to be the one we tested. So a swapped file is refused as well as a broken one.
 */
async function fetched(id: number, { head, ...model }: Model): Promise<Blob> {
  const cache = getDefaultModelCache()!;
  await prefetchModel(model, { cache, onProgress: p => { if (p.source === 'network') tell(id, { got: p.loadedBytes }) } }).catch(e => { throw (e as Error)?.name === 'QuotaExceededError' ? e : new Error('download') });
  const blob = await cache.get(model);
  if (!blob) throw new Error('download');
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.slice(0, head.bytes).arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (sum !== head.sha256 || blob.size !== model.size) { await cache.clear?.(); throw new Error('wrong-file') }
  return blob;
}
async function load(id: number, model: Model): Promise<void> {
  if (!engine) {
    const blob = await fetched(id, model);
    tell(id, { got: model.size });
    await loadLiteRtLm(new URL('/chat/', self.location.href).href);
    engine = await Engine.create({ model: blob, maxNumTokens: TOKENS, benchmarkEnabled: true });
  }
  tell(id, { end: {} });
}
async function answer(id: number, text: string): Promise<void> {
  if (!engine) throw new Error('not loaded');
  const c = talk = await engine.createConversation({ systemMessage: SYSTEM, samplerConfig: { k: 1 }, sessionConfig: { maxOutputTokens: ANSWER_TOKENS } });
  try {
    let out = '';
    for await (const m of c.sendMessageStream(text)) { const more = typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.type === 'text' ? p.text : '').join(''); if (more) tell(id, { text: out += more }) }
    const b = await c.getBenchmarkInfo().catch(() => undefined);
    tell(id, { end: { text: out.trim(), speed: b?.lastPrefillTokensPerSecond } });
  } finally { talk = undefined; await c.close() }
}
addEventListener('message', ({ data }: MessageEvent<Ask>) => {
  if ('stop' in data) return void talk?.cancel();
  // One at a time. An answer that was stopped ends before the next one starts.
  busy = busy.then(() => 'load' in data ? load(data.id, data.load) : answer(data.id, data.ask)).catch(e => tell(data.id, { error: String((e as Error)?.message ?? e).slice(0, 300) }));
});
