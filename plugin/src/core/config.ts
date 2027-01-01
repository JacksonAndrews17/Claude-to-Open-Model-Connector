import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { LwError } from '../contract/common.ts';
import type { Mode } from '../contract/common.ts';
import { Config } from '../contract/config.ts';
import type { SourceConfig } from '../contract/config.ts';
import { configPath, replaceFile } from './home.ts';
import { looksSecret } from './protected.ts';

const FULL = process.platform === 'win32' ? ', such as C:/Users/you/Contracts' : ' starting with /';

const invalid = (message: string) => new LwError('config_invalid', message);

/** The real path of as much of `path` as exists, plus the rest. Throws if it cannot be checked. */
export function realish(path: string): string {
  const full = resolve(path);
  try {
    return realpathSync.native(full);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if ((code !== 'ENOENT' && code !== 'ENOTDIR') || dirname(full) === full) throw e;
    return join(realish(dirname(full)), basename(full));
  }
}

// Only ever used to refuse or to leave out, so ignoring case where the disk usually does is safe.
const fold = (p: string) => process.platform === 'linux' ? p : p.normalize('NFC').toLowerCase();

const idOf = (p: string) => {
  try { const s = statSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; } catch { return undefined; }
};

/** A folder's real path, and the identity on disk of it and of every folder above it. */
export interface Spot { real: string; /** Its own, if it exists. */ id: string | undefined; above: Set<string> }
export function spot(path: string, known = new Map<string, string | undefined>()): Spot {
  const real = realish(path), above = new Set<string>();
  const id = (p: string) => { if (!known.has(p)) known.set(p, idOf(p)); return known.get(p); };
  for (let p = real; ; p = dirname(p)) { const i = id(p); if (i) above.add(i); if (dirname(p) === p) break; }
  return { real, id: id(real), above };
}
/** True when `inner` is `outer` or sits inside it, by name or by the folders actually on disk. */
export function holds(outer: Spot, inner: Spot): boolean {
  const rel = relative(fold(outer.real), fold(inner.real));
  return (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) || (outer.id !== undefined && inner.above.has(outer.id));
}
/** Looks each folder up once, for comparing many of them. */
export function spotter(): (path: string) => Spot {
  const known = new Map<string, string | undefined>(), spots = new Map<string, Spot>();
  return path => { let s = spots.get(path); if (!s) spots.set(path, s = spot(path, known)); return s; };
}
export const within = (outer: string, inner: string) => holds(spot(outer), spot(inner));
export const overlaps = (a: string, b: string) => { const x = spot(a), y = spot(b); return holds(x, y) || holds(y, x); };

/** A whole home folder, drive or computer. It can only be private, leaves out system places, and the person picks the files for each job. */
export function isBroad(path: string): boolean {
  const s = spot(path);
  if (dirname(s.real) === s.real || [homedir(), userInfo().homedir].some(h => holds(s, spot(h)))) return true;
  // A Mac shows other disks, and shared network folders, directly inside /Volumes.
  return process.platform === 'darwin' && fold(dirname(s.real)) === '/volumes';
}

/** The real path of a source. A mailbox has none, so its own name stands in. */
export const rootOf = (s: SourceConfig): string => s.mail ? s.path : realpathSync.native(s.path);

/** Why a folder may not be a source, or undefined. A private one may hold the data or output folder, which are then left out. */
export function folderProblem(path: string, home: string, output?: string, mode: Mode = 'private'): string | undefined {
  const s = spot(path), data = spot(home), out = output === undefined ? undefined : spot(output);
  if (process.platform === 'darwin' && fold(s.real) === '/volumes') return 'is the list of drives. Choose one drive, or the whole computer';
  if (mode === 'open' && isBroad(path)) return 'is your whole home folder, a whole drive or the whole computer, which can only be private. Choose one folder inside it';
  if (s.real.split(sep).some(part => looksSecret(part, true))) return 'looks like a place for passwords or keys, which Halfdoor never reads. Choose a different folder';
  if (holds(data, s) || (mode === 'open' && holds(s, data))) return 'overlaps the Halfdoor data folder. Choose a different folder';
  if (out && (holds(out, s) || (mode === 'open' && holds(s, out)))) return 'overlaps the output folder. Keep the two apart';
  return undefined;
}

