import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { Config } from '../src/contract/config.ts';
import { confirmSource } from '../src/core/confirm.ts';
import { extract } from '../src/core/extract.ts';
import { createSources } from '../src/core/sources.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-extract-')));
after(() => rmSync(tmp, { recursive: true, force: true }));

// ---------- fixtures ----------

/** A page is a list of text lines, or null for a page that only holds a picture. */
function pdf(pages: (string[] | null)[], extra: { field?: string; openAction?: string } = {}): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const stream = (dict: string, data: string) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
  add(''); add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const image = add(stream('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', '\x80'));
  const field = extra.field ? add(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (${extra.field}) /Rect [72 100 300 120] >>`) : 0;
  const kids = pages.map((lines, n) => {
    const content = add(stream('', lines
      ? `BT /F1 12 Tf 72 720 Td ${lines.map(l => `(${l}) Tj 0 -16 Td`).join(' ')} ET`
      : 'q 500 0 0 700 50 50 cm /Im1 Do Q'));
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R `
      + `/Resources << /Font << /F1 ${font} 0 R >> /XObject << /Im1 ${image} 0 R >> >> ${n === 0 && field ? `/Annots [${field} 0 R]` : ''} >>`);
  });
  objects[0] = `<< /Type /Catalog /Pages 2 0 R ${extra.openAction ? `/OpenAction << /S /JavaScript /JS (${extra.openAction}) >>` : ''} >>`;
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] >>`;
  let out = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}

function zip(files: Record<string, string | Buffer>, declared: Record<string, number> = {}): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = Buffer.from(body), packed = deflateRawSync(data), n = Buffer.from(name);
    const size = declared[name] ?? data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(size, 22);
    local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(data), 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, n, packed); central.push(entry, n);
    offset += 30 + n.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const x = (tag: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?><w:${tag} ${W}>${body}</w:${tag}>`;
const run = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (t: string, pPr = '') => `<w:p><w:pPr>${pPr}</w:pPr>${run(t)}</w:p>`;
const num = (numId: number, ilvl: number) => `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`;
const lvl = (ilvl: number, fmt: string, text: string, more = '') =>
  `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/>${more}</w:lvl>`;
const docx = (body: string, parts: Record<string, string> = {}) =>
  zip({ 'word/document.xml': x('document', `<w:body>${body}</w:body>`), ...parts });

const numberingXml = x('numbering',
  `<w:abstractNum w:abstractNumId="0">${lvl(0, 'decimal', '%1.')}${lvl(1, 'lowerLetter', '(%2)')}${lvl(2, 'lowerRoman', '(%3)')}</w:abstractNum>`
  + `<w:abstractNum w:abstractNumId="1">${lvl(0, 'upperRoman', 'Article %1')}${lvl(1, 'decimal', '%1.%2', '<w:isLgl/>')}</w:abstractNum>`
  + `<w:abstractNum w:abstractNumId="2">${lvl(0, 'chicago', '%1')}</w:abstractNum>`
  + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>'
  + '<w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="7"/></w:lvlOverride></w:num>'
  + '<w:num w:numId="4"><w:abstractNumId w:val="2"/></w:num>');
const stylesXml = x('styles',
  `<w:style w:type="paragraph" w:styleId="Clause"><w:pPr>${num(2, 0)}</w:pPr></w:style>`
  + '<w:style w:type="paragraph" w:styleId="Sub"><w:basedOn w:val="Clause"/><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr></w:style>');
const lists = { 'word/numbering.xml': numberingXml, 'word/styles.xml': stylesXml };

const rejects = (bytes: Buffer, kind: 'pdf' | 'docx', match = /could not be read/) =>
  assert.rejects(extract(bytes, kind), { code: 'unreadable_file', message: match });

// ---------- PDF ----------

test('pdf text, and a form value', async () => {
  const text = await extract(pdf([['This agreement ends after ninety days.', 'Notice must be written.'], ['Second page of the agreement.']], { field: 'Invented Person' }), 'pdf');
  assert.match(text, /ninety days\.\s+Notice must be written\./);
  assert.match(text, /\[Form field: Invented Person\]/);
  assert.match(text, /Second page/);
  assert.doesNotMatch(text, /no readable text/);
});

test('a scan has no text, and says so', async () => {
  await rejects(pdf([null, null]), 'pdf', /looks like a scan/);
});

test('a mixed pdf marks the pages without text', async () => {
  const text = await extract(pdf([['The first page has real words.'], null, ['The third page has real words.']]), 'pdf');
  assert.equal(text, 'The first page has real words.\n\n[Page 2 has no readable text]\n\nThe third page has real words.');
});

