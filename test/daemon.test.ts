import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { LwError, UNTRUSTED_NOTE } from '../src/contract/index.ts';
import type { Core } from '../src/core/api.ts';
import { connect, createClient } from '../src/daemon/client.ts';
import { acquireLock } from '../src/daemon/lock.ts';
import { newSocketPath, socketPathFor, VERSION } from '../src/daemon/paths.ts';
import { startDaemon } from '../src/daemon/server.ts';

const src = (path: string) => new URL(`../src/${path}`, import.meta.url).href;
const homes: string[] = [];
const children: ChildProcess[] = [];
const caller = { app: 'test' };

function newHome(config = true): string {
  const home = mkdtempSync(join(tmpdir(), 'lw-'));
  homes.push(home);
  process.env.HALFDOOR_HOME = home;
  // Nothing listens on port 1, so no model is ever contacted.
  if (config) writeFileSync(join(home, 'config.json'), JSON.stringify({ model: { base_url: 'http://127.0.0.1:1/v1', name: 'fake-model' } }));
  return home;
}

const health = (home: string) => new Promise<{ pid: number; version: string } | undefined>(done => {
  request({ socketPath: socketPathFor(home), path: '/health', agent: false }, res => {
    let text = '';
    res.on('data', d => { text += d }).on('end', () => done(JSON.parse(text)));
  }).on('error', () => done(undefined)).end();
});

/** Runs a short script in its own Node process. */
function node(script: string, home: string, detached = false): ChildProcess {
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'inherit'], detached, env: { ...process.env, HALFDOOR_HOME: home },
  });
  children.push(child);
  return child;
}

after(async () => {
  for (const c of children) if (c.exitCode === null) c.kill('SIGKILL');
  for (const home of homes) {
    // Only helpers these tests started live in these folders.
    const h = await health(home);
    if (h && h.pid !== process.pid) process.kill(h.pid, 'SIGTERM');
    while (h && h.pid !== process.pid && await health(home)) await sleep(20);
    rmSync(home, { recursive: true, force: true });
  }
});

const started = (home: string) => readFileSync(join(home, 'events.jsonl'), 'utf8').split('\n').filter(l => l.includes('"server.started"')).length;
const idle = { busy: () => false, close: async () => {} };
const checkOutput = {
  job_id: 'job_1', status: 'running', mode: 'open', note: UNTRUSTED_NOTE, results: [], next_after: 0, more: false, failed_units: [],
  progress: { units: 1, queued: 0, running: 1, done: 0, failed: 0, cancelled: 0, waiting_approval: 0, withheld: 0 },
} as const;

async function inProcess(core: Partial<Core>, idleMs?: number) {
  const home = newHome(false);
  const daemon = await startDaemon({ core: { ...idle, ...core } as Core, socketPath: newSocketPath(home), version: VERSION, ...(idleMs && { idleMs }) });
  const client = createClient({ home, version: VERSION, spawn: () => {} });
  return { home, daemon, client };
}

test('socket and folder are private, and health reports version and pid', async () => {
  const { home, daemon } = await inProcess({});
  try {
    if (process.platform !== 'win32') { // See windows.test.ts.
      assert.equal(statSync(socketPathFor(home)).mode & 0o777, 0o600);
      assert.equal(statSync(dirname(socketPathFor(home))).mode & 0o777, 0o700);
    }
    assert.deepEqual(await health(home), { version: VERSION, pid: process.pid });
  } finally { await daemon.close() }
});

test('errors keep their code, and unexpected ones are hidden', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const { daemon, client } = await inProcess({
    listSources: async () => { throw new LwError('unknown_source', 'No such folder.') },
    floorStatus: async () => { throw new Error('secret /Users/x/file') },
    sayStep: async () => ({ ok: 'no' }) as any,
  });
  try {
    await assert.rejects(client.listSources(caller), { name: 'LwError', code: 'unknown_source', message: 'No such folder.' });
    for (const bad of [client.floorStatus(), client.sayStep(caller, { text: 'hi' })]) {
      await assert.rejects(bad, (e: LwError) => e.code === 'internal' && !e.message.includes('secret'));
    }
    assert.match(String(log.mock.calls[0]!.arguments[1]), /secret/);
    await assert.rejects(client.sayStep(caller, { text: '' }), { code: 'bad_input' });
    await assert.rejects(client.cancelJob(caller, { job_id: 'job_1', extra: 1 } as any), { code: 'bad_input' });
  } finally { await daemon.close() }
});

