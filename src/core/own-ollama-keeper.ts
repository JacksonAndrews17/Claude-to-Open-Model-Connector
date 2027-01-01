/** Runs Halfdoor's own Ollama and stops it when Halfdoor goes away, however that happens: its end of stdin closes then. Says "pid N", "port N" and "ended". */
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

/** Ollama and the programs it started. */
export function stopTree(pid: number, now = false): void {
  if (process.platform === 'win32') { execFile(`${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\taskkill.exe`, ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, () => {}); return }
  try { process.kill(-pid, now ? 'SIGKILL' : 'SIGTERM') } catch { /* gone already */ }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const say = (s: string) => { process.stdout.write(s + '\n') };
  process.stdout.on('error', () => {});
  const child = spawn(process.argv[2]!, ['serve'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    if (!child.pid) process.exit();
    stopTree(child.pid!);
    setTimeout(() => { stopTree(child.pid!, true); process.exit() }, 4000);
  };
  child.on('error', () => { say('ended'); process.exit() });
  child.on('exit', () => { if (child.pid) stopTree(child.pid, true); say('ended'); process.exitCode = 0; setTimeout(() => process.exit(), 50) });
  if (child.pid) say(`pid ${child.pid}`);
  let told = false;
  // The rest of what it says is read and dropped, so nothing of it is kept.
  createInterface({ input: child.stderr }).on('line', line => {
    const port = !told && /Listening on 127\.0\.0\.1:(\d{1,5})\b/.exec(line)?.[1];
    if (port) { told = true; say(`port ${port}`) }
  });
  process.stdin.on('end', stop).on('close', stop).on('error', stop).resume();
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(s, stop);
}
