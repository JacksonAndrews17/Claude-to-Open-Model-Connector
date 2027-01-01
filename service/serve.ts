/** Runs the whole service on this computer: node serve.ts [port]. Build it first. */
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEADERS } from './src/headers.ts';
import { createService } from './src/server.ts';
import { memoryStore } from './src/store.ts';
import type { Store } from './src/store.ts';
import { toNode } from './src/node.ts';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.json': 'application/json' };
export async function serve({ port = 0, store = memoryStore() as Store, dir = fileURLToPath(new URL('../build/service/', import.meta.url)), extra }: { port?: number; store?: Store; dir?: string; extra?: (r: Request) => Promise<Response | undefined> } = {}) {
  let service!: (r: Request) => Promise<Response>;
  const server = createServer(toNode(async request => {
    const { pathname } = new URL(request.url), other = await extra?.(request);
    if (other) return other;
    if (pathname === '/mcp' || pathname.startsWith('/api/')) return service(request);
    const name = pathname === '/' ? 'index.html' : normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, ''), file = extname(name) ? name : `${name}.html`;
    try { if (file.includes('..')) throw 0; return new Response(new Uint8Array(await readFile(join(dir, file))), { headers: { ...HEADERS, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } }) } catch { return new Response('Not found.', { status: 404 }) }
  }));
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok) });
  const origin = `http://localhost:${(server.address() as AddressInfo).port}`;
  const options = { origin, secret: randomBytes(32).toString('hex'), store };
  service = createService(options);
  return { ...options, close: () => new Promise<void>(r => { server.close(() => r()); server.closeAllConnections() }) };
}
if (import.meta.main && import.meta.url.endsWith('/serve.ts')) console.log(`Halfdoor online is at ${(await serve({ port: Number(process.argv[2] ?? 8790) })).origin}`);
