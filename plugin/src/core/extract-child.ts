/** Runs alone in a locked-down process. Bytes in on stdin, one JSON object out on stdout. */
import { Socket } from 'node:net';
import { posix } from 'node:path';
import type { Job, Reply } from './extract.ts';
import { pdfPage, picture } from './ocr.ts';
import { all, elements, kid, unzip, val, xml } from './office.ts';
import type { El } from './office.ts';

class NoText extends Error {}
class TooLong extends Error {}

const job = JSON.parse(process.argv[2]!) as Job;
/** A space before the JSON, so the parent knows a long scan is still being read. */
const alive = () => process.stdout.write(' ');

// Libraries print warnings, which would spoil the reply.
for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) console[k] = () => {};
// Nothing here needs the network. This backs up the permission model where it cannot say so.
Socket.prototype.connect = () => { throw new Error('no network'); };
Object.assign(globalThis, { fetch: undefined, WebSocket: undefined, EventSource: undefined });

// ---------- PDF ----------

/** A page with fewer visible characters than this is treated as a picture of a page. */
const MIN_PAGE_CHARS = 16;
/** A scan can carry a little typed text, such as a page stamp. With more than this, its text is what another program read from it. */
const STAMP_CHARS = 200;
/** Reading a picture takes about a second a page. */
const MAX_SCAN_PAGES = 40;

async function pdf(bytes: Buffer): Promise<Reply> {
  // A cut-off file can be partly recovered, which would lose pages without saying so.
  if (!bytes.subarray(0, 1024).includes('%PDF-') || !bytes.subarray(-2048).includes('%%EOF')) throw new Error('not a whole PDF');
  // unpdf carries its own build of pdf.js. Its canvas add-on is optional and is not installed.
  const { getResolvedPDFJS, registerImageDecoders } = await import('unpdf');
  registerImageDecoders();
  const { getDocument, OPS } = await getResolvedPDFJS();
  const doc = await getDocument({
    data: new Uint8Array(bytes), stopAtErrors: true, enableXfa: false, disableFontFace: true,
    useSystemFonts: false, useWorkerFetch: false, useWasm: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, verbosity: 0,
  }).promise;
  const [first, last] = job.pages ?? [1, doc.numPages];
  if (first > last || last > doc.numPages) throw new Error('no such page');

  const pages: string[] = [];
  const sizes: (number | null)[] = [];
  let readable = 0, scanned = false, pictures = 0;
  let size = 0;
  for (let n = first; n <= last; n++) {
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
    const chars = text.replace(/\s/g, '').length;
    // If the pictures cannot be looked at, the page counts as a scan: that is the careful guess.
    const seen = await pdfPage(page, OPS).catch(() => undefined);
    const scan = !seen || seen.scan;
    const look = chars < (scan ? STAMP_CHARS : MIN_PAGE_CHARS) && seen?.any;
    scanned ||= scan || !!look;
    sizes.push(look ? null : text.length);
    let words = '';
    if (look && !job.outline) {
      if (++pictures > MAX_SCAN_PAGES) throw new TooLong();
      words = await seen!.read().catch(() => '');
    }
    if (words || chars >= MIN_PAGE_CHARS) readable++;
    text = [text, words].filter(Boolean).join('\n');
    if (!words && chars < (scan ? STAMP_CHARS : MIN_PAGE_CHARS)) text = `[Page ${n} has no readable text]${text && `\n${text}`}`;
    pages.push(text);
    if ((size += text.length) > 5 * 1024 * 1024) throw new Error('too much text');
    page.cleanup();
    alive();
  }
  if (job.outline && sizes.includes(null)) return { text: '', scanned, pages: sizes };
  // A blank page in the middle of a scan is normal, so one part of a file may be empty.
  if (!readable && !job.pages) throw new NoText();
  return { text: pages.join('\n\n'), ...(scanned && { scanned }) };
}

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

async function run(bytes: Buffer): Promise<Reply> {
  switch (job.kind) {
    case 'pdf': return pdf(bytes);
    case 'docx': return { text: docx(bytes) };
    case 'xlsx': case 'xlsm': return { text: (await import('./excel.ts')).xlsx(bytes) };
    case 'eml': return { text: await (await import('./email.ts')).eml(bytes) };
    case 'msg': return { text: (await import('./email.ts')).msg(bytes) };
    case 'png': case 'jpg': case 'jpeg':
      return job.outline ? { text: '', scanned: true, pages: [null] } : { text: await picture(bytes), scanned: true };
  }
}

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
let reply: Reply | { reason: 'no_text' | 'too_long' };
try {
  reply = await run(Buffer.concat(chunks));
  if (!reply.text.trim() && !reply.pages) throw new NoText();
} catch (e) {
  if (!(e instanceof NoText || e instanceof TooLong)) process.exit(1);
  reply = { reason: e instanceof NoText ? 'no_text' : 'too_long' };
}
process.stdout.write(JSON.stringify(reply));
