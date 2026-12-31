import { chmodSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { LwError } from '../contract/common.ts';

export const homeDir = (): string => resolve(process.env.LOCAL_WORKERS_HOME || join(homedir(), '.local-workers'));

export const configPath = (home: string) => join(home, 'config.json');
export const confirmedPath = (home: string) => join(home, 'confirmed.json');
export const eventsPath = (home: string) => join(home, 'events.jsonl');
export const receivedPath = (home: string) => join(home, 'received.jsonl');
export const receiptsDir = (home: string) => join(home, 'receipts');
export const socketPath = (home: string) => join(home, 'run.sock');
export const lockPath = (home: string) => join(home, 'daemon.lock');

/** Creates the data folder and receipts/, readable only by this account. */
export function ensureHome(home: string = homeDir()): string {
  try {
    for (const dir of [home, receiptsDir(home)]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const s = statSync(dir);
      if (!s.isDirectory() || (process.getuid && s.uid !== process.getuid())) throw new Error('not ours');
      chmodSync(dir, 0o700);
    }
  } catch {
    throw new LwError('config_invalid', 'The Local Workers data folder could not be made private. Check that it is a folder that belongs to your account.');
  }
  return home;
}
