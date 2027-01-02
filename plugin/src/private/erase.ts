/**
 * What Halfdoor keeps on this computer, and deleting all of it. Only things Halfdoor made are deleted, by name. The person's own
 * files, documents they saved and the lines that keep Claude Code out of their folders are never touched, and models in Ollama only
 * if they ticked them.
 */
import { lstatSync, readdirSync, readFileSync, readlinkSync, rmdirSync, rmSync, unlinkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { STORED } from '../work/stored.ts';
import { AGREED_KEYS } from './agreed.ts';
import { CHOICE_KEYS } from './choices.ts';
import { FILES } from './specialist-files.ts';
import { STEER_FILES } from './steer.ts';
import type { PageKeeps } from './types.ts';

type Group = keyof PageKeeps['bytes'];
type Json = Record<string, unknown>;
const obj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const only = (...keys: string[]) => (v: unknown) => obj(v) && Object.keys(v).every(k => keys.includes(k));
const has = (...keys: string[]) => (v: unknown) => obj(v) && keys.every(k => k in v);

interface Kind {
  group: Group; name: RegExp;
  /** For a file: whether its content is what Halfdoor writes. Asked only outside a folder called .halfdoor. */
  looks?: (v: unknown) => boolean;
  /** For a folder: whether something directly in it is Halfdoor's. What isn't stays, and so does the folder then. */
  inside?: (name: string, path: string) => boolean;
  /** For a folder that another program fills: whether all of it is Halfdoor's. */
  whole?: (path: string) => boolean;
}
const list = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } };
/** What Edge and Chrome put at the top of every profile folder. */
const profile = (path: string) => list(path).some(f => f === 'Local State' || f === 'SingletonLock' || f === 'lockfile');
/** Whether Edge or Chrome has it open now. A crash can leave the lock behind. */
function inUse(path: string): boolean {
  const names = list(path);
  if (names.includes('SingletonLock')) try {
    process.kill(Number(/-(\d+)$/.exec(readlinkSync(join(path, 'SingletonLock')))![1]), 0);
    return true;
  } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
  // On Windows a file in use can't be deleted, and a left one can.
  if (names.includes('lockfile')) try { unlinkSync(join(path, 'lockfile')) } catch { return true }
  return false;
}
const fits = (...names: RegExp[]) => (name: string) => names.some(n => n.test(name));
const modelFiles = new Set<string>([...FILES, ...STEER_FILES].flatMap(f => [f.name, `${f.name}.part`]));

/** Everything Halfdoor puts in its data folder. A new file there needs a line here, and test/everyday.test.ts checks that. */
const KINDS: readonly Kind[] = [
  { group: 'history', name: /^(events|received|online)\.jsonl$/, looks: v => has('v', 'seq', 'type')(v) || has('ts', 'chars', 'results')(v) || has('ts', 'job_id', 'words')(v) },
  { group: 'history', name: /^acts\.jsonl$/, looks: has('ts', 'task_id', 'did') },
  { group: 'history', name: /^jobs$/, inside: fits(/^job_\d+\.jsonl$/) },
  { group: 'history', name: /^receipts$/, inside: fits(/^rcpt_\d+\.json$/) },
  { group: 'history', name: /^daemon\.log$/ },
  { group: 'history', name: /^daemon\.error\.json$/, looks: only('at', 'code', 'message') },
  { group: 'results', name: /^kept-results$/, inside: fits(STORED, /^job_\d+\.bin\.[\w-]+\.tmp$/) },
  { group: 'jobs', name: /^kept-jobs\.json$/, looks: has('last', 'jobs') },
  { group: 'choices', name: /^config\.json$/, looks: v => obj(v) && (has('base_url', 'name')(v.model) || (Array.isArray(v.sources) && v.sources.every(has('id', 'path')))) },
  { group: 'choices', name: /^confirmed\.json$/, looks: v => Array.isArray(v) && v.every(has('source_id', 'real_path')) },
  { group: 'choices', name: /^agreed\.json$/, looks: only(...AGREED_KEYS) },
  { group: 'choices', name: /^choices\.json$/, looks: only(...CHOICE_KEYS) },
  { group: 'choices', name: /^everywhere\.json$/, looks: only('words') },
  { group: 'choices', name: /^preferences\.json$/, looks: only('wishes') },
  { group: 'choices', name: /^records\.json$/, looks: v => only('mode', 'keep_days', 'kinds', 'ask_after')(v) && has('mode', 'keep_days')(v) },
  { group: 'choices', name: /^scores\.json$/, looks: v => only('v', 'models', 'checks', 'marks')(v) && has('models', 'checks', 'marks')(v) },
  { group: 'choices', name: /^numbers\.json$/, looks: v => obj(v) && Object.entries(v).every(([k, n]) => /^[a-z]+$/.test(k) && Number.isInteger(n)) },
  { group: 'choices', name: /^setup\.json$/, looks: only('practised') },
  { group: 'choices', name: /^news\.json$/, looks: has('looked_at', 'newer') },
  { group: 'choices', name: /^form-[a-z]{1,20}\.json$/, looks: has('folders', 'added') },
  { group: 'choices', name: /^search-key\.json$/, looks: has('id', 'kept') },
  { group: 'choices', name: /^acts\.json$/, looks: has('choice', 'sites', 'known') },
  // One browser profile for each site the person signed in to, and one for a task that runs.
  { group: 'choices', name: /^online-browser$/, inside: fits(/^[\da-f]{20}$/, /^task-[\da-f-]{36}$/) },
  { group: 'mail', name: /^mail-signin\.json$/, looks: has('id', 'kept') },
  { group: 'programs', name: /^models$/, inside: n => modelFiles.has(n) },
  { group: 'programs', name: /^runtime$/, inside: fits(/^node-v[\d.]+\.exe(\.\d+\.tmp)?$/) },
  { group: 'programs', name: /^mac-app$/, inside: (n, path) => n.startsWith('.build-') || list(path).includes('Halfdoor.app') },
  { group: 'programs', name: /^window$/, whole: profile },
  { group: 'programs', name: /^app\.json$/, looks: has('node', 'script') },
  // The starter's picture. The app's own removal takes it away, so outside .halfdoor one that is left isn't ours.
  { group: 'programs', name: /^app\.(ico|png)$/, looks: () => false },
];
/** The helper takes these away itself when it ends. */
const WHILE_RUNNING = /^(daemon\.lock(\..*)?|run\.(sock|pipe))$/;
/** Half-written copies of the files above, left by a crash. */
const HALF = /^(.+?)\.(\d+|[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12})\.tmp$/;
const MAC_NOTE = '.DS_Store';

