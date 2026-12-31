/**
 * Runs alone in a locked-down process. The original bytes come in on stdin. Out on stdout goes one
 * line of JSON, followed by the stamped bytes when it says ok.
 */
import { createRequire } from 'node:module';
import { Socket } from 'node:net';
import { posix } from 'node:path';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import type * as PdfLib from '@cantoo/pdf-lib';

export type Refusal = 'signed' | 'encrypted' | 'xfa' | 'unreadable';
class Refused extends Error {
  readonly reason: Refusal;
  constructor(reason: Refusal) { super(reason); this.reason = reason; }
}
const bad = () => new Refused('unreadable');

// Libraries print warnings, which would spoil the reply.
for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) console[k] = () => {};
// Nothing here needs the network. This backs up the permission model where it cannot say so.
Socket.prototype.connect = () => { throw new Error('no network'); };
Object.assign(globalThis, { fetch: undefined, WebSocket: undefined, EventSource: undefined });

const [kind, setting, line, pdfLibPath] = process.argv.slice(2) as [string, 'visible' | 'properties', string, string];

// ---------- PDF ----------

async function pdf(bytes: Buffer): Promise<Uint8Array> {
  // A cut-off file can be partly recovered, which would lose pages without saying so.
  if (!bytes.subarray(0, 1024).includes('%PDF-') || !bytes.subarray(-2048).includes('%%EOF')) throw bad();
  if (/\/ByteRange\s*\[/.test(bytes.toString('latin1'))) throw new Refused('signed');
  const lib = createRequire(import.meta.url)(pdfLibPath) as typeof PdfLib;
  const { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFStream, StandardFonts } = lib;
  let doc: PdfLib.PDFDocument;
  try {
    // An incremental update: the original bytes stay as they are and the changes are added after them.
    doc = await PDFDocument.load(new Uint8Array(bytes), { forIncrementalUpdate: true, updateMetadata: false, throwOnInvalidObject: true });
  } catch {
    // Scrambled objects fail to parse first, so ask again the lenient way whether it is encrypted.
    const why = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false }).then(() => '', (e: Error) => e.message);
    throw /encrypted/i.test(why) ? new Refused('encrypted') : bad();
  }
  if (doc.isEncrypted) throw new Refused('encrypted');

  const name = (n: string) => PDFName.of(n);
  const signed = (o: unknown, depth: number): boolean => {
    if (depth > 20) return false;
    if (o instanceof PDFStream) return signed(o.dict, depth + 1);
    if (o instanceof PDFArray) return o.asArray().some(v => signed(v, depth + 1));
    if (!(o instanceof PDFDict)) return false;
    if (o.has(name('ByteRange')) || o.get(name('FT')) === name('Sig') || o.get(name('Type')) === name('Sig')) return true;
    return o.values().some(v => signed(v, depth + 1));
  };
  if (doc.context.enumerateIndirectObjects().some(([, o]) => signed(o, 0))) throw new Refused('signed');

  if (setting === 'visible') {
    const form = doc.catalog.lookup(name('AcroForm'));
    // A viewer draws an XFA form from its own description, so an added page might never be shown.
    if (form instanceof PDFDict && form.has(name('XFA'))) throw new Refused('xfa');
    // A new page, so the line cannot land on top of anything.
    const last = doc.getPage(doc.getPageCount() - 1);
    const box = last.getCropBox();
    const turned = last.getRotation().angle % 180 !== 0;
    const width = Math.max(turned ? box.height : box.width, 200), height = Math.max(turned ? box.width : box.height, 100);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = Math.min(11, (width - 40) / font.widthOfTextAtSize(line, 1));
    doc.addPage([width, height]).drawText(line, { x: 20, y: height - 50, size, font });
  } else {
    const info = (doc as unknown as { getInfoDict(): PdfLib.PDFDict }).getInfoDict();
    let key = 'AIAssistance';
    for (let n = 2; info.has(name(key)); n++) key = `AIAssistance${n}`;
    info.set(name(key), PDFHexString.fromText(line));
    const ref = doc.context.trailerInfo.Info;
    if (ref instanceof lib.PDFRef) doc.context.snapshot!.markRefForSave(ref);
  }
  return doc.commit();
}

// ---------- Zip ----------

const MAX_UNZIPPED = 100 * 1024 * 1024;

interface Entry { name: string; rawName: Buffer; flags: number; method: number; time: number; crc: number; size: number; inner: number; outer: number; packed: Buffer }

