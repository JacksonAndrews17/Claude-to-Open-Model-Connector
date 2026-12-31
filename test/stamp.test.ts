import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { Config } from '../src/contract/config.ts';
import { extract } from '../src/core/extract.ts';
import { stampCopy } from '../src/stamp/stamp.ts';

const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-stamp-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
const out = join(tmp, 'output'), secret = join(tmp, 'private');
mkdirSync(out);
mkdirSync(secret);
writeFileSync(join(secret, 'notes.md'), 'Invented private note.\n');

const LINE = 'Prepared with help from Claude and local AI. Receipt rcpt_7.';
type Setting = 'visible' | 'properties' | 'log_only';
const config = (documents: Setting = 'properties', more: object = {}) => Config.parse({
  model: { base_url: 'http://127.0.0.1:1/v1', name: 'example-model' },
  sources: [{ id: 'held', path: secret }], attribution: { documents }, output_folder: out, ...more,
});
const stamp = (file: string, setting?: Setting, c = config(setting)) =>
  stampCopy({ config: c, receiptExists: id => id === 'rcpt_7', file, receipt_id: 'rcpt_7' });
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');

let n = 0;
const put = (ext: string, content: string | Buffer) => {
  const name = `file${++n}${ext}`;
  writeFileSync(join(out, name), content);
  return name;
};
const get = (name: string) => readFileSync(join(out, name));
/** Stamps and checks the original did not change. */
async function stamped(file: string, setting: Setting) {
  const before = hash(get(file));
  const result = await stamp(file, setting);
  assert.equal(hash(get(file)), before);
  return { ...result, bytes: get(result.file) };
}
/** Refused, with the original unchanged and nothing new written. */
async function refused(file: string, setting: Setting, code: string, message = /./) {
  const before = readdirSync(out), was = hash(get(file));
  await assert.rejects(stamp(file, setting), { code, message });
  assert.deepEqual(readdirSync(out), before);
  assert.equal(hash(get(file)), was);
}

// ---------- fixtures ----------

function zip(files: Record<string, string | Buffer>): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = Buffer.from(body), packed = deflateRawSync(data), nm = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nm.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(data), 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nm.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, nm, packed); central.push(entry, nm);
    offset += 30 + nm.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

