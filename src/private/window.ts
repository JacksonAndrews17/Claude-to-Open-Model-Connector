/**
 * Halfdoor's own window: its own icon, no address bar, no tabs, no browser extensions. On a Mac the system's
 * osascript draws it (pages/window/mac.js). On Windows and Linux it is Edge or Chrome in app mode with a profile
 * of its own. Nothing is downloaded or installed, and whenever there is no window to be had, the normal browser opens.
 */
import { spawn as spawnProcess } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeDir } from '../core/home.ts';
import { openInBrowser } from './browser.ts';
import { macProgram, makeMacProgram } from './macapp.ts';

const MAC_SCRIPT = fileURLToPath(new URL('../../pages/window/mac.js', import.meta.url));
const OSASCRIPT = '/usr/bin/osascript';
/** After a crash or Force Quit macOS holds the next window back to restore the old one, so nobody sees it. */
const FRESH = ['-ApplePersistenceIgnoreState', 'YES'];
/** How long a window has to show it works: to exit with an error, or, for the caller, to sign in. */
export const WAIT_MS = 6_000;
/** Each page's first size. The page can ask for another once it is up. */
const SIZES: Record<string, [number, number]> = { '/': [1180, 820], '/setup': [1000, 800], '/floor': [1200, 820] };
/** Something waits: a small window beside Claude, with only that in it. */
const SMALL: [number, number] = [580, 780], REVIEW = /&show=(?:tab:(?:waiting|drafts|app)|item:|job:)/;
const LINUX = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];

/** The icon that ships with this install: at its root, or in packaging/ when run from the source. */
export const iconPath = (exists: (p: string) => boolean = existsSync): string | undefined =>
  ['../../icon.png', '../../packaging/icon.png'].map(p => fileURLToPath(new URL(p, import.meta.url))).find(exists);

export interface Shell {
  /**
   * Starts a window. Returns how to give up on it, or false when this computer has no window to offer.
   * `failed` is called later if the window program stops at once with an error. It returns false if the window had
   * already worked, and then the next one is tried as usual.
   * `quiet` shows it without taking the keyboard, where the system can, because the person may be typing elsewhere.
   */
  open(url: string, failed: () => void | false, quiet?: boolean): (() => void) | false;
  browser(url: string): void;
  /** Set while the window's own program is being made, for example just after an update. It is worth a short wait. */
  soon?: () => Promise<unknown> | undefined;
}

export interface ShellDeps {
  platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; home?: () => string; exists?: (path: string) => boolean;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess; browser?: (url: string) => void;
  /** The window as an app of its own, once it was made. */ macApp?: () => string | undefined;
}

