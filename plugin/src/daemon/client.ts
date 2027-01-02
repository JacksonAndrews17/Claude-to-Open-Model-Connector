/** A Core that lives in the background helper. Starts the helper when nothing answers. */
import { spawn as spawnProcess } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { closeSync, copyFileSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { LwError } from '../contract/index.ts';
import type { ErrorCode, KeptJob, ToolInput, ToolOutput, ViewPress, ViewState } from '../contract/index.ts';
import type { Core } from '../core/api.ts';
import type { Claim } from '../private/pairing.ts';
import { ensureHome, replaceFile } from '../core/home.ts';
import { starter } from '../setup.ts';
import { assertOwnFolder, socketPathFor } from './paths.ts';

export interface ConnectOptions {
  home: string;
  version: string;
  /** Starts the helper. Replaceable for tests. */
  spawn?: (home: string) => ChildProcess | void;
}

/** Written by a helper that could not start, so the person is told why. */
export const START_ERROR_FILE = 'daemon.error.json';

// Windows checks a program the first time it runs, which can take a while.
const WAIT_MS = process.platform === 'win32' ? 30_000 : 10_000;
const NO_START = 'The Halfdoor background helper did not start. Ask the person to quit this app completely, open it again and try once more. If that doesn\'t help, restarting the computer usually does.';
/** Safe to send twice. The others may have been carried out before the connection dropped. */
const REPEATABLE = new Set(['listSources', 'checkJob', 'listScores', 'listKept', 'floorStatus', 'floorEvents', 'setupStatus', 'viewState']);

/**
 * The Node.js that runs the helper. Windows can't delete a program that is running, so a helper
 * started from the desktop file's own copy would block removing or updating it. It gets a copy in the data folder.
 */
export function helperNode(home: string, node = process.execPath): string {
  if (process.platform !== 'win32' || basename(dirname(node)) !== 'runtime') return node;
  const dir = join(home, 'runtime'), copy = join(dir, `node-${process.version}.exe`), temp = `${copy}.${process.pid}.tmp`;
  const ready = () => { try { return statSync(copy).size === statSync(node).size } catch { return false } };
  if (ready()) return copy;
  try {
    mkdirSync(dir, { recursive: true });
    copyFileSync(node, temp);
    replaceFile(temp, copy);
    for (const old of readdirSync(dir)) if (join(dir, old) !== copy) try { rmSync(join(dir, old), { force: true }) } catch { /* still running */ }
  } catch { rmSync(temp, { force: true }) }
  return ready() ? copy : node;
}

function spawnDaemon(home: string): ChildProcess {
  const cli = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? '../cli.ts' : '../cli.js', import.meta.url));
  const log = join(home, 'daemon.log');
  let flag = 'a';
  try { if (statSync(log).size > 1_000_000) flag = 'w' } catch { /* no log yet */ }
  const fd = openSync(log, flag, 0o600);
  try {
    const child = spawnProcess(helperNode(home), [cli, 'daemon'], {
      cwd: home, detached: true, stdio: ['ignore', fd, fd], windowsHide: true,
      env: { ...process.env, HALFDOOR_HOME: home },
    });
    child.unref();
    return child;
  } finally { closeSync(fd) }
}

interface Answer { ok?: boolean; result?: any; error?: { code: ErrorCode; message: string }; version?: string }

export interface Client extends Core {
  ensure(): Promise<void>;
  /** Opens the Halfdoor app. */
  openApproval(): Promise<void>;
  /** The same, unless one is already up. Opening a second one signs the first one out. */
  showApproval(): Promise<void>;
  openFloor(): Promise<void>;
  /** Asks the person, in the Halfdoor window, to let this terminal show what waits. Gives back nothing private. */
  pairTerminal(i: { hash: string }): Promise<{ id: string; number: number }>;
  claimTerminal(i: { id: string; secret: string }): Promise<Claim>;
  cancelTerminal(i: { id: string; secret: string }): Promise<void>;
  /** Opens the setup page. Works before anything is set up. */
  openSetup(): Promise<void>;
  /** The live view inside Claude. */
  viewState(): Promise<ViewState>;
  viewPress(p: ViewPress): Promise<{ did: 'done' | 'opened' }>;
  /** Setup from the chat. These work before anything is set up too. */
  listKept(): Promise<KeptJob[]>;
  keepJob(i: ToolInput<'keep_job'>): Promise<ToolOutput<'keep_job'>>;
  setupStatus(i: ToolInput<'setup_status'>): Promise<ToolOutput<'setup_status'>>;
  setUp(i: ToolInput<'set_up'>): Promise<ToolOutput<'set_up'>>;
}