/** Changes the settings file as the person wrote it, so nothing they did not set is filled in. */
export function editConfig(home: string, edit: (raw: { sources: SourceConfig[] } & Record<string, unknown>) => void): void {
  const path = configPath(home), raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as { sources: SourceConfig[] } & Record<string, unknown>;
  raw.sources ??= [];
  edit(raw);
  const tmp = `${path}.${randomUUID()}.tmp`;
  try { writeFileSync(tmp, JSON.stringify(raw, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); replaceFile(tmp, path) }
  finally { rmSync(tmp, { force: true }) }
}

export function checkModelUrl(model: Pick<Config['model'], 'base_url' | 'allow_local_network'>): URL {
  const bad = (why: string) => invalid(`In the settings, "model.base_url" ${why}`);
  let url: URL;
  try { url = new URL(model.base_url); } catch { throw bad('is not a web address. Use something like http://127.0.0.1:11434/v1.'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw bad('must start with http:// or https://.');
  if (url.username || url.password) throw bad('must not contain a user name or password. Remove the part before the @.');
  if (url.search || url.hash) throw bad('must not contain ? or #. Remove that part.');
  const host = url.hostname;
  if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]') return url;
  const [a, b] = host.split('.').map(Number);
  const privateIp = isIPv4(host) && (a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168));
  if (model.allow_local_network && (privateIp || host.endsWith('.local'))) return url;
  throw bad(model.allow_local_network
    ? 'must point to this computer or to a computer on your home network (such as 192.168.1.20 or name.local).'
    : 'must point to this computer. Use 127.0.0.1 or localhost, or set "model.allow_local_network" to true for a computer on your home network.');
}

export function loadConfig(home: string): Config {
  let text: string;
  try { text = readFileSync(configPath(home), 'utf8'); } catch {
    throw invalid('Halfdoor is not set up yet. Choose a folder in its settings in the Claude app, or run its setup command, then start the Claude app again.');
  }
  let json: unknown;
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch {
    throw invalid('The settings file config.json is not valid JSON. Look for a missing comma, quote or bracket.');
  }
  const parsed = Config.safeParse(json);
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 5)
      .map(i => `"${i.path.join('.') || 'the whole file'}": ${i.message}`);
    throw invalid(`The settings file config.json has a problem. Correct these fields and try again. ${problems.join('; ')}`);
  }
  const config = parsed.data;
  checkModelUrl(config.model);

  const output = config.output_folder;
  if (output !== undefined && !isAbsolute(output)) throw invalid(`In the settings, "output_folder" must be a full path${FULL}.`);
  const seen = new Set<string>(), find = spotter(), spots: Spot[] = [], folders: SourceConfig[] = [];
  for (const [n, s] of config.sources.entries()) {
    const name = `In the settings, the folder "${s.id}" ("sources.${n}.path")`;
    if (seen.has(s.id)) throw invalid(`In the settings, two folders have the id "${s.id}". Give each folder its own id.`);
    seen.add(s.id);
    if (s.mail) {
      if (config.sources.slice(0, n).some(o => o.path === s.path)) throw invalid(`In the settings, "${s.id}" is a mailbox that is already listed.`);
      continue;
    }
    if (!isAbsolute(s.path)) throw invalid(`${name} must be a full path${FULL}.`);
    try {
      const problem = folderProblem(s.path, home, output, s.mode);
      if (problem) throw invalid(`${name} ${problem}.`);
      const at = find(s.path);
      const clash = spots.findIndex((o, k) => {
        const inO = holds(o, at), inAt = holds(at, o);
        return (inO && inAt) || (inO && folders[k]!.mode === 'open') || (inAt && s.mode === 'open');
      });
      if (clash >= 0) throw invalid(`${name} overlaps the folder "${folders[clash]!.id}". Two folders must not be the same, and only a private folder may hold another one.`);
      spots.push(at); folders.push(s);
    } catch (e) {
      if (e instanceof LwError) throw e;
      throw invalid(`${name} could not be checked. Make sure your account can open it.`);
    }
  }
  return config;
}
