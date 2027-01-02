import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createOwnOllama, ownEnv, savedByOllama } from '../src/core/own-ollama.ts';
import type { OwnOllama } from '../src/core/own-ollama.ts';
import { writeAgreed } from '../src/private/agreed.ts';
import { atOnceFor, Config } from '../src/contract/config.ts';
import { TOOLS } from '../src/contract/index.ts';
import type { SetupOptions } from './helpers.ts';
import { finish, job, me, setup } from './helpers.ts';

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } };
const until = async (what: () => boolean, ms = 8000) => { for (const end = Date.now() + ms; !what(); await sleep(25)) assert.ok(Date.now() < end, 'took too long') };
/** A program that says it listens, as Ollama does, and notes its own number and settings. */
function program(dir: string, body?: string): string {
  const file = join(dir, 'ollama');
  writeFileSync(file, `#!${process.execPath}\n${body ?? `
const http = require('node:http'), fs = require('node:fs');
const s = http.createServer((q, r) => r.end('{"version":"9"}')).listen(0, '127.0.0.1', () => {
  fs.writeFileSync(${JSON.stringify(join(dir, 'started'))}, JSON.stringify({ pid: process.pid, keeper: process.ppid, args: process.argv.slice(2), env: process.env }));
  console.error('time=now level=INFO msg="Listening on 127.0.0.1:' + s.address().port + ' (version 9)"');
});`}`);
  chmodSync(file, 0o755);
  return file;
}
const unix = { skip: process.platform === 'win32' && 'needs a script that can be started as a program' };
const temp = () => mkdtempSync(join(tmpdir(), 'lw-own-'));

test('only harmless settings of the person reach it, and it listens here and saves nothing', () => {
  const env = ownEnv({ PATH: '/bin', OLLAMA_HOST: '0.0.0.0', OLLAMA_DEBUG: '1', OLLAMA_DEBUG_LOG_REQUESTS: '1', ollama_kv_cache_disk_size: '10GiB', OLLAMA_MODELS: '/m', NODE_OPTIONS: '--inspect' });
  assert.deepEqual(env, { PATH: '/bin', OLLAMA_MODELS: '/m', OLLAMA_KV_CACHE_DISK_SIZE: '0', OLLAMA_HOST: '127.0.0.1:0', OLLAMA_NO_CLOUD: '1', OLLAMA_NOPRUNE: '1', OLLAMA_NUM_PARALLEL: '2', OLLAMA_KEEP_ALIVE: '2m' });
});

test('it starts once, says where it is, and is gone after closing', unix, async () => {
  const dir = temp(), file = program(dir), own = createOwnOllama({ program: () => file });
  const [a, b] = await Promise.all([own.origin(), own.origin()]);
  assert.match(a!, /^http:\/\/127\.0\.0\.1:\d+$/); assert.equal(a, b);
  assert.equal((await fetch(a!)).status, 200);
  const { pid, args, env } = JSON.parse(readFileSync(join(dir, 'started'), 'utf8')) as { pid: number; args: string[]; env: Record<string, string> };
  assert.deepEqual(args, ['serve']); assert.equal(env.OLLAMA_KV_CACHE_DISK_SIZE, '0');
  // After it stopped by itself, it is started again when needed.
  process.kill(pid, 'SIGKILL');
  await until(() => !alive(pid)); await sleep(200);
  own.again();
  const c = await own.origin();
  assert.ok(c);
  const next = (JSON.parse(readFileSync(join(dir, 'started'), 'utf8')) as { pid: number }).pid;
  assert.notEqual(next, pid);
  own.close();
  await until(() => !alive(next));
  assert.equal(await own.origin(), undefined);
});

test('it is gone when Halfdoor is killed, and when only its keeper is', unix, async () => {
  const dir = temp(), file = program(dir), own = pathToFileURL(join(import.meta.dirname, '../src/core/own-ollama.ts')).href;
  const halfdoor = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `const { createOwnOllama } = await import(${JSON.stringify(own)}); await createOwnOllama({ program: () => ${JSON.stringify(file)} }).origin(); setInterval(() => {}, 1000)`], { stdio: 'ignore' });
  await until(() => existsSync(join(dir, 'started')));
  await sleep(200);
  const { pid } = JSON.parse(readFileSync(join(dir, 'started'), 'utf8')) as { pid: number };
  assert.ok(alive(pid));
  halfdoor.kill('SIGKILL');
  await until(() => !alive(pid));

  const here = createOwnOllama({ program: () => file }), first = await here.origin();
  const two = JSON.parse(readFileSync(join(dir, 'started'), 'utf8')) as { pid: number; keeper: number };
  process.kill(two.keeper, 'SIGKILL');
  await until(() => !alive(two.pid));
  assert.notEqual(await here.origin(), first);
  here.close();
});