/** A client that does not touch the helper until it is first used. */
export function createClient(o: ConnectOptions): Client {
  const home = resolve(o.home);
  const spawn = o.spawn ?? spawnDaemon;
  const open = new AbortController();
  let starting: Promise<void> | undefined;
  let connected = false;

  function http(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Answer> {
    return new Promise((done, fail) => {
      const socketPath = socketPathFor(home);
      assertOwnFolder(socketPath);
      const req = request({ socketPath, method, path, signal, agent: false }, res => {
        const parts: Buffer[] = [];
        res.on('data', d => parts.push(d));
        res.on('error', fail);
        res.on('end', () => {
          try { done(JSON.parse(Buffer.concat(parts).toString('utf8'))) } catch (e) { fail(e) }
        });
      });
      req.on('error', fail);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  const health = () => http('GET', '/health', undefined, AbortSignal.timeout(2000)).catch(() => undefined);

  function startError(since: number): LwError | undefined {
    try {
      const e = JSON.parse(readFileSync(join(home, START_ERROR_FILE), 'utf8'));
      if (e.at >= since) return new LwError(e.code, e.message);
    } catch { /* no report */ }
    return undefined;
  }

  async function start(): Promise<void> {
    ensureHome(home);
    const running = await health();
    if (running) {
      if (running.version === o.version) return;
      const asked = await http('POST', '/shutdown').catch(() => undefined);
      if (asked && !asked.result?.stopping) return; // busy, or too old to know how: keep using it
      while (await health()) await sleep(50);
    }
    const since = Date.now();
    let child: ChildProcess | void = undefined, spawnedAt = 0;
    while (Date.now() - since < WAIT_MS) {
      // Start again if ours gave up, for instance because the old helper still held the lock.
      const gone = child && child.exitCode !== null;
      if (!spawnedAt || (gone && Date.now() - spawnedAt > 500)) { child = spawn(home); spawnedAt = Date.now() }
      await sleep(50);
      if (await health()) return;
      const failed = startError(since);
      if (failed) throw failed;
    }
    throw new LwError('internal', NO_START);
  }

  const ensure = () => starting ??= start().then(() => { connected = true }).finally(() => { starting = undefined });

  async function call(method: string, params: unknown, caller?: unknown, signal?: AbortSignal): Promise<any> {
    const stop = signal ? AbortSignal.any([signal, open.signal]) : open.signal;
    const send = () => http('POST', '/rpc', { method, params, caller }, stop);
    let answer: Answer;
    try {
      // The first use also swaps out a helper left over from another version.
      if (!connected) await ensure();
      try { answer = await send() }
      catch (e) {
        if (stop.aborted) throw e;
        const code = (e as NodeJS.ErrnoException).code;
        // These two mean the request never arrived, so it is always safe to send again.
        if (code !== 'ENOENT' && code !== 'ECONNREFUSED' && !REPEATABLE.has(method)) throw e;
        await ensure();
        answer = await send();
      }
    } catch (e) {
      if (e instanceof LwError) throw e;
      if (stop.aborted) throw new LwError('cancelled', 'The request was cancelled.');
      throw new LwError('internal', 'Lost contact with the Halfdoor background helper. Check the job list before trying again.');
    }
    if (answer.ok) return answer.result;
    throw new LwError(answer.error?.code ?? 'internal', answer.error?.message ?? 'The background helper sent an unreadable answer.');
  }

  return {
    ensure,
    listSources: c => call('listSources', {}, c),
    startJob: (c, i, signal) => call('startJob', i, c, signal),
    checkJob: (c, i, signal) => call('checkJob', i, c, signal),
    listScores: () => call('listScores', {}),
    cancelJob: (c, i) => call('cancelJob', i, c),
    floorStatus: () => call('floorStatus', {}),
    listKept: () => call('listKept', {}),
    keepJob: i => call('keepJob', i),
    floorEvents: i => call('floorEvents', i),
    sayStep: (c, i) => call('sayStep', i, c),
    getReceipt: (c, i) => call('getReceipt', i, c),
    stampCopy: (c, i) => call('stampCopy', i, c),
    fillNames: (c, i) => call('fillNames', i, c),
    stopEverything: async () => { await call('stopEverything', {}) },
    resume: async () => { await call('resume', {}) },
    openApproval: async () => { await call('openApproval', {}) },
    showApproval: async () => { await call('showApproval', {}) },
    openFloor: async () => { await call('openFloor', {}) },
    pairTerminal: i => call('pairTerminal', i),
    claimTerminal: i => call('claimTerminal', i),
    cancelTerminal: async i => { await call('cancelTerminal', i) },
    viewState: () => call('viewState', {}),
    viewPress: p => call('viewPress', p),
    openSetup: async () => { starter(home); await call('openSetup', {}) },
    setupStatus: async i => { starter(home); return call('setupStatus', i) },
    setUp: async i => { starter(home); return call('setUp', i) },
    /** Only the helper knows this, and only the helper asks. */
    busy: () => false,
    /** Drops this connection. The helper and its jobs carry on. */
    close: async () => { open.abort() },
  };
}

export async function connect(o: ConnectOptions): Promise<Core> {
  const client = createClient(o);
  await client.ensure();
  return client;
}
