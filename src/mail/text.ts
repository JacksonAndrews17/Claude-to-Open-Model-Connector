/** Turns what a mail service sends into plain text. Everything here was written by strangers, so each step takes time in line with the length of its input. */
import { htmlText } from '../core/email.ts';
import { clean } from '../private/redact.ts';
export { htmlText };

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

/** No invisible characters, no long gaps. */
export const tidy = (s: string): string => clean(s).split('\n').map(l => l.replace(/[^\S\n]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

const names = (list: Person[]) => list.map(p => p.name && p.name !== p.address ? `${p.name} <${p.address}>` : p.address).join(', ');
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
/** Spelled out, because 2027-01-02 03 looks like a phone number to the patterns. */
export const when = (at: number) => { const d = new Date(at); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} at ${d.toISOString().slice(11, 16)} UTC` };

/** One message as the local model reads it. */
export function compose(h: Head, body?: string): string {
  return [
    `From: ${names(h.from)}`, `To: ${names(h.to)}`, ...(h.cc.length ? [`Cc: ${names(h.cc)}`] : []), ...(h.bcc.length ? [`Bcc: ${names(h.bcc)}`] : []),
    `Date: ${when(h.at)}`, `Subject: ${h.subject || '(none)'}`, ...(body === undefined ? [] : ['', body || '(This message has no text.)']),
  ].join('\n');
}
