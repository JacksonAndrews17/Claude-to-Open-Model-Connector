import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { xlsx } from '../src/core/excel.ts';
import { workbook } from '../src/core/sheets.ts';
import { unzip } from '../src/core/office.ts';
import { extractAll } from '../src/core/extract.ts';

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

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"`;

interface Sheet { name: string; rows?: string; state?: string; kind?: 'worksheet' | 'chartsheet' }
interface Extra { strings?: string[]; formats?: (number | string)[]; date1904?: boolean; files?: Record<string, string> }

/** `formats` become cell styles 1, 2, ...: a number is a built-in id, a string a custom code. */
function book(sheets: Sheet[], { strings, formats = [], date1904, files = {} }: Extra = {}): Buffer {
  const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  const custom = formats.map((f, i) => typeof f === 'string' ? `<numFmt numFmtId="${164 + i}" formatCode="${attr(f)}"/>` : '').join('');
  const xfs = [0, ...formats.map((f, i) => typeof f === 'string' ? 164 + i : f)].map(id => `<xf numFmtId="${id}"/>`).join('');
  return zip({
    '_rels/.rels': `<Relationships>${rel('r1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`,
    'xl/workbook.xml': `<workbook ${NS}>${date1904 ? '<workbookPr date1904="1"/>' : ''}<sheets>${sheets.map((s, i) =>
      `<sheet name="${attr(s.name)}" sheetId="${i + 1}" ${s.state ? `state="${s.state}" ` : ''}r:id="s${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((s, i) => rel(`s${i}`, s.kind ?? 'worksheet', `worksheets/${i}.xml`)).join('')}${
      rel('st', 'styles', 'styles.xml')}${strings ? rel('ss', 'sharedStrings', '/xl/sharedStrings.xml') : ''}</Relationships>`,
    'xl/styles.xml': `<styleSheet ${NS}><numFmts>${custom}</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs>${xfs}</cellXfs></styleSheet>`,
    ...(strings ? { 'xl/sharedStrings.xml': `<sst ${NS}>${strings.map(s => `<si>${s}</si>`).join('')}</sst>` } : {}),
    ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/${i}.xml`, `<worksheet ${NS}><sheetData>${s.rows ?? ''}</sheetData></worksheet>`])),
    ...files,
  });
}

const row = (...cells: string[]) => `<row>${cells.join('')}</row>`;
const str = (t: string, r = '') => `<c ${r && `r="${r}"`} t="inlineStr"><is><t xml:space="preserve">${t}</t></is></c>`;
const n = (v: number | string, s = 0, r = '') => `<c ${r && `r="${r}"`} s="${s}"><v>${v}</v></c>`;
const one = (rows: string, extra?: Extra) => xlsx(book([{ name: 'S', rows }], extra)).replace('## Sheet: S\n', '');
/** Each [format, value] pair becomes one row. */
const shown = (pairs: [number | string, number][], date1904 = false) =>
  one(pairs.map(([, v], i) => row(n(v, i + 1))).join(''), { formats: pairs.map(p => p[0]), date1904 }).split('\n');

test('sheets come in workbook order, chart sheets are skipped, hidden ones are marked', () => {
  const text = xlsx(book([
    { name: 'Zoo & Co', rows: row(str('a')) },
    { name: 'Chart', kind: 'chartsheet' },
    { name: 'Old', state: 'hidden', rows: row(str('b')) },
    { name: 'Older', state: 'veryHidden' },
  ]));
  assert.equal(text, '## Sheet: Zoo & Co\na\n\n## Sheet: Old (hidden)\nb\n\n## Sheet: Older (hidden)');
});

test('no values gives an empty string', () => {
  assert.equal(xlsx(book([{ name: 'A' }, { name: 'B', rows: row(str(''), n('', 0), '<c r="C1" s="0"/>') }])), '');
});

test('columns are kept in place', () => {
  const rows = row(str('Name', 'B1'), str('Town', 'D1'), str('', 'F1'))
    + '<row r="2"/>'
    + row(str('Ada Fenn', 'B3'), '<c r="C3"/>', str('Lowick', 'D3'), str('x', 'E3'))
    + row(str('only', 'D4'))
    + row(str('no'), str('ref'), str('here'));
  assert.equal(one(rows), ' | Name |  | Town\n | Ada Fenn |  | Lowick | x\n |  |  | only\nno | ref | here');
  assert.equal(one(row(str('Name', 'B1'), str('q')) + row(str('z', 'D2'))), 'Name | q\n |  | z');
});

