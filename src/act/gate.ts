/**
 * The browser's only way out: a small proxy on this computer. It turns each name into a number once, checks it and
 * connects to that very number, so no page can reach this computer or the home network, whatever it runs.
 */
import { lookup } from 'node:dns/promises';
import { createServer, request } from 'node:http';
import { connect, isIP } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import { whereIs } from '../online/address.ts';

export type Resolve = (host: string, port: number) => Promise<{ address: string; port?: number }[]>;
const real: Resolve = async host => (await lookup(host, { all: true })).map(a => ({ address: a.address }));
/** This computer, under any of its addresses. */
const here = (a: string) => /^(?:::ffff:)?127\.|^::1$|^::ffff:7f/i.test(a) || Object.values(networkInterfaces()).some(l => l?.some(x => x.address === a.replace(/^::ffff:(?=\d+\.)/i, '')));
/** Something of Halfdoor itself: a port on this computer, or the model app on another one. */
export interface Own { port: number; address?: string }
export interface Gate { port: number; close(): void }

/** `resolve` is for tests: what it returns is trusted to be where it says. */
export async function openGate(o: { home_network: () => boolean; /** Never opened, whatever is allowed. */ own?: () => Own[]; resolve?: Resolve }): Promise<Gate> {
  const { resolve } = o, open = new Set<Socket>();
  async function find(host: string, port: number): Promise<{ address: string; port: number }> {
    const name = host.replace(/^\[|\]$/g, '');
    if (resolve) { const [a] = await resolve(name, port); if (!a) throw new Error('no such site'); return { address: a.address, port: a.port ?? port } }
    const all = isIP(name) ? [{ address: name }] : await real(name, port), where = new Set(all.map(a => whereIs(a.address)));
    if (!all.length || where.size !== 1 || where.has('closed') || (where.has('home') && !o.home_network())) throw new Error('not allowed');
    if (where.has('home') && o.own?.().some(x => x.port === port && (x.address ? x.address === all[0]!.address : here(all[0]!.address)))) throw new Error('not allowed');
    return { address: all[0]!.address, port };
  }
  const server = createServer((req, res) => {
    const no = () => { if (!res.headersSent) res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Halfdoor did not open this address.') };
    let u: URL;
    try { u = new URL(req.url ?? '') } catch { return no() }
    if (u.protocol !== 'http:') return no();
    find(u.hostname, Number(u.port) || 80).then(at => {
      const headers = { ...req.headers }; delete headers['proxy-connection']; delete headers['proxy-authorization'];
      const out = request({ host: at.address, port: at.port, method: req.method, path: u.pathname + u.search, headers, setHost: false }, r => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res) });
      out.on('error', no); res.on('close', () => out.destroy()); req.pipe(out);
    }).catch(no);
  });
  server.on('connect', (req, socket, head) => {
    const s = socket as Socket, no = () => s.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    s.on('error', () => s.destroy());
    let u: URL;
    try { u = new URL(`http://${req.url}`) } catch { return no() }
    const port = Number(req.url!.slice(req.url!.lastIndexOf(':') + 1));
    find(u.hostname, port).then(at => {
      const out = connect(at.port, at.address, () => { s.write('HTTP/1.1 200 OK\r\n\r\n'); if (head.length) out.write(head); out.pipe(s).pipe(out) });
      out.on('error', () => s.destroy()).on('close', () => s.destroy()); s.on('close', () => out.destroy());
    }).catch(no);
  });
  server.on('connection', s => { open.add(s); s.on('close', () => open.delete(s)) });
  await new Promise<void>((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  server.unref();
  return { port: (server.address() as AddressInfo).port, close() { server.close(); for (const s of open) s.destroy() } };
}