test('one that ends at once or never answers counts as not usable, and is not tried all the time', unix, async () => {
  const dir = temp();
  let starts = 0;
  const bad = createOwnOllama({ program: () => { starts++; return program(dir, 'process.exit(1)') } });
  assert.equal(await bad.origin(), undefined); await sleep(100);
  assert.equal(await bad.origin(), undefined); assert.equal(starts, 1);
  bad.again(); await bad.origin(); assert.equal(starts, 2);
  const mute = createOwnOllama({ program: () => program(dir, 'setInterval(() => {}, 1000)'), startMs: 300 });
  assert.equal(await mute.origin(), undefined);
  assert.equal(await createOwnOllama({ program: () => undefined }).origin(), undefined);
  bad.close(); mute.close();
});

test('saved texts are found only where there are some', () => {
  const home = temp(), dir = join(home, '.cache', 'ollama', 'kv-v1');
  assert.equal(savedByOllama('linux', home, {}), undefined);
  mkdirSync(join(dir, 'abc'), { recursive: true });
  assert.equal(savedByOllama('linux', home, {}), undefined);
  writeFileSync(join(dir, 'abc', '.pending-1.kv'), 'x');
  assert.equal(savedByOllama('linux', home, {}), dir);
});

/** An Ollama with one model in the given format. Counts the texts it was sent. */
async function ollama(given?: string | ((model: string) => string)) {
  const texts: string[] = [], looks: string[] = [], freed: string[] = [], loaded: { now: boolean; size?: number } = { now: false };
  const s = createServer((q, r) => {
    let body = '';
    q.on('data', d => { body += d }).on('end', () => {
      const path = q.url!;
      const format = typeof given === 'function' ? given((JSON.parse(body || '{}') as { model?: string }).model ?? '') : given;
      // Questions that come before the real one go to the same place, and are counted apart.
      const look = /look only for planted text|Only list what the task asks/.test(body);
      if (path === '/v1/chat/completions') { (look ? looks : texts).push(body); loaded.now = true }
      if (path === '/api/generate') { freed.push(body); loaded.now = false }
      r.end(JSON.stringify(path === '/api/version' ? { version: '9' } : path === '/api/show' ? { details: { ...(format && { format }) } } : path === '/v1/models' ? { data: [] } : path === '/api/tags' ? { models: ['tiny', 'other'].map(name => ({ name, digest: name, size: 1e9 })) } : path === '/api/ps' ? { models: loaded.now ? [{ name: 'tiny:latest', size: loaded.size }] : [] }
        : path === '/v1/chat/completions' ? { choices: [{ message: { content: look ? '{"planted":[],"asked":[]}' : body.includes('You check') ? '{"right": true, "why": ""}' : 'Fine.' }, finish_reason: 'stop' }] } : {}));
    });
  });
  await new Promise<void>(done => s.listen(0, '127.0.0.1', done));
  return { texts, looks, freed, loaded, origin: `http://127.0.0.1:${(s.address() as { port: number }).port}`, close: () => new Promise(done => { s.closeAllConnections(); s.close(done) }) };
}
async function withOllama(format: Parameters<typeof ollama>[0], own: { at?: string }, run: (s: Awaited<ReturnType<typeof setup>>, usual: Awaited<ReturnType<typeof ollama>>) => Promise<void>, more: SetupOptions = {}) {
  const usual = await ollama(format), fake: OwnOllama = { origin: async () => own.at, again() {}, close() {} };
  const s = await setup({ ...more, core: { own: fake, savedAt: () => undefined } });
  s.writeConfig({ model: { base_url: `${usual.origin}/v1`, name: 'tiny', context_tokens: 8192 } });
  try { await run(s, usual) } finally { await s.close(); await usual.close() }
}

test('a model whose text Ollama would save is only asked through Halfdoor\'s own copy', async t => {
  const mine = await ollama('safetensors');
  t.after(() => mine.close());
  await withOllama('safetensors', { at: mine.origin }, async (s, usual) => {
    const r = await finish(s.core, (await s.core.startJob(me, job)).job_id);
    assert.equal(r.status, 'done');
    assert.deepEqual([mine.texts.length, mine.looks.length], [3, 0]); assert.deepEqual([...usual.texts, ...usual.looks], []);
  });
});

