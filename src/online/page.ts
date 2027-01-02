/**
 * Opens one web page and gives its text. It only ever asks for a page: no forms, no cookies, no sign-in, no scripts,
 * and nothing that says who is asking beyond the computer's own internet address. Links in a page are never followed.
 */
import { lookup } from 'node:dns/promises';
import { request as http } from 'node:http';
import type { LookupFunction } from 'node:net';
import { request as https } from 'node:https';
import { isIP } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { LwError } from '../contract/common.ts';
import { htmlText } from '../core/email.ts';
import { clean } from '../private/redact.ts';
import { hostOf, readAddress, whereIs } from './address.ts';

export interface WebPage { url: string; title: string; text: string }
export interface ReadPage { /** The model wrote the address, so it may lead to the home network if the person allowed that. */ home_network?: boolean; signal: AbortSignal }
export type PageReader = (url: string, o: ReadPage) => Promise<WebPage>;
interface Reply { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }
export interface PageDeps {
  resolve(host: string): Promise<string[]>;
  /** Connects to this very address, so the name can't lead elsewhere between the check and the visit. */
  get(u: URL, address: string, signal: AbortSignal): Promise<Reply>;
}

const MOST_BYTES = 2_000_000, MOST_CHARS = 200_000, MOST_MOVES = 5, MS = 15_000;
const failed = (why: string) => new LwError('unreadable_file', why);

export const real: PageDeps = {
  resolve: async host => (await lookup(host, { all: true })).map(a => a.address),
  get: (u, address, signal) => new Promise((ok, no) => {
    const family = isIP(address), fixed = ((_host: string, o: { all?: boolean }, done: (e: null, a: unknown, f?: number) => void) => o.all ? done(null, [{ address, family }]) : done(null, address, family)) as unknown as LookupFunction;
    const r = (u.protocol === 'https:' ? https : http)(u, {
      method: 'GET', agent: false, lookup: fixed, signal,
      headers: { 'user-agent': 'Halfdoor', accept: 'text/html, text/plain, application/json;q=0.8', 'accept-encoding': 'gzip, br' },
    }, res => {
      const parts: Buffer[] = [];
      let n = 0;
      res.on('data', (b: Buffer) => { n += b.length; if (n > MOST_BYTES) { r.destroy(); no(failed('The page is too big.')) } else parts.push(b) });
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts) })).on('error', no);
    });
    r.on('error', no).end();
  }),
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
function textOf(r: Reply, u: URL): WebPage {
  const type = one(r.headers['content-type']).toLowerCase(), pack = one(r.headers['content-encoding']).toLowerCase(), most = { maxOutputLength: MOST_BYTES * 3 };
  const body = pack === 'gzip' || pack === 'x-gzip' ? gunzipSync(r.body, most) : pack === 'br' ? brotliDecompressSync(r.body, most) : pack === 'deflate' ? inflateSync(r.body, most) : r.body;
  const html = /html/.test(type) || (!type && /^\s*</.test(body.subarray(0, 200).toString('latin1')));
  if (!html && !/^text\/|json|xml/.test(type)) throw failed('The page holds no text.');
  const name = /charset=["']?([\w-]+)/.exec(type)?.[1] ?? (html ? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1] : undefined) ?? 'utf-8';
  let raw: string;
  try { raw = new TextDecoder(name).decode(body) } catch { raw = new TextDecoder().decode(body) }
  const title = html ? htmlText(/<title[^>]{0,200}>([^<]{0,300})/i.exec(raw)?.[1] ?? '') : '';
  const text = clean(html ? htmlText(raw) : raw).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MOST_CHARS);
  if (!text) throw failed('The page holds no text.');
  return { url: u.href, title: clean(title).replace(/\s+/g, ' ').trim() || u.hostname, text };
}

export const createPageReader = (deps: PageDeps = real): PageReader => async (address, { home_network = false, signal: outer }) => {
  const signal = AbortSignal.any([outer, AbortSignal.timeout(MS)]);
  let u = readAddress(address);
  for (let moves = 0; ; moves++) {
    const host = hostOf(u), found = isIP(host) ? [host] : await deps.resolve(host).catch(() => [] as string[]);
    signal.throwIfAborted();
    if (!found.length) throw failed('There is no such site.');
    // Every address the name has must be fine. A page that moves on can only lead to the web, never into the house.
    const where = new Set(found.map(whereIs)), into = where.size === 1 && where.has('home');
    if (!(where.size === 1 && where.has('web')) && !(into && home_network && moves === 0)) throw new LwError('path_blocked', 'That address leads to this computer or the home network, which is not allowed.');
    if (!into && u.port) throw new LwError('path_blocked', 'That address uses an unusual port.');
    const r = await deps.get(u, found[0]!, signal), to = one(r.headers.location);
    if (r.status >= 300 && r.status < 400 && to) {
      if (moves >= MOST_MOVES) throw failed('The page kept moving.');
      const next = readAddress(to, u);
      if (u.protocol === 'https:' && next.protocol === 'http:') throw failed('The page moved to an address without encryption.');
      u = next;
      continue;
    }
    if (r.status !== 200) throw failed(`The site answered with ${r.status}.`);
    return textOf(r, u);
  }
};
