/** Reading zip and XML, for Word and Excel files. Only used inside the locked-down process. */
import { crc32, inflateRawSync } from 'node:zlib';

// ---------- Zip ----------

const MAX_UNZIPPED = 100 * 1024 * 1024;

/** Reads a zip's list of files. Each part is inflated on request, never past the size it declares. */
export function unzip(zip: Buffer): (name: string) => Buffer | undefined {
  const bad = () => new Error('bad zip');
  let end = zip.length - 22;
  while (end >= 0 && !(zip.readUInt32LE(end) === 0x06054b50 && end + 22 + zip.readUInt16LE(end + 20) === zip.length)) end--;
  if (end < 0) throw bad();
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries = new Map<string, { flags: number; method: number; crc: number; packed: number; size: number; local: number }>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw bad();
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const entry = {
      flags: zip.readUInt16LE(at + 8), method: zip.readUInt16LE(at + 10), crc: zip.readUInt32LE(at + 16),
      packed: zip.readUInt32LE(at + 20), size: zip.readUInt32LE(at + 24), local: zip.readUInt32LE(at + 42),
    };
    // Two files with one name would let different programs see different documents.
    if (entries.has(name) || (total += entry.size) > MAX_UNZIPPED) throw bad();
    entries.set(name, entry);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return name => {
    const e = entries.get(name);
    if (!e) return undefined;
    if (e.flags & 1 || zip.readUInt32LE(e.local) !== 0x04034b50) throw bad();
    const start = e.local + 30 + zip.readUInt16LE(e.local + 26) + zip.readUInt16LE(e.local + 28);
    const packed = zip.subarray(start, start + e.packed);
    const data = e.method === 0 ? packed
      : e.method === 8 ? inflateRawSync(packed, { maxOutputLength: e.size || 1 }) : undefined;
    if (!data || data.length !== e.size || crc32(data) !== e.crc) throw bad();
    return data;
  };
}

// ---------- XML ----------

/** Element and attribute names are kept without their namespace prefix. */
export interface El { name: string; attrs: Record<string, string>; kids: (El | string)[] }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (all, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? all);
const local = (name: string) => name.slice(name.indexOf(':') + 1);

export function xml(data: Buffer): El {
  const source = new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : 'utf-8', { fatal: true }).decode(data);
  const top: El = { name: '', attrs: {}, kids: [] };
  const open = [top];
  const names = [''];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/g;
  for (const [, cdata, closing, opening, attrs, selfClosing, text, stray] of source.matchAll(token)) {
    const parent = open.at(-1)!;
    // Also catches DOCTYPE, so no entity can be defined.
    if (stray) throw new Error('bad xml');
    if (cdata !== undefined) parent.kids.push(cdata);
    else if (text !== undefined) parent.kids.push(decode(text));
    else if (closing !== undefined) {
      if (open.length < 2 || names.pop() !== closing) throw new Error('bad xml');
      open.pop();
      // Newer Word features come with an older copy beside them. Keep the newer one only.
      if (parent.name === 'AlternateContent') {
        const above = open.at(-1)!;
        above.kids.pop();
        for (const k of kid(parent, 'Choice')?.kids ?? []) above.kids.push(k);
      }
    } else if (opening !== undefined) {
      const el: El = { name: local(opening), attrs: {}, kids: [] };
      for (const [, key, a, b] of attrs!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attrs[local(key!)] = decode(a ?? b!);
      parent.kids.push(el);
      if (!selfClosing) { open.push(el); names.push(opening); }
    }
  }
  if (open.length !== 1) throw new Error('cut off xml');
  return top;
}

export const elements = (e: El | undefined): El[] => e ? e.kids.filter((k): k is El => typeof k !== 'string') : [];
export const all = (e: El | undefined, name: string) => elements(e).filter(k => k.name === name);
export function kid(e: El | undefined, ...path: string[]): El | undefined {
  for (const name of path) e = elements(e).find(k => k.name === name);
  return e;
}
export const val = (e: El | undefined, ...path: string[]) => kid(e, ...path)?.attrs.val;