test('a script in a pdf does nothing', async () => {
  const text = await extract(pdf([['An ordinary page of words here.']], { openAction: 'app.alert\\(1\\)' }), 'pdf');
  assert.equal(text, 'An ordinary page of words here.');
});

test('cut off, wrong and junk files', async () => {
  const good = pdf([['The first page has real words.']]);
  const word = docx(p('Hello there'));
  await rejects(good.subarray(0, good.length - 60), 'pdf');
  await rejects(word, 'pdf');
  await rejects(good, 'docx');
  await rejects(word.subarray(0, word.length - 30), 'docx');
  await rejects(Buffer.from('%PDF-1.7\nnonsense\n%%EOF'), 'pdf');
  await rejects(zip({ 'xl/workbook.xml': '<a/>' }), 'docx');
  await rejects(zip({ 'word/document.xml': x('document', '<w:body>').slice(0, -20) }), 'docx');
  await rejects(zip({ 'word/document.xml': '<!DOCTYPE d [<!ENTITY a "b">]><d>&a;</d>' }), 'docx');
  await rejects(docx(''), 'docx', /no readable text/);
});

// ---------- Word ----------

test('automatic numbers are rebuilt', async () => {
  const text = await extract(docx([
    p('Term', num(1, 0)), p('Renewal', num(1, 1)), p('Notice', num(1, 1)), p('By post', num(1, 2)),
    p('Fees', num(1, 0)), p('Late', num(1, 1)), p('Restarted', num(3, 0)), p('Next', num(1, 0)),
    p('Definitions', '<w:pStyle w:val="Clause"/>'), p('Words', '<w:pStyle w:val="Sub"/>'), p('No list', num(0, 0)),
  ].join(''), lists), 'docx');
  assert.deepEqual(text.split('\n'), [
    '1. Term', '(a) Renewal', '(b) Notice', '(i) By post', '2. Fees', '(a) Late', '7. Restarted', '8. Next',
    'Article I Definitions', '1.1 Words', 'No list',
  ]);
});

test('numbers that cannot be rebuilt are announced', async () => {
  for (const file of [docx(p('Odd', num(4, 0)), lists), docx(p('Lost', num(1, 0)))]) {
    assert.match(await extract(file, 'docx'), /^\[Some automatic numbers are missing from this text\]\n/);
  }
});

test('tracked changes, comments, tables and footnotes', async () => {
  const body = `<w:p>${run('Pay within ')}<w:del><w:r><w:delText>ten</w:delText></w:r></w:del><w:ins>${run('thirty')}</w:ins>`
    + `<w:commentRangeStart w:id="0"/>${run(' days.')}<w:r><w:commentReference w:id="0"/></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`
    + `<w:p><w:pPr>${num(1, 0)}<w:rPr><w:del/></w:rPr></w:pPr><w:del><w:r><w:delText>Removed clause</w:delText></w:r></w:del></w:p>`
    + p('Kept clause &amp; more', num(1, 0))
    + `<w:tbl><w:tr><w:tc>${p('Item')}</w:tc><w:tc>${p('Price')}</w:tc></w:tr>`
    + `<w:tr><w:trPr><w:del/></w:trPr><w:tc>${p('Gone')}</w:tc></w:tr><w:tr><w:tc>${p('Desk')}</w:tc><w:tc>${p('40')}</w:tc></w:tr></w:tbl>`;
  const text = await extract(docx(body, {
    ...lists,
    'word/footnotes.xml': x('footnotes', `<w:footnote w:id="2">${p('Business days.')}</w:footnote>`),
    'word/comments.xml': x('comments', `<w:comment w:id="0">${p('PRIVATE REMARK')}</w:comment>`),
  }), 'docx');
  assert.equal(text, 'Pay within thirty days.[note 1]\n1. Kept clause & more\nItem | Price\nDesk | 40\n[note 1] Business days.');
});

test('zip bombs are refused', async () => {
  const body = x('document', `<w:body>${p('Hi')}</w:body>`);
  // Declared too big, in one part or added up.
  await rejects(zip({ 'word/document.xml': body, pad: 'x' }, { pad: 101 * 1024 * 1024 }), 'docx');
  await rejects(zip({ 'word/document.xml': body, a: 'x', b: 'y' }, { a: 60 * 1024 * 1024, b: 60 * 1024 * 1024 }), 'docx');
  // Really big, honest or lying about it.
  const huge = body + ' '.repeat(101 * 1024 * 1024);
  await rejects(zip({ 'word/document.xml': huge }), 'docx');
  await rejects(zip({ 'word/document.xml': huge }, { 'word/document.xml': 1000 }), 'docx');
});