function unzip(zip: Buffer): Entry[] {
  let end = zip.length - 22;
  while (end >= 0 && !(zip.readUInt32LE(end) === 0x06054b50 && end + 22 + zip.readUInt16LE(end + 20) === zip.length)) end--;
  if (end < 0) throw bad();
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw bad();
  const entries: Entry[] = [];
  const names = new Set<string>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw bad();
    const nameLength = zip.readUInt16LE(at + 28);
    const rawName = zip.subarray(at + 46, at + 46 + nameLength);
    const name = rawName.toString('utf8');
    const flags = zip.readUInt16LE(at + 8), packedSize = zip.readUInt32LE(at + 20), size = zip.readUInt32LE(at + 24), local = zip.readUInt32LE(at + 42);
    // Two files with one name would let different programs see different documents.
    if (names.has(name) || (total += size) > MAX_UNZIPPED) throw bad();
    names.add(name);
    if (flags & 1) throw new Refused('encrypted');
    if (zip.readUInt32LE(local) !== 0x04034b50) throw bad();
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (start + packedSize > zip.length) throw bad();
    entries.push({
      name, rawName, flags, method: zip.readUInt16LE(at + 10), time: zip.readUInt32LE(at + 12), crc: zip.readUInt32LE(at + 16), size,
      inner: zip.readUInt16LE(at + 36), outer: zip.readUInt32LE(at + 38), packed: zip.subarray(start, start + packedSize),
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** Writes the entries back. Unchanged ones keep their compressed bytes exactly. */
function rezip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(e.flags & 0x0800, 2);
    shared.writeUInt16LE(e.method, 4);
    shared.writeUInt32LE(e.time, 6);
    shared.writeUInt32LE(e.crc, 10);
    shared.writeUInt32LE(e.packed.length, 14);
    shared.writeUInt32LE(e.size, 18);
    shared.writeUInt16LE(e.rawName.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(0x04034b50);
    const head = Buffer.alloc(6), tail = Buffer.alloc(14);
    head.writeUInt32LE(0x02014b50);
    head.writeUInt16LE(20, 4);
    tail.writeUInt16LE(e.inner, 4);
    tail.writeUInt32LE(e.outer, 6);
    tail.writeUInt32LE(offset, 10);
    parts.push(local, shared, e.rawName, e.packed);
    central.push(head, shared, tail, e.rawName);
    offset += 30 + e.rawName.length + e.packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

// ---------- XML ----------
//
// Parts are edited in place as text, so everything not added stays exactly as it was.

interface Tag { name: string; local: string; attrs: Record<string, string>; depth: number; at: number; end: number; close: number }

/** Every element with where it starts, where its opening tag ends and where its closing tag starts. */
function tags(source: string): Tag[] {
  const out: Tag[] = [], open: Tag[] = [];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<[^<]?/g;
  for (const m of source.matchAll(token)) {
    const [all, closing, name, attrs, selfClosing] = m;
    if (closing !== undefined) {
      const tag = open.pop();
      if (tag?.name !== closing) throw bad();
      tag.close = m.index;
    } else if (name !== undefined) {
      const tag: Tag = { name, local: name.slice(name.indexOf(':') + 1), attrs: {}, depth: open.length, at: m.index, end: m.index + all.length, close: -1 };
      for (const [, key, a, b] of attrs!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) tag.attrs[key!] = a ?? b!;
      out.push(tag);
      if (!selfClosing) open.push(tag);
    // Anything else starting with "<" is broken, or a DOCTYPE.
    } else if (!all.startsWith('<!--') && !all.startsWith('<![CDATA[') && !all.startsWith('<?')) throw bad();
  }
  if (open.length || !out.length) throw bad();
  return out;
}

/** Adds `child` as the last thing inside the root element. */
function appendToRoot(source: string, child: (prefix: string) => string): string {
  const root = tags(source)[0]!;
  const prefix = root.name.slice(0, root.name.length - root.local.length);
  if (root.close >= 0) return source.slice(0, root.close) + child(prefix) + source.slice(root.close);
  const openTag = source.slice(root.at, root.end).replace(/\/>$/, '>');
  return `${source.slice(0, root.at)}${openTag}${child(prefix)}</${root.name}>${source.slice(root.end)}`;
}

// ---------- Word ----------

const VT = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function docx(bytes: Buffer): Buffer {
  // A password-protected Word file is not a zip but an old-style container.
  if (bytes.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) throw new Refused('encrypted');
  const entries = unzip(bytes);
  if (entries.some(e => /^\/?_xmlsignatures\//i.test(e.name))) throw new Refused('signed');
  const find = (name: string) => entries.find(e => e.name === name);
  const read = (name: string): string | undefined => {
    const e = find(name);
    if (!e) return undefined;
    const data = e.method === 0 ? e.packed : e.method === 8 ? inflateRawSync(e.packed, { maxOutputLength: e.size || 1 }) : undefined;
    if (!data || data.length !== e.size || crc32(data) !== e.crc) throw bad();
    // ignoreBOM keeps a byte order mark in the text, so it is written back.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  };
  const need = (name: string) => { const s = read(name); if (s === undefined) throw bad(); return s; };
  const write = (name: string, text: string) => {
    const data = Buffer.from(text), packed = deflateRawSync(data);
    const changed = { method: 8, crc: crc32(data), size: data.length, packed };
    const old = find(name);
    if (old) Object.assign(old, changed);
    else entries.push({ name, rawName: Buffer.from(name), flags: 0, time: 0x00210000, inner: 0, outer: 0, ...changed });
  };

  const types = need('[Content_Types].xml');
  const rels = need('_rels/.rels');
  if (/digital-signature/i.test(types + rels)) throw new Refused('signed');
  const relations = tags(rels).filter(t => t.local === 'Relationship');
  const target = (type: string) => relations.find(r => r.attrs.Type?.endsWith(type))?.attrs.Target?.replace(/^\//, '');
  const main = posix.normalize(target('/officeDocument') ?? 'word/document.xml');
  const document = need(main);
  const all = tags(document);
  const body = all.find(t => t.depth === 1 && t.local === 'body');
  if (all[0]!.local !== 'document' || !body || body.close < 0) throw bad();

  if (setting === 'visible') {
    const w = body.name.slice(0, body.name.length - 4);
    const sections = all.filter(t => t.depth === 2 && t.local === 'sectPr' && t.at > body.at && t.at < body.close);
    const at = sections.at(-1)?.at ?? body.close;
    write(main, `${document.slice(0, at)}<${w}p><${w}r><${w}t>${line}</${w}t></${w}r></${w}p>${document.slice(at)}`);
    return rezip(entries);
  }

  const part = posix.normalize(target('/custom-properties') ?? 'docProps/custom.xml');
  let custom = read(part)
    ?? `${HEADER}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="${VT}"/>`;
  const present = tags(custom).filter(t => t.local === 'property');
  const taken = new Set(present.map(t => t.attrs.name?.toLowerCase()));
  let name = 'AIAssistance';
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `AIAssistance ${n}`;
  const pid = Math.max(1, ...present.map(t => Number(t.attrs.pid) || 0)) + 1;
  custom = appendToRoot(custom, p => `<${p}property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${pid}" name="${name}">`
    + `<vt:lpwstr xmlns:vt="${VT}">${line}</vt:lpwstr></${p}property>`);
  write(part, custom);

  const overrides = tags(types).filter(t => t.local === 'Override');
  if (!overrides.some(t => t.attrs.PartName?.toLowerCase() === `/${part}`.toLowerCase())) {
    write('[Content_Types].xml', appendToRoot(types, p =>
      `<${p}Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>`));
  }
  if (target('/custom-properties') === undefined) {
    const ids = new Set(relations.map(r => r.attrs.Id));
    let n = 1;
    while (ids.has(`rId${n}`)) n++;
    const type = target('/officeDocument') !== undefined && rels.includes('purl.oclc.org')
      ? 'http://purl.oclc.org/ooxml/officeDocument/relationships/custom-properties'
      : 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties';
    write('_rels/.rels', appendToRoot(rels || `<Relationships xmlns="${PACKAGE}/relationships"/>`,
      p => `<${p}Relationship Id="rId${n}" Type="${type}" Target="${part}"/>`));
  }
  return rezip(entries);
}

// ---------- Run ----------

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const input = Buffer.concat(chunks);
try {
  const out = kind === 'pdf' ? await pdf(input) : docx(input);
  process.stdout.write('{"ok":true}\n');
  process.stdout.write(out);
} catch (e) {
  process.stdout.write(`${JSON.stringify({ reason: e instanceof Refused ? e.reason : 'unreadable' })}\n`);
}
