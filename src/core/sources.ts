import { constants, realpathSync, statSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { LwError } from '../contract/common.ts';
import type { Config, MailScope } from '../contract/config.ts';
import { readLimits } from '../private/agreed.ts';
import type { Secret } from '../private/redact.ts';
import type { ReadOptions, ReadySource, SourceFile, Sources } from './api.ts';
import { folderProblem, holds, isBroad, spot, spotter } from './config.ts';
import type { Spot } from './config.ts';
import { needsConfirmation, readConfirmed } from './confirm.ts';
import { DOCUMENT_KINDS, extractAll, PICTURES } from './extract.ts';
import type { DocumentKind, Reply } from './extract.ts';
import { looksSecret, systemPlace, thisMachine } from './protected.ts';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** Where finished letters go, at the top of a private folder. Left out of jobs unless the person chose otherwise, so Claude's own draft is not read back as one of the person's files. */
export const COPIES_FOLDER = 'Halfdoor finished copies';

const TEXT = new Set(('txt md csv tsv json jsonl yaml yml xml html htm log rst tex '
  + 'js mjs cjs jsx ts mts cts tsx py rb go rs java kt kts c h cc cpp hpp cs swift m mm php pl lua r scala clj ex exs erl hs ml dart '
  + 'sh bash zsh fish ps1 bat sql css scss sass less vue svelte toml ini cfg conf gradle proto graphql tf').split(' '));
// Read through extract.ts, in a separate process.
const DOCUMENTS = new Set<string>(DOCUMENT_KINDS);
/** Smaller pictures are icons and logos, not pages. They are skipped, and counted as skipped. */
const MIN_PICTURE_BYTES = 4 * 1024;
// A whole home folder is full of files that programs made, so there only documents count. Pictures
// are left out: nearly all of them would be photos.
const PAPERS = new Set('txt md csv tsv tex pdf docx xlsx xlsm eml msg'.split(' '));
// Type names are shown to Claude, so only well-known ones are used. A made-up extension could carry private words.
const OTHER_TYPES = new Set('pdf doc docx xls xlsx xlsm ppt pptx odt ods odp rtf pages numbers key png jpg jpeg gif heic webp tif tiff bmp svg mp3 mp4 mov wav m4a zip gz tar dmg eml msg'.split(' '));

// O_NOFOLLOW_ANY on macOS refuses a link anywhere in the path. Node has no name for it.
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK
  | (process.platform === 'darwin' ? 0x20000000 : constants.O_NOFOLLOW);

const extOf = (name: string) => extname(name).slice(1).toLowerCase();
/** Kept by programs for themselves, so there is never a paper in them. */
const MADE_BY_PROGRAMS = new Set(['node_modules', '.git']);
const readable = (name: string) => TEXT.has(extOf(name)) || DOCUMENTS.has(extOf(name));
const byName = (a: SourceFile, b: SourceFile) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0;
const outside = (rel: string) => rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);

// No message here names a file or folder, whatever the mode.
const blocked = () => new LwError('path_blocked', 'That path is not allowed.');
const unreadable = () => new LwError('unreadable_file', 'A file could not be read as text.');
const tooLarge = (max: number) => new LwError('too_large', `A file is larger than ${max / 1024 / 1024} MB.`);
const unsupported = () => new LwError('unsupported_type', 'That type of file is not supported.');

/** Reads mailboxes. Given only to the background helper, which holds the sign-ins. */
export interface MailReader {
  signedIn(path: string): boolean;
  list(scope: MailScope): Promise<{ files: SourceFile[]; skipped: number; types: Record<string, number> }>;
  read(scope: MailScope, rel: string): Promise<string>;
  known(scope: MailScope, rel: string): Secret[];
  sender(scope: MailScope, rel: string): string | undefined;
}

/** The most files one folder is counted to. Past this the list is cut short and says so. */
export const MAX_LISTED = 200_000;
/** iCloud and OneDrive leave a stand-in that takes no room on the disk. Very small real files can look the same, so they don't count. */
const NEVER_EMPTY = 4096;
const QUICK_MS = 300, SLOW_MS = 2_000, KEEP_MS = 5 * 60_000, AT_ONCE = 64;