function parts(file: Buffer): Record<string, string> {
  const found: Record<string, string> = {};
  const end = file.length - 22;
  let at = file.readUInt32LE(end + 16);
  for (let i = 0; i < file.readUInt16LE(end + 10); i++) {
    const length = file.readUInt16LE(at + 28), size = file.readUInt32LE(at + 20), local = file.readUInt32LE(at + 42);
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const data = inflateRawSync(file.subarray(start, start + size));
    assert.equal(crc32(data), file.readUInt32LE(at + 16));
    found[file.toString('utf8', at + 46, at + 46 + length)] = data.toString('utf8');
    at += 46 + length + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  return found;
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const main = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const SECT = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>';
const word = (more: Record<string, string> = {}, sect = SECT) => ({
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${TYPES}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${main}"/></Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:t>An invented agreement about garden tools.</w:t></w:r></w:p><w:p><w:r><w:t>It lasts ninety days.</w:t></w:r></w:p>${sect}</w:body></w:document>`,
  'word/styles.xml': '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>',
  ...more,
});
const CUSTOM = `<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="5" name="Matter"><vt:lpwstr>Invented 12</vt:lpwstr></property></Properties>`;

async function pdf(change?: (d: PDFDocument) => void | Promise<void>): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText('An invented agreement about garden tools.', { x: 72, y: 700, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  doc.setTitle('Invented title');
  doc.setAuthor('Invented author');
  doc.setCreationDate(new Date('2020-01-02T03:04:05Z'));
  doc.setModificationDate(new Date('2020-01-02T03:04:05Z'));
  await change?.(doc);
  return Buffer.from(await doc.save());
}
const info = async (bytes: Buffer) => {
  const d = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false });
  const dict = (d as unknown as { getInfoDict(): { get(k: PDFName): { decodeText(): string } | undefined } }).getInfoDict();
  return { doc: d, custom: (k: string) => dict.get(PDFName.of(k))?.decodeText() };
};

// ---------- Markdown and text ----------

test('markdown, visible: last line, endings and BOM kept', async () => {
  for (const [source, expected] of [
    ['# Title\n\nWords.\n', `# Title\n\nWords.\n\n${LINE}\n`],
    ['\uFEFF# Title\r\nWords.', `\uFEFF# Title\r\nWords.\r\n\r\n${LINE}`],
  ] as const) {
    const r = await stamped(put('.md', source), 'visible');
    assert.equal(r.bytes.toString('utf8'), expected);
    assert.match(r.where, /last line/);
  }
});

test('markdown, properties: new and existing front matter, and twice', async () => {
  const added = await stamped(put('.markdown', '# Title\n'), 'properties');
  assert.equal(added.bytes.toString(), `---\nai_assistance: "${LINE}"\n---\n# Title\n`);

  const source = '\uFEFF---\r\ntitle: Invented\r\ntags:\r\n  - one\r\nsummary: |\r\n  two lines\r\n---\r\n# Title\r\n';
  const merged = await stamped(put('.md', source), 'properties');
  assert.equal(merged.bytes.toString(), source.replace('  two lines\r\n', `  two lines\r\nai_assistance: "${LINE}"\r\n`));

  const again = await stamped(merged.file, 'properties');
  assert.match(again.bytes.toString(), /\r\nai_assistance: ".*"\r\nai_assistance_2: ".*"\r\n---/);
});

test('markdown: dividers are not front matter, and odd cases are refused', async () => {
  const r = await stamped(put('.md', '---\n\nJust words.\n\n---\nMore.\n'), 'properties');
  assert.ok(r.bytes.toString().startsWith(`---\nai_assistance: "${LINE}"\n---\n---\n\nJust words.`));
  await refused(put('.md', '---\n{title: x}\n---\n'), 'properties', 'unsupported_type');
  await refused(put('.md', 'Words.\n<!-- left open\n'), 'visible', 'unsupported_type', /hidden/);
  await refused(put('.md', Buffer.from([0xff, 0xfe, 0x41, 0])), 'visible', 'unreadable_file');
});

test('plain text: visible works, properties explains why not', async () => {
  const file = put('.txt', 'Words.\n');
  assert.equal((await stamped(file, 'visible')).bytes.toString(), `Words.\n\n${LINE}\n`);
  await refused(file, 'properties', 'unsupported_type', /no properties.*"visible" or "log_only"/);
});

test('log_only writes nothing for every format', async () => {
  for (const file of [put('.md', 'x'), put('.txt', 'x'), put('.docx', zip(word())), put('.pdf', await pdf())]) {
    const before = readdirSync(out), was = hash(get(file));
    const r = await stamp(file, 'log_only');
    assert.equal(r.file, file);
    assert.match(r.where, /Nothing was added.*kept on this computer/);
    assert.deepEqual(readdirSync(out), before);
    assert.equal(hash(get(file)), was);
  }
});

// ---------- Word ----------

test('docx, properties: part, type and relationship added, other parts identical', async () => {
  const source = word();
  const r = await stamped(put('.docx', zip(source)), 'properties');
  const found = parts(r.bytes);
  for (const name of ['word/document.xml', 'word/styles.xml'] as const) assert.equal(found[name], source[name]);
  assert.ok(found['docProps/custom.xml']!.includes(`pid="2" name="AIAssistance"`));
  assert.ok(found['docProps/custom.xml']!.includes(`>${LINE}</vt:lpwstr>`));
  assert.match(found['[Content_Types].xml']!, /PartName="\/docProps\/custom.xml" ContentType="application\/vnd.openxmlformats-officedocument.custom-properties\+xml"\/><\/Types>/);
  assert.match(found['_rels/.rels']!, /Id="rId2" Type="[^"]+\/custom-properties" Target="docProps\/custom.xml"\/><\/Relationships>/);
  assert.match(r.where, /File, Info, Properties, Advanced Properties, Custom/);
  assert.match(await extract(r.bytes, 'docx'), /garden tools/);
});

test('docx, properties: existing ones kept, unique pids, and twice', async () => {
  const source = word({ 'docProps/custom.xml': CUSTOM });
  source['_rels/.rels'] = source['_rels/.rels'].replace('</Relationships>', `<Relationship Id="rId2" Type="${REL}/custom-properties" Target="docProps/custom.xml"/></Relationships>`);
  source['[Content_Types].xml'] = source['[Content_Types].xml'].replace('</Types>', '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>');
  const first = await stamped(put('.docx', zip(source)), 'properties');
  const second = await stamped(first.file, 'properties');
  const found = parts(second.bytes);
  assert.equal(found['_rels/.rels'], source['_rels/.rels']);
  assert.equal(found['[Content_Types].xml'], source['[Content_Types].xml']);
  const custom = found['docProps/custom.xml']!;
  assert.ok(custom.startsWith(CUSTOM.replace('</Properties>', '')));
  assert.deepEqual([...custom.matchAll(/pid="(\d+)" name="([^"]+)"/g)].map(m => `${m[1]} ${m[2]}`), ['5 Matter', '6 AIAssistance', '7 AIAssistance 2']);
});

test('docx, visible: a paragraph before the last sectPr, and twice', async () => {
  const source = word();
  const first = await stamped(put('.docx', zip(source)), 'visible');
  const added = `<w:p><w:r><w:t>${LINE}</w:t></w:r></w:p>`;
  const found = parts(first.bytes);
  assert.equal(found['word/document.xml'], source['word/document.xml'].replace(SECT, added + SECT));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/styles.xml'] as const) assert.equal(found[name], source[name]);
  assert.ok((await extract(first.bytes, 'docx')).endsWith(LINE));
  const second = await stamped(first.file, 'visible');
  assert.ok(parts(second.bytes)['word/document.xml']!.includes(added + added + SECT));

  const bare = await stamped(put('.docx', zip(word({}, ''))), 'visible');
  assert.ok(parts(bare.bytes)['word/document.xml']!.includes(`${added}</w:body>`));
});

test('docx: signed, protected and damaged files are refused', async () => {
  const signed = put('.docx', zip(word({ '_xmlsignatures/sig1.xml': '<Signature/>' })));
  for (const setting of ['visible', 'properties'] as const) await refused(signed, setting, 'unsupported_type', /break the signature/);
  await refused(put('.docx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), 'visible', 'unsupported_type', /password protected/);
  await refused(put('.docx', 'not a zip'), 'visible', 'unreadable_file');
  await refused(put('.docx', zip({ ...word(), 'word/document.xml': '<!DOCTYPE x><x/>' })), 'visible', 'unreadable_file');
});

// ---------- PDF ----------

test('pdf, properties: added after the original bytes, others kept, and twice', async () => {
  for (const source of [await pdf(), Buffer.from(await (await PDFDocument.load(await pdf(), { updateMetadata: false })).save({ useObjectStreams: false }))]) {
    const first = await stamped(put('.pdf', source), 'properties');
    assert.ok(first.bytes.subarray(0, source.length).equals(source));
    const second = await stamped(first.file, 'properties');
    const read = await info(second.bytes);
    assert.equal(read.custom('AIAssistance'), LINE);
    assert.equal(read.custom('AIAssistance2'), LINE);
    assert.equal(read.doc.getTitle(), 'Invented title');
    assert.equal(read.doc.getAuthor(), 'Invented author');
    assert.equal(read.doc.getCreationDate()?.toISOString(), '2020-01-02T03:04:05.000Z');
    assert.equal(read.doc.getModificationDate()?.toISOString(), '2020-01-02T03:04:05.000Z');
    assert.match(await extract(second.bytes, 'pdf'), /garden tools/);
  }
});

test('pdf, visible: a new last page, and twice', async () => {
  const first = await stamped(put('.pdf', await pdf()), 'visible');
  const second = await stamped(first.file, 'visible');
  assert.equal((await info(second.bytes)).doc.getPageCount(), 3);
  const text = await extract(second.bytes, 'pdf');
  assert.match(text, /garden tools/);
  assert.equal(text.split(LINE).length, 3);
});

test('pdf: signed, encrypted and damaged files are refused', async () => {
  const field = await pdf(d => {
    const sig = d.context.register(d.context.obj({ FT: 'Sig', T: PDFString.of('signature') }));
    d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ Fields: [sig] }));
  });
  // Saved with object streams, so these bytes can only be found by parsing.
  const ranged = await pdf(d => { d.context.register(d.context.obj({ Holder: { ByteRange: [0, 1, 2, 3] } })); });
  assert.ok(!ranged.includes('/ByteRange'));
  const plain = Buffer.concat([await pdf(), Buffer.from('\n% /ByteRange [0 1 2 3]\n%%EOF\n')]);
  const locked = await pdf(d => d.encrypt({ userPassword: 'invented', ownerPassword: 'invented-too' }));
  for (const setting of ['visible', 'properties'] as const) {
    for (const bytes of [field, ranged, plain]) await refused(put('.pdf', bytes), setting, 'unsupported_type', /break the signature/);
    await refused(put('.pdf', locked), setting, 'unsupported_type', /encrypted/);
  }
  await refused(put('.pdf', (await pdf()).subarray(0, 200)), 'visible', 'unreadable_file');
});

// ---------- Where it may read and write ----------

test('copies are numbered and never overwrite', async () => {
  writeFileSync(join(out, 'plan.md'), 'x\n');
  writeFileSync(join(out, 'plan (stamped).md'), 'mine\n');
  symlinkSync(join(secret, 'made.md'), join(out, 'plan (stamped 2).md'));
  assert.equal((await stamp('plan.md', 'visible')).file, 'plan (stamped 3).md');
  assert.equal((await stamp('plan.md', 'visible')).file, 'plan (stamped 4).md');
  assert.equal(get('plan (stamped).md').toString(), 'mine\n');
  assert.deepEqual(readdirSync(secret), ['notes.md']);
});

test('absolute and nested paths inside the folder work', async () => {
  mkdirSync(join(out, 'sub'));
  writeFileSync(join(out, 'sub', 'a.md'), 'x\n');
  assert.equal((await stamp(join(out, 'sub', 'a.md'), 'visible')).file, join('sub', 'a (stamped).md'));
});

test('nothing outside the output folder, linked or special, can be stamped', async () => {
  const notes = join(secret, 'notes.md'), was = hash(readFileSync(notes));
  symlinkSync(notes, join(out, 'soft.md'));
  linkSync(notes, join(out, 'hard.md'));
  symlinkSync(secret, join(out, 'door'));
  mkdirSync(join(out, 'folder.md'));
  // Windows has no pipes that are files.
  if (process.platform !== 'win32') execFileSync('mkfifo', [join(out, 'pipe.md')]);
  for (const file of ['soft.md', 'hard.md', 'door/notes.md', 'folder.md', ...(process.platform === 'win32' ? ['plan.md:hidden.md'] : ['pipe.md']), '../private/notes.md', 'sub/../../private/notes.md', 'sub/../soft.md', notes, out, '.']) {
    for (const setting of ['visible', 'log_only'] as const) await assert.rejects(stamp(file, setting), { code: 'path_blocked' }, file);
  }
  assert.equal(hash(readFileSync(notes)), was);
  assert.deepEqual(readdirSync(secret), ['notes.md']);
  // A source inside the output folder stays off limits.
  mkdirSync(join(out, 'held'));
  writeFileSync(join(out, 'held', 'b.md'), 'x');
  await assert.rejects(stamp('held/b.md', 'visible', config('visible', { sources: [{ id: 'in', path: join(out, 'held') }] })), { code: 'path_blocked', message: /source/ });
  assert.deepEqual(readdirSync(join(out, 'held')), ['b.md']);
});

test('other refusals say what to do', async () => {
  await assert.rejects(stamp('a.md', 'visible', config('visible', { output_folder: undefined })), { code: 'config_invalid', message: /output_folder/ });
  await assert.rejects(stamp('missing.md'), { code: 'bad_input' });
  await assert.rejects(stampCopy({ config: config(), receiptExists: () => false, file: put('.md', 'x'), receipt_id: 'rcpt_9' }), { code: 'bad_input', message: /receipt/ });
  await refused(put('.rtf', 'x'), 'visible', 'unsupported_type');
  const big = put('.pdf', 'x');
  truncateSync(join(out, big), 50 * 1024 * 1024 + 1);
  await refused(big, 'visible', 'too_large');
});
