import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { socketPath } from '../core/home.ts';

export const VERSION: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

/** Where the helper listens. A very long data folder path does not fit in a socket address, so it gets a short one. */
export function socketPathFor(home: string): string {
  const tag = createHash('sha256').update(resolve(home)).digest('hex').slice(0, 16);
  if (process.platform === 'win32') return `\\\\.\\pipe\\local-workers-${tag}`;
  const path = socketPath(resolve(home));
  return Buffer.byteLength(path) < 100 ? path : `/tmp/local-workers-${process.getuid!()}-${tag}/run.sock`;
}

/** Refuses a socket folder that another account owns, which could be someone posing as the helper. */
export function assertOwnFolder(socketPath: string): void {
  if (process.platform === 'win32') return;
  const s = lstatSync(dirname(socketPath));
  if (!s.isDirectory() || s.uid !== process.getuid!()) throw new Error(`Another account owns ${dirname(socketPath)}`);
}
