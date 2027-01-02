import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { appInstalled, appleString, appletSource, icoFromPng, installApp, refreshApp, removeApp } from '../src/private/install.ts';
import type { InstallDeps } from '../src/private/install.ts';
import { macProgram, makeMacProgram } from '../src/private/macapp.ts';
import { SHOW, startPage } from '../src/private/page.ts';
import type { PageOptions } from '../src/private/page.ts';
import { createTray } from '../src/private/tray.ts';
import { createShell, iconPath, openOr } from '../src/private/window.ts';
import type { Shell, ShellDeps } from '../src/private/window.ts';
import { call } from './private-helpers.ts';

const folder = (t: TestContext) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-window-')));
  // A temp folder that Windows still holds on to is not a failure of what was tested.
  t.after(() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch { /* left for the system to clear */ } });
  return dir;
};

/** Stands in for the window program: records how it was started and ends only when told to. */
function fakeSpawn() {
  const started: { command: string; args: string[]; options: SpawnOptions; stdin: string; child: EventEmitter & { exitCode: number | null; killed: boolean } }[] = [];
  const spawnIt = (command: string, args: string[], options: SpawnOptions) => {
    const run = { command, args, options, stdin: '', child: undefined as never } as (typeof started)[number];
    run.child = Object.assign(new EventEmitter(), {
      exitCode: null, killed: false, unref() {}, kill() { run.child.killed = true; return true },
      stdin: Object.assign(new EventEmitter(), { end: (text: string) => { run.stdin = text } }),
    });
    started.push(run);
    return run.child as unknown as ChildProcess;
  };
  return { started, spawn: spawnIt };
}
function shellOn(platform: NodeJS.Platform, o: ShellDeps & { has?: (p: string) => boolean } = {}) {
  const fake = fakeSpawn(), opened: string[] = [];
  const shell = createShell({ platform, env: {}, home: () => '/h', exists: o.has ?? (() => true), spawn: fake.spawn, browser: u => opened.push(u), macApp: () => undefined, ...o });
  return { ...fake, shell, opened };
}
const URL_ = 'http://127.0.0.1:5000/#secretcode';

test('on a Mac the address goes in on stdin and never in the arguments', () => {
  const m = shellOn('darwin');
  for (const [path, width, height] of [['/#secretcode', 1180, 820], ['/#secretcode&show=tab:home', 1180, 820], ['/#secretcode&show=tab:waiting', 580, 780], ['/#secretcode&show=item:job_1/item_1', 580, 780], ['/setup#secretcode', 1000, 800], ['/floor?in=app', 1200, 820]] as const) {
    assert.ok(m.shell.open(`http://127.0.0.1:5000${path}`, () => assert.fail()));
    const run = m.started.at(-1)!, given = JSON.parse(run.stdin);
    assert.deepEqual([run.command, run.args.slice(0, 2)], ['/usr/bin/osascript', ['-l', 'JavaScript']]);
    assert.match(run.args[2]!, /pages[\\/]window[\\/]mac\.js$/);
    assert.doesNotMatch(run.args.join(' '), /secretcode|127\.0\.0\.1/);
    assert.deepEqual([given.url, given.width, given.height], [`http://127.0.0.1:5000${path}`, width, height]);
    assert.equal(run.options.detached, true);
  }
  m.shell.open(URL_, () => assert.fail(), true);
  assert.equal(JSON.parse(m.started.at(-1)!.stdin).quiet, true, 'one that opens by itself leaves the keyboard alone');
});

