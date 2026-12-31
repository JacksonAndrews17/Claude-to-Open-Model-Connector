/** Runs alone in a locked-down process. Bytes in on stdin, one JSON object out on stdout. */
import { Socket } from 'node:net';
import { posix } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';

class NoText extends Error {}

// Libraries print warnings, which would spoil the reply.
for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) console[k] = () => {};
// Nothing here needs the network. This backs up the permission model where it cannot say so.
Socket.prototype.connect = () => { throw new Error('no network'); };
Object.assign(globalThis, { fetch: undefined, WebSocket: undefined, EventSource: undefined });

// ---------- PDF ----------

/** A page with fewer visible characters than this is treated as a picture of a page. */
const MIN_PAGE_CHARS = 16;

async function pdf(bytes: Buffer): Promise<string> {
  // A cut-off file can be partly recovered, which would lose pages without saying so.
  if (!bytes.subarray(0, 1024).includes('%PDF-') || !bytes.subarray(-2048).includes('%%EOF')) throw new Error('not a whole PDF');
  // unpdf carries its own build of pdf.js. Its canvas add-on is optional and is not installed.
  const { getResolvedPDFJS } = await import('unpdf');
  const { getDocument } = await getResolvedPDFJS();
  const doc = await getDocument({
    data: new Uint8Array(bytes), stopAtErrors: true, enableXfa: false, disableFontFace: true,
    useSystemFonts: false, useWorkerFetch: false, useWasm: false, verbosity: 0,
  }).promise;

  const pages: string[] = [];
  let readable = 0;
  let size = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    let text = '';
    for (const item of (await page.getTextContent()).items) {
      if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
    }
    // What was typed into a form is not part of the page text.
    for (const a of await page.getAnnotations()) {
      const value = [a.fieldValue].flat().filter(v => typeof v === 'string' && v && v !== 'Off').join(', ');
      if (a.subtype === 'Widget' && value) text += `\n[Form field: ${value}]`;
    }
    text = text.trim();
    if (text.replace(/\s/g, '').length >= MIN_PAGE_CHARS) readable++;
    else text = `[Page ${n} has no readable text]${text && `\n${text}`}`;
    pages.push(text);
    if ((size += text.length) > 5 * 1024 * 1024) throw new Error('too much text');
    page.cleanup();
  }
  if (!readable) throw new NoText();
  return pages.join('\n\n');
}

// ---------- Zip ----------

const MAX_UNZIPPED = 100 * 1024 * 1024;

/** Reads a zip's list of files. Each part is inflated on request, never past the size it declares. */
function unzip(zip: Buffer): (name: string) => Buffer | undefined {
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
interface El { name: string; attrs: Record<string, string>; kids: (El | string)[] }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (all, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? all);
const local = (name: string) => name.slice(name.indexOf(':') + 1);

function xml(data: Buffer): El {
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

const elements = (e: El | undefined): El[] => e ? e.kids.filter((k): k is El => typeof k !== 'string') : [];
const all = (e: El | undefined, name: string) => elements(e).filter(k => k.name === name);
function kid(e: El | undefined, ...path: string[]): El | undefined {
  for (const name of path) e = elements(e).find(k => k.name === name);
  return e;
}
const val = (e: El | undefined, ...path: string[]) => kid(e, ...path)?.attrs.val;

// ---------- Word ----------
//
// Tracked changes are read as if accepted: inserted text is in, deleted and moved-away
// text is out. Comments are left out. Headers, footers and pictures are not read.

interface Level { start: number; format: string; text: string; restart?: number; legal: boolean; style?: string }

function roman(n: number): string {
  let out = '';
  for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) {
    while (n >= v) { out += s; n -= v; }
  }
  return out;
}
const letters = (n: number) => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.floor((n - 1) / 26) + 1);
const ordinal = (n: number) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

function format(n: number, kind: string): string | undefined {
  if (!(n >= 0 && n <= 10_000)) return undefined;
  switch (kind) {
    case 'decimal': return String(n);
    case 'decimalZero': return String(n).padStart(2, '0');
    case 'lowerLetter': return n ? letters(n) : '0';
    case 'upperLetter': return n ? letters(n).toUpperCase() : '0';
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'ordinal': return ordinal(n);
    case 'none': return '';
    default: return undefined;
  }
}

