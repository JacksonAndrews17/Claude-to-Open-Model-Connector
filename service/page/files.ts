/** Turns a file into text, in the browser. What comes out is shown to the person before anything is sent. */
const MAX_FILE = 20 * 1024 * 1024, MAX_PART = 50 * 1024 * 1024;
/** A message the person can act on. */
export class Say extends Error {}

/** One part of a zip, such as the body of a Word file. */
async function part(zip: DataView<ArrayBuffer>, want: RegExp): Promise<{ name: string; text: string }[]> {
  let end = zip.byteLength - 22;
  while (end >= 0 && zip.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Say("That Word file couldn't be read.");
  const out: { name: string; text: string }[] = [], name8 = new TextDecoder();
  let at = zip.getUint32(end + 16, true);
  for (let n = zip.getUint16(end + 10, true); n > 0; n--) {
    const method = zip.getUint16(at + 10, true), packed = zip.getUint32(at + 20, true), size = zip.getUint32(at + 24, true), nameLength = zip.getUint16(at + 28, true), local = zip.getUint32(at + 42, true);
    const name = name8.decode(new Uint8Array(zip.buffer, at + 46, nameLength));
    if (want.test(name)) {
      if (size > MAX_PART) throw new Say('That file is too large for this page.');
      const start = local + 30 + zip.getUint16(local + 26, true) + zip.getUint16(local + 28, true);
      const body = new Blob([new Uint8Array(zip.buffer, start, packed)]).stream();
      const text = await new Response(method === 8 ? body.pipeThrough(new DecompressionStream('deflate-raw')) : body).text();
      out.push({ name, text });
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

export async function read(file: File): Promise<string> {
  if (file.size > MAX_FILE) throw new Say('That file is over 20 MB. Halfdoor for your computer can take larger ones.');
  const bytes = await file.arrayBuffer(), view = new DataView(bytes), first = bytes.byteLength > 4 ? view.getUint32(0) : 0;
  let text: string;
  if (first === 0x25504446) { // %PDF
    const { pdfText } = await import('./pdf.ts');
    try { text = await pdfText(new Uint8Array(bytes)) } catch { throw new Say("That PDF couldn't be read. It may be locked with a password.") }
    if (text.replace(/\s/g, '').length < 20) throw new Say("That PDF looks like a scan, so it has no text to read here. Halfdoor for your computer reads scans.");
  } else if (first === 0x504b0304) {
    const parts = await part(view, /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/);
    if (!parts.some(p => p.name === 'word/document.xml')) throw new Say("This page reads Word, PDF and text files. For a spreadsheet, save it as CSV first.");
    const order = (n: string) => n.includes('header') ? 0 : n.includes('document') ? 1 : 2;
    text = parts.sort((a, b) => order(a.name) - order(b.name)).map(p => wordText(p.text)).filter(Boolean).join('\n\n');
  } else {
    const wide = first >>> 16 === 0xfffe ? 'utf-16le' : first >>> 16 === 0xfeff ? 'utf-16be' : undefined;
    if (wide) text = new TextDecoder(wide).decode(bytes);
    else try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1252').decode(bytes) }
    if (text.includes('\0')) throw new Say('This page reads Word, PDF and text files.');
  }
  if (!text.trim()) throw new Say('That file has no text in it.');
  return text;
}
