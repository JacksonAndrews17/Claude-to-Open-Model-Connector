/**
 * The person's own Chrome, Edge or Brave, started with a folder of its own, so it shares nothing with the browser they
 * use every day. Halfdoor talks to it through a private pipe that no other program can reach. For signing in it is
 * started without any connection at all.
 */
import { spawn as spawnProcess } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, win32 } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as later } from 'node:timers/promises';
import { LwError } from '../contract/common.ts';
import { LOOK, setField, whereIsIt } from './look.ts';
import type { Seen } from './look.ts';

/** Fixed places only, so nothing in the settings picks what runs. */
export function findBrowser(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string | undefined {
  if (platform === 'darwin') return ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].flatMap(a => ['/Applications', join(homedir(), 'Applications')].map(d => `${d}/${a}.app/Contents/MacOS/${a}`)).find(exists);
  if (platform === 'win32') {
    const roots = [env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', ...(env.LOCALAPPDATA ? [env.LOCALAPPDATA] : [])];
    return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'].flatMap(p => roots.map(r => win32.join(r, p))).find(exists);
  }
  return ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'brave-browser', 'chromium', 'chromium-browser'].map(b => `/usr/bin/${b}`).find(exists);
}

export interface BrowserDeps { program?: string; /** For tests. */ flags?: string[]; spawn?: typeof spawnProcess; /** How long the first start may take. */ startMs?: number; /** How long to wait for the browser to save a sign-in. */ saveMs?: number }
export interface OpenBrowser { /** Its own folder. */ folder: string; /** The gate every connection goes through. */ gate: number; /** Gives up on a start that is still going on. */ signal?: AbortSignal }
const noBrowser = () => new LwError('bad_input', 'This needs Chrome, Edge or Brave on this computer. Install one of them, then try again.');

function flagsFor(o: OpenBrowser, more: string[]): string[] {
  const at = join(o.folder, 'Default'), prefs = join(at, 'Preferences');
  mkdirSync(at, { recursive: true, mode: 0o700 });
  let had: Record<string, any> = {};
  try { had = JSON.parse(readFileSync(prefs, 'utf8')) } catch { /* a new folder */ }
  // Passwords and cards are never kept, sign-ins that end with the window last until the person removes them, and nothing is filled in by itself.
  writeFileSync(prefs, JSON.stringify({ ...had, credentials_enable_service: false, credentials_enable_autosignin: false, autofill: { ...had.autofill, profile_enabled: false, credit_card_enabled: false }, profile: { ...had.profile, password_manager_enabled: false, exit_type: 'Normal' }, session: { ...had.session, restore_on_startup: 1 } }), { mode: 0o600 });
  return [`--user-data-dir=${o.folder}`, `--proxy-server=http://127.0.0.1:${o.gate}`, '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic',
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-extensions', '--hide-crash-restore-bubble', ...more];
}
const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null ? Promise.resolve() : new Promise<void>(ok => { c.once('exit', () => ok()); c.once('error', () => ok()) });
/** The browser and its helpers. On some systems what was started is a script that starts the real one. */
const tell = (c: ChildProcess, signal: NodeJS.Signals) => { try { if (process.platform === 'win32' || !c.pid) c.kill(signal); else process.kill(-c.pid, signal) } catch { /* all gone */ } };
const left = (c: ChildProcess) => { try { return process.platform !== 'win32' && !!c.pid && process.kill(-c.pid, 0) } catch { return false } };
/** Waits for something, but not longer than this. No clock runs on afterwards, which would hold Halfdoor open. */
async function within(ms: number, p: Promise<unknown>) { const off = new AbortController(); try { await Promise.race([p, later(ms, undefined, { signal: off.signal }).catch(() => {})]) } finally { off.abort() } }
/** Waits until all of it is gone, and then no longer. Something may still be writing to the folder until then. */
async function end(c: ChildProcess, ms = 5000) {
  const until = Date.now() + ms;
  await within(ms, ended(c));
  while (left(c) && Date.now() < until) await later(50);
  if (left(c) || (c.exitCode === null && c.signalCode === null)) { tell(c, 'SIGKILL'); await within(2000, ended(c)); await later(100) }
}
const own = process.platform !== 'win32';
/** As if the person closed it, so that it keeps the sign-in. Only the browser itself is told: ending its helpers first would lose it. */
function askToEnd(c: ChildProcess) {
  if (own || !c.pid) { c.kill('SIGTERM'); return }
  spawnProcess(win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(c.pid)], { stdio: 'ignore', windowsHide: true }).on('error', () => c.kill());
}

