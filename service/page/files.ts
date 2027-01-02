import { workbook } from '../../src/core/sheets.ts';
import type { Opened } from '../src/work.ts';

/** Turns a file into text, in the browser. What comes out is shown to the person before anything is sent. */
const MAX_FILE = 20 * 1024 * 1024, MAX_PART = 50 * 1024 * 1024, MAX_BOOK = 100 * 1024 * 1024;
/** A message the person can act on. */
export class Say extends Error {}

/** Parts of a zip, such as the body of a Word file. */
async function part(zip: DataView<ArrayBuffer>, want: RegExp): Promise<{ name: string; data: Uint8Array<ArrayBuffer> }[]> {
  let end = zip.byteLength - 22;
  while (end >= 0 && zip.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Say("That file couldn't be read. It may be damaged or locked with a password.");
  const out: { name: string; data: Uint8Array<ArrayBuffer> }[] = [], name8 = new TextDecoder();
  let total = 0;
  let at = zip.getUint32(end + 16, true);
  for (let n = zip.getUint16(end + 10, true); n > 0; n--) {
    const method = zip.getUint16(at + 10, true), packed = zip.getUint32(at + 20, true), size = zip.getUint32(at + 24, true), nameLength = zip.getUint16(at + 28, true), local = zip.getUint32(at + 42, true);
    const name = name8.decode(new Uint8Array(zip.buffer, at + 46, nameLength));
    if (want.test(name)) {
      if (size > MAX_PART || (total += size) > MAX_BOOK) throw new Say('That file is too large for this page.');
      const start = local + 30 + zip.getUint16(local + 26, true) + zip.getUint16(local + 28, true);
      const body = new Blob([new Uint8Array(zip.buffer, start, packed)]).stream();
      const reader = (method === 8 ? body.pipeThrough(new DecompressionStream('deflate-raw')) : body).getReader(), data = new Uint8Array(size);
      // Never unpacks more than the file said it would.
      let got = 0;
      for (let r; !(r = await reader.read()).done; got += r.value.length) { if (got + r.value.length > size) throw new Say("That file couldn't be read. It may be damaged."); data.set(r.value, got) }
      out.push({ name, data });
    }
    at += 46 + nameLength + zip.getUint16(at + 30, true) + zip.getUint16(at + 32, true);
  }
  return out;
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function wordText(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Say("That Word file couldn't be read.");
  let out = '';
  const walk = (e: Element) => {
    for (const k of e.children) {
      if (k.localName === 'Fallback') continue; // Newer Word features come with an older copy beside them.
      if (k.namespaceURI !== W) { walk(k); continue }
      if (k.localName === 't') out += k.textContent;
      else if (k.localName === 'tab') out += '\t';
      else if (k.localName === 'br' || k.localName === 'cr') out += '\n';
      else if (k.localName === 'noBreakHyphen') out += '-';
      else if (k.localName === 'del' || k.localName === 'pPr' || k.localName === 'rPr') continue;
      else if (k.localName === 'tc') { const from = out.length; walk(k); out = `${out.slice(0, from)}${out.slice(from).trim().replace(/\n+/g, ' ')}\t` }
      else if (k.localName === 'tr') { walk(k); out = out.replace(/\t$/, '\n') }
      else { walk(k); if (k.localName === 'p') out += '\n' }
    }
  };
  walk(doc.documentElement);
  return out.trim();
}

/** Scanned pages in one file. Each takes several seconds. */
const MOST_SCANS = 30, PHOTO_SIDE = 3600;
let reader: Worker | undefined;
/** The words in a picture, or '' if none can be trusted. `going` turns false when the person stops. */
async function words(canvas: HTMLCanvasElement, going: () => boolean): Promise<string> {
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height), w = reader ??= new Worker('/reader.js', { type: 'module' });
  return new Promise((yes, no) => {
    const end = () => { clearInterval(watch); w.onmessage = w.onerror = null }, drop = (e: Error) => { end(); w.terminate(); reader = undefined; no(e) };
    const watch = setInterval(() => { if (!going()) drop(new Say('Stopped.')) }, 200);
    w.onerror = () => drop(new Say("The part that reads scans couldn't start."));
    w.onmessage = ({ data }: MessageEvent<{ text?: string; error?: string }>) => data.error ? drop(new Say(data.error === 'download' ? "The part that reads scans couldn't be downloaded. Check your connection and try again." : "That picture couldn't be read.")) : (end(), yes(data.text!));
    w.postMessage({ image }, [image.data.buffer]);
  });
}
/** The reader keeps about 200 MB of memory, which the other models need next. */
const close = () => { reader?.terminate(); reader = undefined };
async function photo(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Say("This browser can't open that picture. Save it as JPEG or PNG first.") });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height)), canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) }), on = canvas.getContext('2d')!;
  on.fillStyle = '#fff'; on.fillRect(0, 0, canvas.width, canvas.height); on.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  return canvas;
}
const NO_WORDS = "No clear words were found in that picture. A sharper photo, taken straight from above, can help. Handwriting can't be read.";
const bare = (t: string) => t.replace(/\s/g, '').length;

