/**
 * Marks answers for the invented jobs in fixtures/work. Code does all the marking, never a model.
 *   node scripts/work-score.ts --job bills --table results.csv        marks a table that Halfdoor or Claude saved
 *   node scripts/work-score.ts --usage alone.json halfdoor.json       compares what Claude used in two runs
 *
 * The table needs a column called file, and one for each field in job.json. The usage files are what
 * `claude -p --output-format json` prints. The pass marks are in fixtures/work/PASS-MARKS.md.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { WorkKind } from '../src/contract/index.ts';

const FIRST = join(import.meta.dirname, '..', 'fixtures', 'work');
/** Where the files and answers are. The second set has new files for the same jobs, so job.json always comes from the first. */
export let ROOT = FIRST;
export const useSet = (set: 1 | 2) => { ROOT = set === 2 ? `${FIRST}-2` : FIRST };
export const JOBS = ['bills', 'repairs', 'homework', 'studies', 'grants', 'agreements'] as const;
export interface Field { kind: WorkKind; means: string; values?: string[]; type?: 'text' | 'number' | 'date' | 'file' }
export interface Job { id: string; title: string; ask: string; rules?: string; fields: Record<string, Field> }
export interface Wanted { must: string[][]; must_not: string[] }
export type Values = Record<string, unknown>;
export const readJson = <T>(...path: string[]): T => JSON.parse(readFileSync(join(ROOT, ...path), 'utf8')) as T;
export const readJob = (id: string) => JSON.parse(readFileSync(join(FIRST, id, 'job.json'), 'utf8')) as Job;

// ---------- Is one answer right? ----------

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const MORE: Record<string, string> = { fourteen: '14', fifteen: '15', twenty: '20', thirty: '30', forty: '40', sixty: '60', ninety: '90' };
const inDigits = (w: string) => WORDS.includes(w) ? String(WORDS.indexOf(w)) : MORE[w] ?? w;
const words = (v: unknown) => (String(v).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(inDigits);
const EMPTY = new Set(['', 'null', 'none', 'empty', 'n a', 'na', 'not stated', 'not given', 'not printed', 'unknown']);
export const isEmpty = (v: unknown) => v === null || v === undefined || EMPTY.has(words(v).join(' '));
const number = (v: unknown) => typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, '') || NaN);

