/** From counts to a suggestion. Every number that is a judgment and not a measurement is in this file, and all of them are first guesses. */
import { WORK_KINDS } from '../contract/index.ts';
import type { KindScore, WorkKind } from '../contract/index.ts';

/** `good` needs this many right. Never below our own pass mark for that kind, so nothing is suggested that we would fail ourselves. Of 20 tasks that is 18, and 19 for copying: a wrong amount or date looks just like a right one. */
const GOOD: Readonly<Record<WorkKind, number>> = { copy: 0.95, sort: 0.9, judge: 0.9, write: 0.9, check: 0.9 };
/** And the low end of the range has to be here, so a few lucky answers are not enough. */
const GOOD_LOW = 0.69;
/** Below this, somebody else is likely to do it better. */
const WEAK = 0.6;
/** So many answers the person marked before they count for more than a check or a test. */
export const MARKS_NEEDED = 10;

/** What a model of a size may do before anyone has tried it: `up_to` is billions of parameters. */
const GUESS: readonly { up_to: number; right: Record<WorkKind, number> }[] = [
  { up_to: 3, right: { copy: 0.7, sort: 0.7, judge: 0.5, write: 0.4, check: 0.5 } },
  { up_to: 8, right: { copy: 0.8, sort: 0.8, judge: 0.6, write: 0.5, check: 0.6 } },
  { up_to: 20, right: { copy: 0.85, sort: 0.85, judge: 0.7, write: 0.65, check: 0.7 } },
  { up_to: 60, right: { copy: 0.9, sort: 0.9, judge: 0.8, write: 0.8, check: 0.8 } },
  { up_to: Infinity, right: { copy: 0.92, sort: 0.92, judge: 0.85, write: 0.85, check: 0.85 } },
];
/** How far off a guess may be, either way. */
const UNSURE = 0.3, UNKNOWN = { right: 0.6, low: 0.1, high: 0.95 };

/** Seconds for one task of the short check, for each GB of model: quick and slow. From a few runs on one laptop. */
const PACE = [0.3, 1.5] as const;
export const minutesFor = (bytes: number, tasks: number): { from: number; to: number } => {
  const [from, to] = PACE.map(s => Math.max(1, Math.round(s * bytes / 1e9 * tasks / 60)));
  return { from: from!, to: Math.max(to!, from! + 1) };
};

const round = (n: number) => Math.round(n * 1000) / 1000;
/** Wilson's range: where the true share is likely to be (95%), which stays wide while there are few answers. */
export function range(right: number, of: number): { low: number; high: number } {
  const z = 1.96, p = right / of, d = 1 + z * z / of, mid = p + z * z / (2 * of), side = z * Math.sqrt(p * (1 - p) / of + z * z / (4 * of * of));
  return { low: round(Math.max(0, (mid - side) / d)), high: round(Math.min(1, (mid + side) / d)) };
}

export interface Tally { right: number; of: number; /** Where our pass mark is not the plain share, as for judging. */ share?: number; /** How many averages `share` is made of. The range then rests on these, because many answers to one question say less than they seem to. */ groups?: number; /** What the share alone doesn't show. */ note?: string; /** Day of the last one. */ when?: string }
export function measured(kind: WorkKind, basis: Exclude<KindScore['basis'], 'guess'>, t: Tally): KindScore {
  const right = round(t.share ?? t.right / t.of), n = t.groups ?? t.of, r = range(right * n, n);
  return { kind, right, ...r, basis, tasks: t.of, ...(t.when && { when: t.when }), ...(t.note && { note: t.note }), suggestion: right < WEAK ? 'better_elsewhere' : right >= GOOD[kind] && r.low >= GOOD_LOW ? 'good' : 'check_more' };
}
/** Always `not_tried`: a size alone is no reason to keep work away from a model. */
export function guess(kind: WorkKind, billions: number | undefined): KindScore {
  const right = billions === undefined ? undefined : GUESS.find(g => billions < g.up_to)!.right[kind];
  return { kind, ...(right === undefined ? UNKNOWN : { right, low: round(Math.max(0.05, right - UNSURE)), high: round(Math.min(0.98, right + UNSURE)) }), basis: 'guess', tasks: 0, suggestion: 'not_tried' };
}
export const KINDS = WORK_KINDS;
