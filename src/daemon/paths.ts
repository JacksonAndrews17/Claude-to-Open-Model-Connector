import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { socketPath } from '../core/home.ts';

export const VERSION: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

const pipeFile = (home: string) => join(resolve(home), 'run.pipe');
const pipe = (name: string) => `\\\\.\\pipe\\halfdoor-${name}`;

/**
 * A new address for a helper that is about to listen. On Windows any account can create a pipe with
 * a name it knows, and pose as the helper. So each start picks a random name and leaves it in the
 * data folder, which only this account can read. By default Windows lets no other ordinary account write to it.
 */
export function newSocketPath(home: string): string {
  if (process.platform !== 'win32') return socketPathFor(home);
  const name = randomBytes(24).toString('hex');
  writeFileSync(pipeFile(home), name);
  return pipe(name);
}

/** Once the helper has stopped, its pipe name must not be used again. */
export function forgetSocketPath(home: string): void {
  if (process.platform === 'win32') rmSync(pipeFile(home), { force: true });
}

/** Where the helper listens. A very long data folder path does not fit in a socket address, so it gets a short one. */
export function socketPathFor(home: string): string {
  if (process.platform === 'win32') {
    let name = '';
    try { name = readFileSync(pipeFile(home), 'utf8') } catch { /* no helper is running */ }
    return pipe(/^[0-9a-f]{48}$/.test(name) ? name : `none-${randomBytes(24).toString('hex')}`);
  }
  const tag = createHash('sha256').update(resolve(home)).digest('hex').slice(0, 16);
  const path = socketPath(resolve(home));
  return Buffer.byteLength(path) < 100 ? path : `/tmp/halfdoor-${process.getuid!()}-${tag}/run.sock`;
}

/** Refuses a socket folder that another account owns, which could be someone posing as the helper. */
export function assertOwnFolder(socketPath: string): void {
  if (process.platform === 'win32') return;
  const s = lstatSync(dirname(socketPath));
  if (!s.isDirectory() || s.uid !== process.getuid!()) throw new Error(`Another account owns ${dirname(socketPath)}`);
}
