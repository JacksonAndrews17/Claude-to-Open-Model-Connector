/** The icon at the top of a Mac's screen while answers wait (pages/window/tray.js). It is told a number and nothing else. */
import { spawn as spawnProcess } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homeDir } from '../core/home.ts';
import { macProgram, makeMacProgram } from './macapp.ts';
import { iconPath } from './window.ts';

const SCRIPT = fileURLToPath(new URL('../../pages/window/tray.js', import.meta.url));

export interface Tray { /** True on a computer that can show one. */ can: boolean; show(waiting: number): void; close(): void }
export interface TrayDeps {
  platform?: NodeJS.Platform; home?: string; program?: () => string | undefined;
  spawn?: (command: string, args: string[]) => ChildProcess;
}
/** `chosen` is what the person picked in its menu. */
export function createTray(chosen: (what: 'review' | 'home') => void, d: TrayDeps = {}): Tray {
  const { platform = process.platform, home = homeDir(), program = () => macProgram(SCRIPT, home), spawn = (c, a) => spawnProcess(c, a, { stdio: ['pipe', 'pipe', 'ignore'] }) } = d;
  let child: ChildProcess | undefined, now = 0, misses = 0;
  const can = platform === 'darwin';

  function start() {
    const own = program();
    let mine: ChildProcess;
    try { mine = child = own ? spawn(own, []) : spawn('/usr/bin/osascript', ['-l', 'JavaScript', SCRIPT]) } catch { misses++; return }
    const gone = () => { if (child === mine) { child = undefined; misses++ } };
    mine.on('error', gone).on('exit', gone);
    mine.stdin!.on('error', () => { /* `exit` says so too */ });
    let rest = '';
    mine.stdout!.setEncoding('utf8').on('data', (text: string) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop()!.slice(-100);
      for (const l of lines) if (l === 'review' || l === 'home') chosen(l);
    });
  }
  return {
    can,
    show(waiting) {
      if (!can || waiting === now) return;
      now = waiting;
      // It is started the first time something waits. One that keeps ending is left alone.
      if (!child && waiting > 0 && misses < 3) start();
      child?.stdin!.write(`${waiting}\n`);
    },
    close() { const c = child; child = undefined; c?.stdin!.end() },
  };
}
export const makeTrayApp = (home: string): Promise<boolean> => makeMacProgram(SCRIPT, iconPath(), { home });