/** Fixed program places only, so nothing in the settings picks what runs. */
function browserProgram(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, exists: (p: string) => boolean): string | undefined {
  if (platform === 'linux') return env.DISPLAY || env.WAYLAND_DISPLAY ? LINUX.find(exists) : undefined;
  if (platform !== 'win32') return undefined;
  const roots = [env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', env.ProgramFiles || 'C:\\Program Files'];
  return ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe']
    .flatMap(p => roots.map(r => win32.join(r, p))).find(exists);
}

export function createShell(d: ShellDeps = {}): Shell {
  const { platform = process.platform, env = process.env, home = homeDir, exists = existsSync, spawn = spawnProcess, browser = openInBrowser, macApp = () => macProgram(MAC_SCRIPT, home()) } = d;
  /** An app that didn't work once isn't used again, and osascript draws the next window. */
  let plain = false;
  /** A window that failed once is not tried again while this process lives. */
  let broken = false;

  function start(url: string, quiet: boolean): { child: ChildProcess; own?: true } | undefined {
    const page = new URL(url);
    if (page.protocol !== 'http:' || page.hostname !== '127.0.0.1') return undefined;
    const [width, height] = page.pathname === '/' && REVIEW.test(page.hash) ? SMALL : SIZES[page.pathname] ?? SIZES['/']!;
    if (platform === 'darwin') {
      if (!exists(OSASCRIPT) || !exists(MAC_SCRIPT)) return undefined;
      // The address goes in on stdin, never in the arguments, which other programs can list.
      const own = plain ? undefined : macApp();
      const child = spawn(own ?? OSASCRIPT, own ? FRESH : ['-l', 'JavaScript', MAC_SCRIPT], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      child.stdin?.on('error', () => { /* it exited first, which `exit` reports */ });
      child.stdin?.end(JSON.stringify({ url, width, height, icon: iconPath(exists), ...(quiet && { quiet }) }));
      return { child, ...(own && { own: true }) };
    }
    const program = browserProgram(platform, env, exists);
    if (!program) return undefined;
    // Here the address, with its one-time code, is in the arguments, where other programs of this account can see
    // it. The code works once and lives a minute, and the old way of opening a browser passed it the same way.
    // No windowsHide: it would hide the window itself.
    return { child: spawn(program, [
      `--app=${url}`, `--user-data-dir=${join(home(), 'window')}`, '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-sync', `--window-size=${width},${height}`,
    ], { detached: true, stdio: 'ignore' }) };
  }

  return {
    browser,
    open(url, failed, quiet = false) {
      if (broken || env.HALFDOOR_WINDOW === 'browser') return false;
      let started: ReturnType<typeof start>;
      try { started = start(url, quiet) } catch { broken = true }
      if (!started) return false;
      const { child, own } = started, bad = () => { if (own) plain = true; else broken = true };
      const began = Date.now();
      let given = false;
      const fail = () => { if (given) return; given = true; if (failed() !== false) bad() };
      child.on('error', fail);
      // Exit code 0 is fine: an app window that is already open takes over and the new program just ends.
      child.on('exit', code => { if (code !== 0 && Date.now() - began < WAIT_MS) fail() });
      child.unref();
      return () => {
        given = true; bad();
        if (child.exitCode === null) child.kill(); // Only the one started here.
      };
    },
  };
}

/** For a caller that brings its own opener, as the tests do. */
export const browserOnly = (open: (url: string) => void): Shell => ({ open: () => false, browser: open });

let making: Promise<boolean> | undefined;
export const appShell: Shell = { ...createShell(), soon: () => making };
/** Makes the Mac window an app of its own, for the next time it opens. Does nothing elsewhere. */
export function makeWindowApp(home?: string): Promise<boolean> {
  const mine = making = makeMacProgram(MAC_SCRIPT, iconPath(), home === undefined ? {} : { home }).finally(() => { if (making === mine) making = undefined });
  return mine;
}
/** Longest wait for that program. After it, the window opens without it. */
const MAKE_MS = 3_000;

/**
 * Opens a page that signs in with a code from its address. If nobody signed in within `ms`, or the window failed,
 * the normal browser opens with a new address from `address`: a code that was handed out is not used twice.
 * Returns what to call once somebody signed in.
 */
export function openOr(shell: Shell, address: () => string, ms = WAIT_MS, quiet = false): () => void {
  let timer: NodeJS.Timeout | undefined, stop: (() => void) | false = false, waiting = true;
  const cancel = () => { waiting = false; clearTimeout(timer) };
  const give = (): void | false => {
    if (!waiting) return false;
    cancel();
    if (stop) stop();
    shell.browser(address());
    return;
  };
  const go = () => {
    if (!waiting) return;
    clearTimeout(timer);
    const url = address();
    stop = shell.open(url, give, quiet);
    if (stop) timer = setTimeout(give, ms).unref();
    else { cancel(); shell.browser(url) }
  };
  const soon = shell.soon?.();
  if (!soon) { go(); return cancel }
  let gone = false;
  const once = () => { if (!gone) { gone = true; go() } };
  timer = setTimeout(once, MAKE_MS);
  soon.then(once, once);
  return cancel;
}

/** Opens one of Halfdoor's own pages in its own window. Never throws, and never logs the address. */
export function openWindow(url: string): void {
  if (!appShell.open(url, () => appShell.browser(url))) appShell.browser(url);
}