/** The browser's file of sign-ins. Only its time and size are looked at, never what is in it. */
const about = (folder: string, end = '') => ['Cookies', join('Network', 'Cookies')].map(f => { try { const x = statSync(join(folder, 'Default', f + end)); return { at: x.mtimeMs, size: x.size } } catch { return { at: 0, size: 0 } } });
const written = (folder: string) => Math.max(...about(folder).map(f => f.at));
/** A change to that file is under way, or was cut off. */
const halfway = (folder: string) => about(folder, '-journal').some(f => f.size > 0);

export interface PersonsBrowser {
  closed: Promise<void>;
  /**
   * With `keep`, the window stays open until the browser has saved the sign-in, and the answer says if it was kept.
   * Chrome saves up to 30 seconds after a change. Closed before that, it starts to save on its way out, and the helper
   * that does so ends with the browser, often halfway. A second call without `keep` ends the wait.
   */
  close(keep?: boolean): Promise<boolean>;
}
/** For the person to sign in. Nothing of Halfdoor is connected to it. */
export function openForPerson(o: OpenBrowser, url: string, d: BrowserDeps = {}): PersonsBrowser {
  const program = d.program ?? findBrowser();
  if (!program) throw noBrowser();
  const c = (d.spawn ?? spawnProcess)(program, [...flagsFor(o, d.flags ?? []), '--new-window', url], { stdio: 'ignore', detached: own });
  c.on('error', () => { /* seen as closed */ });
  const closed = ended(c);
  let over = false, hurry = false;
  void closed.then(() => { over = true });
  async function saved() {
    const before = written(o.folder), until = Date.now() + (d.saveMs ?? 45_000);
    while (!over && !hurry && Date.now() < until) {
      await later(250);
      if (written(o.folder) <= before || halfway(o.folder)) continue;
      await later(500);
      if (!halfway(o.folder)) return true;
    }
    return false;
  }
  return { closed, async close(keep = false) {
    hurry ||= !keep;
    const safe = keep && await saved();
    askToEnd(c); await end(c, 8000);
    return safe || (keep && !hurry && !halfway(o.folder));
  } };
}

type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };
export interface Page {
  /** Opens an address. Says if it was stopped. */ go(url: string): Promise<'ok' | 'not_allowed' | 'failed'>;
  look(): Promise<Seen>;
  set(n: number, value: string): Promise<'ok' | 'gone' | 'no_choice'>;
  /** Presses, if nothing lies over it. */ press(n: number): Promise<'ok' | 'gone' | 'covered'>;
  /** What happened since this was last asked. */ news(): { stopped: string[]; asked: string[] };
  /** Lets go of the page for good and brings it to the front. */ handOver(): Promise<void>;
  /** The same page again, after the person said so. */ takeBack(): Promise<void>;
  readonly closed: Promise<void>;
  close(): Promise<void>;
}

