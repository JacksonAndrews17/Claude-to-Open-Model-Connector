/**
 * Parallel's free search, which needs no account and no key. Others are in services.ts. It gets the search words and this computer's internet address, and nothing else.
 */
import { LwError } from '../contract/common.ts';
import { clean } from '../private/redact.ts';

export interface Hit { url: string; title: string; /** What the service says of the page. */ text: string }
export interface SearchService { /** The company, as the person is told. */ name: string; search(words: string, signal: AbortSignal): Promise<Hit[]>; /** False when nobody is chosen or a key is missing. */ ready?(): boolean }

const MS = 20_000, MOST_BYTES = 2_000_000, MOST_HITS = 10;
const odd = () => new LwError('model_error', 'The search service did not answer as expected.');
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const json = (t: string): unknown => { try { return JSON.parse(t) } catch { return undefined } };

/** The answer with this id, from plain JSON or from a stream of events. Stops reading once it is there. */
async function answer(res: Response, id: number): Promise<Obj> {
  const stream = (res.headers.get('content-type') ?? '').includes('event-stream'), decode = new TextDecoder();
  let all = '', n = 0;
  const find = () => (stream ? all.split(/\r?\n\r?\n/).map(e => json(e.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n'))) : [json(all)]).flat().find(m => isObj(m) && m.id === id) as Obj | undefined;
  for await (const part of res.body ?? []) {
    n += (part as Uint8Array).length;
    if (n > MOST_BYTES) throw odd();
    all += decode.decode(part as Uint8Array, { stream: true });
    const got = stream && /\n\r?\n/.test(all) ? find() : undefined;
    if (got) return got;
  }
  const got = find();
  if (!got) throw odd();
  return got;
}

/** A whole plain answer, up to the most that is read. */
export async function readAnswer(res: Response): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const part of res.body ?? []) { n += (part as Uint8Array).length; if (n > MOST_BYTES) throw odd(); parts.push(part as Uint8Array) }
  const v = json(Buffer.concat(parts).toString('utf8'));
  if (!isObj(v)) throw odd();
  return v;
}

/** Whatever list of pages is in an answer. Services name these things in different ways. */
export function hitsIn(v: unknown): Hit[] {
  const list = Array.isArray(v) ? v : isObj(v) ? [v.results, v.search_results, v.data].find(Array.isArray) as unknown[] | undefined : undefined;
  const text = (x: unknown): string => typeof x === 'string' ? x : Array.isArray(x) ? x.map(text).filter(Boolean).join('\n') : isObj(x) ? text(x.text ?? x.content) : '';
  return (list ?? []).filter(isObj).flatMap(r => typeof r.url === 'string' ? [{ url: r.url, title: clean(text(r.title)).slice(0, 300), text: clean(text(r.excerpts ?? r.excerpt ?? r.snippet ?? r.text ?? r.content)).slice(0, 20_000) }] : []).slice(0, MOST_HITS);
}

export function createSearch(o: { url?: string; fetch?: typeof fetch } = {}): SearchService {
  const { url = 'https://mcp.parallel.ai/mcp', fetch: go = fetch } = o;
  return {
    name: 'Parallel (parallel.ai)',
    async search(words, outer) {
      const signal = AbortSignal.any([outer, AbortSignal.timeout(MS)]);
      let session = '';
      const call = async (body: Obj) => {
        const res = await go(url, {
          method: 'POST', redirect: 'error', signal, body: JSON.stringify({ jsonrpc: '2.0', ...body }),
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'Halfdoor', ...(session && { 'mcp-session-id': session, 'mcp-protocol-version': '2025-06-18' }) },
        });
        session ||= res.headers.get('mcp-session-id') ?? '';
        if (!res.ok) { await res.body?.cancel(); throw odd() }
        return res;
      };
      await answer(await call({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'halfdoor', version: '1' } } }), 1);
      await (await call({ method: 'notifications/initialized' })).body?.cancel();
      const { result } = await answer(await call({ id: 2, method: 'tools/call', params: { name: 'web_search', arguments: { objective: words, search_queries: [words] } } }), 2);
      if (!isObj(result) || result.isError) throw odd();
      const said = Array.isArray(result.content) ? result.content.filter(isObj).map(c => c.text).filter(t => typeof t === 'string') : [];
      for (const v of [result.structuredContent, ...said.map(json)]) { const hits = hitsIn(v); if (hits.length) return hits }
      if (result.structuredContent === undefined && !said.some(t => json(t) !== undefined)) throw odd();
      return [];
    },
  };
}