/** Word keeps automatic numbers outside the text, so they are worked out again here. */
function numbering(numberingXml: El | undefined, stylesXml: El | undefined) {
  const root = kid(numberingXml, 'numbering');
  const styles = new Map(all(kid(stylesXml, 'styles'), 'style').map(s => [s.attrs.styleId!, s]));
  const defaultStyle = [...styles.values()].find(s => s.attrs.type === 'paragraph' && ['1', 'true'].includes(s.attrs.default!))?.attrs.styleId;
  const abstracts = new Map(all(root, 'abstractNum').map(a => [a.attrs.abstractNumId!, a]));
  const nums = new Map(all(root, 'num').map(n => [n.attrs.numId!, n]));
  const counts = new Map<string, number[]>();
  const overridden = new Set<string>();
  let missing = false;

  function fromStyle(id: string | undefined): { numId?: string; ilvl?: string; styles: string[] } {
    const chain: string[] = [];
    let numId: string | undefined;
    let ilvl: string | undefined;
    for (let s = id; s && !chain.includes(s); s = val(styles.get(s), 'basedOn')) {
      chain.push(s);
      numId ??= val(styles.get(s), 'pPr', 'numPr', 'numId');
      ilvl ??= val(styles.get(s), 'pPr', 'numPr', 'ilvl');
    }
    return { numId, ilvl, styles: chain };
  }

  const level = (e: El): Level => ({
    start: Number(val(e, 'start') ?? 0), format: val(e, 'numFmt') ?? 'decimal', text: val(e, 'lvlText') ?? '',
    restart: val(e, 'lvlRestart') === undefined ? undefined : Number(val(e, 'lvlRestart')),
    legal: !!kid(e, 'isLgl') && !['0', 'false'].includes(val(e, 'isLgl')!), style: val(e, 'pStyle'),
  });

  /** The list behind a numId: which counters it uses, its levels and its restarts. */
  function list(numId: string) {
    const num = nums.get(numId);
    let id = val(num, 'abstractNumId');
    let abstract = abstracts.get(id!);
    // A list can borrow its levels from a list style.
    const link = val(abstract, 'numStyleLink');
    if (link) {
      id = val(nums.get(fromStyle(link).numId!), 'abstractNumId');
      abstract = [...abstracts.values()].find(a => val(a, 'styleLink') === link) ?? abstracts.get(id!);
      id = abstract?.attrs.abstractNumId;
    }
    if (!abstract) return undefined;
    const levels: (Level | undefined)[] = [];
    for (const l of all(abstract, 'lvl')) levels[Number(l.attrs.ilvl)] = level(l);
    const starts: (number | undefined)[] = [];
    for (const o of all(num, 'lvlOverride')) {
      const i = Number(o.attrs.ilvl);
      const replaced = kid(o, 'lvl');
      if (replaced) levels[i] = level(replaced);
      if (val(o, 'startOverride') !== undefined) starts[i] = Number(val(o, 'startOverride'));
    }
    return { id: id!, levels, starts };
  }

  function label(pPr: El | undefined): string {
    const style = fromStyle(val(pPr, 'pStyle') ?? defaultStyle);
    const numId = val(pPr, 'numPr', 'numId') ?? style.numId;
    if (numId === undefined || numId === '0') return '';
    const found = list(numId);
    if (!found) { missing = true; return ''; }
    const { id, levels, starts } = found;
    const byStyle = levels.findIndex(l => l?.style !== undefined && style.styles.includes(l.style));
    const at = Number(val(pPr, 'numPr', 'ilvl') ?? style.ilvl ?? Math.max(byStyle, 0));
    const here = levels[at];
    if (!here) { missing = true; return ''; }

    const c = counts.get(id) ?? [];
    counts.set(id, c);
    for (let i = 0; i < at; i++) c[i] ??= levels[i]?.start ?? 1;
    const key = `${numId}:${at}`;
    if (starts[at] !== undefined && !overridden.has(key)) { overridden.add(key); c[at] = starts[at]!; }
    else c[at] = c[at] === undefined ? here.start : c[at]! + 1;
    for (let i = at + 1; i < 9; i++) {
      const restart = levels[i]?.restart;
      if (restart === undefined || (restart > 0 && at < restart)) delete c[i];
    }

    if (here.format === 'bullet') return '• ';
    const text = here.text.replace(/%([1-9])/g, (_, d: string) => {
      const i = Number(d) - 1;
      const kind = levels[i]?.format ?? 'decimal';
      const shown = format(c[i] ?? levels[i]?.start ?? 1, here.legal && kind !== 'none' ? 'decimal' : kind);
      if (shown === undefined) missing = true;
      return shown ?? '?';
    });
    return text && `${text} `;
  }

  return { label, lose: () => { missing = true; }, missing: () => missing };
}

