/** The background helper's front door: the Core over HTTP on a socket only this account can open. */
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LwError, TOOLS, ViewPress } from '../contract/index.ts';
import type { ToolName } from '../contract/index.ts';
import type { Caller, Core, LocalCore } from '../core/api.ts';
import { floorRoutes } from '../dashboard/serve.ts';
import type { Chat } from '../guide/chat.ts';
import { createGuide } from '../guide/guide.ts';
import { createCare } from '../private/care.ts';
import { eraseFiles, eraseFolder, eraseWindow } from '../private/erase.ts';
import { createNews } from '../private/news.ts';
import { appFor, appInstalled, refreshApp } from '../private/install.ts';
import { startPage } from '../private/page.ts';
import { createKeptJobs } from '../tasks/kept.ts';
import type { Page, PageOptions } from '../private/page.ts';
import { readChoices } from '../private/choices.ts';
import { createTray, makeTrayApp } from '../private/tray.ts';
import { makeWindowApp } from '../private/window.ts';
import { ensureHome } from '../core/home.ts';
import { START_ERROR_FILE } from './client.ts';
import { acquireLock } from './lock.ts';
import { assertOwnFolder, forgetSocketPath, newSocketPath, VERSION } from './paths.ts';

const MAX_BODY = 1_000_000;
const INTERNAL = 'Something went wrong inside Halfdoor. The details are in daemon.log in its data folder.';

type Run = (core: Core, caller: Caller, params: any, signal: AbortSignal) => Promise<unknown>;
const METHODS: Record<string, { tool?: ToolName; run: Run }> = {
  listSources: { tool: 'list_sources', run: (core, c) => core.listSources(c) },
  startJob: { tool: 'start_job', run: (core, c, p, signal) => core.startJob(c, p, signal) },
  checkJob: { tool: 'check_job', run: (core, c, p, signal) => core.checkJob(c, p, signal) },
  listScores: { tool: 'list_scores', run: core => core.listScores() },
  cancelJob: { tool: 'cancel_job', run: (core, c, p) => core.cancelJob(c, p) },
  floorStatus: { tool: 'floor_status', run: core => core.floorStatus() },
  floorEvents: { tool: 'floor_events', run: (core, _c, p) => core.floorEvents(p) },
  sayStep: { tool: 'say_step', run: (core, c, p) => core.sayStep(c, p) },
  getReceipt: { tool: 'get_receipt', run: (core, c, p) => core.getReceipt(c, p) },
  stampCopy: { tool: 'stamp_copy', run: (core, c, p) => core.stampCopy(c, p) },
  fillNames: { tool: 'fill_names', run: (core, c, p) => core.fillNames(c, p) },
  listKept: { run: async core => core.kept?.list() ?? [] },
  keepJob: { tool: 'keep_job', run: async (core, _c, { result: step, save, ...job }) => {
    if (!core.kept) throw new LwError('internal', 'Kept jobs are not available.');
    const { id, title } = core.kept.keepForClaude({ ...job, output: { step, ...(save && { save }) } });
    return { kept: id, title };
  } },
  stopEverything: { run: async core => { await core.stopEverything(); return null } },
  resume: { run: async core => { await core.resume(); return null } },
};

/** What a terminal may ask for. `halfdoor review --here` uses these, and so can anything running as the person, so no answer here is private. */
const Claiming = z.strictObject({ id: z.string().max(40), secret: z.string().min(20).max(100) });
const TERMINAL: Record<string, (page: Page, params: unknown) => unknown> = {
  pairTerminal(page, p) {
    const { hash } = z.strictObject({ hash: z.string().regex(/^[0-9a-f]{64}$/) }).parse(p), asked = page.terminal.ask(hash);
    page.bring();
    return asked;
  },
  claimTerminal(page, p) { const { id, secret } = Claiming.parse(p); return page.terminal.claim(id, secret) },
  cancelTerminal(page, p) { const { id, secret } = Claiming.parse(p); page.terminal.cancel(id, secret); return null },
};

const Rpc = z.object({ method: z.string(), params: z.unknown().optional(), caller: z.object({ app: z.string().max(64) }).optional() });

export interface Daemon {
  close(): Promise<void>;
  /** Resolves once the helper has stopped listening, for any reason. The caller then closes the Core. */
  closed: Promise<void>;
}