test('strings, booleans, errors and newlines', () => {
  const strings = ['<t>plain &amp; simple</t>', '<r><rPr><b/></rPr><t>rich </t></r><r><t>text</t></r><rPh sb="0" eb="1"><t>phonetic</t></rPh>', '<t>two\nlines_x000D_\nthree</t>'];
  const s = (i: number) => `<c t="s"><v>${i}</v></c>`;
  const rows = row(s(0), s(1), s(2), '<c t="str"><f>A1</f><v>made</v></c>', '<c t="b"><v>1</v></c>', '<c t="b"><v>0</v></c>', '<c t="e"><v>#REF!</v></c>', '<c t="d"><v>2024-03-05T00:00:00</v></c>');
  assert.equal(one(rows, { strings }), 'plain & simple | rich text | two / lines / three | made | TRUE | FALSE | #REF! | 2024-03-05');
});

test('formulas use the stored value, or say there is none', () => {
  const rows = row('<c><f>1+1</f><v>2</v></c>', '<c><f>1+1</f></c>', '<c><f>1+1</f><v></v></c>', '<c t="str"><f>""</f><v></v></c>', str('end'));
  assert.equal(one(rows), '2 | [formula not calculated] | [formula not calculated] |  | end');
});

test('numbers lose floating noise', () => {
  assert.equal(one(row(n('0.30000000000000004'), n('1234567.8899999999'), n('-5'), n('1E-3'))), '0.3 | 1234567.89 | -5 | 0.001');
});

test('dates, times and durations', () => {
  assert.deepEqual(shown([
    [14, 45356], [22, 45356.5625], ['dd/mm/yyyy', 45356.9], ['mmm yy', 45356], ['[$-809]d mmmm yyyy;@', 45356],
    [20, 0.5625], ['h:mm AM/PM', 45356.75], ['[h]:mm', 1.5], [46, 2.0423611], [45, 95 / 86400], ['[mm]:ss', 3600 / 86400],
    [14, 1], [14, 59], [14, 60], [14, 61], ['yyyy-mm-dd hh:mm', 45356.999999999], [14, -3],
  ]), [
    '2024-03-05', '2024-03-05 13:30', '2024-03-05', '2024-03-05', '2024-03-05',
    '13:30', '18:00', '36:00', '49:01', '1:35', '60:00',
    '1900-01-01', '1900-02-28', '1900-02-29', '1900-03-01', '2024-03-06 00:00', '-3',
  ]);
  assert.deepEqual(shown([[14, 0], [14, 43894]], true), ['1904-01-01', '2024-03-05']);
});

test('percent, currency and padded formats', () => {
  assert.deepEqual(shown([
    [9, 0.125], [10, 0.07], ['"£"#,##0.00', 1200.5], ['[$£-809]#,##0.00;[Red]\\-[$£-809]#,##0.00', -1200.5], ['£#,##0', 1200],
    ['#,##0.00 [$EUR]', 9.5], ['[$€-2] #,##0.00', 3], [44, -2], ['#,##0.00\\ "CHF"', 1], [8, 4.25],
    ['00000', 420], ['000000', 12345678], ['00-00-00', 4071], ['"ID-"0000', 7], ['00000 000000', 1632960000],
  ]), [
    '12.5%', '7%', '£1200.50', '-£1200.50', '£1200',
    'EUR 9.50', '€3.00', '-2', 'CHF 1.00', '4.25',
    '00420', '12345678', '00-40-71', 'ID-0007', '01632 960000',
  ]);
});

test('quoted text, escapes and colours are not date codes', () => {
  assert.deepEqual(shown([
    ['0 "days"', 3], ['0\\d', 4], ['[Red]0.00', 5.5], ['[Magenta]#,##0', 6], ['#,##0_);[Red](#,##0)', 7], ['0.00E+00', 8], ['General', 9], ['@', 10], ['0"%"', 11],
  ]), ['3', '4', '5.5', '6', '7', '8', '9', '10', '11']);
});

test('the column names come back after every 40 rows, only when more follow', () => {
  const rows = (count: number) => row(str('Item'), str('Qty')) + Array.from({ length: count }, (_, i) => row(str(`i${i + 1}`), n(i))).join('');
  assert.doesNotMatch(one(rows(40)), /Columns/);
  const lines = one(rows(81)).split('\n');
  assert.deepEqual([lines[41], lines[82], lines.length], ['[Columns: Item | Qty]', '[Columns: Item | Qty]', 84]);
  assert.equal(lines[83], 'i81 | 80');
});

