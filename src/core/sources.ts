import { constants, statSync } from 'node:fs';
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { LwError } from '../contract/common.ts';
import type { Config, MailScope } from '../contract/config.ts';
import type { Secret } from '../private/redact.ts';
import type { ReadySource, SourceFile, Sources } from './api.ts';
import { folderProblem, overlaps, rootOf } from './config.ts';
import { needsConfirmation } from './confirm.ts';
import { extract } from './extract.ts';
import type { DocumentKind } from './extract.ts';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** Where finished letters go, at the top of a private folder. Left out of jobs, so Claude's own draft is never read back as one of the person's files. */
export const COPIES_FOLDER = 'Halfdoor finished copies';

const TEXT = new Set(('txt md csv tsv json jsonl yaml yml xml html htm log rst tex '
  + 'js mjs cjs jsx ts mts cts tsx py rb go rs java kt kts c h cc cpp hpp cs swift m mm php pl lua r scala clj ex exs erl hs ml dart '
  + 'sh bash zsh fish ps1 bat sql css scss sass less vue svelte toml ini cfg conf gradle proto graphql tf').split(' '));
// Read through extract.ts, in a separate process.
const DOCUMENTS = new Set<string>(['pdf', 'docx'] satisfies DocumentKind[]);
// Type names are shown to Claude, so only well-known ones are used. A made-up extension could carry private words.
const OTHER_TYPES = new Set('pdf doc docx xls xlsx ppt pptx odt ods odp rtf pages numbers key png jpg jpeg gif heic webp tif tiff bmp svg mp3 mp4 mov wav m4a zip gz tar dmg eml msg'.split(' '));

// O_NOFOLLOW_ANY on macOS refuses a link anywhere in the path. Node has no name for it.
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK
  | (process.platform === 'darwin' ? 0x20000000 : constants.O_NOFOLLOW);

const extOf = (name: string) => extname(name).slice(1).toLowerCase();
const hidden = (part: string) => part.startsWith('.') || part.toLowerCase() === 'node_modules';
const readable = (name: string) => TEXT.has(extOf(name)) || DOCUMENTS.has(extOf(name));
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
}

export function createSources(config: Config, home: string, mail?: MailReader): Sources {
  function ready(s: Config['sources'][number]): ReadySource {
    const base = { id: s.id, path: s.path, root: s.path, mode: s.mode, approval_level: s.approval_level, kind: s.mail ? 'mail' as const : 'folder' as const };
    const no = (reason: NonNullable<ReadySource['not_ready_reason']>, root = base.root): ReadySource =>
      ({ ...base, root, ready: false, not_ready_reason: reason });
    if (s.mail) {
      if (needsConfirmation(s, s.path, home)) return no('needs_confirmation');
      return mail?.signedIn(s.path) ? { ...base, ready: true } : no('sign_in_needed');
    }
    try {
      if (!isAbsolute(s.path)) return no('path_blocked');
      const root = rootOf(s);
      // Checked again here: a folder can be swapped for a link after the settings were loaded.
      if (!statSync(root).isDirectory() || folderProblem(root, home, config.output_folder)
        || config.sources.some(o => o !== s && !o.mail && overlaps(o.path, root))) return no('path_blocked', root);
      if (needsConfirmation(s, root, home)) return no('needs_confirmation', root);
      return { ...base, root, ready: true };
    } catch {
      return no('path_blocked');
    }
  }

  function get(id: string): ReadySource {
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
        ? new LwError('needs_confirmation', 'The person has not chosen what may be read in this mailbox yet. They do that on the approval page.')
        : new LwError('sign_in_needed', 'This mailbox is not signed in. The person can sign in on the approval page.');
    }
    return { scope, mail };
  }

  /** The real file behind root/rel, if it is one that may be read. */
  async function resolveFile(root: string, rel: string): Promise<string> {
    let real: string;
    try { real = await realpath(join(root, rel)); } catch { throw unreadable(); }
    const inside = relative(root, real);
    if (outside(inside) || inside.split(sep).some(hidden)) throw blocked();
    if (!readable(real)) throw unsupported();
    return real;
  }

  async function list(id: string) {
    const scope = scopeOf(id);
    if (scope) { const m = mailbox(id, scope); return m.mail.list(m.scope) }
    const src = get(id);
    // Counting an unconfirmed folder is fine; read() still refuses it.
    if (src.not_ready_reason === 'path_blocked') throw blocked();
    const files: SourceFile[] = [];
    const types: Record<string, number> = {};
    let skipped = 0;

    async function walk(dir: string, prefix: string): Promise<void> {
      let entries;
      try {
        if (await realpath(dir) !== dir) throw blocked();
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        if (!prefix) throw unreadable();
        skipped++;
        return;
      }
      for (const e of entries) {
        if (hidden(e.name) || (!prefix && e.name.toLowerCase() === COPIES_FOLDER.toLowerCase())) continue;
        const full = join(dir, e.name);
        const rel = prefix + e.name;
        if (e.isDirectory()) { await walk(full, `${rel}/`); continue; }
        const ext = extOf(e.name);
        const type = TEXT.has(ext) || OTHER_TYPES.has(ext) ? ext : 'other';
        types[type] = (types[type] ?? 0) + 1;
        try {
          if (!readable(e.name)) throw unsupported();
          const real = e.isSymbolicLink() ? await resolveFile(src.root, rel) : full;
          const s = await stat(real);
          if (!s.isFile() || s.nlink > 1) throw unreadable();
          files.push({ rel, bytes: s.size });
        } catch {
          skipped++;
        }
      }
    }

    await walk(src.root, '');
    files.sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
    return { files, skipped, types };
  }

  async function read(id: string, rel: string): Promise<string> {
    const scope = scopeOf(id);
    if (scope) { const m = mailbox(id, scope); return m.mail.read(m.scope, rel) }
    const src = get(id);
    if (!src.ready) {
      throw src.not_ready_reason === 'needs_confirmation'
        ? new LwError('needs_confirmation', 'This folder has not been confirmed by the person yet.')
        : blocked();
    }
    const parts = rel.split('/');
    if (!rel || rel.includes('\0') || isAbsolute(rel) || parts.some(hidden)) throw blocked();
    // On Windows, "a.md:b.md" is a hidden second stream inside a.md.
    if (process.platform === 'win32' && rel.includes(':')) throw blocked();
    if (!readable(rel)) throw unsupported();
    const real = await resolveFile(src.root, rel);

    const bytes = await readBytes(real);
    const kind = extOf(real);
    if (DOCUMENTS.has(kind)) return extract(bytes, kind as DocumentKind);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw unreadable(); }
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

  return { all: () => config.sources.map(ready), get, list, read, known: (id, rel) => { const s = scopeOf(id); return s && mail ? mail.known(s, rel) : [] } };
}
