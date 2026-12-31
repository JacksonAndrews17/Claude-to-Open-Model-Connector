/** One background process per data folder. */
import { execFileSync } from 'node:child_process';
import { linkSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { ensureHome, lockPath } from '../core/home.ts';

const isAlive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true }
  catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
};

/** Exclusive create with the pid already inside, so nobody can ever read a half-written file. */
function create(path: string): boolean {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, String(process.pid), { mode: 0o600 });
  try { linkSync(temp, path); return true }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false; throw e }
  finally { rmSync(temp, { force: true }) }
}

/** The pid in a lock file, or undefined when there is no file. 0 means unreadable and old. */
function holder(path: string): number | undefined {
  try {
    const pid = Number(readFileSync(path, 'utf8').trim());
    // From before the computer last started, so its number now belongs to something else, or nothing.
    if (statSync(path).mtimeMs < Date.now() - uptime() * 1000 - 5_000) return 0;
    if (Number.isInteger(pid) && pid > 0) return pid;
    return Date.now() - statSync(path).mtimeMs > 10_000 ? 0 : -1;
  } catch { return undefined }
}

/**
 * Windows soon gives a dead process's number to another one, and its uptime can carry on through a
 * shutdown, so neither check above is enough there. A process that started after the lock was
 * written, or that this account may not ask about, is not the one that wrote it.
 */
function reused(path: string, pid: number): boolean {
  if (process.platform !== 'win32' || pid === process.pid) return false;
  try {
    const script = `try { ([DateTimeOffset][Diagnostics.Process]::GetProcessById(${pid}).StartTime).ToUnixTimeMilliseconds() } catch { if ($_.Exception.InnerException.NativeErrorCode -eq 5) { 'other' } }`;
    const said = execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return said === 'other' || Number(said) > statSync(path).mtimeMs + 1000;
  } catch { return false }
}

const stale = (path: string, pid: number | undefined): boolean => pid === 0 || (pid !== undefined && pid > 0 && (!isAlive(pid) || reused(path, pid)));

/** Returns a release function, or null when another live process has the lock. */
export function acquireLock(home: string): (() => void) | null {
  ensureHome(home);
  const path = lockPath(home);
  const release = () => { if (holder(path) === process.pid) rmSync(path, { force: true }) };
  for (let attempt = 0; attempt < 5; attempt++) {
    if (create(path)) return release;
    const old = holder(path);
    if (old === undefined) continue;
    if (!stale(path, old)) return null;
    // Only whoever creates the claim for this dead pid may remove its lock. Without this,
    // two newcomers could each delete the other's fresh lock and both carry on.
    const claim = `${path}.stale-${old}`;
    if (!create(claim)) {
      if (!stale(claim, holder(claim))) return null;
      rmSync(claim, { force: true });
      continue;
    }
    try { if (holder(path) === old) rmSync(path, { force: true }) }
    finally { rmSync(claim, { force: true }) }
  }
  return null;
}
