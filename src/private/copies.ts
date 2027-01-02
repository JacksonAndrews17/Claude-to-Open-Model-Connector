/**
 * Finished copies. Claude drafts with stand-ins such as "[name 1]", the person checks the draft with
 * the real details in it, and it is saved on this computer. Claude never gets the filled text, the
 * file's name or its place. Drafts wait in memory only, like everything else in the Halfdoor app.
 */
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { LwError } from '../contract/index.ts';
import type { Config, NewEvent, ToolInput, ToolOutput } from '../contract/index.ts';
import type { ReadySource } from '../core/api.ts';
import { within } from '../core/config.ts';
import { replaceFile } from '../core/home.ts';
import { COPIES_FOLDER } from '../core/sources.ts';
import { docx } from './docx.ts';
import { labelWord } from './types.ts';
import type { PageCopy, StandIn } from './types.ts';

export const COPY_NOTE = 'You will not see the filled copy. The person checks it in the Halfdoor app, which should now be open, and saves it on their computer. Do not look for the file or try to open it.';
/** A day. A draft also goes when Halfdoor's helper ends. */
export const KEEP_MS = 24 * 60 * 60_000;
const MOST_WAITING = 20, MOST_TEXT = 400_000;
export const LINE = 'Prepared with help from Claude and local AI.';

const MARK = /\[\s*(\p{L}+)\s+(\d{1,6})\s*\]/gu;
const labelOf = (kind: string, n: string) => `[${labelWord(kind)} ${Number(n)}]`;
const KINDS = new Set(['name', 'organization', 'address', 'email', 'phone', 'account', 'id', 'number', 'link', 'health', 'code', 'other', 'date', 'amount', 'hidden']);

/** The stand-ins in a text, each once. "[see note 3]" and "[clause 4]" are not stand-ins. */
export const standInsIn = (text: string): string[] => [...new Set([...text.matchAll(MARK)].filter(m => KINDS.has(labelWord(m[1]!))).map(m => labelOf(m[1]!, m[2]!)))];

/** Every stand-in replaced in one pass, so a real value that looks like a stand-in is never filled again. */
export const fill = (text: string, values: ReadonlyMap<string, string>): string => text.replace(MARK, (all, kind: string, n: string) => values.get(labelOf(kind, n)) ?? all);

/** A name every system accepts, with at most `max` bytes before the ending. */
export function fileName(title: string, format: string, max = 180): string {
  return `${safeStem(title, max)}.${format}`;
}
export function safeStem(title: string, max = 180): string {
  let name = title.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}<>:"/\\|?*]/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '');
  while (Buffer.byteLength(name) > max) name = [...name].slice(0, -1).join('');
  name = name.replace(/[. ]+$/, '');
  if (!name || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)) name = `Draft ${name}`.trim();
  return name;
}

const outsideRoot = () => new LwError('path_blocked', 'Choose a folder inside the private folder, such as "Letters" or "Clients/Letters". Nothing was saved.');

/** Where saved files go in a folder. At the top of a drive or home folder they would be lost from sight and outside the folders people block Claude from, so there it is in Documents. */
export function copiesFolder(s: Pick<ReadySource, 'broad' | 'root'>): string {
  const papers = [join(homedir(), 'Documents'), homedir()].find(p => existsSync(p));
  if (!s.broad || !papers) return COPIES_FOLDER;
  const rel = relative(s.root, realpathSync.native(papers));
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? COPIES_FOLDER : join(rel, COPIES_FOLDER);
}

/** A private folder can hold a folder Claude reads freely. */
export const claudeReads = (cfg: Config, source: string, dir: string): boolean =>
  [...cfg.sources.filter(x => x.id !== source && x.mode === 'open' && !x.mail).map(x => x.path), ...(cfg.output_folder === undefined ? [] : [cfg.output_folder])].some(p => within(p, dir));

const FULL = new Set(['ENOSPC', 'EDQUOT']);
const diskFull = () => new LwError('internal', 'The disk is full. Nothing was saved.');