async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) throw new LwError('too_large', 'The request is too large.');
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) }
  catch { throw new LwError('bad_input', 'The request was not readable.') }
}

const send = (res: ServerResponse, status: number, value: unknown) => {
  if (res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify(value));
};

const answering = (socketPath: string) => new Promise<boolean>(done => {
  request({ socketPath, path: '/health', agent: false, timeout: 1000 }, res => { res.resume(); done(true) })
    .on('timeout', function (this: import('node:http').ClientRequest) { this.destroy() })
    .on('error', () => done(false)).end();
});

/** The local pages. `busy` is true while the setup page is in use. */
export type Pages = Page & { openSetup?(): void; setup?: Chat; busy?(): boolean; /** Halfdoor's own app, once it can be added. */ openInstall?(): void; installed?(): boolean };

export async function startDaemon(o: { core: Core; socketPath: string; version: string; idleMs?: number; page?: Pages }): Promise<Daemon> {
  const { core, socketPath, version, page, idleMs = 15 * 60_000 } = o;
  const pipe = process.platform === 'win32';
  if (!pipe) {
    mkdirSync(dirname(socketPath), { recursive: true, mode: 0o700 });
    assertOwnFolder(socketPath);
    chmodSync(dirname(socketPath), 0o700);
  }
  if (await answering(socketPath)) throw new Error('A Halfdoor helper is already listening here.');
  if (!pipe) rmSync(socketPath, { force: true });

  const calls = new Set<AbortController>();
  let lastCall = Date.now(), stopping = false;
  let finished!: () => void;
  const closed = new Promise<void>(done => { finished = done });

  async function rpc(req: IncomingMessage, res: ServerResponse) {
    const abort = new AbortController();
    calls.add(abort);
    res.on('close', () => { if (!res.writableFinished) abort.abort() });
    try {
      const asked = Rpc.safeParse(await body(req));
      if (asked.success && ['openApproval', 'showApproval', 'openFloor', 'openSetup'].includes(asked.data.method)) {
        if (!page) throw new LwError('internal', 'The local pages are not running.');
        // On the person's screen. The address is not in the answer.
        if (asked.data.method === 'openSetup') page.openSetup?.();
        else if (asked.data.method === 'openFloor') page.openFloor();
        else if (asked.data.method === 'showApproval') page.nudge(true);
        else page.bring();
        return send(res, 200, { ok: true, result: null });
      }
      if (asked.success && Object.hasOwn(TERMINAL, asked.data.method)) {
        if (!page) throw new LwError('internal', 'The local pages are not running.');
        try { return send(res, 200, { ok: true, result: TERMINAL[asked.data.method]!(page, asked.data.params) }) }
        catch (e) { throw e instanceof z.ZodError ? new LwError('bad_input', 'The request did not have the expected fields.') : e }
      }
      if (asked.success && (asked.data.method === 'viewState' || asked.data.method === 'viewPress')) {
        if (!('view' in core) || !page) throw new LwError('internal', 'The local pages are not running.');
        const { view } = core as LocalCore;
        if (asked.data.method === 'viewState') return send(res, 200, { ok: true, result: await view.state() });
        const press = ViewPress.safeParse(asked.data.params);
        if (!press.success) throw new LwError('bad_input', 'The request did not have the expected fields.');
        const { open } = await view.press(press.data);
        if (open) page.bring(open, { fromClaude: true });
        return send(res, 200, { ok: true, result: { did: open ? 'opened' : 'done' } });
      }
      if (asked.success && (asked.data.method === 'setupStatus' || asked.data.method === 'setUp')) {
        if (!page?.setup) throw new LwError('internal', 'The local pages are not running.');
        const given = <T>(s: z.ZodType<T>) => { const p = s.safeParse(asked.data.params ?? {}); if (!p.success) throw new LwError('bad_input', 'The request did not have the expected fields.'); return p.data };
        const result = asked.data.method === 'setUp' ? await page.setup.step(given(TOOLS.set_up.input)) : await page.setup.status(given(TOOLS.setup_status.input));
        return send(res, 200, { ok: true, result: TOOLS.setup_status.output.parse(result) });
      }
      if (!asked.success || !Object.hasOwn(METHODS, asked.data.method)) throw new LwError('bad_input', 'Unknown request.');
      const { tool, run } = METHODS[asked.data.method]!;
      let params: unknown = asked.data.params ?? {};
      if (tool) {
        const parsed = TOOLS[tool].input.safeParse(params);
        if (!parsed.success) throw new LwError('bad_input', 'The request did not have the expected fields.');
        params = parsed.data;
      }
      let result = await run(core, asked.data.caller ?? { app: 'unknown' }, params, abort.signal);
      // A failure here is a bug in the Core, so it falls through to "internal" below.
      if (tool) result = TOOLS[tool].output.parse(result);
      send(res, 200, { ok: true, result });
    } catch (e) {
      if (e instanceof LwError) send(res, 200, { ok: false, error: { code: e.code, message: e.message } });
      else {
        console.error(new Date().toISOString(), e);
        send(res, 200, { ok: false, error: { code: 'internal', message: INTERNAL } });
      }
    } finally {
      calls.delete(abort);
      lastCall = Date.now();
    }
  }

  const server = createServer((req, res) => {
    if (stopping) return void req.socket.destroy();
    lastCall = Date.now();
    if (req.method === 'GET' && req.url === '/health') send(res, 200, { version, pid: process.pid });
    else if (req.method === 'POST' && req.url === '/rpc') void rpc(req, res);
    else if (req.method === 'POST' && req.url === '/shutdown') {
      // Used to swap in a newer version. Refused while there is work, so nothing is lost.
      const stop = !core.busy() && !page?.busy?.() && calls.size === 0;
      send(res, 200, { ok: true, result: { stopping: stop } });
      if (stop) res.on('close', () => void close());
    } else send(res, 404, { ok: false, error: { code: 'bad_input', message: 'Unknown request.' } });
  });

  const timer = setInterval(() => {
    if (calls.size === 0 && !core.busy() && !page?.busy?.() && Date.now() - lastCall >= (core.holding ? idleMs * 16 : idleMs)) void close();
  }, Math.max(10, Math.min(1000, idleMs / 4)));

  function close(): Promise<void> {
    if (stopping) return closed;
    stopping = true;
    clearInterval(timer);
    for (const c of calls) c.abort();
    server.close(() => finished());
    server.closeAllConnections();
    return closed;
  }

  await new Promise<void>((done, fail) => {
    server.once('error', e => { clearInterval(timer); fail(e) });
    server.listen(socketPath, done);
  });
  if (!pipe) chmodSync(socketPath, 0o600);
  return { close, closed };
}