function docx(bytes: Buffer): string {
  const part = unzip(bytes);
  const read = (name: string) => { const data = part(name); return data && xml(data); };
  const relations = (name: string) => all(kid(read(name), 'Relationships'), 'Relationship');
  const main = relations('_rels/.rels').find(r => r.attrs.Type?.endsWith('/officeDocument'))?.attrs.Target?.replace(/^\//, '') ?? 'word/document.xml';
  const dir = posix.dirname(main);
  const rels = relations(posix.join(dir, '_rels', `${posix.basename(main)}.rels`));
  const related = (kind: string) => {
    const target = rels.find(r => r.attrs.Type?.endsWith(`/${kind}`))?.attrs.Target;
    return read(!target ? posix.join(dir, `${kind}.xml`) : target.startsWith('/') ? target.slice(1) : posix.join(dir, target));
  };

  const body = kid(read(main), 'document', 'body');
  if (!body) throw new Error('not a Word document');
  const numbers = numbering(related('numbering'), related('styles'));
  const notes: { kind: 'footnote' | 'endnote'; id: string }[] = [];
  let size = 0;
  /** Text of paragraphs whose end was deleted, waiting to join the next one. */
  let carried = '';

  function inline(e: El, out: { text: string; boxes: string[] }): void {
    for (const k of elements(e)) {
      switch (k.name) {
        case 't': out.text += k.kids.filter(x => typeof x === 'string').join(''); break;
        case 'tab': out.text += '\t'; break;
        case 'br': case 'cr': out.text += '\n'; break;
        case 'noBreakHyphen': out.text += '-'; break;
        case 'sym': out.text += '[symbol]'; break;
        case 'pPr': case 'rPr': case 'del': case 'moveFrom': case 'delText': break;
        case 'instrText': if (/^\s*(AUTONUM|LISTNUM)/i.test(String(k.kids[0]))) numbers.lose(); break;
        case 'fldChar': {
          const box = kid(k, 'ffData', 'checkBox');
          if (!box) break;
          const state = kid(box, 'checked') ?? kid(box, 'default');
          out.text += state && !['0', 'false'].includes(state.attrs.val!) ? '[x]' : '[ ]';
          break;
        }
        case 'footnoteReference': case 'endnoteReference': {
          const kind = k.name === 'footnoteReference' ? 'footnote' as const : 'endnote' as const;
          notes.push({ kind, id: k.attrs.id! });
          out.text += `[note ${notes.length}]`;
          break;
        }
        case 'txbxContent': out.boxes.push(...blocks(k)); break;
        default: inline(k, out);
      }
    }
  }

  function paragraph(p: El): string[] {
    const pPr = kid(p, 'pPr');
    const out = { text: '', boxes: [] as string[] };
    inline(p, out);
    if (kid(pPr, 'rPr', 'del') || kid(pPr, 'rPr', 'moveFrom')) {
      carried += out.text;
      return out.boxes;
    }
    const text = carried + out.text;
    carried = '';
    const line = numbers.label(pPr) + text;
    if ((size += line.length) > 5 * 1024 * 1024) throw new Error('too much text');
    return line.trim() ? [line, ...out.boxes] : out.boxes;
  }

  const removed = (e: El | undefined) => !!(kid(e, 'del') ?? kid(e, 'cellDel') ?? kid(e, 'moveFrom'));

  function blocks(e: El): string[] {
    const out: string[] = [];
    for (const k of elements(e)) {
      if (k.name === 'p') out.push(...paragraph(k));
      else if (k.name === 'tr') {
        if (removed(kid(k, 'trPr'))) continue;
        out.push(cells(k).join(' | '));
      } else if (!['del', 'moveFrom', 'sectPr', 'tblPr', 'tblGrid', 'sdtPr'].includes(k.name)) out.push(...blocks(k));
    }
    return out;
  }

  const cells = (e: El): string[] => elements(e).flatMap(k =>
    k.name === 'tc' ? (removed(kid(k, 'tcPr')) ? [] : [blocks(k).join(' / ')])
      : ['sdt', 'sdtContent', 'customXml', 'ins', 'moveTo'].includes(k.name) ? cells(k) : []);

  const lines = blocks(body);
  if (carried) lines.push(carried);

  const stores = { footnote: related('footnotes'), endnote: related('endnotes') };
  // A note can cite another, so the list may grow while it is read.
  for (let i = 0; i < notes.length && i < 10_000; i++) {
    const { kind, id } = notes[i]!;
    const note = all(kid(stores[kind], `${kind}s`), kind).find(n => n.attrs.id === id);
    lines.push(`[note ${i + 1}] ${note ? blocks(note).join(' ').trim() : '(text missing)'}`);
  }

  const text = lines.join('\n');
  if (!text.trim()) throw new NoText();
  return numbers.missing() ? `[Some automatic numbers are missing from this text]\n${text}` : text;
}

// ---------- Run ----------

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const bytes = Buffer.concat(chunks);
let reply: { text: string } | { reason: 'no_text' };
try {
  reply = { text: process.argv[2] === 'pdf' ? await pdf(bytes) : docx(bytes) };
} catch (e) {
  if (!(e instanceof NoText)) process.exit(1);
  reply = { reason: 'no_text' };
}
process.stdout.write(JSON.stringify(reply));
