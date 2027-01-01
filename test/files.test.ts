/** Saving what a job made as new files. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { Config, LwError, SaveAs } from '../src/contract/index.ts';
import type { WorkDocument, WorkResult, WorkRow } from '../src/contract/index.ts';
import type { ReadySource } from '../src/core/api.ts';
import { extract } from '../src/core/extract.ts';
import { COPIES_FOLDER, createSources } from '../src/core/sources.ts';
import { standInWork } from '../src/fake-model/work.ts';
import { createSaver } from '../src/files/saver.ts';
import { csv, plain, xlsx } from '../src/files/table.ts';
import type { Table } from '../src/files/table.ts';
import { copiesFolder } from '../src/private/copies.ts';
import type { Put } from '../src/private/copies.ts';

const XLSX: SaveAs = { as: 'table', format: 'xlsx' }, CSV: SaveAs = { as: 'table', format: 'csv' };
const each = (format: 'docx' | 'md' | 'txt'): SaveAs => ({ as: 'document_each', format }), one = (format: 'docx' | 'md' | 'txt'): SaveAs => ({ as: 'one_document', format });
const refused = (says: RegExp) => (e: unknown) => e instanceof LwError && says.test(e.message);

function setup(t: TestContext, a: { mode?: 'open' | 'private'; documents?: 'visible' | 'properties' | 'log_only'; put?: Put; source?: Partial<ReadySource> } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'hd-files-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const docs = join(base, 'docs'), other = join(base, 'other'); mkdirSync(docs); mkdirSync(other);
  const src = (id: string, root: string, mode: 'open' | 'private'): ReadySource => ({ id, root, path: root, mode, approval_level: 'ask_every', kind: 'folder', ready: true, broad: false, left_out: [] });
  const sources: Record<string, ReadySource> = { docs: { ...src('docs', docs, a.mode ?? 'private'), ...a.source }, other: src('other', other, 'private') };
  const config = Config.parse({ model: { base_url: 'http://127.0.0.1:1/v1', name: 'x' }, attribution: { documents: a.documents ?? 'log_only' }, sources: [{ id: 'docs', path: docs, mode: a.mode ?? 'private' }] });
  const saver = createSaver({ source: id => sources[id]!, config: () => config, ...(a.put && { put: a.put }) });
  return { base, docs, other, sources, config, saver, saved: join(docs, COPIES_FOLDER) };
}
const bills = () => standInWork().result('job_2'), letter = () => standInWork().result('job_1');
const row = (values: Record<string, unknown>, more: Partial<WorkRow> = {}): WorkRow => ({ unit_id: 'u1', n: 0, file: 'a.pdf', quotes: [], doubts: [], values, ...more });
const doc = (title: string, text: string, more: Partial<WorkDocument> = {}): WorkDocument => ({ unit_id: 'u1', n: 0, file: 'a.pdf', quotes: [], doubts: [], gaps: [], title, text, ...more });
const result = (more: Partial<WorkResult>): WorkResult => ({ ...bills(), rows: [], failures: [], ...more });

test('a table says which file each row came from, and names doubtful, failed and empty files', async t => {
  const { saver, saved } = setup(t), r = { ...bills(), empty: [{ unit_id: 'u5', file: 'blank.txt' }] };
  assert.deepEqual(await saver.save(r, XLSX, 'Bills'), { folder: saved, files: ['Bills.xlsx'], gaps: 0, failed: 1 });
  const text = await extract(readFileSync(join(saved, 'Bills.xlsx')), 'xlsx');
  assert.match(text, /File \| From \| Total \| Parts \| Group \| To check/);
  assert.match(text, /alder\.pdf \| Alder Supplies \| 120\.5 \| 120\.5 \| supplies$/m);
  assert.match(text, /brook\.pdf .*The parts come to 910/);
  assert.match(text, /damaged\.pdf .*No answer: the file could not be read\./);
  assert.match(text, /blank\.txt .*Nothing was found/);
  await saver.save(r, CSV, 'Bills');
  const lines = readFileSync(join(saved, 'Bills.csv'), 'utf8').split('\r\n');
  assert.equal(lines[0], '\ufeffFile,From,Total,Parts,Group,To check');
  assert.equal(lines[1], 'alder.pdf,Alder Supplies,120.5,120.5,supplies,');
  assert.equal(lines.length, 7, 'a heading, three answers, two files without one, and the end');
});

test('the added columns never share a name with a column of the result', async t => {
  const { saver, saved } = setup(t);
  await saver.save(result({ columns: [{ key: 'a', title: 'file' }, { key: 'b', title: 'To check' }], rows: [row({ a: 1, b: 2 })] }), CSV, 'x');
  assert.match(readFileSync(join(saved, 'x.csv'), 'utf8'), /^\ufeffFrom file,file,To check,Check this/);
});

test('nothing in a table can run as a formula, and real numbers stay numbers', async () => {
  const bad = ['=1+1', '+44 20 7946 0000', '-2+3', '@SUM(A1)', ' =1+1', '\t=1+1', '＝1+1', '\u200b=1+1'];
  const t: Table = { columns: [{ title: '=evil()' }, { title: 'n', type: 'number' }], rows: [...bad.map(b => ({ cells: [b, -12.5], mark: false })), { cells: ['a;=1+1\n=2+2', '-7'], mark: true }, { cells: ['-3', '007'], mark: false }, { cells: ['-', '12345678901234567'], mark: false }] };
  const lines = csv(t).toString().slice(1).trimEnd().split('\r\n');
  assert.equal(lines.length, t.rows.length + 1, 'a break inside a cell starts no new line');
  for (const l of lines.slice(0, bad.length + 1)) assert.match(l, /^"'/, l);
  assert.ok(lines[1]!.endsWith(',-12.5'));
  assert.equal(lines[9], '"a;\'=1+1 / =2+2",-7');
  assert.equal(lines[10], '-3,007');
  assert.equal(lines[11], '-,12345678901234567');
  const book = xlsx(t), text = await extract(book, 'xlsx');
  assert.ok(!text.includes('[formula'));
  assert.match(text, /^-2\+3 \| -12\.5$/m);
  assert.match(text, /^-3 \| 007$/m);
  assert.match(text, /12345678901234567/, 'no digit is lost');
});

test('dates, yes and no, lists, missing values and odd characters', async () => {
  const t: Table = { columns: [{ title: 'd', type: 'date' }, { title: 'y', type: 'yes_no' }, { title: 'x' }], rows: [
    { cells: ['2027-02-28', true, ['a', 'b']], mark: false }, { cells: ['2027-02-30', false, { k: 1 }], mark: true }, { cells: ['1899-01-01', null, 'x\u0007 <&> _x0041_ 😀 \ud800'], mark: false }] };
  const text = await extract(xlsx(t), 'xlsx');
  assert.match(text, /2027-02-28 \| Yes \| a; b/);
  assert.match(text, /2027-02-30 \| No \| k: 1/, 'a day that does not exist stays as it was written');
  assert.match(text, /1899-01-01 \|  \| x <&> _x0041_ 😀/);
  assert.equal(plain(undefined), '');
  assert.throws(() => xlsx({ columns: [{ title: 'a' }], rows: [{ cells: ['x'.repeat(40_000)], mark: false }] }), refused(/too long for a cell/));
});

test('a single letter is one file under the chosen name, with its gap in view and counted', async t => {
  const { saver, saved } = setup(t);
  assert.deepEqual(saver.choices(letter()).map(c => c.format), ['docx', 'md', 'txt']);
  assert.deepEqual(await saver.save(letter(), each('docx'), 'Reminder'), { folder: saved, files: ['Reminder.docx'], gaps: 1, failed: 0 });
  assert.match(await extract(readFileSync(join(saved, 'Reminder.docx')), 'docx'), /Dear Robin Dale,[^]*pay by \{\{day\}\}\./);
  await saver.save(letter(), each('txt'), 'Reminder');
  assert.equal(readFileSync(join(saved, 'Reminder.txt'), 'utf8'), letter().documents[0]!.text);
  const filled = letter(); Object.assign(filled.documents[0]!, { text: 'Pay by Friday.', edited: true });
  assert.equal((await saver.save(filled, each('txt'), 'Reminder')).gaps, 0, 'filled in by hand');
});

test('several documents get a folder of their own, each name once, with a list of what to check', async t => {
  const { saver, saved } = setup(t);
  const r = result({ documents: [doc('Dale', 'one'), doc('dale', 'two', { n: 1 }), doc('dale (2)', 'three', { n: 2 }), doc('../../Eve: a?', 'four {{day}}', { file: 'eve.pdf', gaps: ['day'] })], failures: [{ unit_id: 'u9', file: 'bad.pdf', why: 'too_large' }] });
  const s = await saver.save(r, each('md'), 'Letters');
  assert.equal(s.folder, join(saved, 'Letters'));
  assert.deepEqual(s.files, ['Dale.md', 'dale (2).md', 'dale (2) (2).md', 'Eve a.md', 'Files to check.md']);
  assert.deepEqual([s.gaps, s.failed], [1, 1]);
  assert.deepEqual(s.files.slice(0, 3).map(f => readFileSync(join(s.folder, f), 'utf8')), ['one', 'two', 'three']);
  assert.match(readFileSync(join(s.folder, 'Files to check.md'), 'utf8'), /bad\.pdf: it was too long[^]*Eve a\.md \(from eve\.pdf\): Still to fill in: day\./);
  assert.equal(basename((await saver.save(r, each('md'), 'Letters')).folder), 'Letters (2)');
});

test('one document holds everything, and starts with what is missing', async t => {
  const { saver, saved } = setup(t), r = result({ title: 'Letters', documents: [doc('Ann', 'Hello Ann', { doubts: [{ step: 's', code: 'check_failed', why: 'The date looks wrong.' }] }), doc('Bo', '**Hello** Bo')], failures: bills().failures });
  for (const f of ['docx', 'md', 'txt'] as const) {
    assert.deepEqual((await saver.save(r, one(f), 'All')).files, [`All.${f}`]);
    const bytes = readFileSync(join(saved, `All.${f}`)), text = f === 'docx' ? await extract(bytes, 'docx') : bytes.toString();
    const at = ['Letters', 'damaged.pdf', 'Ann (from a.pdf): The date looks wrong.', 'Hello Ann', 'Bo'].map(w => text.indexOf(w));
    assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1]!)), `${f}: ${text}`);
  }
  assert.ok(!readFileSync(join(saved, 'All.txt'), 'utf8').includes('#'));
});

test('every choice offered can be saved, for rows, documents and a job where all failed', async t => {
  const { saver } = setup(t);
  for (const r of [bills(), letter(), result({ documents: [doc('a', 'x'), doc('b', 'y')] }), result({ failures: bills().failures })]) {
    assert.ok(saver.choices(r).length);
    for (const c of saver.choices(r)) assert.ok((await saver.save(r, SaveAs.parse(c), 'x')).files.length);
  }
  assert.deepEqual(saver.choices(result({})), []);
  await assert.rejects(saver.save(result({}), XLSX, 'x'), refused(/nothing to save/));
});

test('rows written out as documents: one for each file, and files of the same name stay apart', async t => {
  const { saver } = setup(t), columns = [{ key: 'v', title: 'Who' }];
  const s = await saver.save(result({ columns, rows: [row({ v: 'A' }, { file: 'x/bill.pdf' }), row({ v: 'B' }, { file: 'x/bill.pdf', n: 1 }), row({ v: 'C' }, { file: 'y/bill.pdf' })] }), each('txt'), 'Notes');
  assert.deepEqual(s.files, ['x bill.txt', 'y bill.txt']);
  assert.equal(readFileSync(join(s.folder, 'x bill.txt'), 'utf8'), 'Who: A\n\nWho: B');
});

test('nothing is written over, long and odd names work, and shortcuts are refused', async t => {
  const { saver, saved, docs, other } = setup(t);
  mkdirSync(saved); writeFileSync(join(saved, 'Bills.csv'), 'mine');
  assert.deepEqual((await saver.save(bills(), CSV, 'Bills')).files, ['Bills (2).csv']);
  assert.equal(readFileSync(join(saved, 'Bills.csv'), 'utf8'), 'mine');
  for (const name of ['é'.repeat(400), '../../out', 'CON', '', '...']) {
    const s = await saver.save(bills(), CSV, name);
    assert.equal(s.folder, saved); assert.ok(existsSync(join(saved, s.files[0]!)) && Buffer.byteLength(s.files[0]!) < 200, name);
  }
  const long = await saver.save(result({ documents: [doc('長'.repeat(300), 'a'), doc('長'.repeat(300), 'b')] }), each('docx'), 'é'.repeat(400));
  assert.equal(new Set(long.files).size, 2);
  rmSync(saved, { recursive: true });
  symlinkSync(other, saved, 'junction');
  await assert.rejects(saver.save(bills(), CSV, 'Bills'), refused(/shortcut/));
  assert.deepEqual([readdirSync(other), readdirSync(docs)], [[], [COPIES_FOLDER]]);
});

test('a full disk leaves nothing behind, not even the files that did fit', async t => {
  let n = 0;
  const { saver, saved } = setup(t, { put(fd, bytes) { writeFileSync(fd, bytes.subarray(0, 1)); if (++n % 2 === 0) throw Object.assign(new Error('no room'), { code: 'ENOSPC' }) } });
  await assert.rejects(saver.save(result({ documents: [doc('a', 'aa'), doc('b', 'bb')] }), each('txt'), 'Letters'), refused(/disk is full/));
  assert.deepEqual(readdirSync(saved), []);
});

test('private results are never saved where Claude can read, and a mailbox needs a private folder', async t => {
  const a = setup(t), save = (into?: string) => a.saver.save(bills(), CSV, 'x', into);
  a.config.output_folder = a.docs;
  await assert.rejects(save(), refused(/Claude can read/));
  delete a.config.output_folder;
  a.sources.docs = { ...a.sources.docs!, mode: 'open' };
  await assert.rejects(save(), refused(/open now/));
  a.sources.docs = { ...a.sources.docs, ready: false, not_ready_reason: 'needs_confirmation' };
  await assert.rejects(save(), { code: 'needs_confirmation' });
  a.sources.docs = { ...a.sources.docs, kind: 'mail', ready: true, mode: 'private' };
  await assert.rejects(save(), refused(/mailbox has no folder/));
  assert.deepEqual(readdirSync(a.docs), [], 'not even an empty folder');
  assert.equal((await save('other')).folder, join(a.other, COPIES_FOLDER));
  a.sources.other = { ...a.sources.other!, mode: 'open' };
  await assert.rejects(save('other'), refused(/Choose a private folder/));
});

test('the results folder is skipped by later jobs, in open and private folders', async t => {
  for (const mode of ['open', 'private'] as const) {
    const a = setup(t, { mode }), home = join(a.base, 'home'); mkdirSync(home);
    writeFileSync(join(a.docs, 'bill.txt'), 'x');
    await a.saver.save({ ...bills(), mode }, CSV, 'x');
    await a.saver.save({ ...letter(), mode, failures: bills().failures }, each('txt'), 'x');
    assert.deepEqual((await createSources(a.config, home).list('docs')).files.map(f => f.rel), ['bill.txt']);
  }
});

test('in a whole home folder results go in Documents', { skip: !existsSync(homedir()) }, () => {
  const papers = existsSync(join(homedir(), 'Documents')) ? join('Documents', COPIES_FOLDER) : COPIES_FOLDER;
  assert.equal(copiesFolder({ broad: true, root: realpathSync.native(homedir()) }), papers);
  assert.equal(copiesFolder({ broad: false, root: homedir() }), COPIES_FOLDER);
});

test('the note about AI help follows the setting', async t => {
  for (const documents of ['visible', 'properties', 'log_only'] as const) {
    const { saver, saved } = setup(t, { documents });
    await saver.save(bills(), XLSX, 'x'); await saver.save(letter(), each('txt'), 'x');
    const book = readFileSync(join(saved, 'x.xlsx'));
    assert.equal(/Prepared with help/.test(await extract(book, 'xlsx')), documents === 'visible');
    assert.equal(book.includes('docProps/custom.xml'), documents === 'properties');
    assert.equal(/Prepared with help/.test(readFileSync(join(saved, 'x.txt'), 'utf8')), documents === 'visible');
  }
});
