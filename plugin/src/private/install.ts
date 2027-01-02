/**
 * "Install the app": a way to open Halfdoor like any other program. A Mac gets a small app in the person's own
 * Applications folder, Windows a Start menu shortcut, Linux a desktop entry. Each one only runs this install's
 * own `review` command. Nothing is made until the person presses the button, everything is made on this computer,
 * and only something Halfdoor made itself is ever replaced or deleted.
 *
 * An update can move the install. So the paths used are kept in <home>/app.json, and the helper makes the app
 * again when they changed. That is simpler than a launcher that reads them at run time.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LwError } from '../contract/common.ts';
import { homeDir } from '../core/home.ts';
import { UNUSED_ASKS } from './macapp.ts';
import { iconPath } from './window.ts';

/** Written into what is made, and looked for before anything is replaced. */
const MARK = 'Made by Halfdoor';
const GONE = "Halfdoor isn't on this computer any more, or it has moved. Open Claude and ask it to open Halfdoor.";
const FAILED = "Halfdoor couldn't open. Open Claude and ask it to open Halfdoor.";

export interface InstallDeps {
  platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; userHome?: string; home?: string;
  /** The Node.js and command line of this install. */
  node?: string; script?: string;
  /** Runs a system program to its end and throws if it fails. */
  run?: (command: string, args: string[], env?: NodeJS.ProcessEnv) => void;
}
export interface AppInstaller { installed(): boolean; canInstall(): boolean; /** Returns a sentence saying where the app is. */ install(): string; /** Takes it out again. */ remove(): void }