test('a client that gives up aborts checkJob in the helper', async () => {
  let aborted!: () => void, arrived!: () => void;
  const stopped = new Promise<void>(r => { aborted = r }), waiting = new Promise<void>(r => { arrived = r });
  const { daemon, client } = await inProcess({
    checkJob: (_c, _i, signal) => new Promise(done => {
      arrived();
      signal!.addEventListener('abort', () => { aborted(); done(checkOutput as any) });
    }),
  });
  try {
    const stop = new AbortController();
    const asked = assert.rejects(client.checkJob(caller, { job_id: 'job_1', after: 0, wait_seconds: 45 }, stop.signal), { code: 'cancelled' });
    await waiting;
    stop.abort();
    await Promise.all([asked, stopped]);
  } finally { await daemon.close() }
});

test('exits when idle, but not while busy', async () => {
  let busy = true;
  const { home, daemon } = await inProcess({ busy: () => busy }, 80);
  try {
    await sleep(250);
    assert.ok(await health(home));
    busy = false;
    await daemon.closed;
    assert.equal(await health(home), undefined);
  } finally { await daemon.close() }
});

test('two clients starting at once end with one helper', async () => {
  const home = newHome();
  const clients = await Promise.all([connect({ home, version: VERSION }), connect({ home, version: VERSION })]);
  for (const c of clients) assert.equal((await c.floorStatus()).stopped, false);
  assert.equal(started(home), 1);
  await clients[0]!.stopEverything();
  assert.equal((await clients[1]!.floorStatus()).stopped, true);
});

test('two processes starting at once also end with one helper', async () => {
  const home = newHome();
  const script = `
    const { connect } = await import(${JSON.stringify(src('daemon/client.ts'))});
    const core = await connect({ home: process.env.HALFDOOR_HOME, version: ${JSON.stringify(VERSION)} });
    await core.floorStatus();`;
  const codes = await Promise.all([node(script, home), node(script, home)].map(async c => (await once(c, 'exit'))[0]));
  assert.deepEqual(codes, [0, 0]);
  assert.equal(started(home), 1);
});

test('the helper outlives the client that started it, even when its process group is killed', async () => {
  const home = newHome();
  const app = node(`
    const { connect } = await import(${JSON.stringify(src('daemon/client.ts'))});
    await connect({ home: process.env.HALFDOOR_HOME, version: ${JSON.stringify(VERSION)} });
    console.log('connected');
    setInterval(() => {}, 1000);`, home, true);
  await once(app.stdout!, 'data');
  const before = await health(home);
  // Windows has no process groups.
  if (process.platform === 'win32') app.kill('SIGKILL');
  else process.kill(-app.pid!, 'SIGKILL');
  await once(app, 'exit');
  await sleep(100);
  assert.deepEqual(await health(home), before);
});

test('a client reconnects after the helper has gone', async () => {
  const home = newHome();
  const client = await connect({ home, version: VERSION });
  const first = (await health(home))!.pid;
  process.kill(first, 'SIGTERM');
  // The socket closes first; the lock goes once the Core has closed.
  // On Windows the process ends at once and leaves its lock, which the next one takes over.
  while (await health(home) || (process.platform !== 'win32' && existsSync(join(home, 'daemon.lock')))) await sleep(20);
  await client.floorStatus();
  assert.notEqual((await health(home))!.pid, first);
});

test('a lock left by a dead process is taken over; a live one is respected', async () => {
  const home = newHome();
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  writeFileSync(join(home, 'daemon.lock'), String(dead));
  const release = acquireLock(home)!;
  assert.ok(release);
  assert.equal(readFileSync(join(home, 'daemon.lock'), 'utf8'), String(process.pid));
  assert.equal(acquireLock(home), null);
  release();
  writeFileSync(join(home, 'daemon.lock'), String(dead));
  await (await connect({ home, version: VERSION })).floorStatus();
  assert.notEqual((await health(home))!.pid, dead);
});

