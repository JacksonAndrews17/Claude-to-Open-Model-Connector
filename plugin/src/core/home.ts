import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { LwError } from '../contract/common.ts';

export const homeDir = (): string => resolve(process.env.HALFDOOR_HOME || join(homedir(), '.halfdoor'));

export const configPath = (home: string) => join(home, 'config.json');
export const confirmedPath = (home: string) => join(home, 'confirmed.json');
export const eventsPath = (home: string) => join(home, 'events.jsonl');
export const receivedPath = (home: string) => join(home, 'received.jsonl');
export const receiptsDir = (home: string) => join(home, 'receipts');
export const jobsDir = (home: string) => join(home, 'jobs');
/** Results that stay with the person, if they chose to keep those on the disk. */
export const storedDir = (home: string) => join(home, 'kept-results');
/** When to delete old records. Only the approval page writes it. */
export const recordsRulePath = (home: string) => join(home, 'records.json');
export const socketPath = (home: string) => join(home, 'run.sock');
export const lockPath = (home: string) => join(home, 'daemon.lock');

const lockedDown = new Set<string>();

/**
 * Windows ignores chmod, so the folder's access list is set instead: this account, the system and
 * administrators, as in a user's own profile folder. It covers everything inside. Accounts are given
 * by number, because their names depend on the language of Windows.
 */
function lockDown(dir: string): void {
  if (lockedDown.has(dir)) return;
  const run = (name: string, args: string[]) => execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name), args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const me = /S-1-[\d-]+/.exec(run('whoami.exe', ['/user', '/fo', 'csv', '/nh']))![0];
  const [system, admins, everyone, signedIn, users] = ['S-1-5-18', 'S-1-5-32-544', 'S-1-1-0', 'S-1-5-11', 'S-1-5-32-545'];
  run('icacls.exe', [dir, '/inheritance:r', '/grant:r', ...[me, system, admins].map(id => `*${id}:(OI)(CI)F`), '/q']);
  run('icacls.exe', [dir, '/remove:g', ...[everyone, signedIn, users].map(id => `*${id}`), '/q']);
  lockedDown.add(dir);
}

/** Puts a finished file in place of the old one. On Windows that fails for a moment while anything, such as a virus scanner, has the old one open. */
export function replaceFile(from: string, to: string): void {
  for (let tries = process.platform === 'win32' ? 20 : 0; ; tries--) {
    try { return renameSync(from, to) } catch (e) {
      if (tries <= 0 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

/** Creates the data folder and receipts/, readable only by this account. */
export function ensureHome(home: string = homeDir()): string {
  try {
    for (const dir of [home, receiptsDir(home)]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const s = statSync(dir);
      if (!s.isDirectory() || (process.getuid && s.uid !== process.getuid())) throw new Error('not ours');
      chmodSync(dir, 0o700);
    }
    if (process.platform === 'win32') lockDown(home);
  } catch {
    throw new LwError('config_invalid', 'The Halfdoor data folder could not be made private. Check that it is a folder that belongs to your account.');
  }
  return home;
}