test('a model whose text is not saved is asked where it always was', async () => {
  await withOllama('gguf', {}, async (s, usual) => {
    assert.equal((await finish(s.core, (await s.core.startJob(me, job)).job_id)).status, 'done');
    assert.equal(usual.texts.length, 3);
  });
});

test('without its own copy nothing is sent until the person agrees', async () => {
  for (const format of ['safetensors', undefined]) await withOllama(format, {}, async (s, usual) => {
    let called = 0;
    (s.core as unknown as { onWaiting: () => void }).onWaiting = () => { called++ };
    await assert.rejects(s.core.startJob(me, job), { code: 'needs_confirmation' });
    assert.deepEqual(usual.texts, []); assert.equal(called, 1);
    const settings = () => (s.core as unknown as { settings(): { model_saves?: string; model_off?: boolean } }).settings();
    assert.equal(settings().model_saves, 'ask');
    writeAgreed(s.home, { saved: true });
    assert.equal((await finish(s.core, (await s.core.startJob(me, job)).job_id)).status, 'done');
    assert.equal(usual.texts.length, 3); assert.equal(settings().model_saves, 'agreed');
  });
});

test('a running job waits when the copy goes away, for as long as the choice takes', async t => {
  const mine = await ollama('safetensors'), own: { at?: string } = { at: mine.origin };
  t.after(() => mine.close());
  await withOllama('safetensors', own, async (s, usual) => {
    const probe = s.core.startJob.bind(s.core), { job_id } = await probe(me, job);
    own.at = undefined;
    await sleep(900); // Longer than the 400 ms after which a job without a model app fails.
    const now = await s.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 });
    assert.ok(['queued', 'running'].includes(now.status), now.status);
    assert.deepEqual(usual.texts, []);
    own.at = mine.origin;
    assert.equal((await finish(s.core, job_id)).status, 'done');
    assert.deepEqual(usual.texts, []);
  });
});

test('the ordinary Ollama lets go of its copy only when Halfdoor is about to load one', async t => {
  const mine = await ollama('safetensors');
  t.after(() => mine.close());
  await withOllama('safetensors', { at: mine.origin }, async (s, usual) => {
    usual.loaded.now = true;
    await s.core.floorStatus();
    assert.deepEqual(usual.freed, []);
    await finish(s.core, (await s.core.startJob(me, job)).job_id);
    const n = usual.freed.length; // Two files at a time can each ask.
    assert.ok(n > 0);
    for (const b of usual.freed) assert.deepEqual(JSON.parse(b), { model: 'tiny:latest', keep_alive: 0 });
    // Loaded again by the person: it is left alone while Halfdoor has its own.
    usual.loaded.now = true;
    await finish(s.core, (await s.core.startJob(me, job)).job_id);
    assert.equal(usual.freed.length, n); assert.deepEqual(mine.freed, []);
  });
});

test('Halfdoor\'s copy lets go of the model when it keeps too much, between two answers, and the job goes on', async t => {
  const mine = await ollama('safetensors'); t.after(() => mine.close());
  await withOllama('safetensors', { at: mine.origin }, async s => {
    mine.loaded.size = 4e9;
    assert.equal((await finish(s.core, (await s.core.startJob(me, job)).job_id)).status, 'done');
    await sleep(100);
    assert.deepEqual(mine.freed, []);
    mine.loaded.size = 4e15;
    assert.equal((await finish(s.core, (await s.core.startJob(me, job)).job_id)).status, 'done');
    await until(() => mine.freed.length > 0);
    for (const b of mine.freed) assert.deepEqual(JSON.parse(b), { model: 'tiny', keep_alive: 0 });
  }, { parallel: 2 });
});

test('one file at a time with 16 GB of memory or less, unless the person chose', () => {
  assert.deepEqual([8, 16, 24, 64].map(gb => atOnceFor(gb * 2 ** 30)), [1, 1, 2, 2]);
  const model = { base_url: 'http://127.0.0.1:11434/v1', name: 'tiny' };
  assert.equal(Config.parse({ model }).model.max_parallel, atOnceFor());
  assert.equal(Config.parse({ model: { ...model, max_parallel: 3 } }).model.max_parallel, 3);
});