function settings(d: InstallDeps) {
  const {
    platform = process.platform, env = process.env, userHome = homedir(), home = homeDir(), node = process.execPath,
    script = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? '../cli.ts' : '../cli.js', import.meta.url)),
    run = (command, args, vars) => void execFileSync(command, args, { env: vars, stdio: 'ignore', timeout: 60_000, windowsHide: true }),
  } = d;
  const target = platform === 'darwin' ? join(userHome, 'Applications', 'Halfdoor.app')
    : platform === 'win32' ? join(env.APPDATA || join(userHome, 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Halfdoor.lnk')
    : platform === 'linux' ? join(env.XDG_DATA_HOME || join(userHome, '.local', 'share'), 'applications', 'halfdoor.desktop')
    : undefined;
  const powershell = join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return { platform, env, home, node, script, run, target, powershell };
}
type Settings = ReturnType<typeof settings>;

const there = (path: string) => { try { lstatSync(path); return true } catch { return false } };
function ours(s: Settings): boolean {
  if (!s.target) return false;
  try {
    if (s.platform === 'darwin') return existsSync(join(s.target, 'Contents', 'Resources', 'halfdoor.txt'));
    const data = readFileSync(s.target);
    if (s.platform === 'linux') return data.includes('\nX-Halfdoor=1\n');
    return data.includes(Buffer.from(MARK, 'utf16le')) || data.includes(MARK);
  } catch { return false }
}

/** An AppleScript string. Anything beyond plain ASCII is written as character numbers, so no file encoding can spoil it. */
export const appleString = (text: string): string => /^[ -~]*$/.test(text)
  ? `"${text.replace(/[\\"]/g, '\\$&')}"`
  : `(string id {${[...text].map(c => c.codePointAt(0)).join(', ')}})`;

export function appletSource(node: string, script: string, home: string): string {
  const say = (text: string) => `activate\n\t\tdisplay dialog ${appleString(text)} with title "Halfdoor" buttons {"OK"} default button "OK" with icon caution`;
  return `on run
\tset nodePath to ${appleString(node)}
\tset scriptPath to ${appleString(script)}
\tset homePath to ${appleString(home)}
\ttry
\t\tdo shell script "/bin/test -x " & quoted form of nodePath & " && /bin/test -f " & quoted form of scriptPath
\ton error
\t\t${say(GONE)}
\t\treturn
\tend try
\ttry
\t\tdo shell script "HALFDOOR_HOME=" & quoted form of homePath & " " & quoted form of nodePath & " " & quoted form of scriptPath & " review >/dev/null 2>&1"
\ton error
\t\t${say(FAILED)}
\tend try
end run
`;
}

function macApp(s: Settings, target: string): void {
  // Built beside where it will live, so the last step is a rename.
  const temp = mkdtempSync(join(dirname(target), '.halfdoor-build-'));
  try {
    const source = join(temp, 'main.applescript'), app = join(temp, 'Halfdoor.app'), inside = join(app, 'Contents'), plist = join(inside, 'Info.plist');
    writeFileSync(source, appletSource(s.node, s.script, s.home));
    s.run('/usr/bin/osacompile', ['-o', app, source]);
    mkdirSync(join(inside, 'Resources'), { recursive: true });
    writeFileSync(join(inside, 'Resources', 'halfdoor.txt'), `${MARK}\n`);
    const plistBuddy = (command: string) => s.run('/usr/libexec/PlistBuddy', ['-c', command, plist]);
    const set = (key: string, type: string, value: string) => { try { plistBuddy(`Set :${key} ${value}`) } catch { plistBuddy(`Add :${key} ${type} ${value}`) } };
    set('CFBundleName', 'string', 'Halfdoor');
    set('CFBundleIdentifier', 'string', 'app.halfdoor.starter');
    // osacompile says why it would want the camera, contacts and so on. This starter never asks for any of them.
    for (const what of UNUSED_ASKS) try { plistBuddy(`Delete :NS${what}UsageDescription`) } catch { /* not there */ }
    // Only the window it opens shows in the Dock, not this starter.
    set('LSUIElement', 'bool', 'true');
    try {
      const icon = iconPath(), iconset = join(temp, 'icon.iconset');
      if (icon) {
        mkdirSync(iconset);
        const size = (pixels: number, name: string) => s.run('/usr/bin/sips', ['-z', `${pixels}`, `${pixels}`, icon, '--out', join(iconset, `icon_${name}.png`)]);
        for (const n of [16, 32, 128, 256, 512]) { size(n, `${n}x${n}`); if (n < 512) size(n * 2, `${n}x${n}@2x`) }
        s.run('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', join(inside, 'Resources', 'applet.icns')]);
        // Newer systems take the icon from here first, if it is there.
        rmSync(join(inside, 'Resources', 'Assets.car'), { force: true });
        try { plistBuddy('Delete :CFBundleIconName') } catch { /* not there */ }
      }
    } catch { /* the plain applet icon will do */ }
    // The changes above broke the seal osacompile put on the app. A local one, with no identity, mends it.
    try { s.run('/usr/bin/codesign', ['--force', '--sign', '-', app]) } catch { /* it also opens without */ }
    rmSync(target, { recursive: true, force: true });
    renameSync(app, target);
  } finally { rmSync(temp, { recursive: true, force: true }) }
}

/** An .ico that holds one 256 pixel PNG as it is: a 6 byte header and a 16 byte entry in front of it. */
export function icoFromPng(png: Buffer): Buffer {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); // an icon file with one picture
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); // width and height stay 0, which means 256
  head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

/** Every value reaches PowerShell as a variable of its environment, so none is ever read as part of the script. */
const SHORTCUT = `$ErrorActionPreference = 'Stop'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:HD_LINK)
$s.TargetPath = $env:HD_NODE
$s.Arguments = $env:HD_ARGS
$s.WorkingDirectory = $env:HD_DIR
$s.IconLocation = $env:HD_ICON + ',0'
$s.WindowStyle = 7
$s.Description = $env:HD_MARK
$s.Save()`;

function windowsShortcut(s: Settings, target: string): void {
  const ico = join(s.home, 'app.ico');
  writeFileSync(ico, icoFromPng(readFileSync(new URL('../../pages/window/icon-256.png', import.meta.url))));
  // A shortcut can't set variables, so a data folder other than the usual one comes only from the account's own settings.
  s.run(s.powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SHORTCUT, 'utf16le').toString('base64')], {
    ...s.env, HD_LINK: target, HD_NODE: s.node, HD_ARGS: `"${s.script}" review`, HD_DIR: s.home, HD_ICON: ico, HD_MARK: MARK,
  });
}