/** One look through a folder. Others can read what it has found so far. */
export interface Scan {
  files: SourceFile[]; types: Record<string, number>; skipped: number; /** Folders this account or the system would not open. */ unopened: number;
  done: boolean; cancelled: boolean; cut: boolean; started: number; ended: number; finished: Promise<void>;
}
/** Looks through big folders are shared and kept for a few minutes. Every file is checked again when it is read. */
export type Scans = Map<string, Scan>;

interface Place extends ReadySource { /** Other private folders and Halfdoor's own folders inside this one. */ out: Spot[] }

export function createSources(config: Config, home: string, scans: Scans = new Map(), mail?: MailReader): Sources {
  const machine = thisMachine(), { files: leftOut } = readLimits(home), everything = leftOut === 'all';
  /** In a whole home folder or drive, hidden places belong to programs and hold their keys, so they stay out there. */
  const hidden = (part: string, broad: boolean) => MADE_BY_PROGRAMS.has(part.toLowerCase()) || (part.startsWith('.') && (broad || !everything));
  const secret = (parts: string[]) => !everything && parts.some((p, i) => looksSecret(p, i < parts.length - 1));

  function ready(s: Config['sources'][number], at = spotter(), confirmed = readConfirmed(home)): Place {
    const base = { id: s.id, path: s.path, root: s.path, mode: s.mode, approval_level: s.approval_level, kind: s.mail ? 'mail' as const : 'folder' as const, broad: false, left_out: [] as string[], out: [] as Spot[] };
    const no = (reason: NonNullable<ReadySource['not_ready_reason']>, root = base.root): Place =>
      ({ ...base, root, ready: false, not_ready_reason: reason });
    if (s.mail) {
      if (needsConfirmation(s, s.path, home)) return no('needs_confirmation');
      return mail?.signedIn(s.path) ? { ...base, ready: true } : no('sign_in_needed');
    }
    try {
      if (!isAbsolute(s.path)) return no('path_blocked');
      const root = realpathSync.native(s.path), me = at(root);
      // Checked again here: a folder can be swapped for a link after the settings were loaded.
      if (!statSync(root).isDirectory() || folderProblem(root, home, config.output_folder, s.mode)) return no('path_blocked', root);
      for (const o of config.sources) {
        if (o === s || o.mail) continue;
        const other = at(o.path), inside = holds(me, other), around = holds(other, me);
        if ((inside && (around || s.mode === 'open')) || (around && o.mode === 'open')) return no('path_blocked', root);
        if (inside) base.out.push(other);
      }
      for (const own of [home, config.output_folder]) if (own !== undefined && holds(me, at(own))) base.out.push(at(own));
      // A private folder that vanished from the settings file stays closed, or an edit could put its files under looser rules.
      for (const c of confirmed) {
        if (c.mode !== 'private' || c.mail || c.real_path.startsWith('mail:') || config.sources.some(o => !o.mail && at(o.path).real === c.real_path)) continue;
        const gone = at(c.real_path);
        if (gone.real !== me.real && holds(me, gone)) { base.out.push(gone); base.left_out.push(gone.real) }
      }
      base.broad = isBroad(root);
      if (needsConfirmation(s, root, home)) return no('needs_confirmation', root);
      return { ...base, root, ready: true };
    } catch {
      return no('path_blocked');
    }
  }
  const counts = (broad: boolean, name: string) => broad ? PAPERS.has(extOf(name)) : readable(name);
  const key = (p: Place) => JSON.stringify([p.root, p.broad, leftOut, p.out.map(o => o.real).sort()]);

  function get(id: string): Place {
    const s = config.sources.find(x => x.id === id);
    if (!s) throw new LwError('unknown_source', 'There is no folder with that id.');
    return ready(s);
  }

  const scopeOf = (id: string) => config.sources.find(x => x.id === id)?.mail;
  /** The mailbox's scope, once it may be read. Asked again for every message, so a narrower choice stops a running job. */
  function mailbox(id: string, scope: MailScope): { scope: MailScope; mail: MailReader } {
    const src = get(id);
    if (!src.ready || !mail) {
      throw src.not_ready_reason === 'needs_confirmation'
        ? new LwError('needs_confirmation', 'The person has not chosen what may be read in this mailbox yet. They do that in the Halfdoor app.')
        : new LwError('sign_in_needed', 'This mailbox is not signed in. The person can sign in in the Halfdoor app.');
    }
    return { scope, mail };
  }

  /** The real file behind root/rel, if it is one that may be read. */
  async function resolveFile(src: Place, rel: string): Promise<string> {
    let real: string;
    try { real = await realpath(join(src.root, rel)); } catch { throw unreadable(); }
    const inside = relative(src.root, real), parts = inside.split(sep);
    if (outside(inside) || parts.some(p => hidden(p, src.broad)) || secret(parts)) throw blocked();
    if (src.broad && parts.slice(0, -1).some((_, i) => systemPlace(join(src.root, ...parts.slice(0, i + 1)), machine))) throw blocked();
    if (src.out.length) { const at = spot(real); if (src.out.some(o => holds(o, at))) throw blocked(); }
    if (!counts(src.broad, real)) throw unsupported();
    return real;
  }

  async function look(src: Place, scan: Scan): Promise<void> {
    const out = new Set(src.out.map(o => o.real));

    async function one(e: Dirent, dir: string, prefix: string) {
      const rel = prefix + e.name, ext = extOf(e.name);
      // In a whole drive, files that are not documents are not worth a count.
      if (src.broad && !PAPERS.has(ext)) return;
      const type = TEXT.has(ext) || OTHER_TYPES.has(ext) ? ext : 'other';
      scan.types[type] = (scan.types[type] ?? 0) + 1;
      try {
        if (!readable(e.name)) throw unsupported();
        if (secret([e.name])) throw blocked();
        const real = e.isSymbolicLink() ? await resolveFile(src, rel) : join(dir, e.name);
        const s = await stat(real);
        if (!s.isFile() || s.nlink > 1) throw unreadable();
        if (s.size < MIN_PICTURE_BYTES && (PICTURES as readonly string[]).includes(ext)) throw unsupported();
        scan.files.push({ rel, bytes: s.size, ...(s.blocks === 0 && s.size > NEVER_EMPTY && { away: true as const }) });
      } catch {
        scan.skipped++;
      }
    }

    async function walk(dir: string, prefix: string): Promise<void> {
      let entries;
      try {
        if (await realpath(dir) !== dir) throw blocked();
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        if (!prefix) throw unreadable();
        scan.skipped++; scan.unopened++;
        return;
      }
      const dirs: string[] = [], files: Dirent[] = [];
      for (const e of entries) {
        if (hidden(e.name, src.broad) || (leftOut === 'usual' && e.name.toLowerCase() === COPIES_FOLDER.toLowerCase())) continue;
        if (!e.isDirectory()) { files.push(e); continue }
        const full = join(dir, e.name);
        if (secret([e.name, '']) || out.has(full) || (src.broad && systemPlace(full, machine))) continue;
        dirs.push(e.name);
      }
      for (let i = 0; i < files.length; i += AT_ONCE) await Promise.all(files.slice(i, i + AT_ONCE).map(e => one(e, dir, prefix)));
      for (const d of dirs) {
        if (scan.files.length >= MAX_LISTED) scan.cut = true;
        if (scan.cut || scan.cancelled) return;
        await walk(join(dir, d), `${prefix}${d}/`);
      }
    }
    await walk(src.root, '');
  }

  function scanOf(src: Place): Scan {
    const k = key(src), old = scans.get(k), took = old ? old.ended - old.started : 0;
    // Kept long enough for the page to come back for it. A quick look is simply done again.
    const keep = took < QUICK_MS ? 0 : took < SLOW_MS ? took * 10 : Math.max(KEEP_MS, took * 10);
    if (old && (!old.done || Date.now() - old.ended < keep)) return old;
    const scan: Scan = { files: [], types: {}, skipped: 0, unopened: 0, done: false, cancelled: false, cut: false, started: Date.now(), ended: 0, finished: Promise.resolve() };
    scan.finished = look(src, scan).then(() => { scan.files.sort(byName) }).finally(() => { scan.done = true; scan.ended = Date.now() });
    scan.finished.catch(() => { scans.delete(k) });
    scans.set(k, scan);
    return scan;
  }

  /** What `p` gives, or nothing if that takes longer than `wait`. */
  async function within<T>(p: Promise<T>, wait: number): Promise<T | undefined> {
    if (wait === Infinity) return p;
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([p, new Promise<undefined>(ok => { timer = setTimeout(ok, wait, undefined) })]).finally(() => clearTimeout(timer));
  }

  async function list(id: string, wait = Infinity) {
    const scope = scopeOf(id);
    if (scope) {
      const m = mailbox(id, scope), asked = m.mail.list(m.scope);
      asked.catch(() => {}); // It may fail after we stopped waiting.
      const l = await within(asked, wait);
      return l ? { ...l, counting: false, cut: false } : { files: [], skipped: 0, types: {}, counting: true, cut: false };
    }
    const src = get(id);
    // Counting an unconfirmed folder is fine; read() still refuses it.
    if (src.not_ready_reason === 'path_blocked') throw blocked();
    const scan = scanOf(src);
    await within(scan.finished, wait);
    return { files: scan.done ? scan.files : [...scan.files].sort(byName), skipped: scan.skipped, types: { ...scan.types }, counting: !scan.done, cut: scan.cut };
  }

  async function readAll(id: string, rel: string, { signal, ...o }: ReadOptions = {}): Promise<Reply> {
    const scope = scopeOf(id);
    if (scope) { const m = mailbox(id, scope); return { text: await m.mail.read(m.scope, rel), scanned: false } }
    const src = get(id);
    if (!src.ready) {
      throw src.not_ready_reason === 'needs_confirmation'
        ? new LwError('needs_confirmation', 'This folder has not been confirmed by the person yet.')
        : blocked();
    }
    const parts = rel.split('/');
    if (!rel || rel.includes('\0') || isAbsolute(rel) || parts.some(p => hidden(p, src.broad)) || secret(parts)) throw blocked();
    // On Windows, "a.md:b.md" is a hidden second stream inside a.md.
    if (process.platform === 'win32' && rel.includes(':')) throw blocked();
    if (!counts(src.broad, rel)) throw unsupported();
    const real = await resolveFile(src, rel);

    const bytes = await readBytes(real);
    const kind = extOf(real);
    if (DOCUMENTS.has(kind)) return extractAll(bytes, { kind: kind as DocumentKind, ...o }, { signal });
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }; } catch { throw unreadable(); }
  }

  /** The bytes of a file that resolveFile allowed, checked again on the open file itself. */
  async function readBytes(real: string): Promise<Buffer> {
    const max = DOCUMENTS.has(extOf(real)) ? MAX_DOCUMENT_BYTES : MAX_FILE_BYTES;
    let file;
    try { file = await open(real, OPEN_FLAGS); } catch { throw unreadable(); }
    try {
      const opened = await file.stat({ bigint: true });
      // The path must still lead, without links, to the very file that is open.
      const now = await lstat(real, { bigint: true });
      if (await realpath(real) !== real || now.dev !== opened.dev || now.ino !== opened.ino) throw blocked();
      // A second hard link could be a file from outside the folder under an inside name.
      if (!opened.isFile() || opened.nlink > 1n) throw unreadable();
      if (opened.size > BigInt(max)) throw tooLarge(max);
      // One byte more than the size seen, to notice a file that grows while being read.
      const buf = Buffer.alloc(Number(opened.size) + 1);
      let length = 0;
      while (length < buf.length) {
        const { bytesRead } = await file.read(buf, length, buf.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length === buf.length) throw unreadable();
      return buf.subarray(0, length);
    } catch (e) {
      throw e instanceof LwError ? e : unreadable();
    } finally {
      await file.close();
    }
  }

  function all(): Place[] {
    const at = spotter(), confirmed = readConfirmed(home);
    return config.sources.map(s => ready(s, at, confirmed));
  }
  // A folder taken out of the settings is no longer looked through.
  if (scans.size) {
    const wanted = new Set(all().map(key));
    for (const [k, scan] of scans) if (!wanted.has(k)) { scan.cancelled = true; scans.delete(k) }
  }

  return {
    all, get, list, readAll, read: async (id, rel) => (await readAll(id, rel)).text,
    known: (id, rel) => { const s = scopeOf(id); return s && mail ? mail.known(s, rel) : [] },
    sender: (id, rel) => { const s = scopeOf(id); return s && mail?.sender(s, rel) },
    peek(src) {
      const scan = scans.get(key(src as Place));
      return scan && { files: scan.files.length, counting: !scan.done, unopened: scan.unopened, cut: scan.cut };
    },
  };
}