test('Windows takes Edge, then Chrome, from their fixed places, in app mode with a profile of its own', () => {
  const edge = win32.join('D:\\PF86', 'Microsoft\\Edge\\Application\\msedge.exe');
  const chrome = win32.join('C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe');
  for (const [installed, want] of [[[edge, chrome], edge], [[chrome], chrome]] as const) {
    const w = shellOn('win32', { env: { 'ProgramFiles(x86)': 'D:\\PF86' }, has: p => (installed as readonly string[]).includes(p) });
    assert.ok(w.shell.open(URL_, () => assert.fail()));
    const run = w.started[0]!;
    assert.equal(run.command, want);
    assert.deepEqual(run.args, [`--app=${URL_}`, `--user-data-dir=${join('/h', 'window')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--window-size=1180,820']);
    assert.equal(run.options.windowsHide, undefined, 'hiding would hide the window itself');
  }
});

test('Linux takes Chrome or Chromium, and there is no window without one, a screen, or when the person asks for the browser', () => {
  const l = shellOn('linux', { env: { DISPLAY: ':0' }, has: p => p === '/usr/bin/chromium' });
  assert.ok(l.shell.open(URL_, () => {}));
  assert.equal(l.started[0]!.command, '/usr/bin/chromium');
  for (const none of [shellOn('linux', { env: { DISPLAY: ':0' }, has: () => false }), shellOn('linux', { env: {} }), shellOn('win32', { has: () => false }), shellOn('darwin', { env: { HALFDOOR_WINDOW: 'browser' } }), shellOn('darwin', { has: () => false })]) {
    assert.equal(none.shell.open(URL_, () => {}), false);
    assert.equal(none.started.length, 0);
  }
  assert.equal(shellOn('darwin').shell.open('https://example.com/', () => {}), false, 'only Halfdoor\'s own pages');
});

test('a window that stops at once with an error is reported, and not tried again', () => {
  const m = shellOn('darwin');
  let failed = 0;
  m.shell.open(URL_, () => failed++);
  m.started[0]!.child.emit('exit', 1);
  assert.equal(failed, 1);
  assert.equal(m.shell.open(URL_, () => failed++), false);
  const clean = shellOn('darwin');
  clean.shell.open(URL_, () => assert.fail());
  clean.started[0]!.child.emit('exit', 0);
  assert.ok(clean.shell.open(URL_, () => {}), 'ending normally is fine');
  const throws = shellOn('darwin', { spawn: () => { throw new Error('no') } });
  assert.equal(throws.shell.open(URL_, () => {}), false);
});

test('the Mac window of its own gives way to osascript when it does not work, and only then to the browser', () => {
  const m = shellOn('darwin', { macApp: () => '/h/mac-app/mac/Halfdoor.app/Contents/MacOS/applet' });
  m.shell.open(URL_, () => {});
  m.started[0]!.child.emit('exit', 1);
  assert.ok(m.shell.open(URL_, () => {}));
  assert.deepEqual(m.started.map(s => s.command), ['/h/mac-app/mac/Halfdoor.app/Contents/MacOS/applet', '/usr/bin/osascript']);
  // Without it, macOS keeps the window out of sight after the one before it crashed or was forced to quit.
  assert.deepEqual(m.started[0]!.args, ['-ApplePersistenceIgnoreState', 'YES']);
  assert.ok(!JSON.stringify(m.started.map(s => s.args)).includes('secretcode'));
  m.started[1]!.child.emit('exit', 1);
  assert.equal(m.shell.open(URL_, () => {}), false);
});

test('a hidden window goes on looking, so it is not taken for closed and opened a second time', () => {
  // macOS stops a page that can't be seen after a few seconds unless it is told not to. A real run needs a locked or covered screen.
  assert.match(readFileSync(new URL('../pages/window/mac.js', import.meta.url), 'utf8'), /config\.preferences\.inactiveSchedulingPolicy = 2;/);
});

test('a window put away with Hide does not count as in use, so it comes back when asked', () => {
  // macOS hides the window, but its page goes on saying it has the keyboard. A real run needs a Mac screen.
  const page = (name: string) => readFileSync(new URL(`../pages/approval/${name}`, import.meta.url), 'utf8');
  assert.match(page('15-server.js'), /const inUse = \(\) => document\.hasFocus\(\) && !document\.hidden;/);
  assert.match(page('15-server.js'), /inUse\(\) \? '&focused=1'/);
  assert.match(page('25-frame.js'), /state\.show_from_claude && \(inUse\(\)/);
});

test('closing the window asks first when someone typed something that is not sent', () => {
  const page = (name: string) => readFileSync(new URL(`../pages/${name}`, import.meta.url), 'utf8');
  assert.match(page('approval/28-shell.js'), /addEventListener\('input', .*closest\('\.editor'\)\) typing\(true\)/);
  assert.match(page('window/mac.js'), /'windowShouldClose:'[\s\S]*?if \(!typed\) return true;[\s\S]*?runModal\) === 1001/);
  assert.match(page('window/mac.js'), /what === 'text'\) typed = w === '1';/);
});

test('Quit from the Dock closes the window, and it shows on top when asked for', () => {
  // A real run needs a Mac screen. macOS holds the request back while the app's own start goes on, so the script has to end.
  const script = readFileSync(new URL('../pages/window/mac.js', import.meta.url), 'utf8');
  assert.match(script, /'quit:with:'[\s\S]*?win\.performClose\(null\)/);
  assert.match(script, /endsWith\('\.app'\)\) globalThis\.kept = [\s\S]*?else app\.run;/);
  assert.match(script, /what === 'front'\) \{ win\.orderFrontRegardless;/);
  assert.match(readFileSync(new URL('../src/private/macapp.ts', import.meta.url), 'utf8'), /name === 'mac'\) await set\('OSAAppletStayOpen'/);
});

test('the Mac window app is made once for each version of its script', async t => {
  const home = folder(t), script = join(home, 'mac.js'), ran: string[] = [];
  writeFileSync(script, 'one');
  const run = async (c: string, a: string[]) => { ran.push(c); if (c.endsWith('osacompile')) { const at = join(a[3]!, 'Contents', 'MacOS'); mkdirSync(at, { recursive: true }); writeFileSync(join(at, 'applet'), ''); } };
  const d = { platform: 'darwin' as const, home, run };
  assert.equal(await makeMacProgram(script, undefined, { ...d, platform: 'linux' }), false);
  assert.ok(await makeMacProgram(script, undefined, d) && macProgram(script, home));
  const n = ran.length;
  assert.ok(await makeMacProgram(script, undefined, d));
  assert.equal(ran.length, n, 'nothing to do');
  writeFileSync(script, 'two');
  assert.equal(macProgram(script, home), undefined, 'an old one is not used');
  assert.equal(await makeMacProgram(script, undefined, { ...d, run: async () => { throw new Error('no') } }), false);
  assert.ok(await makeMacProgram(script, undefined, d) && macProgram(script, home));
});

test('a window that ends with an error after somebody signed in does not stop the next one', () => {
  const m = shellOn('darwin');
  openOr(m.shell, () => URL_)();
  m.started[0]!.child.emit('exit', 1);
  assert.deepEqual(m.opened, [], 'no browser either');
  assert.ok(m.shell.open(URL_, () => {}));
});

test('the browser opens with a new address when nobody signs in, and not when somebody did', async () => {
  for (const signsIn of [false, true]) {
    const m = shellOn('darwin');
    let n = 0;
    const signedIn = openOr(m.shell, () => `http://127.0.0.1:5000/#code${++n}`, 20);
    if (signsIn) signedIn();
    await sleep(60);
    assert.deepEqual(m.opened, signsIn ? [] : ['http://127.0.0.1:5000/#code2']);
    assert.equal(m.started[0]!.child.killed, !signsIn);
  }
  const early = shellOn('darwin');
  let n = 0;
  openOr(early.shell, () => `http://127.0.0.1:5000/#code${++n}`, 20);
  early.started[0]!.child.emit('exit', 1);
  await sleep(60);
  assert.deepEqual(early.opened, ['http://127.0.0.1:5000/#code2'], 'once');
});

test('a window waits for its own program to be made, and opens once', async () => {
  for (const ends of ['made', 'failed', 'cancelled'] as const) {
    const m = shellOn('darwin'), { promise, resolve, reject } = Promise.withResolvers<void>();
    const cancel = openOr({ ...m.shell, soon: () => promise }, () => URL_);
    await sleep(20);
    assert.equal(m.started.length, 0, 'not before it is ready');
    if (ends === 'cancelled') cancel();
    if (ends === 'failed') reject(new Error('no')); else resolve();
    await sleep(20);
    assert.equal(m.started.length, ends === 'cancelled' ? 0 : 1, ends);
    cancel();
  }
});

test('the page falls back to the browser with a new code, and offers to install itself', async t => {
  const home = folder(t), windows: string[] = [], opened: string[] = [];
  const shell: Shell = { open: u => { windows.push(u); return () => {} }, browser: u => opened.push(u) };
  let installed = false;
  const page = await startPage({
    home, shell, fallbackMs: 300, routes: () => [],
    app: { installed: () => installed, canInstall: () => true, install: () => { installed = true; return 'It is here.' }, remove: () => { installed = false } },
  } as Partial<PageOptions> as PageOptions);
  t.after(() => page.close());
  const signIn = (url: string) => call(page.port, 'POST', '/api/session', { code: url.split('#')[1]!.split('&')[0] });

  page.open('tab:app');
  assert.match(windows[0]!, /&show=tab:app$/);
  await sleep(600);
  assert.equal(opened.length, 1);
  assert.notEqual(opened[0], windows[0]);
  assert.equal((await signIn(windows[0]!)).status, 403, 'the first code is no longer good');
  assert.equal((await signIn(opened[0]!)).status, 200);

  page.open();
  const r = await signIn(windows[1]!);
  await sleep(600);
  assert.equal(opened.length, 1, 'signed in, so no browser');
  const made = await call(page.port, 'POST', '/api/app-install', {}, { 'x-lw-token': r.json.token });
  assert.deepEqual(made.json, { ok: true, where: 'It is here.' });
  assert.ok(installed && SHOW.test('tab:app'));
  assert.equal((await call(page.port, 'POST', '/api/app-remove', {}, { 'x-lw-token': r.json.token })).status, 200);
  assert.equal(installed, false);
});

test('an open window is brought forward, and is only replaced when it cannot be and nobody is typing', async t => {
  const opened: { url: string; quiet?: boolean }[] = [], shell: Shell = { open: (url, _failed, quiet) => { opened.push({ url, ...(quiet && { quiet }) }); return () => {} }, browser: () => {} };
  const desk = { jobs: () => [], namesKept: false, stopped: false, stops: 0 }, levels = { folders: () => [], everywhere: () => [] }, copies = { list: () => [] }, records = { due: () => undefined, events: () => [] };
  const page = await startPage({ home: folder(t), shell, fallbackMs: 60_000, routes: () => [], settings: () => ({ model: 'm', bypass_minutes: 30, max_release_chars: 4000 }), desk, levels, copies, records, app: { installed: () => false, canInstall: () => false } } as unknown as PageOptions);
  t.after(() => page.close());
  const signIn = async (front: boolean) => {
    const r = await call(page.port, 'POST', '/api/session', { code: opened.at(-1)!.url.split('#')[1]!.split('&')[0], front }), h = { 'x-lw-token': r.json.token as string };
    return { state: async (q = '') => (await call(page.port, 'GET', `/api/state${q}`, undefined, h)).json, post: (p: string) => call(page.port, 'POST', `/api/${p}`, {}, h) };
  };
  page.nudge();
  assert.deepEqual([opened.length, opened[0]!.quiet], [1, true], 'it opened by itself');
  const own = await signIn(true), before = (await own.state()).show;
  page.bring('tab:folders');
  const after = await own.state();
  assert.deepEqual([opened.length, after.show, after.show_first], [1, before + 1, 'tab:folders']);
  // Claude may be the one asking. Someone at work in the window keeps their screen.
  await own.state('?focused=1');
  page.bring('tab:home', { fromClaude: true }); page.openFloor(); page.nudge(true);
  assert.deepEqual([(await own.state()).show, opened.length], [before + 1, 1]);
  page.bring('tab:home', { fromClaude: true });
  const asked = await own.state();
  assert.deepEqual([asked.show, asked.show_first, asked.show_from_claude], [before + 2, 'tab:home', true]);
  await own.post('bye');
  page.nudge();
  assert.equal(opened.length, 2, 'a closed window is not waited for');
  const tab = await signIn(false);
  await tab.state('?editing=1');
  page.bring();
  assert.equal(opened.length, 2, 'typing is not thrown away');
  await tab.state();
  page.bring();
  assert.equal(opened.length, 3, 'a browser tab cannot come forward, so a new window takes over');
});

test('a window closed with its own close button is noticed when something needs it', async t => {
  const opened: string[] = [], shell: Shell = { open: url => { opened.push(url); return () => {} }, browser: () => {} };
  let waits = true;
  const desk = { jobs: () => waits ? [{ items: [{}] }] : [], namesKept: false, stopped: false, stops: 0 }, levels = { folders: () => [], everywhere: () => [] }, copies = { list: () => [] }, records = { due: () => undefined, events: () => [] };
  const page = await startPage({ home: folder(t), shell, fallbackMs: 60_000, aliveMs: 150, routes: () => [], settings: () => ({ model: 'm', bypass_minutes: 30, max_release_chars: 4000 }), desk, levels, copies, records, app: { installed: () => false, canInstall: () => false } } as unknown as PageOptions);
  t.after(() => page.close());
  const signIn = async () => (await call(page.port, 'POST', '/api/session', { code: opened.at(-1)!.split('#')[1]!.split('&')[0], front: true })).json.token as string;

  page.open();
  let token = await signIn();
  await sleep(20);
  page.nudge();
  await call(page.port, 'GET', '/api/state', undefined, { 'x-lw-token': token });
  await sleep(250);
  assert.equal(opened.length, 1, 'it answered, so it is still there');

  page.nudge();
  await sleep(250);
  assert.equal(opened.length, 2, 'it stayed quiet, and answers are waiting');
  token = await signIn();
  await sleep(20);
  waits = false;
  page.nudge();
  await sleep(250);
  assert.equal(opened.length, 2, 'nothing waits any more');
  page.nudge(true);
  await sleep(250);
  assert.equal(opened.length, 3, 'asked for by name, so it opens');
});

test('a choice about saved texts counts as waiting, and brings the window back on Home', async t => {
  const opened: string[] = [], shell: Shell = { open: url => { opened.push(url); return () => {} }, browser: () => {} };
  let ask = true;
  const settings = () => ({ model: 'm', bypass_minutes: 30, max_release_chars: 4000, ...(ask && { model_saves: 'ask' as const }) });
  const page = await startPage({ home: folder(t), shell, fallbackMs: 60_000, routes: () => [], settings, desk: { jobs: () => [] }, levels: {}, copies: { list: () => [] }, records: {}, app: { installed: () => true } } as never);
  t.after(() => page.close());
  assert.deepEqual([page.waiting(), page.due()], [1, 'tab:home']);
  page.nudge();
  assert.equal(opened.length, 1);
  ask = false;
  assert.deepEqual([page.waiting(), page.due()], [0, undefined]);
});

test('the folder with saved texts is only shown, and only while there is one', async t => {
  const opened: string[] = [], shown: string[] = [], shell: Shell = { open: url => { opened.push(url); return () => {} }, browser: () => {} };
  let at: string | undefined = join(folder(t), 'ollama', 'kv-v1');
  const settings = () => ({ model: 'm', bypass_minutes: 30, max_release_chars: 4000, ...(at && { saved_at: at }) });
  const page = await startPage({ home: folder(t), shell, fallbackMs: 60_000, routes: () => [], settings, showFolder: (f: string) => { shown.push(f) }, desk: { jobs: () => [] }, levels: {}, copies: { list: () => [] }, records: {}, app: { installed: () => true } } as never);
  t.after(() => page.close());
  page.open();
  const { token } = (await call(page.port, 'POST', '/api/session', { code: opened[0]!.split('#')[1]!.split('&')[0], front: true })).json as { token: string };
  const post = async () => (await call(page.port, 'POST', '/api/saved-folder', {}, { 'x-lw-token': token })).status;
  assert.equal(await post(), 200);
  assert.deepEqual(shown, [join(at, '..')]);
  at = undefined;
  assert.equal(await post(), 400); assert.equal(shown.length, 1);
});

const AWKWARD = 'a b\'s "q" $x `y` 100% é日';

test('Linux gets a desktop entry that survives awkward paths, and only Halfdoor\'s own is replaced or deleted', t => {
  const base = folder(t), script = join(base, 'cli.ts');
  writeFileSync(script, '');
  const node = `/opt/${AWKWARD}\\z/node`;
  const d: InstallDeps = { platform: 'linux', env: {}, userHome: join(base, 'user'), home: join(base, 'data'), node, script };
  const file = join(base, 'user', '.local', 'share', 'applications', 'halfdoor.desktop');
  assert.equal(appInstalled(d), false);
  assert.match(installApp(d), /apps/);
  const exec = /^Exec=env (.*) review$/m.exec(readFileSync(file, 'utf8'))![1]!;
  // Undone the way a desktop reads it: first the value's own escapes, then the quotes of each argument.
  const value = exec.replace(/\\\\/g, '\\').replace(/%%/g, '%');
  const args = [...value.matchAll(/"((?:\\.|[^"\\])*)"/g)].map(m => m[1]!.replace(/\\(.)/g, '$1'));
  assert.deepEqual(args, [`HALFDOOR_HOME=${d.home}`, node, script]);

  assert.equal(refreshApp(d), false, 'nothing moved');
  assert.equal(refreshApp({ ...d, node: '/new/node' }), true);
  assert.match(readFileSync(file, 'utf8'), /\/new\/node/);
  assert.ok(appInstalled(d));
  removeApp(d);
  assert.ok(!existsSync(file) && !existsSync(join(d.home!, 'app.json')));

  writeFileSync(file, '[Desktop Entry]\nName=Halfdoor\n');
  assert.throws(() => installApp(d), /did not make/);
  removeApp(d);
  assert.equal(readFileSync(file, 'utf8'), '[Desktop Entry]\nName=Halfdoor\n');
});

test('Windows passes every value to PowerShell as a variable, never inside the script', t => {
  const base = folder(t), script = join(base, 'cli.ts');
  writeFileSync(script, '');
  const runs: { command: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const d: InstallDeps = {
    platform: 'win32', env: { APPDATA: join(base, 'Roaming') }, userHome: base, home: join(base, 'data'), node: `C:\\${AWKWARD}\\node.exe`, script,
    run: (command, args, env) => { runs.push({ command, args, env: env! }); writeFileSync(env!.HD_LINK!, Buffer.from(env!.HD_MARK!, 'utf16le')) },
  };
  assert.match(installApp(d), /Start menu/);
  const [run] = runs;
  assert.match(run!.command, /powershell\.exe$/);
  assert.deepEqual(run!.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand']);
  const text = Buffer.from(run!.args[3]!, 'base64').toString('utf16le');
  assert.ok(!text.includes(base) && !text.includes('node.exe') && text.includes('$env:HD_NODE'));
  assert.deepEqual([run!.env.HD_NODE, run!.env.HD_ARGS], [d.node, `"${script}" review`]);
  const ico = readFileSync(run!.env.HD_ICON!);
  assert.deepEqual([ico.readUInt16LE(2), ico.readUInt16LE(4), ico.readUInt32LE(18), ico.subarray(23, 26).toString()], [1, 1, 22, 'PNG']);
  assert.equal(icoFromPng(Buffer.from('x')).length, 23);
  assert.ok(appInstalled(d));
});

test('the Mac app is built with safely written paths, and a foreign one is left alone', t => {
  assert.equal(appleString('a "b" \\c'), '"a \\"b\\" \\\\c"');
  assert.equal(appleString('é日'), '(string id {233, 26085})');
  const source = appletSource('/n/node', `/p/${AWKWARD}/cli.js`, '/h');
  assert.ok(/^[\x00-\x7f]*$/.test(source));
  assert.match(source, /quoted form of nodePath & " " & quoted form of scriptPath & " review/);
  assert.match(source, /isn't on this computer any more, or it has moved\. Open Claude and ask it to open Halfdoor\./);

  const base = folder(t), script = join(base, 'cli.ts'), app = join(base, 'Applications', 'Halfdoor.app');
  writeFileSync(script, '');
  const ran: string[] = [];
  const d: InstallDeps = {
    platform: 'darwin', env: {}, userHome: base, home: join(base, 'data'), node: '/n/node', script,
    run: (command, args) => { ran.push(command); if (command === '/usr/bin/osacompile') mkdirSync(join(args[1]!, 'Contents'), { recursive: true }) },
  };
  mkdirSync(app, { recursive: true });
  assert.throws(() => installApp(d), /did not make/);
  assert.equal(ran.length, 0);
  rmSync(app, { recursive: true });
  installApp(d);
  installApp(d);
  assert.ok(appInstalled(d) && ran.includes('/usr/libexec/PlistBuddy'));
});

/* ---------- the real thing, on the systems that have it ---------- */

async function server(t: TestContext, page: string) {
  const seen: string[] = [];
  const s = createServer((req, res) => {
    seen.push(req.url!);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page);
  });
  await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok));
  t.after(() => { s.closeAllConnections(); s.close() });
  return { port: (s.address() as AddressInfo).port, seen };
}

for (const own of [false, true]) test(`the Mac window loads the page, runs its script and closes when asked${own ? ', as an app of its own' : ''}`, { skip: process.platform !== 'darwin', timeout: 50_000 }, async t => {
  const home = folder(t), script = fileURLToPath(new URL('../pages/window/mac.js', import.meta.url));
  if (own) {
    assert.ok(await makeMacProgram(script, iconPath(), { home, run: promisify(execFile) }), 'it is made');
    assert.match(execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print', join(home, 'mac-app', 'mac', 'Halfdoor.app', 'Contents', 'Info.plist')], { encoding: 'utf8' }), /CFBundleIdentifier = app\.halfdoor\.window/);
    execFileSync('/usr/bin/codesign', ['--verify', join(home, 'mac-app', 'mac', 'Halfdoor.app')]);
  }
  const web = await server(t, `<!doctype html><script>
    const tell = m => window.webkit.messageHandlers.halfdoor.postMessage(m);
    fetch('/from-script').then(() => { tell('size 900 700'); tell('front'); setTimeout(() => tell('close'), 300) });
  </script>`);
  let child: ChildProcess | undefined, errors = '';
  const shell = createShell({
    env: {}, macApp: () => own ? macProgram(script, home) : undefined,
    spawn: (command, args, options) => {
      assert.equal(command.endsWith('/applet'), own);
      child = spawn(command, args, { ...options, stdio: ['pipe', 'ignore', 'pipe'] });
      child.stderr!.on('data', d => { errors += d });
      return child;
    },
  });
  t.after(() => { child?.kill() });
  assert.ok(shell.open(`http://127.0.0.1:${web.port}/`, () => {}));
  const code = await new Promise(done => child!.on('close', done));
  assert.equal(code, 0, errors);
  assert.deepEqual(web.seen.filter(u => u !== '/favicon.ico'), ['/', '/from-script']);
});

for (const own of [false, true]) test(`the icon at the top of the Mac screen shows a number and ends with Halfdoor${own ? ', as an app of its own' : ''}`, { skip: process.platform !== 'darwin', timeout: 50_000 }, async t => {
  const home = folder(t), script = fileURLToPath(new URL('../pages/window/tray.js', import.meta.url));
  if (own) assert.ok(await makeMacProgram(script, iconPath(), { home, run: promisify(execFile) }));
  let child: ChildProcess | undefined, said = '', errors = '';
  const tray = createTray(() => {}, { home, program: () => own ? macProgram(script, home) : undefined, spawn: (c, a) => {
    child = spawn(c, a, { stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout!.on('data', d => { said += d }); child.stderr!.on('data', d => { errors += d });
    return child;
  } });
  t.after(() => { child?.kill() });
  tray.show(3);
  for (let i = 0; i < 200 && !said.includes('shown 3'); i++) await sleep(100);
  assert.match(said, /shown 3/, errors);
  const gone = new Promise(done => child!.on('exit', done));
  tray.close();
  assert.equal(await gone, 0, errors);
});

test('the Mac app really builds, and runs the command with awkward paths intact', { skip: process.platform !== 'darwin', timeout: 28_000 }, t => {
  const base = folder(t), dir = join(base, AWKWARD), script = join(dir, 'cli.mjs'), out = join(base, 'ran.json');
  mkdirSync(dir);
  writeFileSync(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(out)}, JSON.stringify([process.env.HALFDOOR_HOME, process.argv.slice(2)]));`);
  const d: InstallDeps = { userHome: join(base, 'user'), home: join(dir, 'data'), script };
  installApp(d);
  installApp(d);
  const inside = join(base, 'user', 'Applications', 'Halfdoor.app', 'Contents');
  const plist = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print', join(inside, 'Info.plist')], { encoding: 'utf8' });
  assert.match(plist, /LSUIElement = true/);
  assert.match(plist, /CFBundleIdentifier = app\.halfdoor\.starter/);
  assert.doesNotMatch(plist, /UsageDescription/, 'it asks for nothing');
  assert.ok(existsSync(join(inside, 'Resources', 'applet.icns')));
  execFileSync('/usr/bin/osascript', [join(inside, 'Resources', 'Scripts', 'main.scpt')], { timeout: 20_000 });
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), [d.home, ['review']]);
});

test('the Start menu shortcut is really made', { skip: process.platform !== 'win32', timeout: 28_000 }, t => {
  const base = folder(t), script = join(base, "it's é here.ts");
  writeFileSync(script, '');
  const d: InstallDeps = { env: { ...process.env, APPDATA: join(base, 'Roaming') }, userHome: base, home: join(base, 'data'), script };
  installApp(d);
  installApp(d);
  const link = join(base, 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Halfdoor.lnk');
  const read = execFileSync(join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
    '-NoProfile', '-NonInteractive', '-Command', '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:HD_LINK); Write-Output $s.Arguments $s.WindowStyle',
  ], { env: { ...process.env, HD_LINK: link }, encoding: 'utf8' });
  assert.match(read, /here\.ts" review\s+7/);
  removeApp(d);
  assert.ok(!existsSync(link));
});

const edge = process.platform === 'win32' && [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].some(r => r && existsSync(join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')));

test('Edge really opens the page in app mode', { skip: !edge, timeout: 28_000 }, async t => {
  const web = await server(t, '<!doctype html><title>Halfdoor test</title>'), base = folder(t);
  let child: ChildProcess | undefined;
  const shell = createShell({ home: () => base, spawn: (command, args, options) => child = spawn(command, args, options) });
  try {
    assert.ok(shell.open(`http://127.0.0.1:${web.port}/`, () => {}));
    for (let i = 0; i < 100 && !web.seen.includes('/'); i++) await sleep(200);
    assert.ok(web.seen.includes('/'));
  } finally {
    // Only what this test started. Edge may start itself again as another process, so its own profile folder is what marks it.
    execFileSync(join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedge.exe' -and $_.CommandLine -and $_.CommandLine.Contains($env:HD_BASE) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    ], { env: { ...process.env, HD_BASE: base } });
    child?.kill();
  }
});
