/**
 * Keeps track of what the page has read of each document, so that the person sees the chosen lines early, can choose
 * less work, and never loses work that is done. Nothing here decides to read less: only the person does, on the page.
 */
import type { Mark } from '../../src/private/specialist.ts';
import { fromMarks } from '../../src/private/specialist.ts';
import { pieces as cut } from '../../src/private/specialist-model.ts';
import type { Secret } from '../../src/private/redact.ts';
import { calm, CALM_ON, gather } from './details.ts';
import { places, toLines } from './lines.ts';
import { raised } from './spot.ts';

/** About a page of text, for files that have no pages of their own. */
const PAGE_CHARS = 3000;
export interface Opened { text: string; /** Word and text files have none, so they get parts of about a page each. */ pages?: string[]; scanned?: boolean }
export const pagesOf = (d: Opened): string[] => d.pages ?? cut(d.text, PAGE_CHARS).map(([a, b]) => d.text.slice(a, b));

/** One document. The small model that finds private details reads it part by part, in any order. */
export class Doc {
  readonly text: string; readonly lines: string[]; picked = new Set<number>();
  /** What the model thought possible, as places in `text`. */
  marks: Mark[] = [];
  readonly parts: [start: number, end: number][]; readonly #done = new Set<number>();
  readonly #high: string | undefined; readonly #rules: Secret[]; readonly #spots: [number, number][];
  /** A text typed without capitals is read twice, and each reading is judged by itself. */
  readonly #seen: [Mark[], Mark[]] = [[], []];
  /** What those marks come to. Worked out once for each part, because every mark is weighed against the whole text. */
  readonly #hidden: [Map<string, Secret>, Map<string, Secret>] = [new Map(), new Map()];
  constructor(text: string) {
    this.text = text; this.lines = toLines(text); this.parts = cut(text);
    this.#high = raised(text); this.#rules = gather(text); this.#spots = places(text, this.lines);
  }
  /** The next part to read: first those with a line that Claude would get, then the rest unless the person chose not to. */
  next(onlyPicked: boolean): number | undefined {
    const open = this.parts.map((_, i) => i).filter(i => !this.#done.has(i));
    return open.find(i => this.#holds(i)) ?? (onlyPicked ? undefined : open[0]);
  }
  /** How many parts still have to be read. */
  left(onlyPicked: boolean): number { return this.parts.filter((_, i) => !this.#done.has(i) && (!onlyPicked || this.#holds(i))).length }
  #holds(part: number): boolean { const [from, to] = this.parts[part]!; return [...this.picked].some(l => this.#spots[l]![0] < to && this.#spots[l]![1] > from) }
  /** What the model has to be given for a part: the text, and the same with capitals if the text has hardly any. */
  piece(part: number): string[] { const [a, b] = this.parts[part]!; return [this.text, this.#high].filter(t => t !== undefined).map(t => t.slice(a, b)) }
  read(part: number, marks: readonly (readonly Mark[])[]): void {
    const at = this.parts[part]![0];
    this.#done.add(part);
    marks.forEach((m, copy) => {
      const here = m.map(x => ({ ...x, start: x.start + at, end: x.end + at }));
      this.#seen[copy as 0 | 1].push(...here);
      if (here.length) for (const s of fromMarks(this.text, here)) { const all = this.#hidden[copy as 0 | 1], key = [s.kind, s.value, ...s.near ?? []].join('\0'); all.set(key, all.get(key)?.sure ? { ...s, sure: true } : s) }
    });
    this.marks = this.#seen.flat();
  }
  /** Guessed names that the model is sure are ordinary words, for pieces(). Undefined while that is switched off. */
  calm(): ReadonlySet<string> | undefined { return CALM_ON ? calm(this.text, this.marks, this.parts.filter((_, i) => this.#done.has(i))) : undefined }
  /** Every private detail known so far. The rules have read the whole document from the start. */
  found(): Secret[] { return [...(CALM_ON ? gather(this.text, this.calm()) : this.#rules), ...this.#hidden.flatMap(m => [...m.values()])] }
}

/** "About 2 minutes left". Rounded up, because too short a promise is worse than too long a one. */
export function timeLeft(ms: number): string {
  const s = ms / 1000;
  return s < 8 ? 'A few seconds left.' : s < 55 ? `About ${Math.ceil(s / 10) * 10} seconds left.` : s < 90 ? 'About a minute left.' : `About ${Math.ceil(s / 60)} minutes left.`;
}

/** What Halfdoor for the computer would do better with what the person just did. There is always something, and the most useful comes first. */
export function appReason({ files, scanned, health, seconds, times }: { files: number; scanned: boolean; health: boolean; seconds: number; times: number }): { why: string; text: string } {
  if (health) return { why: 'health', text: 'For documents about health, use Halfdoor for your computer. It missed fewer health details in our tests.' };
  if (files > 1) return { why: 'many', text: `You opened ${files} documents. Halfdoor for your computer can work through a whole folder in one go.` };
  if (scanned) return { why: 'scan', text: 'That was a scan. Halfdoor for your computer can read a folder of them by itself while you do something else.' };
  if (seconds >= SLOW) return { why: 'long', text: 'That took a while. Halfdoor for your computer works in the background, so you can close the page and get on.' };
  if (times >= 3) return { why: 'again', text: 'You have used this page a few times. Halfdoor for your computer can do a whole folder at once and keeps the job for next time.' };
  return { why: 'more', text: 'Halfdoor for your computer does more: whole folders and mail, with a larger model that runs on your own computer.' };
}
/** From this many seconds on, the page offers ways to make it shorter. */
export const SLOW = 30;