// ---------- the child process ----------

const script = (name: string, code: string) => { const f = join(tmp, name); writeFileSync(f, code); return f; };

test('a crash, hang or flood is unreadable_file', async () => {
  const cases = {
    'crash.mjs': 'process.abort()',
    'throw.mjs': 'throw new Error("boom")',
    'hang.mjs': 'for (;;);',
    'flood.mjs': 'const s = "x".repeat(1024 * 1024); const go = () => process.stdout.write(s, go); go();',
    'long.mjs': 'process.stdout.write(JSON.stringify({ text: "x".repeat(5 * 1024 * 1024 + 1) }))',
    'memory.mjs': 'const a = []; for (;;) a.push(new Array(1e6).fill(1.5));',
  };
  for (const [name, code] of Object.entries(cases)) {
    await assert.rejects(extract(Buffer.alloc(2 * 1024 * 1024), 'pdf', { script: script(name, code), timeoutMs: 8000 }),
      { code: 'unreadable_file' }, name);
  }
});

test('the child cannot see the environment or other files, start anything, or load native code', async () => {
  const secret = script('secret.txt', 'SECRET');
  const addon = script('addon.node', 'not really');
  process.env.LW_TEST_SECRET = 'SECRET';
  const probe = script('probe.mjs', `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { spawnSync } from 'node:child_process';
    const tried = f => { try { f(); return 'allowed'; } catch (e) { return e.code; } };
    process.stdout.write(JSON.stringify({ text: JSON.stringify([
      process.env.LW_TEST_SECRET ?? 'no env',
      tried(() => readFileSync(${JSON.stringify(secret)})),
      tried(() => writeFileSync(${JSON.stringify(join(tmp, 'w'))}, 'x')),
      tried(() => { const r = spawnSync(process.execPath, ['-v']); if (r.error) throw r.error; }),
      tried(() => process.dlopen({ exports: {} }, ${JSON.stringify(addon)})),
    ]) }));`);
  assert.deepEqual(JSON.parse(await extract(Buffer.alloc(0), 'pdf', { script: probe })),
    ['no env', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_DLOPEN_DISABLED']);
  delete process.env.LW_TEST_SECRET;
});

test('the native canvas add-on is not installed', () => {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, unknown> };
  assert.deepEqual(Object.keys(lock.packages).filter(k => k.includes('@napi-rs/canvas')), []);
});

// ---------- through sources.ts ----------

test('read() handles Word and PDF files with the same checks', async () => {
  const home = join(tmp, 'data'), docs = join(tmp, 'docs');
  mkdirSync(home); mkdirSync(docs);
  writeFileSync(join(docs, 'a.docx'), docx(p('Word words')));
  writeFileSync(join(docs, 'b.PDF'), pdf([['Portable document words here.']]));
  writeFileSync(join(docs, 'old.doc'), 'x');
  writeFileSync(join(docs, 'wrong.docx'), 'just text');
  writeFileSync(join(docs, 'big.pdf'), Buffer.alloc(20 * 1024 * 1024 + 1));
  const config = Config.parse({ model: { base_url: 'http://127.0.0.1:1/v1', name: 't' }, sources: [{ id: 'd', path: docs, mode: 'open' }] });
  confirmSource(home, config.sources[0]!, docs);
  const sources = createSources(config, home);
  const listed = await sources.list('d');
  assert.deepEqual(listed.files.map(f => f.rel), ['a.docx', 'b.PDF', 'big.pdf', 'wrong.docx']);
  assert.equal(listed.skipped, 1);
  assert.equal(await sources.read('d', 'a.docx'), 'Word words');
  assert.equal(await sources.read('d', 'b.PDF'), 'Portable document words here.');
  await assert.rejects(sources.read('d', 'old.doc'), { code: 'unsupported_type' });
  await assert.rejects(sources.read('d', 'wrong.docx'), { code: 'unreadable_file' });
  await assert.rejects(sources.read('d', 'big.pdf'), { code: 'too_large', message: /20 MB/ });
});

test('works from compiled JavaScript', async () => {
  const cache = join(root, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  const out = mkdtempSync(join(cache, 'lw-dist-'));
  try {
    spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.json'), '--outDir', out]);
    writeFileSync(join(out, 'package.json'), '{"type":"module"}');
    const built = await import(pathToFileURL(join(out, 'core', 'extract.js')).href) as { extract: typeof extract };
    assert.equal(await built.extract(docx(p('Compiled words')), 'docx'), 'Compiled words');
    assert.equal(await built.extract(pdf([['Compiled portable words here.']]), 'pdf'), 'Compiled portable words here.');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