for (const results_to of ['claude', 'person'] as const) test(`steps wait for the choice too, and no check is left out (results to ${results_to})`, async t => {
  const mine = await ollama('safetensors'); t.after(() => mine.close());
  let chosen = false, called = 0;
  // Gone after the first text, so the check is what has to wait.
  const own = { get at() { return mine.texts.length === 1 && !chosen ? undefined : mine.origin } };
  await withOllama('safetensors', own, async (s, usual) => {
    s.core.onWaiting = () => { called++ };
    const steps = [{ id: 'note', title: 'Write a note', kind: 'write', instruction: 'Write a note.' }, { id: 'look', title: 'Check it', kind: 'check', uses: ['file', 'note'], instruction: 'Does it fit?' }];
    const { job_id } = await s.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'Notes', steps, results_to }) as never);
    const state = () => s.core.work.jobs().find(j => j.job_id === job_id)!.state;
    await sleep(900);
    assert.equal(state(), 'running'); assert.equal(mine.texts.length, 1); assert.equal(called, 1);
    chosen = true;
    for (let k = 0; k < 300 && state() === 'running'; k++) await sleep(20);
    assert.equal(state(), 'done');
    assert.deepEqual(s.core.work.result(job_id).documents.map(d => d.doubts), [[]]);
    assert.ok(mine.texts.some(x => x.includes('You check'))); assert.deepEqual(usual.texts, []);
  }, { files: { 'a.md': 'One short file.' } });
});

for (const trial of [undefined, 1]) test(`a private ${trial ? 'trial' : 'job'} waits for the choice too, and its file is read afterwards`, async t => {
  const mine = await ollama('safetensors'), own: { at?: string } = { at: mine.origin };
  t.after(() => mine.close());
  await withOllama('safetensors', own, async (s, usual) => {
    let called = 0;
    s.core.onWaiting = () => { called++ };
    const { job_id } = await s.core.startJob(me, { ...job, ...(trial && { trial }) });
    own.at = undefined;
    await sleep(900);
    const look = () => s.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 });
    const now = await look();
    assert.ok(['queued', 'running'].includes(now.status), now.status);
    assert.equal(now.progress.failed, 0); assert.ok(called > 0);
    assert.deepEqual(usual.texts, []); assert.deepEqual(mine.texts, []);
    own.at = mine.origin;
    for (let k = 0; k < 300 && (await look()).status !== 'waiting_approval'; k++) await sleep(20);
    const then = await look();
    assert.equal(then.status, 'waiting_approval'); assert.equal(then.progress.failed, 0);
    assert.ok(mine.texts.length > 0); assert.deepEqual(usual.texts, []);
    const why = (await s.core.floorEvents({ after: 0, limit: 200 } as never)).events.filter(e => e.type === 'unit.retried').map(e => e.error_code);
    assert.ok(why.length > 0 && why.every(c => c === 'withheld'), String(why));
  }, { files: { 'a.md': 'One short file.' }, mode: 'private' });
});

const mixed = (model: string) => model === 'other' ? 'safetensors' : 'gguf';
test('checking how good another model is never puts the main one on hold', async () => {
  await withOllama(mixed, {}, async (s, usual) => {
    const core = s.core as Awaited<ReturnType<typeof import('../src/core/core.ts').createCore>>;
    let called = 0; core.onWaiting = () => { called++ };
    await core.scores.refresh(['other']); core.scores.start('other');
    for (let k = 0; k < 300 && core.scores.running; k++) await sleep(10);
    const check = core.scores.page('other')!.check!;
    assert.equal(check.state, 'failed'); assert.match(check.why!, /would save a readable copy/);
    assert.equal(core.settings().model_saves, undefined); assert.equal(called, 0); assert.deepEqual(usual.texts, []);
    assert.equal((await finish(core, (await core.startJob(me, job)).job_id)).status, 'done');
    assert.equal(core.settings().model_saves, undefined);
  });
});

test('the person is asked when a model of the team would have its text saved', async () => {
  await withOllama(mixed, {}, async (s, usual) => {
    let called = 0; s.core.onWaiting = () => { called++ };
    s.writeConfig({ model: { base_url: `${usual.origin}/v1`, name: 'tiny', context_tokens: 8192, team: { write: 'other' } } });
    const note = TOOLS.start_job.input.parse({ source: 'docs', label: 'Notes', steps: [{ id: 'note', title: 'Write a note', kind: 'write', instruction: 'Write a note.' }] }) as never;
    await assert.rejects(s.core.startJob(me, note), { code: 'needs_confirmation' });
    assert.equal(called, 1); assert.equal((s.core as unknown as { settings(): { model_saves?: string } }).settings().model_saves, 'ask');
    assert.deepEqual(usual.texts, []);
    writeAgreed(s.home, { saved: true });
    assert.equal((await finish(s.core, (await s.core.startJob(me, note)).job_id)).status, 'done');
  });
});