/** One thing in the data folder: what may go, and how much isn't Halfdoor's. */
interface Found { group: Group; path: string; paths: string[]; folder: boolean; others: number; link: boolean }

function looksRight(k: Kind, path: string): boolean {
  if (!k.looks) return true;
  try {
    const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    return k.looks(JSON.parse(path.includes('.jsonl') ? text.slice(0, text.indexOf('\n') >>> 0) : text));
  } catch { return false }
}

/** HALFDOOR_HOME can name any folder, also one with the person's own files. Only a folder called .halfdoor is surely ours. */
const surely = (home: string) => basename(resolve(home)) === '.halfdoor';

function look(home: string): { found: Found[]; others: number } {
  const found: Found[] = [];
  let others = 0;
  for (const name of list(home)) {
    if (WHILE_RUNNING.test(name) || name === MAC_NOTE) continue;
    const half = HALF.exec(name)?.[1], k = KINDS.find(x => x.name.test(half ?? name)), path = join(home, name);
    let s;
    try { s = lstatSync(path) } catch { continue }
    if (!k) { others++; continue }
    const f: Found = { group: k.group, path, paths: [], folder: false, others: 0, link: s.isSymbolicLink() };
    // What a link points to is somewhere else, so it is never followed. The person hears about it.
    if (f.link) { found.push(f); continue }
    const isFolder = !!(k.inside || k.whole);
    if (s.isDirectory() !== isFolder) { others++; continue }
    if (k.whole) { const all = list(path); if (k.whole(path) || !all.length) f.paths = [path]; else f.others = 1 }
    else if (k.inside) {
      f.folder = true;
      for (const n of list(path)) if (k.inside(n, join(path, n))) f.paths.push(join(path, n)); else if (n !== MAC_NOTE) f.others++;
    } else if (surely(home) || looksRight(k, path)) f.paths = [path];
    else { others++; continue }
    others += f.others;
    found.push(f);
  }
  return { found, others };
}

/** Never through a link. */
function size(path: string): number {
  try {
    const s = lstatSync(path);
    return s.isDirectory() ? list(path).reduce((n, f) => n + size(join(path, f)), 0) : s.size;
  } catch { return 0 }
}

/** How much there is of each kind, how many things Halfdoor did not make, which stay, and whether part of it is behind a link. */
export function measure(home: string): Pick<PageKeeps, 'bytes' | 'others' | 'linked'> {
  const bytes: PageKeeps['bytes'] = { history: 0, results: 0, jobs: 0, choices: 0, mail: 0, programs: 0 }, { found, others } = look(home);
  for (const f of found) for (const p of f.paths) bytes[f.group] += size(p);
  return { bytes, others, linked: found.some(f => f.link) };
}

/** Deletes it. Returns the kinds of which something could not be deleted, whether something is behind a link, and whether the window is still open. */
export function eraseFiles(home: string): { failed: Group[]; linked: boolean; window: boolean } {
  const failed = new Set<Group>(), { found } = look(home), window = found.some(f => f.paths.includes(join(home, 'window')) && inUse(f.path));
  for (const f of found) {
    // An open window would write its files again. eraseWindow takes them once it is closed.
    if (window && f.path === join(home, 'window')) continue;
    try {
      for (const p of f.paths) rmSync(p, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
      if (f.folder && !f.others) { rmSync(join(f.path, MAC_NOTE), { force: true }); rmdirSync(f.path) }
      // The link alone goes, so that Halfdoor starts as new. In a folder that may be the person's own, it stays.
      if (f.link && surely(home)) rmSync(f.path, { force: true });
    } catch { failed.add(f.group) }
  }
  return { failed: [...failed], linked: found.some(f => f.link), window };
}

/** The folder itself, if nothing is in it any more. */
export function eraseFolder(home: string): void {
  if (list(home).every(f => f === MAC_NOTE)) { rmSync(join(home, MAC_NOTE), { force: true }); try { rmdirSync(home) } catch { /* something is in it after all */ } }
}

/** Edge and Chrome keep their profile open until the last window is closed, and would write it again. So it goes after that. */
export async function eraseWindow(home: string, everyMs = 1000, tries = 600): Promise<void> {
  const dir = join(home, 'window');
  for (let n = 0; n < tries && list(home).includes('window'); n++) {
    if (list(home).includes('daemon.lock')) return; // Halfdoor was started again, and the profile is in use.
    if (!profile(dir)) break; // Not ours, or gone already.
    if (!inUse(dir)) try { rmSync(dir, { recursive: true, force: true }) } catch { /* in use for a moment longer */ }
    if (list(home).includes('window')) await sleep(everyMs);
  }
  eraseFolder(home);
}