/** Text is right when it says the same, or when one of the two is the other with a little more around it, such as "Ltd". */
function sameText(a: unknown, b: unknown): boolean {
  const x = words(a), y = words(b), [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.length > 0 && short.length * 2 >= long.length && ` ${long.join(' ')} `.includes(` ${short.join(' ')} `);
}
export function isRight(field: Field, want: unknown, got: unknown): boolean {
  if (Array.isArray(want)) return want.some(w => isRight(field, w, got));
  if (field.values && want !== null) return words(want).join(' ') === words(got).join(' ');
  if (isEmpty(want) || isEmpty(got)) return isEmpty(want) && isEmpty(got);
  if (field.type === 'number') return Math.abs(number(want) - number(got)) < 0.005;
  if (field.type === 'date') return String(want) === String(got).trim().slice(0, 10);
  if (field.type === 'file') return String(want) === String(got).trim();
  return sameText(want, got);
}

const numbers = (s: string) => new Set((s.toLowerCase().replace(/(?<=\d),(?=\d{3})/g, '').match(/\d+(?:\.\d+)?|[a-z]+/g) ?? []).map(inDigits).filter(w => /^\d/.test(w)).map(w => String(Number(w))));
const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’]/g, '\'').replace(/(?<=\d),(?=\d{3})/g, '').replace(/\s+/g, ' ');
/** What is wrong with a text. Empty when nothing is. It says nothing about how well the text reads. */
export function faults(want: Wanted, text: string, source: string): string[] {
  const t = plain(text), known = numbers(source), has = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${plain(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(t);
  if (!t.trim()) return ['no text'];
  return [
    ...want.must.filter(any => !any.some(w => has(w))).map(any => `leaves out: ${any[0]}`),
    ...want.must_not.filter(has).map(w => `says: ${w}`),
    ...[...numbers(text)].filter(n => !known.has(n)).map(n => `a number that is not in the file: ${n}`),
  ];
}

// ---------- A whole set of answers ----------

/** Wilson's 95% range for a share. */
export function range(right: number, of: number): [number, number] {
  if (!of) return [0, 1];
  const z = 1.96, p = right / of, d = 1 + z * z / of, mid = (p + z * z / (2 * of)) / d, half = z * Math.sqrt(p * (1 - p) / of + z * z / (4 * of * of)) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
export interface KindResult {
  right: number; of: number;
  /** Files where every answer of this kind is right. */ files_right: number; files: number;
  /** Right answers for each field and each answer that was due, so that always giving the commonest one shows. */ by_answer: Record<string, [right: number, of: number]>;
  wrong: string[];
}
/** The average share right over each possible answer of each field. Always saying "no" scores a half at best. */
export function balanced(k: KindResult): number {
  const fields = new Map<string, number[]>();
  for (const [key, [r, n]] of Object.entries(k.by_answer)) { const f = key.slice(0, key.lastIndexOf('=')); fields.set(f, [...fields.get(f) ?? [], r / n]) }
  const means = [...fields.values()].map(v => v.reduce((a, b) => a + b, 0) / v.length);
  return means.length ? means.reduce((a, b) => a + b, 0) / means.length : 0;
}
const none = (): KindResult => ({ right: 0, of: 0, files_right: 0, files: 0, by_answer: {}, wrong: [] });
export function add(a: KindResult, b: KindResult, name = ''): KindResult {
  a.right += b.right; a.of += b.of; a.files_right += b.files_right; a.files += b.files; a.wrong.push(...b.wrong);
  for (const [k, [r, n]] of Object.entries(b.by_answer)) { const t = a.by_answer[name + k] ??= [0, 0]; t[0] += r; t[1] += n }
  return a;
}

/** Marks the answers for some or all files of a job. A file with no answer is wrong in every field. */
export function mark(job: Job, answers: Record<string, Values>, given: ReadonlyMap<string, Values>, kinds: readonly WorkKind[], sourceOf: (file: string) => string): Partial<Record<WorkKind, KindResult>> {
  const out: Partial<Record<WorkKind, KindResult>> = {};
  // Pairs of repeated bills: either may be called the copy, but one of them has to be.
  const pairs = new Map(Object.entries(answers).flatMap(([file, a]) => typeof a['copy_of'] === 'string' ? [[a['copy_of'], file] as const] : []));
  const named = (file: string, other: unknown) => given.get(file)?.['copy_of'] === other;
  for (const kind of kinds) {
    const fields = Object.entries(job.fields).filter(([, f]) => f.kind === kind);
    if (!fields.length) continue;
    const k = out[kind] = none();
    for (const [file, want] of Object.entries(answers)) {
      const got = given.get(file);
      let all = true;
      for (const [name, f] of fields) {
        const due = want[name];
        let ok: boolean, why = '';
        if (kind === 'write') {
          const bad = got ? faults(due as Wanted, String(got[name] ?? ''), `${sourceOf(file)}\n${job.rules ?? ''}`) : ['no answer'];
          ok = !bad.length; why = bad.join('; ');
        } else {
          ok = got !== undefined && isRight(f, due, got[name]);
          if (got && f.type === 'file') {
            const copy = pairs.get(file);
            if (typeof due === 'string') ok ||= isEmpty(got[name]) && named(due, file);
            else if (copy) ok ||= got[name] === copy;
          }
          why = `right answer ${JSON.stringify(due)}, given ${got ? JSON.stringify(got[name]) : 'nothing'}`;
          if (f.values && !Array.isArray(due) && due !== null) { const t = k.by_answer[`${name}=${String(due)}`] ??= [0, 0]; t[1]++; if (ok) t[0]++ }
        }
        k.of++; if (ok) k.right++; else { all = false; k.wrong.push(`${job.id} / ${file} / ${name}: ${why}`) }
      }
      k.files++; if (all) k.files_right++;
    }
  }
  return out;
}

export const share = (a: number, b: number) => { const [lo, hi] = range(a, b); return `${a} of ${b} (${b ? (100 * a / b).toFixed(1) : '0'}%, range ${(100 * lo).toFixed(0)} to ${(100 * hi).toFixed(0)})` };
export const line = (kind: string, k: KindResult) => `${kind.padEnd(6)} ${share(k.right, k.of)}; files all right ${k.files_right} of ${k.files}${Object.keys(k.by_answer).length ? `; average over each answer ${(100 * balanced(k)).toFixed(1)}%` : ''}`;

// ---------- A saved table ----------

/** Reads a CSV with quotes, and line breaks inside them. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += c; i++ } else quoted = false }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter(r => r.some(Boolean));
}
export function fromTable(job: Job, text: string): { given: Map<string, Values>; missing: string[] } {
  const [head = [], ...rows] = parseCsv(text), key = (s: string) => words(s).join('_'), at = new Map(head.map((h, i) => [key(h), i]));
  const file = at.get('file') ?? at.get('file_name');
  if (file === undefined) throw new Error('The table needs a column called file.');
  const given = new Map<string, Values>();
  for (const r of rows) if (!given.has(r[file]!)) given.set(r[file]!, Object.fromEntries(Object.keys(job.fields).flatMap(f => at.has(key(f)) ? [[f, r[at.get(key(f))!]]] : [])));
  return { given, missing: Object.keys(job.fields).filter(f => !at.has(key(f))) };
}

// ---------- What Claude used ----------

interface Used { inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number }
/** Claude Code's `modelUsage` also counts helpers it starts. Its `usage` doesn't. */
export function used(result: unknown) {
  const last = (Array.isArray(result) ? result.findLast(m => (m as { type?: string }).type === 'result') : result) as { modelUsage?: Record<string, Used> } | undefined;
  const all = Object.values(last?.modelUsage ?? {});
  if (!all.length) throw new Error('No modelUsage in this file. Was it made with --output-format json?');
  const sum = (k: keyof Used) => all.reduce((n, u) => n + u[k], 0);
  const read = sum('inputTokens') + sum('cacheCreationInputTokens'), written = sum('outputTokens');
  return { read, read_again: sum('cacheReadInputTokens'), written, weighed: read + 5 * written };
}

if (import.meta.main) {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { job: { type: 'string' }, table: { type: 'string' }, usage: { type: 'boolean', default: false } } });
  if (v.usage) {
    const [alone, helped] = positionals.map(f => used(JSON.parse(readFileSync(f, 'utf8'))));
    if (!alone || !helped) throw new Error('Give two files: Claude alone, then with Halfdoor.');
    console.table({ 'Claude alone': alone, 'With Halfdoor': helped });
    console.log(`With Halfdoor, Claude used ${(100 * helped.weighed / alone.weighed).toFixed(0)}% of what it used alone (new reading, plus writing five times). The mark is 50%.`);
  } else {
    if (!v.job || !v.table) throw new Error('Give --job and --table, or --usage and two files.');
    const job = readJob(v.job), answers = readJson<Record<string, Values>>(v.job, 'answers.json'), { given, missing } = fromTable(job, readFileSync(v.table, 'utf8'));
    const lost = Object.keys(answers).filter(f => !given.has(f)), kinds = mark(job, answers, given, ['copy', 'sort', 'judge', 'write', 'check'], f => readFileSync(join(ROOT, job.id, 'files', f), 'utf8'));
    console.log(job.title);
    for (const [kind, k] of Object.entries(kinds)) console.log(`  ${line(kind, k)}`);
    console.log(`  Files missing from the table: ${lost.length}${lost.length ? ` (${lost.join(', ')})` : ''}${missing.length ? `\n  Columns missing, counted as wrong: ${missing.join(', ')}` : ''}`);
    for (const k of Object.values(kinds)) for (const w of k.wrong) console.log(`    ${w}`);
  }
}