test('an idle helper of another version is replaced', async () => {
  const home = newHome();
  const old = node(`
    const { runDaemon } = await import(${JSON.stringify(src('daemon/server.ts'))});
    const { createCore } = await import(${JSON.stringify(src('core/core.ts'))});
    await runDaemon({ home: process.env.HALFDOOR_HOME, makeCore: createCore, version: 'old' });`, home);
  while (!await health(home)) await sleep(20);
  const exited = once(old, 'exit');
  await connect({ home, version: VERSION });
  assert.equal((await health(home))!.version, VERSION);
  await exited;
});

test('a busy helper of another version is kept', async () => {
  const home = newHome(false);
  const daemon = await startDaemon({ core: { ...idle, busy: () => true } as Core, socketPath: newSocketPath(home), version: 'old' });
  try {
    await connect({ home, version: VERSION, spawn: () => assert.fail('should not start another') });
    assert.equal((await health(home))!.version, 'old');
  } finally { await daemon.close() }
});

test('the reason a helper could not start reaches the client', async () => {
  const home = newHome(false);
  await assert.rejects(connect({ home, version: VERSION }), (e: LwError) => e.code === 'config_invalid' && /not set up yet/.test(e.message));
  assert.equal(existsSync(join(home, 'daemon.lock')), false);
});

test('a lock from before the last restart of the computer does not block, even if its number is in use', () => {
  const home = mkdtempSync(join(tmpdir(), 'lw-boot-'));
  try {
    const lock = join(home, 'daemon.lock');
    writeFileSync(lock, String(process.ppid));
    assert.equal(acquireLock(home), null, 'a live process keeps its lock');
    utimesSync(lock, new Date(0), new Date(0));
    const release = acquireLock(home);
    assert.ok(release); release();
  } finally { rmSync(home, { recursive: true, force: true }) }
});

test('removing Halfdoor stops the helper, even with text waiting, and keeps the data folder', async () => {
  const home = newHome(), file = join(home, 'installed.js');
  writeFileSync(file, '');
  const helper = node(`
    const { runDaemon } = await import(${JSON.stringify(src('daemon/server.ts'))});
    const { createCore } = await import(${JSON.stringify(src('core/core.ts'))});
    await runDaemon({ home: process.env.HALFDOOR_HOME, installed: ${JSON.stringify(file)}, installedCheckMs: 100,
      makeCore: async o => ({ ...await createCore(o), busy: () => true }) });`, home);
  while (!await health(home)) await sleep(20);
  await sleep(300);
  assert.ok(await health(home), 'stays while it is installed');
  const exited = once(helper, 'exit');
  rmSync(file);
  assert.deepEqual(await exited, [0, null]);
  assert.ok(existsSync(join(home, 'events.jsonl')) && !existsSync(join(home, 'daemon.lock')));
});

test('uninstalling the Claude Code plugin stops the helper, though its files stay', async () => {
  const home = newHome(), app = join(home, 'app'), file = join(app, 'src', 'daemon', 'server.ts');
  mkdirSync(dirname(file), { recursive: true }); mkdirSync(join(app, '.in_use')); writeFileSync(file, '');
  const helper = node(`
    const { runDaemon } = await import(${JSON.stringify(src('daemon/server.ts'))});
    const { createCore } = await import(${JSON.stringify(src('core/core.ts'))});
    await runDaemon({ home: process.env.HALFDOOR_HOME, installed: ${JSON.stringify(file)}, installedCheckMs: 100,
      makeCore: async o => ({ ...await createCore(o), busy: () => true }) });`, home);
  while (!await health(home)) await sleep(20);
  writeFileSync(join(app, '.in_use', '1'), ''); writeFileSync(join(app, '.orphaned_at'), '1');
  await sleep(400);
  assert.ok(await health(home), 'stays while a session uses this copy');
  const exited = once(helper, 'exit');
  rmSync(join(app, '.in_use', '1'));
  assert.deepEqual(await exited, [0, null]);
});
