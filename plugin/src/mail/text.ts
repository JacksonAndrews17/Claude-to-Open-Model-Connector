/** Turns what a mail service sends into plain text. Everything here was written by strangers, so each step takes time in line with the length of its input. */
import { clean } from '../private/redact.ts';

export interface Person { name: string; address: string }
/** What is known about a message without its text. */
export interface Head { id: string; /** When it arrived, in milliseconds. */ at: number; from: Person[]; to: Person[]; cc: Person[]; bcc: Person[]; subject: string }

export const line = (s: unknown, most = 500): string => clean(typeof s === 'string' ? s.slice(0, most * 4) : '').replace(/\s+/g, ' ').trim().slice(0, most);

/** "Ana Ruiz" <ana@example.com>, sam@example.com (Sam), Team: kim@example.com; */
export function people(text: string): Person[] {
  const out: Person[] = [];
  let part = '', note = '', quoted = false, angle = false, depth = 0;
  const add = () => {
    const open = part.lastIndexOf('<'), close = part.lastIndexOf('>');
    const address = line(open >= 0 && close > open ? part.slice(open + 1, close) : part, 320).toLowerCase();
    if (address) out.push({ name: line(((open > 0 && part.slice(0, open).trim()) || note).replace(/["\\]/g, ''), 200), address });
    part = note = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\\' && (quoted || depth)) { const next = text[++i] ?? ''; if (depth) note += next; else part += next; continue }
    if (c === '"' && !depth) { quoted = !quoted; continue }
    if (!quoted && c === '(') { if (depth++) note += c; continue }
    if (depth) { if (c === ')' && !--depth) continue; note += c; continue }
    if (!quoted && (c === '<' || c === '>')) angle = c === '<';
    if (quoted || angle) part += c;
    else if (c === ',' || c === ';') add();
    else if (c === ':') part = ''; // What came before is the name of a group.
    else part += c;
  }
  add();
  return out;
}

export function decode(bytes: Uint8Array, charset = 'utf-8'): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { /* not UTF-8, whatever it says */ }
  try { return new TextDecoder(charset).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}

/** =?utf-8?B?...?= and =?utf-8?Q?...?= in a header. */
export const headerText = (s: string): string => s.slice(0, 20_000).replace(/\?=\s+=\?/g, '?==?').replace(/=\?([\w-]{1,40})(?:\*[\w-]*)?\?([bq])\?([^?\s]*)\?=/gi, (_, charset: string, how: string, text: string) =>
  decode(how.toLowerCase() === 'b' ? Buffer.from(text, 'base64')
    : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1'), charset));

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', pound: '£', euro: '€', copy: '©', reg: '®', trade: '™', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', eacute: 'é', egrave: 'è', agrave: 'à', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', ccedil: 'ç', zwnj: '', shy: '' };
const entities = (s: string) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all;
  const n = dec ? Number(dec) : parseInt(hex!, 16);
  try { return String.fromCodePoint(n) } catch { return '' }
});

const SKIP = new Set(['script', 'style', 'head', 'title', 'template', 'noscript', 'svg']);
const BREAK = new Set('p div br tr li ul ol table h1 h2 h3 h4 h5 h6 blockquote hr pre section article header footer'.split(' '));

export function htmlText(html: string): string {
  const out: string[] = [], lower = html.replace(/[A-Z]+/g, c => c.toLowerCase()); // Other letters can change length, which would shift every position.
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open < 0) { out.push(html.slice(at)); break }
    out.push(html.slice(at, open));
    if (html.startsWith('<!--', open)) { const end = html.indexOf('-->', open + 4); if (end < 0) break; at = end + 3; continue }
    const name = /^<\/?([a-z][a-z0-9]{0,15})/.exec(lower.slice(open, open + 20))?.[1];
    if (!name && lower[open + 1] !== '!' && lower[open + 1] !== '/' && lower[open + 1] !== '?') { out.push('<'); at = open + 1; continue }
    const end = html.indexOf('>', open);
    if (end < 0) break;
    at = end + 1;
    if (!name) continue;
    if (SKIP.has(name) && lower[open + 1] !== '/' && lower[end - 1] !== '/') {
      const close = lower.indexOf(`</${name}`, at);
      if (close < 0) break;
      at = close;
    } else if (BREAK.has(name)) out.push('\n');
    else if (name === 'td' || name === 'th') out.push('\t');
  }
  return tidy(entities(out.join('')));
}

/** No invisible characters, no long gaps. */
export const tidy = (s: string): string => clean(s).split('\n').map(l => l.replace(/[^\S\n]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

const names = (list: Person[]) => list.map(p => p.name && p.name !== p.address ? `${p.name} <${p.address}>` : p.address).join(', ');
export const when = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** One message as the local model reads it. */
export function compose(h: Head, body?: string): string {
  return [
    `From: ${names(h.from)}`, `To: ${names(h.to)}`, ...(h.cc.length ? [`Cc: ${names(h.cc)}`] : []), ...(h.bcc.length ? [`Bcc: ${names(h.bcc)}`] : []),
    `Date: ${when(h.at)}`, `Subject: ${h.subject || '(none)'}`, ...(body === undefined ? [] : ['', body || '(This message has no text.)']),
  ].join('\n');
}
