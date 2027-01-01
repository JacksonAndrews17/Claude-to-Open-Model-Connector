/** Writes a plain Word file from text with a little Markdown in it: headings, bullets, bold and italic. */
import { crc32, deflateRawSync } from 'node:zlib';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
export const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const TYPES = 'application/vnd.openxmlformats-officedocument';
export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** XML cannot hold most control characters or half a surrogate pair at all, so those are dropped. */
export const esc = (s: string) => s.replace(/(?![\t\n])\p{Cc}|\p{Cs}|[\ufffe\uffff]/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const run = (text: string, style = '') => text.split(/(\n|\t)/).filter(Boolean).map(t =>
  `<w:r>${style && `<w:rPr>${style}</w:rPr>`}${t === '\n' ? '<w:br/>' : t === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${esc(t)}</w:t>`}</w:r>`).join('');

/** A gap left by a template. Marked, so that nobody sends a letter with one in it unseen. */
const GAP = /(\{\{[^{}\n]{1,80}\}\})/;
const withGaps = (text: string, style = '') => text.split(GAP).map((t, i) => run(t, i % 2 ? `${style}<w:highlight w:val="yellow"/>` : style)).join('');

const runs = (text: string) => text.split(/(\*\*(?=\S)[^*]*[^*\s]\*\*|(?<![*\p{L}\p{N}])\*(?=\S)[^*\n]*[^*\s]\*(?![*\p{L}\p{N}]))/u).map((t, i) =>
  i % 2 === 0 ? withGaps(t) : t.startsWith('**') ? withGaps(t.slice(2, -2), '<w:b/>') : withGaps(t.slice(1, -1), '<w:i/>')).join('');

const para = (body: string, props = '') => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${body}</w:p>`;

function paragraphs(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).flatMap(block => {
    const out: string[] = [];
    let plain: string[] = [];
    const flush = () => { if (plain.length) out.push(para(runs(plain.join('\n')))); plain = [] };
    for (const line of block.split('\n')) {
      const heading = /^(#{1,3}) +(.+)$/.exec(line), bullet = /^\s*[-*•] +(.+)$/.exec(line);
      if (!heading && !bullet) { plain.push(line); continue }
      flush();
      if (heading) out.push(para(runs(heading[2]!), `<w:pStyle w:val="Heading${heading[1]!.length}"/>`));
      else out.push(para(run('•\t') + runs(bullet![1]!), '<w:tabs><w:tab w:val="left" w:pos="360"/></w:tabs><w:ind w:left="360" w:hanging="360"/>'));
    }
    flush();
    return out;
  });
}

const STYLES = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>`
  + '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + [32, 28, 24].map((size, i) => `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`).join('')
  + '</w:styles>';

/** A zip of text files, which is what every Office file is. */
export function zip(files: [string, string][]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text), packed = deflateRawSync(raw), title = Buffer.from(name);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(8, 4);
    shared.writeUInt16LE(0x21, 8); // 1 January 1980: the real time is on the file itself.
    shared.writeUInt32LE(crc32(raw), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(raw.length, 18);
    shared.writeUInt16LE(title.length, 22);
    const local = Buffer.from('PK\x03\x04', 'latin1'), head = Buffer.from('PK\x01\x02\x14\0', 'latin1'), tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    parts.push(local, shared, title, packed);
    central.push(head, shared, tail, title);
    offset += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** The part that holds a note in the file's custom properties, under the same name stamp_copy uses. */
export const noteParts = (note: string | undefined) => ({
  type: note ? `<Override PartName="/docProps/custom.xml" ContentType="${TYPES}.custom-properties+xml"/>` : '',
  rel: note ? `<Relationship Id="rId2" Type="${REL}/custom-properties" Target="docProps/custom.xml"/>` : '',
  files: (note ? [['docProps/custom.xml', `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="AIAssistance"><vt:lpwstr>${esc(note)}</vt:lpwstr></property></Properties>`]] : []) as [string, string][],
});

/** Several texts each start on a page of their own. */
export function docx(text: string | readonly string[], note?: string): Buffer {
  const extra = noteParts(note), body = [text].flat().map(t => paragraphs(t).join('')).join(para('<w:r><w:br w:type="page"/></w:r>'));
  const files: [string, string][] = [
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/word/document.xml" ContentType="${TYPES}.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${TYPES}.wordprocessingml.styles+xml"/>`
      + `${extra.type}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>`
      + `${extra.rel}</Relationships>`],
    ['word/_rels/document.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['word/styles.xml', STYLES],
    ['word/document.xml', `${HEAD}<w:document ${W}><w:body>${body}<w:sectPr><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ...extra.files,
  ];
  return zip(files);
}