/** Makes the folder one step at a time. A shortcut anywhere on the way is refused, because it could lead somewhere Claude can read. */
export function makeFolder(root: string, folder: string): string {
  const parts = folder.split(/[/\\]/).map(p => p.trim()).filter(Boolean);
  if (!parts.length || isAbsolute(folder) || parts.some(p => p.startsWith('.') || p.toLowerCase() === 'node_modules' || /[\p{C}<>:"|?*]/u.test(p) || /[. ]$/.test(p))) throw outsideRoot();
  let at = root;
  for (const p of parts) {
    const next = join(at, p);
    // Looked at first: in a whole drive the way there may lead through folders where nothing can be made.
    try { if (!lstatSync(next, { throwIfNoEntry: false })) mkdirSync(next, { mode: 0o700 }) } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (FULL.has(code!)) throw diskFull();
      if (code !== 'EEXIST') throw new LwError('path_blocked', 'That folder could not be made there. Choose another one. Nothing was saved.');
    }
    const s = lstatSync(next);
    if (s.isSymbolicLink() || !s.isDirectory()) throw new LwError('path_blocked', 'That folder is a shortcut or a file, not an ordinary folder. Choose another one. Nothing was saved.');
    at = realpathSync.native(next);
    if (!at.startsWith(root.endsWith(sep) ? root : root + sep)) throw outsideRoot();
  }
  return at;
}

/** Puts bytes in a file that was just made. Only tests use another one. */
export type Put = (fd: number, bytes: Buffer) => void;

/**
 * Puts a new version in the place of an ordinary file. The old one stays until the new one is whole.
 * Anything else with that name, such as a shortcut, is left alone.
 */
export function replace(dir: string, name: string, bytes: Buffer, put?: Put): string {
  const target = join(dir, name), old = lstatSync(target, { throwIfNoEntry: false });
  if (!old?.isFile() || old.nlink > 1) return write(dir, name, bytes, put);
  const temp = write(dir, `.${name}`, bytes, put);
  try { replaceFile(temp, target) } catch {
    try { unlinkSync(temp) } catch { /* the reason below matters more */ }
    throw new LwError('path_blocked', `The earlier "${name}" could not be replaced. Close it if it is open, then save again.`);
  }
  return target;
}

/** Never writes over a file. */
export function write(dir: string, name: string, bytes: Buffer, put: Put = writeFileSync): string {
  const dot = name.lastIndexOf('.'), stem = name.slice(0, dot), ext = name.slice(dot);
  for (let n = 1; n <= 1000; n++) {
    const target = join(dir, n === 1 ? name : `${stem} (${n})${ext}`);
    let fd: number;
    try {
      if (lstatSync(target, { throwIfNoEntry: false })) continue;
      fd = openSync(target, 'wx', 0o600);
    } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (code === 'EEXIST') continue;
      if (FULL.has(code!)) throw diskFull();
      throw new LwError('path_blocked', 'The file could not be saved in that folder. Choose another one.');
    }
    let failed: NodeJS.ErrnoException | undefined;
    try { put(fd, bytes) } catch (e) { failed = e as NodeJS.ErrnoException }
    // A network drive may only say on closing that it had no room.
    try { closeSync(fd) } catch (e) { failed ??= e as NodeJS.ErrnoException }
    if (!failed) return target;
    try { unlinkSync(target) } catch { /* the reason below matters more */ }
    throw FULL.has(failed.code!) ? diskFull() : new LwError('internal', 'The file could not be saved. Check that the disk is not full.');
  }
  throw new LwError('bad_input', 'There are too many files with that name. Choose another name.');
}

interface Copy { id: string; source: string; title: string; text: string; format: 'docx' | 'md' | 'txt'; names: StandIn[]; expires: number }
type Draft = ToolInput<'fill_names'>;
export interface SaveChoice { copy_id: string; /** What each stand-in becomes. */ values: Record<string, string>; /** The whole text, if the person changed it. */ text?: string | undefined; name: string; folder: string }

export interface Copies {
  /** Claude's side. Says nothing about the real details. */
  add(d: Draft): ToolOutput<'fill_names'>;
  list(): PageCopy[];
  /** The person's side. Returns where the file is, for the page only. */
  save(c: SaveChoice): string;
  discard(copy_id: string): void;
  /** Drops the drafts of one folder, or all of them. */
  clear(source?: string): void;
  readonly size: number;
}

export function createCopies(o: {
  /** What each stand-in Claude was given from a folder stands for. */
  names(source: string): ReadonlyMap<string, StandIn>;
  /** Where the folder really is. Throws unless it is ready and still private. */
  root(source: string): string;
  /** Where in the folder copies go unless the person picks another place. */
  folder?(source: string): string;
  config(): Config;
  emit(e: NewEvent): void; now(): Date; lastId?: number; onWaiting?: () => void;
}): Copies {
  const waiting = new Map<string, Copy>();
  let last = o.lastId ?? 0;
  const person = { kind: 'person' } as const, server = { kind: 'server' } as const;
  const at = (c: Copy) => ({ source_id: c.source, copy_id: c.id });
  const sweep = () => {
    for (const c of waiting.values()) if (o.now().getTime() >= c.expires) { waiting.delete(c.id); o.emit({ type: 'copy.discarded', ...at(c), actor: server }) }
  };
  const get = (id: string) => {
    sweep();
    const c = waiting.get(id);
    if (!c) throw new LwError('bad_input', 'That draft is no longer here. It was saved or discarded already, or it was kept too long. Ask Claude to send it again.');
    return c;
  };

  return {
    get size() { sweep(); return waiting.size },
    add(d) {
      sweep();
      const { source } = d, names = o.names(source), used = standInsIn(`${d.title}\n${d.text}`);
      o.root(source);
      const unknown = used.filter(l => !names.has(l));
      if (unknown.length) throw new LwError('bad_input', `These stand-ins cannot be looked up: ${unknown.slice(0, 20).join(', ')}. They belong to one folder and stop working when Halfdoor restarts or the person clears them. Use ones from a recent result of this folder, exactly as written, or run that job again.`);
      if (!used.length) throw new LwError('bad_input', 'The draft has no stand-ins such as [name 1], so there is nothing to fill in.');
      if (waiting.size >= MOST_WAITING) throw new LwError('bad_input', `${MOST_WAITING} drafts are already waiting for the person. Let them deal with those first.`);
      const id = `copy_${++last}`;
      const c: Copy = { id, source, title: d.title, text: d.text.replace(/\r\n?/g, '\n'), format: d.format, names: used.map(l => names.get(l)!), expires: o.now().getTime() + KEEP_MS };
      waiting.set(id, c);
      o.emit({ type: 'copy.waiting', ...at(c), actor: server });
      o.onWaiting?.();
      return { copy_id: id, status: 'waiting_for_person', stand_ins: used.length, note: COPY_NOTE };
    },
    list() {
      sweep();
      return [...waiting.values()].map(c => ({
        copy_id: c.id, source: c.source, title: c.title, text: c.text, format: c.format,
        names: c.names, folder: o.folder?.(c.source) ?? COPIES_FOLDER, expires_at: new Date(c.expires).toISOString(),
      }));
    },
    save(s) {
      const c = get(s.copy_id), root = o.root(c.source), values = new Map<string, string>();
      for (const n of c.names) {
        const v = s.values[n.label]?.trim();
        if (!v) throw new LwError('bad_input', `Choose what ${n.label} should say first. Nothing was saved.`);
        values.set(n.label, v);
      }
      let text = s.text ?? fill(c.text, values);
      if (!text.trim()) throw new LwError('bad_input', 'There is no text left to save.');
      if (text.length > MOST_TEXT) throw new LwError('too_large', 'That is too much text for one file.');
      const cfg = o.config(), credit = cfg.attribution.documents;
      if (credit === 'visible') text = `${text.trimEnd()}\n\n${LINE}\n`;
      const dir = makeFolder(root, s.folder);
      if (claudeReads(cfg, c.source, dir)) throw new LwError('path_blocked', 'Claude can read files in that folder. Choose another one. Nothing was saved.');
      const bytes = c.format === 'docx' ? docx(text, credit === 'properties' ? LINE : undefined) : Buffer.from(text);
      const path = write(dir, fileName(s.name, c.format), bytes);
      waiting.delete(c.id);
      o.emit({ type: 'copy.saved', ...at(c), actor: person });
      return path;
    },
    discard(id) { const c = get(id); waiting.delete(id); o.emit({ type: 'copy.discarded', ...at(c), actor: person }) },
    clear(source) { for (const c of waiting.values()) if (source === undefined || c.source === source) { waiting.delete(c.id); o.emit({ type: 'copy.discarded', ...at(c), actor: person }) } },
  };
}