/** `step` is told about each page of a scan, because those take a while. */
export async function read(file: File, step: (page: number, of: number) => void = () => {}, going: () => boolean = () => true): Promise<Opened> {
  if (file.size > MAX_FILE) throw new Say('That file is over 20 MB. Halfdoor for your computer can take larger ones.');
  const bytes = await file.arrayBuffer(), view = new DataView(bytes), first = bytes.byteLength > 4 ? view.getUint32(0) : 0;
  let text: string;
  if (first === 0x25504446) { // %PDF
    const { openPdf } = await import('./pdf.ts');
    const pdf = await openPdf(new Uint8Array(bytes)).catch(() => { throw new Say("That PDF couldn't be read. It may be locked with a password.") });
    const pages = [...pdf.pages], scans = pages.flatMap((t, i) => bare(t) < 20 ? [i] : []);
    if (scans.length > MOST_SCANS) throw new Say(`That file has ${scans.length} scanned pages, and this page reads ${MOST_SCANS} at most. Halfdoor for your computer reads longer scans.`);
    let scanned = false;
    try { for (const [n, i] of scans.entries()) { step(n + 1, scans.length); const t = await words(await pdf.draw(i), going); if (t) { pages[i] = t; scanned = true } } } finally { close() }
    if (!pages.some(bare)) throw new Say(NO_WORDS);
    return { text: pages.join('\n\n'), pages, scanned };
  }
  if (first >>> 16 === 0xffd8 || first === 0x89504e47 || first === 0x52494646 || /^image\//.test(file.type)) {
    step(1, 1);
    try { text = await words(await photo(file), going) } finally { close() }
    if (!text) throw new Say(NO_WORDS);
    return { text, scanned: true };
  }
  if (first === 0x504b0304) {
    const parts = await part(view, /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$|^_rels\/\.rels$|^xl\/(?:_rels\/)?[^/]+\.(?:xml|rels)$|^xl\/worksheets\/[^/]+\.xml$/);
    if (parts.some(p => p.name.startsWith('xl/'))) {
      const found = new Map(parts.map(p => [p.name, p.data]));
      try { text = workbook(name => found.get(name), true) } catch (e) {
        throw new Say((e as Error).message === 'too much text' ? 'That spreadsheet is too large for this page. Halfdoor for your computer can take it.' : "That spreadsheet couldn't be read. Saving it again as an Excel file or as CSV can help.");
      }
      if (!text) throw new Say('That spreadsheet has no cells with text in them.');
      return { text };
    }
    if (!parts.some(p => p.name === 'word/document.xml')) throw new Say('This page reads Word, Excel, PDF, text and pictures of pages.');
    const order = (n: string) => n.includes('header') ? 0 : n.includes('document') ? 1 : 2;
    text = parts.sort((a, b) => order(a.name) - order(b.name)).map(p => wordText(new TextDecoder().decode(p.data))).filter(Boolean).join('\n\n');
  } else {
    const wide = first >>> 16 === 0xfffe ? 'utf-16le' : first >>> 16 === 0xfeff ? 'utf-16be' : undefined;
    if (wide) text = new TextDecoder(wide).decode(bytes);
    else try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1252').decode(bytes) }
    if (text.includes('\0')) throw new Say('This page reads Word, Excel, PDF, text and pictures of pages. An older .xls file has to be saved as .xlsx first.');
  }
  if (!text.trim()) throw new Say('That file has no text in it.');
  return { text };
}