/** The one web server on this computer: the approval page, and room for the dashboard. */
async function serveWeb(core: LocalCore, home: string, openBrowser: PageOptions['openBrowser'], erased: () => void): Promise<Pages> {
  const guide = createGuide({
    home, core, port: () => page.port, openApproval: show => page.bring(show), openFloor: () => page.openFloor(),
    halfdoorApp: () => ({ open: () => page.bring('tab:app'), installed: () => appInstalled({ home }) }), ...(openBrowser && { openBrowser }),
  });
  const floor = floorRoutes({ core, openApproval: show => page.bring(show) });
  // Only for a real person at this computer: tests bring their own browser.
  const tray = createTray(what => page.bring(what === 'review' ? page.due() ?? 'tab:waiting' : 'tab:home'), openBrowser ? { home, platform: 'linux' } : { home });
  const news = createNews({ home, version: VERSION, ...(openBrowser && { openSite: openBrowser }) });
  const care = createCare({
    home, version: VERSION, news, app: appFor(home), mail: core.mail, models: guide.models, blocked: () => guide.guard.plan().covered > 0, forgetKey: () => core.online.forgetKey(),
    async shut() { await core.stopEverything(); tray.close(); guide.close(); await core.close() }, ended: erased, ...(openBrowser && { openSite: openBrowser }),
  });
  void news.tick();
  const page: Page = await startPage({
    care,
    home, desk: core.desk, levels: core.levels, copies: core.copies, mail: core.mail, preview: core.preview, chat: core.chat, scores: core.scores, steer: core.steer, records: core.records, asks: core.asks, folders: core.folders, about: core.about, settings: core.settings, askModelAgain: core.askModelAgain, stop: core.stopEverything, resume: core.resume, hold: core, guard: guide.guard, models: guide.models, icon: tray.can,
    work: core.work, online: core.online, acts: core.acts, saver: core.saver, ...(core.kept && { kept: core.kept }), ...(openBrowser && { openBrowser }),
    also: (req, res) => guide.handle(req, res) || floor(req, res),
  });
  core.acts.closePort(page.port);
  let look: NodeJS.Timeout | undefined;
  /** Looks again while something waits, and stops once nothing does. */
  const count = () => { clearTimeout(look); const n = page.waiting(); tray.show(readChoices(home).waiting === 'nothing' ? 0 : n); if (n) look = setTimeout(count, 2000).unref() };
  core.onWaiting = () => { const { waiting } = readChoices(home); if (waiting === 'open' || (waiting === 'icon' && !tray.can)) page.nudge(); if (tray.can) count() };
  return { ...page, openInstall: () => page.bring('tab:app'), installed: () => appInstalled({ home }), openSetup: guide.open, setup: guide.chat, busy: guide.busy, close: () => { clearTimeout(look); tray.close(); guide.close(); care.close(); return page.close() } };
}

