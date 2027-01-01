/**
 * Jobs kept for next time. A kept job is only its steps: no folder, no file names, no labels and no
 * answers. Claude can read every one of them, and the Halfdoor app says so where the person keeps one.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { HAS_LABEL, KeptJob, LwError, Step } from '../contract/index.ts';
import type { KeptJobs, WorkJob } from '../contract/index.ts';
import { ensureHome, replaceFile } from '../core/home.ts';
import { COMMON_WORDS } from '../private/common-words.ts';
import { JOBS } from './jobs.ts';
import { TASKS } from './tasks.ts';

export const MAX_KEPT = 50;
const Saved = z.strictObject({ /** So that an id is never used twice. */ last: z.number().int().nonnegative(), jobs: z.array(KeptJob) });
type Saved = z.infer<typeof Saved>;
type NewJob = Omit<KeptJob, 'id'>;

export const keptPath = (home: string) => join(home, 'kept-jobs.json');

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_]+/gu, ' ');
const FILE_NAME = /[\p{L}\p{N})\]_-]\.(?:pdf|docx?|dotx?|xlsx?|xlsm|csv|tsv|pptx?|txt|md|rtf|odt|eml|msg|jpe?g|png|tiff?|heic)(?![\p{L}\p{N}])/iu;
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every word in it that a person or Claude wrote. Words such as "type" in a schema come along and do no harm. */
function wordsOf(v: unknown): string {
  return typeof v === 'string' ? v : Array.isArray(v) ? v.map(wordsOf).join('\n') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}\n${wordsOf(x)}`).join('\n') : '';
}

/** Words for paperwork that the everyday list lacks, such as "invoice": those the ready-made jobs use, and a few more. */
const PAPERWORK = new Set(plain(wordsOf([JOBS, TASKS, 'payslip payslips timesheet timesheets lease leases payroll spreadsheet spreadsheets scan scans img pdf doc docx'])).match(/\p{L}+/gu));

/**
 * Whether the text holds one of these file names. The whole name always counts. Without its ending it counts
 * only if a word or number in it is out of the ordinary, so "invoice.pdf" doesn't stop a job about invoices.
 */
export function holdsName(text: string, names: Iterable<string>): boolean {
  const t = plain(text);
  for (const path of names) {
    const name = plain(path.split(/[\\/]/).at(-1)!), stem = name.replace(/\.[a-z0-9]{1,5}$/, '').trim();
    if (name !== stem && t.includes(name)) return true;
    const odd = (stem.match(/[\p{L}\p{M}]+|\p{N}+/gu) ?? []).some(w => /\p{N}/u.test(w) ? w.length > 1 : w.length > 2 && !COMMON_WORDS.has(w) && !PAPERWORK.has(w));
    if (odd && new RegExp(`(?<![\\p{L}\\p{N}])${escaped(stem)}(?![\\p{L}\\p{N}])`, 'u').test(t)) return true;
  }
  return false;
}

/**
 * The part of a job that can be kept. Who the person chose for a step is left out: Claude can read kept
 * jobs, and is never told what the person changed. `helper` is what Claude itself asked for.
 */
export const toKeep = (j: Pick<WorkJob, 'steps' | 'output'>, title: string, for_what: string): NewJob =>
  ({ title, for_what, steps: j.steps.map(s => Step.parse(Object.fromEntries(Object.keys(Step.shape).flatMap(k => s[k as keyof Step] === undefined ? [] : [[k, s[k as keyof Step]]])))), output: { step: j.output } });

export interface KeptStore extends KeptJobs {
  /**
   * For Claude. Anything that looks like a file name is refused, but it isn't compared with real
   * ones: a refusal would tell Claude that a private folder has a file of that name.
   */
  keepForClaude(j: NewJob): KeptJob;
}

export function createKeptJobs(o: { home: string; /** Real names of the files in jobs so far. */ names?: () => Iterable<string> }): KeptStore {
  const path = keptPath(o.home);
  function read(): Saved {
    let raw: string;
    try { raw = readFileSync(path, 'utf8') }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { last: 0, jobs: [] }; throw e }
    return Saved.parse(JSON.parse(raw));
  }
  /** Before a change, an unreadable file is an error, or the change would wipe it. */
  function readToChange(): Saved {
    try { return read() } catch { throw new LwError('config_invalid', 'The list of kept jobs can\'t be read. It may come from a newer Halfdoor. It is kept-jobs.json in Halfdoor\'s data folder.') }
  }
  function write(s: Saved) {
    ensureHome(o.home);
    const tmp = `${path}.${randomUUID()}.tmp`;
    try { writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600, flag: 'wx' }); replaceFile(tmp, path) }
    finally { rmSync(tmp, { force: true }) }
  }
  function add(j: NewJob, named: (text: string) => boolean): KeptJob {
    const text = wordsOf(j);
    if (HAS_LABEL.test(text)) throw new LwError('bad_input', 'A kept job can\'t hold a label such as [name 3], because it stands for a detail from a file. Write what it means in general words.');
    if (named(text)) throw new LwError('bad_input', 'A kept job can\'t hold the name of a file. Describe the kind of file instead.');
    const s = readToChange();
    if (s.jobs.length >= MAX_KEPT) throw new LwError('bad_input', `Halfdoor keeps up to ${MAX_KEPT} jobs. Remove one in the Halfdoor app first.`);
    if (s.jobs.some(k => plain(k.title) === plain(j.title.trim()))) throw new LwError('bad_input', 'There is a kept job with that title. Choose another title, or remove the old one in the Halfdoor app first.');
    const made = KeptJob.safeParse({ ...j, id: `kept_${s.last + 1}` });
    if (!made.success) throw new LwError('bad_input', `That job can't be kept: ${made.error.issues[0]!.message}`);
    write({ last: s.last + 1, jobs: [...s.jobs, made.data] });
    return made.data;
  }
  return {
    list() { try { return read().jobs } catch { return [] } },
    keep: j => add(j, t => FILE_NAME.test(t) || holdsName(t, o.names?.() ?? [])),
    keepForClaude: j => add(j, t => FILE_NAME.test(t)),
    remove(id) { const s = readToChange(); if (s.jobs.some(k => k.id === id)) write({ ...s, jobs: s.jobs.filter(k => k.id !== id) }) },
  };
}
