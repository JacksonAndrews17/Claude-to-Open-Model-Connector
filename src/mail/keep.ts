/**
 * Keeps a sign-in between restarts, if the person asks for that. It is encrypted in the data folder
 * with a key held by the system: the keychain on a Mac, the account's own protection on Windows, the
 * secret service on Linux. That protects a copied disk or backup. It does not stop another
 * program running as the same person, which can ask the system for the same key.
 */
import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { replaceFile } from '../core/home.ts';

export interface Keeper {
  /** Whether this computer has somewhere safe enough. Without one, "stay signed in" is not offered. */
  available(): Promise<boolean>;
  names(): string[];
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): void;
}

/** Fixed program paths and no shell. Secrets go in on stdin, never as arguments, which other programs can see. */
const run = (file: string, args: string[], input = '') => new Promise<string>((ok, fail) => {
  const child = execFile(file, args, { encoding: 'utf8', timeout: 20_000, windowsHide: true }, (e, out) => e ? fail(new Error('The system key store did not answer.')) : ok(out));
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
});

export interface KeyStore { /** What to write in the file, if anything, so the key can be found again. */ save(key: Buffer, id: string): Promise<string | undefined>; load(id: string, note?: string): Promise<Buffer>; drop?(id: string): Promise<unknown> }

const SERVICE = 'Halfdoor mail';
const mac: KeyStore = {
  async save(key, id) { await run('/usr/bin/security', ['-i'], `add-generic-password -U -s "${SERVICE}" -a ${id} -w ${key.toString('hex')}\n`); return undefined },
  load: async id => Buffer.from((await run('/usr/bin/security', ['find-generic-password', '-s', SERVICE, '-a', id, '-w'])).trim(), 'hex'),
  drop: id => run('/usr/bin/security', ['delete-generic-password', '-s', SERVICE, '-a', id]),
};
const powershell = (call: string, input: string) => run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
  `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${call}([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()),$null,'CurrentUser'))`], input);
const windows: KeyStore = {
  save: async key => (await powershell('Protect', key.toString('base64'))).trim(),
  load: async (_id, note = '') => Buffer.from((await powershell('Unprotect', note)).trim(), 'base64'),
};
const linux: KeyStore = {
  async save(key, id) { await run('/usr/bin/secret-tool', ['store', `--label=${SERVICE}`, 'service', 'halfdoor-mail', 'account', id], key.toString('hex')); return undefined },
  load: async id => Buffer.from((await run('/usr/bin/secret-tool', ['lookup', 'service', 'halfdoor-mail', 'account', id])).trim(), 'hex'),
  drop: id => run('/usr/bin/secret-tool', ['clear', 'service', 'halfdoor-mail', 'account', id]),
};
export const systemStore = (): KeyStore => process.platform === 'darwin' ? mac : process.platform === 'win32' ? windows : linux;

interface File { id: string; note?: string; kept: Record<string, { iv: string; tag: string; data: string }> }

export function createKeeper(home: string, store: KeyStore = systemStore(), file = 'mail-signin.json'): Keeper {
  const path = join(home, file);
  let key: Buffer | undefined, works: Promise<boolean> | undefined;
  const read = (): File | undefined => {
    try { const f = JSON.parse(readFileSync(path, 'utf8')) as File; return typeof f.id === 'string' && typeof f.kept === 'object' && f.kept ? f : undefined } catch { return undefined }
  };
  const write = (f: File) => {
    const tmp = `${path}.${randomUUID()}.tmp`;
    try { writeFileSync(tmp, JSON.stringify(f, null, 2), { mode: 0o600, flag: 'wx' }); replaceFile(tmp, path) } finally { rmSync(tmp, { force: true }) }
  };
  const open = async (f: File) => {
    key ??= await store.load(f.id, f.note);
    if (key.length !== 32) { key = undefined; throw new Error('The key could not be read.') }
    return key;
  };
  return {
    available: () => works ??= (async () => {
      const id = `check-${randomUUID()}`, probe = randomBytes(32);
      try { const note = await store.save(probe, id); return (await store.load(id, note)).equals(probe) } catch { return false }
      finally { await store.drop?.(id).catch(() => {}) }
    })(),
    names: () => Object.keys(read()?.kept ?? {}),
    async get(name) {
      const f = read(), e = f?.kept[name];
      if (!f || !e) return undefined;
      try {
        const d = createDecipheriv('aes-256-gcm', await open(f), Buffer.from(e.iv, 'base64'), { authTagLength: 16 });
        d.setAAD(Buffer.from(name)); d.setAuthTag(Buffer.from(e.tag, 'base64'));
        return Buffer.concat([d.update(Buffer.from(e.data, 'base64')), d.final()]).toString('utf8');
      } catch { return undefined }
    },
    async set(name, value) {
      let f = read();
      try { if (f) await open(f) } catch { f = undefined }
      if (!f) {
        const fresh = randomBytes(32), id = randomUUID(), note = await store.save(fresh, id);
        key = fresh; f = { id, ...(note && { note }), kept: {} };
      }
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key!, iv);
      c.setAAD(Buffer.from(name));
      const data = Buffer.concat([c.update(value, 'utf8'), c.final()]);
      // Read again: another mailbox may have been saved while the key was being fetched.
      const now = read();
      write({ ...f, kept: { ...(now?.id === f.id ? now.kept : f.kept), [name]: { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') } } });
    },
    delete(name) {
      const f = read();
      if (!f || !(name in f.kept)) return;
      delete f.kept[name];
      if (Object.keys(f.kept).length) return write(f);
      if (existsSync(path)) rmSync(path, { force: true });
      key = undefined;
      void store.drop?.(f.id).catch(() => {});
    },
  };
}