/**
 * Calls `gone` once this copy of Halfdoor has been removed from the computer. Two misses in a row,
 * so an update that swaps the folder does not count. Claude Code keeps an uninstalled plugin's files for
 * days and only marks its folder, so the mark counts too, unless a session is still using that copy.
 */
function whenRemoved(file: string, everyMs: number, gone: () => void): () => void {
  let misses = 0;
  const root = join(dirname(file), '..', '..');
  const marked = () => {
    if (!existsSync(join(root, '.orphaned_at'))) return false;
    try { return !readdirSync(join(root, '.in_use')).length } catch { return true }
  };
  const timer = setInterval(() => {
    let removed = false;
    try { statSync(file); removed = marked() } catch (e) { removed = ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') }
    misses = removed ? misses + 1 : 0;
    if (misses === 2) gone();
  }, everyMs);
  return () => clearInterval(timer);
}

/**
 * The whole life of the helper process: take the lock, build the Core, serve until idle or told
 * to end. Returns at once when another process already holds the lock.
 */
export async function runDaemon(o: {
  home: string; makeCore: (o: { home: string; version: string }) => Promise<Core | LocalCore>; idleMs?: number; version?: string;
  openBrowser?: PageOptions['openBrowser'];
  /** A file of this install, and how often to check that it is still there. */
  installed?: string; installedCheckMs?: number;
}): Promise<void> {
  const { home, makeCore, idleMs, version = VERSION, installed = fileURLToPath(import.meta.url), installedCheckMs = 5_000 } = o;
  ensureHome(home);
  const release = acquireLock(home);
  if (!release) return;
  const report = join(home, START_ERROR_FILE);
  let core: Core | LocalCore | undefined, page: Pages | undefined, failure: string | undefined, erased = false, end = () => { /* not listening yet */ };
  try {
    core = await makeCore({ home, version });
    core.kept ??= createKeptJobs({ home });
    if ('desk' in core) page = await serveWeb(core, home, o.openBrowser, () => { erased = true; end() });
    // After an update, the app in the Applications folder or Start menu still points at the old copy.
    if (page) setImmediate(() => { try { refreshApp({ home }) } catch { console.error('the app could not be updated') } if (!o.openBrowser) void makeWindowApp(home).then(() => makeTrayApp(home)) });
    const daemon = await startDaemon({ core, ...(page && { page }), socketPath: newSocketPath(home), version, ...(idleMs !== undefined && { idleMs }) });
    rmSync(report, { force: true });
    end = () => void daemon.close();
    process.once('SIGTERM', end).once('SIGINT', end);
    const unwatch = whenRemoved(installed, installedCheckMs, end);
    await daemon.closed;
    unwatch();
    process.off('SIGTERM', end).off('SIGINT', end);
  } catch (e) {
    const known = e instanceof LwError;
    failure = JSON.stringify({ at: Date.now(), code: known ? e.code : 'internal', message: known ? e.message : INTERNAL });
    throw e;
  } finally {
    try { await page?.close(); await core?.close() } finally {
      forgetSocketPath(home);
      // Once more, for what was written while it closed. Still under the lock, so a new helper can't have started.
      if (erased) eraseFiles(home);
      release();
      if (erased) eraseFolder(home);
      // The waiting client reads this, so the person learns why. Last, so that the lock is gone by the time it does.
      if (erased) await eraseWindow(home);
      else if (failure) writeFileSync(report, failure, { mode: 0o600 });
    }
  }
}
