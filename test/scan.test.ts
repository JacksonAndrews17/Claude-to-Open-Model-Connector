/** Pictures and scans: read under the lock-down, and never released without a person. All people and data are invented. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { LocalCore } from '../src/core/api.ts';
import { extractAll } from '../src/core/extract.ts';
import { splitPages } from '../src/core/split.ts';
import type { Flag } from '../src/private/types.ts';
import { finish, job, me, setup } from './helpers.ts';
import { office } from './private-helpers.ts';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../fixtures/scans/${name}`, import.meta.url)));
const letter = fixture('letter.png'), photo = fixture('photo-upside-down.jpg');
const WORDS = /Dear Ms Quillfeather[,;][\s\S]*3 March 2026[\s\S]*£18,450[\s\S]*ninety days written notice[\s\S]*Marguerite Oduya/;
const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-scan-')));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** The compressed rows of a PNG, which a PDF can hold as they are. */
function idat(png: Buffer): Buffer {
  const out: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') out.push(png.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  return Buffer.concat(out);
}

interface Page { draw?: string; text?: string; invisible?: boolean; rotate?: number }
const FULL = 'q 612 0 0 465 0 300 cm /Scan Do Q', STENCIL = FULL.replace('Scan', 'Mask');
function pdf(pages: Page[]): Buffer {
  const objects: string[] = [], add = (s: string) => objects.push(s);
  const stream = (dict: string, data: string) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
  add(''); add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'), rows = idat(letter).toString('latin1');
  const packed = '/Type /XObject /Subtype /Image /Width 1000 /Height 760 /BitsPerComponent 1 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 1 /Columns 1000 >>';
  const scan = add(stream(`${packed} /ColorSpace /DeviceGray`, rows)), mask = add(stream(`${packed} /ImageMask true`, rows));
  const kids = pages.map(p => {
    const body = add(stream('', `${p.draw ?? ''} ${p.text ? `BT ${p.invisible ? '3 Tr' : ''} /F1 9 Tf 40 250 Td ${p.text.match(/.{1,60}/g)!.map(l => `(${l}) Tj 0 -12 Td`).join(' ')} ET` : ''}`));
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Rotate ${p.rotate ?? 0} /Contents ${body} 0 R /Resources << /Font << /F1 ${font} 0 R >> /XObject << /Scan ${scan} 0 R /Mask ${mask} 0 R >> >> >>`);
  });
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] >>`;
  let out = '%PDF-1.7\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at });
  const xref = out.length;
  return Buffer.from(`${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
const typed = { text: 'This page was typed on a computer and has real words on it.' };

test('a picture, and a photo saved upside down', async () => {
  for (const [bytes, kind] of [[letter, 'png'], [photo, 'jpg']] as const) {
    const r = await extractAll(bytes, { kind });
    assert.match(r.text, WORDS);
    assert.equal(r.scanned, true);
  }
});

test('junk, a cut-off picture and a huge one are refused', async () => {
  const huge = Buffer.from(letter);
  huge.writeUInt32BE(60_000, 16); huge.writeUInt32BE(60_000, 20);
  for (const bytes of [Buffer.from('not a picture at all'), Buffer.alloc(0), huge, photo.subarray(0, 300)]) {
    await assert.rejects(extractAll(bytes, { kind: 'png' }), { code: 'unreadable_file' });
  }
});

test('scanned pdf pages: a picture, a stencil, upside down, and in strips', async () => {
  const strips = ['q 612 0 0 465 0 300 cm 0 0.5 1 0.5 re W n /Scan Do Q', 'q 1 0 0 1 0 300 cm q 612 0 0 465 0 0 cm /Scan Do Q Q'].join(' ');
  const pages = [{ draw: FULL }, { draw: STENCIL }, { draw: FULL, rotate: 180 }, { draw: FULL, rotate: 90 }, { draw: strips }];
  await Promise.all(pages.map(async page => {
    const r = await extractAll(pdf([page]), { kind: 'pdf' });
    assert.match(r.text, WORDS, JSON.stringify(page));
    assert.equal(r.scanned, true);
  }));
});

test('typed, scanned and blank pages in one pdf', async () => {
  const file = pdf([typed, { draw: FULL, text: 'Exhibit 4, page 12 of the bundle' }, {}]);
  const r = await extractAll(file, { kind: 'pdf' });
  assert.equal(r.scanned, true);
  assert.match(r.text, /^This page was typed[^\n]*\n\nExhibit 4[^\n]*\nHarrow[\s\S]*Oduya\n\n\[Page 3 has no readable text\]$/);
  assert.deepEqual(await extractAll(file, { kind: 'pdf', outline: true }), { text: '', scanned: true, pages: [typed.text.length, null, 0] });
  // One part of a file. A blank one is not a failure.
  assert.doesNotMatch((await extractAll(file, { kind: 'pdf', pages: [2, 2] })).text, /typed|Page 3/);
  assert.equal((await extractAll(file, { kind: 'pdf', pages: [3, 3] })).text, '[Page 3 has no readable text]');
});

test('words another program read from a scan count as a scan, and typed pages do not', async () => {
  const r = await extractAll(pdf([{ draw: FULL, invisible: true, text: 'Words some scanner put behind the picture. '.repeat(8) }]), { kind: 'pdf' });
  assert.equal(r.scanned, true);
  assert.doesNotMatch(r.text, /Quillfeather/);
  assert.equal((await extractAll(pdf([typed]), { kind: 'pdf' })).scanned, undefined);
  assert.equal((await extractAll(pdf([{ ...typed, draw: 'q 60 0 0 40 40 700 cm /Scan Do Q' }]), { kind: 'pdf' })).scanned, undefined);
});

test('a scan that is too long for one piece says so', async () => {
  await assert.rejects(extractAll(pdf(Array.from({ length: 41 }, () => ({ draw: 'q 400 0 0 5 0 0 cm /Scan Do Q' }))), { kind: 'pdf' }, { timeoutMs: 60_000 }), { code: 'too_large' });
});

test('the reader gets no worker threads', async () => {
  const script = join(tmp, 'probe.mjs');
  writeFileSync(script, `import { Worker } from 'node:worker_threads';
    let r = 'allowed'; try { new Worker('', { eval: true }) } catch (e) { r = e.code }
    process.stdout.write(JSON.stringify({ text: r }), () => process.exit(0));`);
  assert.equal((await extractAll(Buffer.alloc(0), { kind: 'png' }, { script })).text, 'ERR_ACCESS_DENIED');
});

test('pages are grouped into parts', () => {
  assert.deepEqual(splitPages([null, null, null, null, null], 4500), [[1, 2], [3, 4], [5, 5]]);
  assert.deepEqual(splitPages([300, 300, null, 300], 2200), [[1, 2], [3, 4]]);
  assert.deepEqual(splitPages([null, null], 500), [[1, 1], [2, 2]]);
});

test('an answer from a scan waits at every level, even after "approve the rest"', async () => {
  for (const level of ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'] as const) {
    const o = await office();
    if (level !== 'ask_every') o.levels.change('docs', level, { confirm: true });
    const plain = o.answer({ answer: { items: [{ days: 90 }] } });
    (await o.desk.review(plain))();
    o.desk.approveRest('job_1', o.desk.jobs().flatMap(j => j.items.map(i => ({ key: i.key, hash: i.hash }))));
    assert.equal(o.desk.counts('job_1').released, 1, level);
    (await o.desk.review(o.answer({ scanned: true, answer: { items: [{ days: 90 }] } })))();
    assert.deepEqual(o.desk.counts('job_1'), { waiting: 1, released: 1, withheld: 0 }, level);
    assert.ok(o.desk.jobs()[0]!.items[0]!.flags.includes('scanned' satisfies Flag));
    await o.close();
  }
});

test('a job reads pictures, splits a scan by page, and skips icons', async t => {
  const s = await setup({ files: { 'a.md': 'Typed words.' }, mode: 'open' });
  t.after(() => s.close());
  writeFileSync(join(s.docs, 'letter.png'), Buffer.concat([letter, Buffer.alloc(8 * 1024)]));
  writeFileSync(join(s.docs, 'icon.png'), letter.subarray(0, 500));
  writeFileSync(join(s.docs, 'scan.pdf'), pdf(Array.from({ length: 3 }, () => ({ draw: FULL }))));
  const started = await s.core.startJob(me, { ...job, split: 'per_chunk' });
  assert.equal(started.skipped, 1);
  const done = await finish(s.core, started.job_id);
  assert.equal(done.status, 'done');
  assert.equal(done.progress.failed, 0);
  assert.ok(done.results.filter(r => r.file === 'scan.pdf').every(r => /of/.test(r.part ?? '')));
  assert.match(JSON.stringify(s.fake.requests), /Quillfeather/);
});

test('a preview of a scan says that the answer will wait', async t => {
  const s = await setup({ files: {}, mode: 'private' });
  t.after(() => s.close());
  writeFileSync(join(s.docs, 'photo.jpg'), photo);
  const core = s.core as LocalCore;
  for (const level of ['auto', 'bypass'] as const) {
    core.levels.change('docs', level, { confirm: true });
    const p = await core.preview.run({ source: 'docs', file: 'photo.jpg' }, new AbortController().signal);
    assert.ok(p.waits && p.flags.includes('scanned'), level);
    assert.match(p.source.text, /Oduya/);
  }
});
