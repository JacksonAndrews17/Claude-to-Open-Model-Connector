/**
 * The Mac window as an app of its own. The system's osascript can draw the window, but then the Dock, the list of
 * running programs and crash notices call it "osascript". So the same script is made into a small app once, with the
 * system's own osacompile, on this computer and inside Halfdoor's data folder. Nothing is downloaded, and it needs no
 * Apple account: a program made on the same Mac opens without one. Until it is ready, or if it can't be made,
 * osascript draws the window as before.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { homeDir } from '../core/home.ts';

export const UNUSED_ASKS = ['AppleEvents', 'AppleMusic', 'Calendars', 'Camera', 'Contacts', 'HomeKit', 'Microphone', 'PhotoLibrary', 'Reminders', 'Siri', 'SystemAdministration'];

export interface MacAppDeps {
  platform?: NodeJS.Platform; home?: string;
  run?: (command: string, args: string[]) => Promise<unknown>;
}
const exec = promisify(execFile);
const at = (home: string) => join(home, 'mac-app');
const program = (home: string, name: string) => join(at(home), name, 'Halfdoor.app', 'Contents', 'MacOS', 'applet');
const stampOf = (script: string) => createHash('sha256').update('1\n').update(readFileSync(script)).digest('hex').slice(0, 16);
const nameOf = (script: string) => script.split(/[\\/]/).at(-1)!.replace(/\.js$/, '');

/** The app made from `script`, if it is there and was made from exactly this version of it. */
export function macProgram(script: string, home = homeDir()): string | undefined {
  try {
    const name = nameOf(script);
    return readFileSync(join(at(home), name, 'made-from'), 'utf8') === stampOf(script) && existsSync(program(home, name)) ? program(home, name) : undefined;
  } catch { return undefined }
}

/** Makes the app again when the script changed. Never throws. Returns false when osascript has to do. */
export async function makeMacProgram(script: string, icon: string | undefined, d: MacAppDeps = {}): Promise<boolean> {
  const { platform = process.platform, home = homeDir(), run = (c, a) => exec(c, a, { timeout: 60_000 }) } = d;
  if (platform !== 'darwin') return false;
  if (macProgram(script, home)) return true;
  let temp: string | undefined;
  try {
    const name = nameOf(script), stamp = stampOf(script);
    mkdirSync(at(home), { recursive: true, mode: 0o700 });
    temp = mkdtempSync(join(at(home), '.build-'));
    const made = join(temp, name), app = join(made, 'Halfdoor.app'), inside = join(app, 'Contents'), plist = join(inside, 'Info.plist');
    mkdirSync(made);
    await run('/usr/bin/osacompile', ['-l', 'JavaScript', '-o', app, script]);
    const tell = (command: string) => run('/usr/libexec/PlistBuddy', ['-c', command, plist]);
    const set = async (key: string, type: string, value: string) => { try { await tell(`Set :${key} ${value}`) } catch { await tell(`Add :${key} ${type} ${value}`) } };
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) await set(key, 'string', 'Halfdoor');
    await set('CFBundleIdentifier', 'string', `app.halfdoor.${name === 'mac' ? 'window' : name}`);
    if (name === 'mac') await set('OSAAppletStayOpen', 'bool', 'true'); // mac.js ends, and the window stays.
    if (name !== 'mac') await set('LSUIElement', 'bool', 'true'); // Only the window belongs in the Dock.
    // The page comes from this computer over plain http.
    await tell('Add :NSAppTransportSecurity dict').catch(() => {});
    await tell('Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true').catch(() => {});
    for (const what of UNUSED_ASKS) await tell(`Delete :NS${what}UsageDescription`).catch(() => {});
    if (icon) {
      try {
        await run('/usr/bin/sips', ['-s', 'format', 'icns', '-z', '512', '512', icon, '--out', join(inside, 'Resources', 'applet.icns')]);
        rmSync(join(inside, 'Resources', 'Assets.car'), { force: true });
        await tell('Delete :CFBundleIconName').catch(() => {});
      } catch { /* the window sets its own icon once it runs */ }
    }
    // The changes broke the seal osacompile put on it. A local one, with no identity, mends it.
    await run('/usr/bin/codesign', ['--force', '--sign', '-', app]);
    writeFileSync(join(made, 'made-from'), stamp);
    const target = join(at(home), name);
    rmSync(target, { recursive: true, force: true });
    renameSync(made, target);
    return true;
  } catch { return false }
  finally { if (temp) rmSync(temp, { recursive: true, force: true }) }
}