/** `may` says which addresses the page itself may go to. */
export async function openPage(o: OpenBrowser, may: (url: string) => boolean, d: BrowserDeps = {}): Promise<Page> {
  const program = d.program ?? findBrowser();
  if (!program) throw noBrowser();
  const c = (d.spawn ?? spawnProcess)(program, [...flagsFor(o, d.flags ?? []), '--remote-debugging-pipe', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], detached: own });
  const to = c.stdio[3] as Writable, from = c.stdio[4] as Readable, waits = new Map<number, { ok(v: any): void; no(e: Error): void }>();
  const gone = () => new LwError('cancelled', 'The browser window was closed.');
  // A first start on a slow computer, or one that checks each new program, can take a minute or more.
  let starting = true;
  const startMs = d.startMs ?? 120_000;
  let id = 0, parts: Buffer[] = [], over = false, target = '', session = '', stopped: string[] = [], asked: string[] = [];
  const stop = () => { over = true; for (const w of waits.values()) w.no(gone()); waits.clear() };
  c.on('error', stop).on('exit', stop); to.on('error', stop); from.on('error', stop);
  const send = (method: string, params: object = {}, s = session): Promise<any> => new Promise((ok, no) => {
    if (over) { no(gone()); return }
    const n = ++id, t = setTimeout(() => { waits.delete(n); no(new LwError('unreadable_file', starting ? 'The browser took too long to start. Close some other programs, then try again.' : 'The browser did not answer.')) }, starting ? startMs : 30_000);
    waits.set(n, { ok: v => { clearTimeout(t); ok(v) }, no: e => { clearTimeout(t); no(e) } });
    to.write(JSON.stringify({ id: n, method, params, ...(s && { sessionId: s }) }) + '\0');
  });
  const quiet = (p: Promise<unknown>) => { p.catch(() => { /* the page is gone */ }) };

  /** New windows that wait for their first address, by their connection. */
  const windows = new Map<string, string>();
  let holding = false;
  const blocked = (url: string) => { try { stopped.push(new URL(url).hostname || url.slice(0, 80)) } catch { stopped.push('an address') } };
  /** What a form sent to a new window came to, shown in this one. */
  async function bring(s: string, id: string) {
    if (!windows.delete(s)) return;
    const { targetInfo } = await send('Target.getTargetInfo', { targetId: id }, '');
    await send('Target.closeTarget', { targetId: id }, '');
    if (session && /^https?:/.test(targetInfo.url)) await send('Page.navigate', { url: targetInfo.url });
  }
  const holdWindows = async (on: boolean) => { holding = on; await send('Target.setAutoAttach', { autoAttach: on, waitForDebuggerOnStart: on, flatten: true, ...(on && { filter: [{ type: 'page' }, { exclude: true }] }) }, '') };

  function heard(m: Msg) {
    if (m.id !== undefined) { const w = waits.get(m.id); waits.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); return }
    const p = m.params;
    // A page that opens another window goes on in this one. The new window is held before its first request.
    if (m.method === 'Target.attachedToTarget' && p.sessionId !== session) {
      const s = p.sessionId as string, id = p.targetInfo.targetId as string;
      if (!p.waitingForDebugger || id === target || !holding) { if (id !== target || session) quiet(send('Runtime.runIfWaitingForDebugger', {}, s).finally(() => send('Target.detachFromTarget', { sessionId: s }, ''))); return }
      windows.set(s, id);
      quiet(send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] }, s).then(() => send('Runtime.runIfWaitingForDebugger', {}, s)));
      setTimeout(() => { if (windows.delete(s)) quiet(send('Target.closeTarget', { targetId: id }, '')) }, 15_000).unref();
      return;
    }
    const window = m.sessionId && windows.get(m.sessionId);
    if (window && m.method === 'Fetch.requestPaused') {
      const s = m.sessionId!, url = p.request.url as string, own = p.frameId === window, get = p.request.method === 'GET';
      if (!own || (may(url) && !get)) { quiet(send('Fetch.continueRequest', { requestId: p.requestId }, s)); if (own) quiet(later(1500).then(() => bring(s, window))); return }
      if (!may(url)) blocked(url);
      quiet(send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, s));
      windows.delete(s);
      quiet(send('Target.closeTarget', { targetId: window }, '').then(() => may(url) && session ? send('Page.navigate', { url }) : undefined));
      return;
    }
    if (!session || m.sessionId !== session) return;
    if (m.method === 'Fetch.requestPaused') {
      const main = p.frameId === target, ok = !main || may(p.request.url);
      if (!ok) blocked(p.request.url);
      quiet(ok ? send('Fetch.continueRequest', { requestId: p.requestId }) : send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }));
    }
    // A question from the page is never answered with yes.
    if (m.method === 'Page.javascriptDialogOpening') { asked.push(String(p.message).slice(0, 300)); quiet(send('Page.handleJavaScriptDialog', { accept: p.type === 'alert' })) }
  }
  from.on('data', (b: Buffer) => {
    let at: number;
    while ((at = b.indexOf(0)) >= 0) { parts.push(b.subarray(0, at)); const t = Buffer.concat(parts).toString('utf8'); parts = []; b = b.subarray(at + 1); try { heard(JSON.parse(t) as Msg) } catch { /* not for us */ } }
    if (b.length) parts.push(b);
  });

  async function hold() {
    const s = (await send('Target.attachToTarget', { targetId: target, flatten: true }, '')).sessionId as string;
    session = s;
    await holdWindows(true);
    await send('Page.enable');
    await send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] });
  }
  /** Runs in a world the page can't touch. The same one each time, until the page changes. */
  async function run(expression: string): Promise<any> {
    const { executionContextId } = await send('Page.createIsolatedWorld', { frameId: target, worldName: 'halfdoor' });
    const r = await send('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true });
    if (r.exceptionDetails) throw new LwError('unreadable_file', 'The page could not be read.');
    return r.result.value;
  }
  async function settle() {
    await later(250);
    let was = '', same = 0;
    for (let k = 0; k < 40 && same < 2; k++) {
      const now = await run('document.readyState + location.href + (document.body?.innerText.length ?? 0)').catch(e => { if (over) throw e; return `${k}` }) as string;
      same = now === was && now.startsWith('complete') ? same + 1 : 0; was = now;
      await later(200);
    }
  }

  const page: Page = {
    closed: ended(c),
    async go(url) {
      if (!may(url)) return 'not_allowed';
      const n = stopped.length, r = await send('Page.navigate', { url });
      await settle();
      return stopped.length > n ? 'not_allowed' : r.errorText && r.errorText !== 'net::ERR_ABORTED' ? 'failed' : 'ok';
    },
    look: () => run(LOOK) as Promise<Seen>,
    async set(n, value) {
      const r = await run(setField(n, value)) as string;
      if (r === 'type') { if (value) await send('Input.insertText', { text: value }); else { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 }) } return 'ok' }
      return r === 'set' ? 'ok' : r as 'gone' | 'no_choice';
    },
    async press(n) {
      const at = await run(whereIsIt(n)) as 'gone' | 'covered' | { x: number; y: number };
      if (typeof at === 'string') return at;
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      await settle();
      return 'ok';
    },
    news() { const n = { stopped, asked }; stopped = []; asked = []; return n },
    async handOver() {
      const s = session;
      await send('Page.bringToFront').catch(() => {});
      session = '';
      // Windows that open from now on are the person's.
      await holdWindows(false).catch(() => {});
      await send('Target.detachFromTarget', { sessionId: s }, '').catch(() => {});
    },
    async takeBack() { await hold(); await settle() },
    async close() { if (!over) { quiet(send('Browser.close', {}, '')); await end(c) } },
  };
  const drop = () => tell(c, 'SIGKILL');
  o.signal?.addEventListener('abort', drop, { once: true });
  try {
    o.signal?.throwIfAborted();
    await send('Browser.getVersion', {}, '');
    await send('Browser.setDownloadBehavior', { behavior: 'deny' }, '').catch(() => {});
    await send('Target.setDiscoverTargets', { discover: true }, '');
    target = (await send('Target.createTarget', { url: 'about:blank' }, '')).targetId;
    // Pages from last time come back with their sign-in. They are closed unread.
    for (const t of (await send('Target.getTargets', {}, '')).targetInfos) if (t.type === 'page' && t.targetId !== target) quiet(send('Target.closeTarget', { targetId: t.targetId }, ''));
    await hold();
    starting = false;
  } catch (e) { drop(); await end(c); throw e } finally { o.signal?.removeEventListener('abort', drop) }
  return page;
}
