/** Reading zip, for Word and Excel files. Only used inside the locked-down process. */
import { crc32, inflateRawSync } from 'node:zlib';

export { all, elements, kid, val, xml } from './xml.ts';
export type { El } from './xml.ts';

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
