import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createHider, patternSecrets } from '../src/private/redact.ts';
import { downloadSpecialist, specialistFiles } from '../src/private/specialist-files.ts';
import { createSpecialist, searchBoth } from '../src/private/specialist-host.ts';
import { loadSpecialist, pieces } from '../src/private/specialist-model.ts';
import { fromMarks, LABELS } from '../src/private/specialist.ts';
import { redactorModel } from './private-helpers.ts';

const mark = (text: string, value: string, label = 'name', score = 0.9) => ({ start: text.indexOf(value), end: text.indexOf(value) + value.length, label, score });
const signal = new AbortController().signal;
function dir(t: TestContext) { const d = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-specialist-'))); t.after(() => rmSync(d, { recursive: true, force: true })); return d }

/** A stand-in for the process: `body` gets each request as `r` and answers with `say`. */
function helper(t: TestContext, body: string, o: { idleMs?: number; quietMs?: number } = {}) {
  const d = dir(t), script = join(d, 'child.mjs'), file = join(d, 'model');
  writeFileSync(file, 'x');
  writeFileSync(script, `import { createInterface } from 'node:readline'; import fs from 'node:fs'; import net from 'node:net'; import cp from 'node:child_process';
const say = x => process.stdout.write(JSON.stringify(x) + '\\n'); let n = 0;
const name = (r, v) => r.text.includes(v) ? [{ start: r.text.indexOf(v), end: r.text.indexOf(v) + v.length, label: 'name', score: 0.9 }] : [];
for await (const line of createInterface({ input: process.stdin })) { const r = JSON.parse(line); n++; ${body} }`);
  const s = createSpecialist(() => ({ model: file, words: file }), { script, ...o });
  t.after(() => s.close());
  return s;
}

test('marks become details to hide, and words that name nobody do not', () => {
  const text = 'My client asked the office to call Priya Vantongeren about the lease. mother rang. priya said ok.';
  const values = (...m: ReturnType<typeof mark>[]) => fromMarks(text, m).map(s => `${s.kind}:${s.value}`);
  assert.deepEqual(values(mark(text, 'Priya Vantongeren')), ['name:Priya Vantongeren']);
  assert.deepEqual(values(mark(text, 'My client'), mark(text, 'mother'), mark(text, 'the office', 'organization')), [], 'nobody in particular');
  assert.deepEqual(values(mark(text, 'priya')), ['name:priya'], 'a name in small letters still counts');
  assert.deepEqual(values(mark(text, 'lease', 'name', 0.5)), [], 'an everyday word needs more certainty');
  assert.deepEqual(values(mark(text, 'Priya Vantongeren', 'name', 0.29), mark(text, 'lease', 'condition', 0.49), mark(text, 'lease', 'nonsense')), []);
  assert.deepEqual(values(mark(text, 'call', 'account number', 0.6)), [], 'an account number has a digit');
});

test('pieces cover every character once and end at a line where they can', () => {
  for (const text of ['', 'short', 'word '.repeat(2000), 'x'.repeat(7000), `${'a line of text\n'.repeat(400)}`]) {
    const all = pieces(text);
    assert.equal(all.map(([a, b]) => text.slice(a, b)).join(''), text);
    assert.ok(all.every(([a, b]) => b > a && b - a <= 2400));
  }
  assert.ok(pieces('a line of text\n'.repeat(400)).every(([, b]) => b % 15 === 0));
});

test('the model\'s numbers are read as word ranges', async () => {
  const labels = Object.keys(LABELS), asked: number[][] = [];
  class Tensor { type: string; data: BigInt64Array; dims: readonly number[]; constructor(type: 'int64', data: BigInt64Array, dims: readonly number[]) { this.type = type; this.data = data; this.dims = dims } }
  const runtime = { Tensor, InferenceSession: { create: async () => ({ run: async (f: Record<string, Tensor>) => {
    const words = Number(f.text_lengths!.data[0]), data = new Float32Array(words * labels.length * 3).fill(-9);
    asked.push([...f.words_mask!.data].map(Number));
    const set = (w: number, part: number) => { data[(w * labels.length + labels.indexOf('name')) * 3 + part] = 4 };
    if (words > 3) { set(1, 0); set(1, 2); set(2, 2); set(2, 1) } // starts at word 1, goes on to word 2, ends there
    return { logits: { data } };
  } }) } };
  const find = await loadSpecialist(runtime, new Uint8Array(), { encode: w => ({ ids: [...w].map(c => c.charCodeAt(0)) }) });
  const text = 'Dear Mira Zanzibarova, hello', [m, ...rest] = await find(text);
  assert.equal(text.slice(m!.start, m!.end), 'Mira Zanzibarova'); assert.equal(m!.label, 'name'); assert.deepEqual(rest, []);
  asked.length = 0;
  await find('abcdefghi '.repeat(500));
  assert.ok(asked.length > 1 && asked.every(a => a.length < 2200), 'an odd text never makes one huge run');
});

test('it only ever adds to what the main model and the rules found', async t => {
  const text = 'Mira Zanzibarova wrote to Otto Quillfeather on 020 7946 0312.', s = helper(t, `say({ id: r.id, marks: name(r, 'Otto Quillfeather') })`);
  const a = { model: redactorModel(['Mira Zanzibarova']), context: 8192, signal };
  const without = await searchBoth(text, a), both = await searchBoth(text, a, s);
  for (const x of without.secrets) assert.ok(both.secrets.some(y => y.kind === x.kind && y.value === x.value));
  const out = createHider([...both.secrets, ...patternSecrets(text)]).hide(text);
  assert.doesNotMatch(out, /Mira|Zanzibarova|Otto|Quillfeather|7946/); assert.equal(both.complete, true);
});

test('positions stay right across pieces', async t => {
  const s = helper(t, `say({ id: r.id, marks: name(r, 'Otto Quillfeather') })`);
  const r = await s.find(`${'A plain line.\n'.repeat(300)}Otto Quillfeather came.`, signal);
  assert.deepEqual(r.secrets.map(x => x.value), ['Otto Quillfeather']); assert.equal(r.complete, true);
});

test('when it breaks, hangs or answers nonsense, the check counts as unfinished and the next one starts afresh', async t => {
  for (const [body, o] of [['process.exit(1)', {}], ['', { quietMs: 400 }], ['console.log("not json")', {}], [`say({ id: r.id, marks: [{ start: 0, end: 9e9, label: 'name', score: 1 }] })`, {}]] as const) {
    assert.deepEqual(await helper(t, body, o).find('Some text.', signal), { secrets: [], complete: false }, body);
  }
  const once = helper(t, `if (r.text.includes('boom')) process.exit(1); say({ id: r.id, marks: name(r, 'Otto Quillfeather') })`);
  assert.equal((await once.find('boom', signal)).complete, false);
  assert.equal((await once.find('Otto Quillfeather', signal)).secrets.length, 1);
});

test('without the model on this computer, nothing changes', async () => {
  const s = createSpecialist(() => undefined);
  assert.deepEqual(await s.find('Otto Quillfeather', signal), { secrets: [], complete: true });
  s.close();
});

test('it stops when idle, and a stopped job does not go on', async t => {
  const s = helper(t, `say({ id: r.id, marks: n > 1 ? name(r, 'Otto Quillfeather') : [] })`, { idleMs: 50 });
  await s.find('Otto Quillfeather', signal);
  await new Promise(ok => setTimeout(ok, 300));
  assert.equal((await s.find('Otto Quillfeather', signal)).secrets.length, 0, 'a new process counts from one again');
  await assert.rejects(s.find('Otto Quillfeather', AbortSignal.abort()));
});

test('its process can\'t read other files, write, start programs or see the environment', async t => {
  const secret = join(dir(t), 'secret.txt'); writeFileSync(secret, 'x');
  // Windows gives every program a few variables of its own, such as PATH, so a marker shows whether ours are passed on.
  process.env.HALFDOOR_TEST_MARKER = 'x'; t.after(() => { delete process.env.HALFDOOR_TEST_MARKER });
  const s = helper(t, `const no = f => { try { f(); return false } catch { return true } };
    const blocked = { read: no(() => fs.readFileSync(${JSON.stringify(secret)})), write: no(() => fs.writeFileSync(${JSON.stringify(secret + '2')}, 'x')), program: no(() => cp.execFileSync(process.execPath, ['-v'])),
      thread: no(() => new (process.getBuiltinModule('worker_threads').Worker)('1', { eval: true })), eval: no(() => Function('return 1')()), environment: !process.env.HALFDOOR_TEST_MARKER };
    const open = Object.keys(blocked).filter(k => !blocked[k]);
    say({ id: r.id, marks: name(r, open.length ? 'Open ' + open[0] : 'Locked Down') })`);
  const { secrets } = await s.find('Locked Down. Open read, Open write, Open program, Open thread, Open eval, Open environment.', signal);
  assert.deepEqual(secrets.map(x => x.value), ['Locked Down']);
  assert.equal(existsSync(`${secret}2`), false);
});

test('the download is used only if it is exactly the expected file', async t => {
  const home = dir(t), good = Buffer.from('the model'), sent: string[] = [];
  const server = createServer((req, res) => { sent.push(req.url!); if (req.url === '/gone') res.writeHead(404).end(); else res.end(req.url === '/bad' ? 'the m0del' : req.url === '/long' ? 'the model and more' : good) });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok)); t.after(() => { server.close(); server.closeAllConnections() });
  const from = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, f = (name: string) => [{ name, bytes: good.length, sha256: createHash('sha256').update(good).digest('hex') }];
  for (const name of ['bad', 'long', 'gone']) {
    await assert.rejects(downloadSpecialist(home, { from, files: f(name) }), { code: 'model_error' });
    assert.equal(existsSync(join(home, 'models', name)), false); assert.equal(existsSync(join(home, 'models', `${name}.part`)), false);
  }
  await downloadSpecialist(home, { from, files: f('good') });
  assert.equal(readFileSync(join(home, 'models', 'good'), 'utf8'), 'the model');
  await downloadSpecialist(home, { from, files: f('good') });
  assert.equal(sent.filter(u => u === '/good').length, 1, 'not fetched again');
  assert.equal(specialistFiles(home, join(home, 'none')), undefined);
});
