/** Lets a function that takes a web Request run on Node's own server, and on hosts that use the same shape. */
import type { IncomingMessage, ServerResponse } from 'node:http';
const MAX = 400_000;
export const toNode = (handle: (r: Request) => Promise<Response>, big = false) => async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  try {
    const parts: Buffer[] = []; let size = 0;
    for await (const p of req as AsyncIterable<Buffer>) { if ((size += p.length) > MAX && !big) { res.writeHead(413).end(); return } parts.push(p) }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const has = req.method !== 'GET' && req.method !== 'HEAD', r = await handle(new Request(new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`), { method: req.method!, headers, ...(has && { body: new Uint8Array(Buffer.concat(parts)) }) }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch { if (!res.headersSent) res.writeHead(500); res.end() }
};