/** One argument of an Exec line: quoted, then escaped again as every value in a desktop file is. */
const execArg = (text: string) => `"${text.replace(/["`$\\]/g, '\\$&')}"`.replace(/\\/g, '\\\\').replace(/%/g, '%%');

function desktopEntry(s: Settings, target: string): void {
  if (/[\x00-\x1f]/.test(s.node + s.script + s.home)) throw new Error('a path with a line break');
  const icon = join(s.home, 'app.png'), from = iconPath();
  if (from) writeFileSync(icon, readFileSync(from));
  writeFileSync(target, `[Desktop Entry]
Type=Application
Name=Halfdoor
Comment=Check private text before Claude gets it
Exec=env ${execArg(`HALFDOOR_HOME=${s.home}`)} ${execArg(s.node)} ${execArg(s.script)} review
Icon=${icon.replace(/\\/g, '\\\\')}
Terminal=false
Categories=Utility;
X-Halfdoor=1
`);
}

const WHERE = {
  darwin: 'Halfdoor is in the Applications folder inside your home folder.',
  win32: 'Halfdoor is in your Start menu.',
  linux: 'Halfdoor is with your other apps.',
};

export function appInstalled(d: InstallDeps = {}): boolean { return ours(settings(d)) }

export function canInstallApp(d: InstallDeps = {}): boolean {
  const s = settings(d);
  if (!s.target || !existsSync(s.script)) return false;
  // Only the system's own tools are used, so without them there is no button.
  if (d.run) return true;
  return s.platform === 'darwin' ? existsSync('/usr/bin/osacompile') : s.platform !== 'win32' || existsSync(s.powershell);
}

export function installApp(d: InstallDeps = {}): string {
  const s = settings(d), target = s.target;
  if (!target) throw new LwError('bad_input', 'Halfdoor can\'t add itself to the apps on this kind of computer.');
  if (there(target) && !ours(s)) throw new LwError('bad_input', 'There is already an app or shortcut called Halfdoor that Halfdoor did not make. Move or rename it, then try again.');
  try {
    mkdirSync(s.home, { recursive: true, mode: 0o700 });
    mkdirSync(dirname(target), { recursive: true });
    if (s.platform === 'darwin') macApp(s, target);
    else if (s.platform === 'win32') windowsShortcut(s, target);
    else desktopEntry(s, target);
    if (!ours(s)) throw new Error('nothing was made');
    writeFileSync(join(s.home, 'app.json'), JSON.stringify({ node: s.node, script: s.script }) + '\n', { mode: 0o600 });
  } catch {
    throw new LwError('internal', 'Halfdoor couldn\'t add itself to your apps. You can still ask Claude to open Halfdoor.');
  }
  return WHERE[s.platform as keyof typeof WHERE];
}

/** Makes the app again if this install has moved since it was made, as after an update. */
export function refreshApp(d: InstallDeps = {}): boolean {
  const s = settings(d);
  let made: { node?: string; script?: string };
  try { made = JSON.parse(readFileSync(join(s.home, 'app.json'), 'utf8')) } catch { return false }
  if ((made.node === s.node && made.script === s.script) || !ours(s)) return false;
  installApp(d);
  return true;
}

/** Deletes only what Halfdoor made. Not called when an install goes away, because an update looks the same. */
export function removeApp(d: InstallDeps = {}): void {
  const s = settings(d);
  if (ours(s)) rmSync(s.target!, { recursive: true, force: true });
  // The data folder can be one with the person's own files, and only our note says that these are ours.
  try { const made = JSON.parse(readFileSync(join(s.home, 'app.json'), 'utf8')); if (!made.node || !made.script) return } catch { return }
  for (const f of ['app.json', 'app.ico', 'app.png']) rmSync(join(s.home, f), { force: true });
}

export const appFor = (home: string): AppInstaller => ({
  installed: () => appInstalled({ home }), canInstall: () => canInstallApp({ home }), install: () => installApp({ home }), remove: () => removeApp({ home }),
});
