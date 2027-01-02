/**
 * Saves what a job made as new files: a table, a document for each file, or one document. They go in
 * the folder the job read from, in the part that later jobs skip. Nothing is written over unless the
 * person chose that, and then only an earlier result in that same place. Nothing here tells Claude anything: there is no event, and errors go to the person's screen.
 */
import { lstatSync, mkdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { LwError, SaveAs } from '../contract/index.ts';
import type { Config, ErrorCode, Saved, Saver, WorkDocument, WorkResult } from '../contract/index.ts';
import type { ReadySource } from '../core/api.ts';
import { COPIES_FOLDER } from '../core/sources.ts';
import { claudeReads, copiesFolder, LINE, makeFolder, replace, safeStem, write } from '../private/copies.ts';
import type { Put } from '../private/copies.ts';
import { docx } from '../private/docx.ts';
import { csv, plain, xlsx } from './table.ts';
import type { Table } from './table.ts';

/** Why a file has no answer, for the person. */
const WHY: Partial<Record<ErrorCode, string>> = {
  model_offline: 'the model app was not running', model_timeout: 'the model took too long', model_error: 'the model had a problem',
  bad_format: 'the model did not answer in the right form', unreadable_file: 'the file could not be read', unsupported_type: 'this type of file is not supported',
  too_large: 'it was too long for the model', path_blocked: 'the file is outside the folder or is a shortcut', cancelled: 'the job was stopped',
  server_restarted: 'Halfdoor closed before it was done', floor_stopped: 'everything was stopped', sign_in_needed: 'the mailbox needs you to sign in again', mail_unavailable: 'the mail service did not answer',
};
const NO_FILE = 'All files together';
const NOTES = 'Files to check';

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Without its ending, and with the folders in front, so that two files called "bill" stay apart. */
const stem = (file: string) => file.replace(/\.[^./\\]{1,8}$/, '');
const failedWhy = (why: ErrorCode) => `No answer: ${WHY[why] ?? 'something went wrong'}.`;
/** The person may have filled a gap by hand since. */
const gapsIn = (d: WorkDocument) => d.edited ? d.gaps.filter(g => d.text.includes(`{{${g}}}`)) : d.gaps;
const doubts = (m: { doubts: { code: string; why: string }[] }, skip?: string) => [...new Set(m.doubts.filter(d => d.code !== skip).map(d => oneLine(d.why)))];

/** A file that gave nothing is never passed over in silence. */
/** What a doubt of the model's own check is worth is said beside each, because a saved row travels alone. */
const withWorth = (r: WorkResult, m: { doubts?: { code: string; why: string; by_model?: true }[] }) => r.about_checks && m.doubts?.some(d => d.by_model) ? [r.about_checks] : [];
/** Why a file behind one answer about all files is named with it. */
const asideWhy = (f: NonNullable<WorkResult['aside']>[number]) => f.why === 'nothing_found' ? 'The model found nothing in this file, so nothing from it is in the result. Look whether that is right.'
  : `${f.total === 'left_out' ? 'Left out of the total. The' : f.total === 'counted' ? 'Counted in the total, though the' : 'May not belong here. The'} model took this for another kind of file than the job asks about. Look whether that is right.`;
const nothing = (f: WorkResult['empty'][number]) => ['Nothing was found in this file. A model can miss things, so look whether that is right.', ...doubts({ doubts: (f.doubts ?? []).filter(d => d.code !== 'nothing_found') })].join(' ');
/** A name no column of the result has. */
const unused = (taken: string[], ...names: string[]) => names.find(n => !taken.some(t => t.toLowerCase() === n.toLowerCase())) ?? names.at(-1)!;

/** One row for each answer, and one for each file without an answer, so none goes missing. */
export function asTable(r: WorkResult): Table {
  const documents = r.documents.length > 0;
  const columns = documents ? [{ key: 'title', title: 'Title' }, { key: 'text', title: 'Text' }] : r.columns, titles = columns.map(c => c.title);
  const made = documents ? r.documents.map(d => ({ ...d, values: { title: d.title, text: d.text } as Record<string, unknown>, gaps: gapsIn(d) })) : r.rows.map(x => ({ ...x, gaps: [] as string[] }));
  const without = (file: string, why: string) => ({ cells: [file, ...columns.map(() => ''), why], mark: true });
  return {
    columns: [{ title: unused(titles, 'File', 'From file', 'File it came from'), type: 'text' }, ...columns, { title: unused(titles, 'To check', 'Check this', 'Halfdoor: to check'), type: 'text' }],
    rows: [
      ...made.map(m => {
        const why = [...doubts(m, 'gap'), ...withWorth(r, m), ...m.gaps.map(g => `Still to fill in: ${g}.`)];
        return { cells: [m.file ?? NO_FILE, ...columns.map(c => m.values[c.key]), why.join(' ')], mark: why.length > 0 };
      }),
      ...r.failures.map(f => without(f.file, failedWhy(f.why))),
      ...r.empty.map(f => without(f.file, [nothing(f), ...withWorth(r, f)].join(' '))),
      ...(r.aside ?? []).map(f => without(f.file, asideWhy(f))),
    ],
  };
}

/** The documents a job made, or its rows written out, one document for each file. */
function asDocuments(r: WorkResult): WorkDocument[] {
  if (r.documents.length) return r.documents;
  const files = new Map<string, WorkResult['rows']>();
  for (const row of r.rows) { const k = row.file ?? ''; files.set(k, [...files.get(k) ?? [], row]) }
  return [...files].map(([file, rows]) => ({
    unit_id: rows[0]!.unit_id, n: 0, ...(file && { file }), title: file ? stem(file) : NO_FILE, quotes: [], gaps: [], doubts: rows.flatMap(x => x.doubts),
    text: rows.map(x => r.columns.map(c => `**${oneLine(c.title)}:** ${plain(x.values[c.key])}`).join('\n')).join('\n\n'),
  }));
}

/** What a person should know before using the documents, or nothing. */
function notes(r: WorkResult, docs: { d: WorkDocument; name: string }[]): string | undefined {
  const part = (title: string, lines: string[]) => lines.length ? [`## ${title}`, lines.map(l => `- ${l}`).join('\n')] : [];
  const out = [
    ...part('Files with no answer', r.failures.map(f => `${oneLine(f.file)}: ${failedWhy(f.why).slice('No answer: '.length)}`)),
    ...part('Files where nothing was found', r.empty.map(f => `${oneLine(f.file)}: ${[nothing(f).slice('Nothing was found in this file. '.length), ...withWorth(r, f)].join(' ')}`)),
    ...part('Files that gave nothing to the result, or may not belong in it', (r.aside ?? []).map(f => `${oneLine(f.file)}: ${asideWhy(f)}`)),
    ...part('Documents to check', docs.flatMap(({ d, name }) => {
      const why = [...doubts(d, 'gap'), ...withWorth(r, d), ...gapsIn(d).map(g => `Still to fill in: ${g}.`)];
      return why.length ? [`${name}${d.file && stem(d.file) !== name ? ` (from ${d.file})` : ''}: ${why.join(' ')}`] : [];
    })),
  ];
  return out.length ? [`# ${NOTES}`, ...out].join('\n\n') : undefined;
}

/** Each name once, whatever its capitals. Most systems can't tell "Bill" from "bill". */
function names(): (title: string, ext: string) => string {
  const used = new Map<string, number>();
  return (title, ext) => {
    const first = safeStem(title, 120), key = (s: string) => s.toLowerCase();
    for (let n = used.get(key(first)) ?? 1; ; n++) {
      const name = n === 1 ? first : `${first} (${n})`;
      if (n > 1 && used.has(key(name))) continue;
      used.set(key(first), n + 1);
      if (n > 1) used.set(key(name), 2);
      return `${name}.${ext}`;
    }
  };
}

export interface FileSaver extends Saver {
  /** `into` is the id of another private folder. A mailbox needs one, because it has no folder of its own. */
  save(r: WorkResult, as: SaveAs, name: string, into?: string): Promise<Saved>;
}

export function createSaver(o: {
  /** The folder as it is now. Throws if everything is stopped. */
  source(id: string): ReadySource;
  config(): Config;
  put?: Put;
  /** A single file takes the place of an earlier one with its name. A set of documents always gets a folder of its own. */
  replaces?: () => boolean;
}): FileSaver {
  /** Where files go, checked and made at this moment. */
  function place(r: WorkResult, into?: string): string {
    const id = into ?? r.source, s = o.source(id), cfg = o.config();
    if (!s.ready) throw new LwError(s.not_ready_reason ?? 'path_blocked', 'That folder is not available any more. Nothing was saved.');
    if (s.kind === 'mail') throw new LwError('bad_input', 'A mailbox has no folder to save in. Choose one of your private folders. Nothing was saved.');
    if (into !== undefined && into !== r.source && s.mode !== 'private') throw new LwError('bad_input', 'Choose a private folder. Nothing was saved.');
    if (r.mode === 'private' && s.mode !== 'private') throw new LwError('bad_input', 'That folder is open now, so Claude could read what is saved in it. Make it private again first. Nothing was saved.');
    // In a whole home folder, Documents may be one that Claude reads. Then the top of it has to do.
    const folder = [copiesFolder(s), COPIES_FOLDER].find(f => s.mode === 'open' || !claudeReads(cfg, id, join(s.root, f)));
    if (folder === undefined) throw new LwError('path_blocked', 'Claude can read files in the place where results are saved. Nothing was saved.');
    return makeFolder(s.root, folder);
  }

  /** A new folder for this one save. */
  function ownFolder(dir: string, name: string): string {
    const first = safeStem(name, 80);
    for (let n = 1; n <= 1000; n++) {
      const at = join(dir, n === 1 ? first : `${first} (${n})`);
      if (lstatSync(at, { throwIfNoEntry: false })) continue;
      try { mkdirSync(at, { mode: 0o700 }); return at } catch (e) {
        const { code } = e as NodeJS.ErrnoException;
        if (code !== 'EEXIST') throw code === 'ENOSPC' || code === 'EDQUOT' ? new LwError('internal', 'The disk is full. Nothing was saved.') : new LwError('path_blocked', 'A folder for the files could not be made. Nothing was saved.');
      }
    }
    throw new LwError('bad_input', 'There are too many folders with that name. Choose another name.');
  }

  function build(r: WorkResult, as: SaveAs, name: string): { file: string; bytes: Buffer }[] {
    const credit = o.config().attribution.documents, visible = credit === 'visible' ? LINE : undefined, note = credit === 'properties' ? LINE : undefined;
    if (as.as === 'table') {
      const t = asTable(r);
      return [{ file: `${safeStem(name)}.${as.format}`, bytes: as.format === 'csv' ? csv(t) : xlsx(t, { visible, note }) }];
    }
    const { format } = as, docs = asDocuments(r), signed = (t: string) => visible ? `${t.trimEnd()}\n\n${visible}\n` : t;
    // Rows written out use ** for their column names, which plain text has no use for.
    const text = (t: string) => format === 'txt' && !r.documents.length ? t.replace(/^\*\*(.+?:)\*\*/gm, '$1') : t;
    const bare = (t: string) => format === 'txt' ? t.replace(/^#+ /gm, '') : t;
    const one = (pages: string[]) => format === 'docx' ? docx(pages, note) : Buffer.from(pages.map(p => p.trimEnd()).join(format === 'md' ? '\n\n---\n\n' : `\n\n${'-'.repeat(40)}\n\n`) + '\n');
    if (as.as === 'one_document') {
      const warn = notes(r, docs.map(d => ({ d, name: oneLine(d.title) })));
      const pages = docs.map(d => `${bare(`## ${oneLine(d.title)}`)}\n\n${d.file && oneLine(d.title) !== d.file ? `From ${d.file}\n\n` : ''}${text(d.text)}`);
      const [first = '', ...rest] = [...(warn ? [bare(warn)] : []), ...pages];
      const all = [`${bare(`# ${oneLine(r.title)}`)}\n\n${first}`, ...rest];
      return [{ file: `${safeStem(name)}.${format}`, bytes: one([...all.slice(0, -1), signed(all.at(-1)!)]) }];
    }
    const only = docs.length === 1 && !r.failures.length && !r.empty.length && !r.aside?.length, free = names();
    // A single text is saved exactly as the person read it.
    const whole = (t: string) => format === 'docx' ? docx(signed(t), note) : Buffer.from(signed(t));
    const named = docs.map(d => ({ d, file: free(only ? name : d.title.trim() || basename(stem(d.file ?? name)), format) }));
    const warn = only ? undefined : notes(r, named.map(({ d, file }) => ({ d, name: file })));
    return [...named.map(({ d, file }) => ({ file, bytes: whole(text(d.text)) })), ...(warn ? [{ file: free(NOTES, format), bytes: one([bare(warn)]) }] : [])];
  }

  return {
    choices(r) {
      const each = (format: 'docx' | 'md' | 'txt'): SaveAs => ({ as: 'document_each', format }), one = (format: 'docx' | 'md' | 'txt'): SaveAs => ({ as: 'one_document', format });
      const table: SaveAs[] = [{ as: 'table', format: 'xlsx' }, { as: 'table', format: 'csv' }];
      if (r.documents.length === 1) return [each('docx'), each('md'), each('txt')];
      if (r.documents.length) return [each('docx'), one('docx'), each('md'), each('txt'), one('md'), one('txt'), ...table];
      return r.rows.length ? [...table, each('docx'), one('docx')] : r.failures.length || r.empty.length ? table : [];
    },
    async save(r: WorkResult, as: SaveAs, name: string, into?: string) {
      if (!r.rows.length && !r.documents.length && !r.failures.length && !r.empty.length) throw new LwError('bad_input', 'There is nothing to save yet.');
      // Made before anything is put on the disk, so that a problem here leaves nothing behind.
      const made = build(r, SaveAs.parse(as), name.trim() || r.title), dir = place(r, into);
      const own = made.length > 1 ? ownFolder(dir, name.trim() || r.title) : undefined, saved: string[] = [], [only] = made;
      if (!own && only && o.replaces?.()) saved.push(replace(dir, only.file, only.bytes, o.put));
      else       try { for (const f of made) saved.push(write(own ?? dir, f.file, f.bytes, o.put)) } catch (e) {
        // All or nothing: half a set of letters is easy to take for a whole one.
        for (const p of saved) try { unlinkSync(p) } catch { /* the reason matters more */ }
        if (own) try { rmdirSync(own) } catch { /* the same */ }
        throw e;
      }
      return { folder: own ?? dir, files: saved.map(p => basename(p)), gaps: r.documents.reduce((n, d) => n + gapsIn(d).length, 0), failed: r.failures.length };
    },
  };
}