test('strict namespaces and prefixed elements', () => {
  const strict = 'http://purl.oclc.org/ooxml';
  const file = book([{ name: 'S' }], { files: {
    '_rels/.rels': `<Relationships><Relationship Id="r" Type="${strict}/officeDocument/relationships/officeDocument" Target="/xl/workbook.xml"/></Relationships>`,
    'xl/worksheets/0.xml': `<x:worksheet xmlns:x="${strict}/spreadsheetml/main"><x:sheetData><x:row><x:c r="A1"><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
  } });
  assert.equal(xlsx(file), '## Sheet: S\n7');
});

test('malformed files are refused', () => {
  const good = book([{ name: 'S', rows: row(str('a')) }]);
  const bad = [
    Buffer.from('junk'), good.subarray(0, good.length - 30), zip({ 'word/document.xml': '<a/>' }),
    book([{ name: 'S' }], { files: { 'xl/worksheets/0.xml': '<worksheet><sheetData>' } }),
    book([{ name: 'S' }], { files: { 'xl/worksheets/0.xml': '<!DOCTYPE d [<!ENTITY a "b">]><worksheet>&a;</worksheet>' } }),
    book([{ name: 'S' }], { files: { 'xl/_rels/workbook.xml.rels': '<Relationships/>' } }),
    book([{ name: 'S', rows: row('<c t="s"><v>3</v></c>') }], { strings: [] }),
    book([{ name: 'S', rows: row(n('twelve')) }]),
  ];
  for (const file of bad) assert.throws(() => xlsx(file), Error);
});

test('crafted cell references and floods are refused', () => {
  assert.equal(one(row(str('a', 'A1'), str('z', 'XFD1'))).length, 2 + 16383 * 3);
  for (const ref of ['XFE1', 'ZZZZZZZZ1', '12', 'A']) assert.throws(() => one(row(str('a', ref))), /cell reference/);
  assert.throws(() => one(row(str('a', 'XFD1'), str('b'))), /columns/);
  const wide = row(str('a', 'A1'), str('b', 'XFD1')).repeat(200);
  assert.throws(() => one(wide), /too much text/);
});

test('a large sheet is quick', () => {
  const rows = Array.from({ length: 50_000 }, (_, i) =>
    `<row r="${i + 1}">${Array.from({ length: 10 }, (_, c) => n(i + c, 1, `${'ABCDEFGHIJ'[c]}${i + 1}`)).join('')}</row>`).join('');
  const file = book([{ name: 'S', rows }], { formats: ['#,##0'] });
  const started = performance.now();
  assert.equal(xlsx(file).split('\n').length, 1 + 50_000 + 1249);
  assert.ok(performance.now() - started < 15_000);
});

test('reads inside the locked-down process', async () => {
  assert.deepEqual(await extractAll(book([{ name: 'S', rows: row(str('Invented')) }]), { kind: 'xlsx' }), { text: '## Sheet: S\nInvented' });
  await assert.rejects(extractAll(book([{ name: 'S', rows: '' }]), { kind: 'xlsm' }), { code: 'unreadable_file' });
});

test('the browser version gets rows of equal length, titles apart and an empty row between tables', () => {
  const at = (r: number, ...cells: string[]) => `<row r="${r}">${cells.join('')}</row>`;
  const rows = at(1, str('Crew 2026', 'A1')) + at(2, str('Name', 'A2'), str('Phone', 'B2'), str('Van', 'C2')) + at(3, str('Oona Vey', 'A3'), str('a|b', 'B3')) + at(4, str('Bram Holt', 'A4'), str('C2', 'C4'))
    + at(6, str('Item', 'B6'), str('Cost', 'C6')) + at(7, str('Rope', 'B7'), n(4, 0, 'C7'));
  const file = book([{ name: 'S', rows }]);
  assert.equal(workbook(unzip(file), true), '## Sheet: S\n\nCrew 2026\nName | Phone | Van\nOona Vey | a/b | \nBram Holt |  | C2\n\nItem | Cost\nRope | 4');
  assert.match(xlsx(file), /Oona Vey \| a\|b\nBram Holt/);
});
