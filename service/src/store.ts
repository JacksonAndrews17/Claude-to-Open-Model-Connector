/** Where locked text waits for Claude, for a few minutes. Every entry deletes itself. */
export interface Store { put(id: string, data: Uint8Array<ArrayBuffer>, seconds: number): Promise<void>; get(id: string): Promise<Uint8Array<ArrayBuffer> | undefined>; drop(id: string): Promise<void> }

/** For running on one computer, and for tests. */
export function memoryStore(now: () => number = Date.now): Store {
  const all = new Map<string, { data: Uint8Array<ArrayBuffer>; until: number }>();
  const tidy = () => { for (const [k, v] of all) if (v.until <= now()) all.delete(k) };
  return {
    async put(id, data, seconds) { tidy(); if (all.size >= 1000) throw new Error('full'); all.set(id, { data, until: now() + seconds * 1000 }) },
    async get(id) { tidy(); return all.get(id)?.data },
    async drop(id) { all.delete(id) },
  };
}

/** Redis over HTTPS, as Upstash offers it. Redis does the deleting, so text goes even if this server stops. */
export function redisStore(url: string, token: string): Store {
  const run = async (...command: (string | number)[]): Promise<unknown> => {
    const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(command), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`store ${r.status}`);
    return (await r.json() as { result?: unknown }).result;
  };
  return {
    async put(id, data, seconds) { await run('SET', `hd:${id}`, Buffer.from(data).toString('base64'), 'EX', seconds) },
    async get(id) { const v = await run('GET', `hd:${id}`); return typeof v === 'string' ? new Uint8Array(Buffer.from(v, 'base64')) : undefined },
    async drop(id) { await run('DEL', `hd:${id}`) },
  };
}
