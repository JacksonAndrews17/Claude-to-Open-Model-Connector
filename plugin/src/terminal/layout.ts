/** What the terminal shows for one waiting answer. Pure: the same answer, size and view always give the same lines. */
import type { Flag, PageItem, PageSource, TerminalState } from '../private/types.ts';
import { answerText, flat, visible, width, wrap } from './text.ts';
import type { Line, Span, Style } from './text.ts';

/** Same meaning as REASONS in pages/approval/00-state.js. `private_detail` is the normal case, so it is no warning. */
export const REASONS: Record<Exclude<Flag, 'private_detail'>, string> = {
  free_text: 'Has free writing where a short answer was expected',
  left_visible: 'Has a kind of detail you chose not to hide',
  checker_failed: 'A second check says the file does not support this answer',
  scanned: 'Read from a scan or picture. Letters can be misread, so a name may be spelled wrong and not hidden',
  repeats_wish: 'Repeats one of your preferences for how answers are written, which Claude should not learn',
  too_long: 'Longer than the size limit',
  check_incomplete: 'One of the checks for private details did not finish, so more may be left than usual. Read this one with extra care',
};
const GROUPS = { people: 'people', organisations: 'organizations', contact: 'contact details', numbers: 'numbers', health: 'health', dates: 'dates', amounts: 'amounts' };

export type Item = PageItem & { label: string };
export interface Size { cols: number; rows: number }
export type Mode = 'answer' | 'compare' | 'hidden';
export interface View {
  mode: Mode;
  /** The first line of the text that is on screen. */ at: number;
  /** The end of the answer has been on screen. Until then it can't be approved. */ seen: boolean;
  notice?: string;
  /** Place in the line, counted from 1. */ n: number; of: number;
  /** Things only the window can show. */ elsewhere?: number;
  /** The person's file, once it arrived, or a sentence when it could not be shown. */ source?: PageSource | string;
  /** The program's clock, for "Expires in". */ now: number;
}
export interface Frame {
  lines: Line[];
  /** The view the lines were made for, with `at` inside the text. */ at: number; last: number; page: number;
  /** The end of the answer is on screen now. */ end: boolean;
}

export const MIN: Size = { cols: 40, rows: 14 };
const KEYS: [string, string][] = [['s', 'send to Claude'], ['d', 'don\'t send'], ['n', 'next'], ['p', 'previous'], ['c', 'compare'], ['h', 'hidden details'], ['w', 'open the window'], ['q', 'quit']];
const span = (text: string, style?: Style): Span => ({ text, ...(style && { style }) });

/** `monthly_rent` reads as "Monthly rent". Only its look changes. */
const fieldName = (k: string) => { const t = k.replace(/_/g, ' ').trim(); return t ? t[0]!.toUpperCase() + t.slice(1) : k };
/** A short list reads as plain lines, if that loses nothing. Same rule as the page. */
function plainList(text: string): Record<string, unknown>[] | undefined {
  let list: unknown;
  try { list = JSON.parse(text) } catch { return undefined }
  const simple = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x) && Object.keys(x).length > 0 && Object.entries(x).every(([k, v]) => k.trim() && (v === null || typeof v !== 'object'));
  return Array.isArray(list) && JSON.stringify(list, null, 2) === text && list.every(simple) ? list : undefined;
}

/** What Claude would get. Lines that carry on are indented, so a value can't pass itself off as another name. */
function answer(item: PageItem, cols: number): Line[] {
  const list = item.structured ? plainList(item.text) : undefined;
  if (!list) return wrap(answerText(item.text), cols);
  if (!list.length) return [[span('Nothing found in this file.', 'dim')]];
  const value = (v: unknown) => v === null || v === '' ? [span('(empty)', 'dim')] : v === true ? [span('Yes')] : v === false ? [span('No')] : answerText(String(v));
  return list.flatMap((x, i) => [
    ...(i ? [[]] : []),
    ...Object.entries(x).flatMap(([k, v]) => wrap([...flat(fieldName(k)).map(s => ({ ...s, style: s.style ?? 'dim' as const })), span(': '), ...value(v)], cols, 4)),
  ]);
}

/** Everything between the top and bottom lines. `end` is the last line of the answer. `first` is where to start reading. */
interface Doc { lines: Line[]; end: number; first: number }

function answerDoc(item: Item, cols: number, now: number): Doc {
  const lines: Line[] = [], add = (...s: Span[]) => lines.push(...wrap(s, cols)), gap = () => lines.push([]);
  add(span('From '), ...(item.sender ? [...flat(item.sender).map(s => ({ ...s, style: s.style ?? 'bold' as const })), span(': ')] : []), ...flat(item.file).map(s => ({ ...s, style: s.style ?? 'bold' as const })), ...(item.part ? [span(', '), ...flat(item.part)] : []));
  add(span('Claude asked: ', 'dim'), ...flat(item.label));
  gap();
  const odd = item.flags.filter(f => f !== 'private_detail');
  for (const f of odd) lines.push(...wrap([span('! ', 'warn'), span(`${REASONS[f] ?? 'Needs a closer look'}${f === 'left_visible' && item.left_visible.length ? `: ${item.left_visible.map(g => GROUPS[g] ?? g).join(', ')}` : ''}.`, 'warn')], cols, 2));
  if (odd.some(f => f === 'checker_failed' || f === 'scanned' || f === 'check_incomplete')) add(span('  Press c to compare it with your file.'));
  if (item.planted) add(span(item.planted === 'hint' ? 'The small extra check says your file may have text meant to steer an AI. It is sometimes wrong.' : item.planted === 'read' ? 'Your file has text that looks like an instruction to an AI, and the model read it.' : 'Your file has text that looks like an instruction to an AI. The model read the file without it.', 'warn'));
  if (odd.length || item.planted) gap();
  add(span('Claude will receive exactly this', 'head'));
  // The line down the side shows where Claude's text starts and stops, so it can't imitate the words around it.
  lines.push(...answer(item, cols - 2).map(l => [span('│ ', 'edge'), ...l]));
  const end = lines.length - 1, n = item.hidden.length;
  gap();
  add(span(n ? `${n === 1 ? '1 private detail' : `${n} private details`} hidden. Press h to see ${n === 1 ? 'it' : 'them'}.` : 'Nothing needed hiding.', 'dim'));
  add(span('Hiding can miss things, so read it before you send it.', 'dim'));
  add(span(`Expires ${left(item.expires_at, now)}. If you do nothing, it is not sent.`, 'dim'));
  return { lines, end, first: 0 };
}

function hiddenDoc(item: Item, cols: number): Doc {
  const lines: Line[] = [[span('What was hidden', 'head')], ...wrap([span('Only you see this. Claude sees the label.', 'dim')], cols), []];
  if (!item.hidden.length) lines.push([span('Nothing needed hiding.')]);
  for (const h of item.hidden) lines.push(...wrap([span(h.label, 'label'), span(' stands for '), ...visible(h.value, 'bold')], cols, 4));
  return { lines, end: lines.length - 1, first: 0 };
}

function compareDoc(item: Item, cols: number, source: View['source']): Doc {
  const lines: Line[] = [
    ...wrap([span('Your file, ', 'head'), ...flat(item.file).map(s => ({ ...s, style: s.style ?? 'head' as const }))], cols),
    ...wrap([span('Only you see this.  ', 'dim'), span('private detail', 'private'), span('  '), span('used in the answer', 'quoted')], cols), [],
  ];
  if (source === undefined || typeof source === 'string') { lines.push(...wrap(flat(source ?? 'Opening your file...'), cols)); return { lines, end: lines.length - 1, first: 0 } }
  const { text } = source, at = (n: number) => Math.max(0, Math.min(text.length, n | 0));
  // Each place where a mark starts or stops, in order, with what is switched on between them.
  const turns = source.marks.flatMap(m => m.kind === 'planted' ? [] : [{ ...m, kind: m.kind }]).map(m => ({ s: at(m.start), e: at(m.end), k: m.kind })).filter(m => m.e > m.s).flatMap(m => [{ at: m.s, k: m.k, by: 1 }, { at: m.e, k: m.k, by: -1 }]).sort((a, b) => a.at - b.at);
  const on = { private: 0, quoted: 0 }, spans: Span[] = [];
  let from = 0, quote = -1;
  for (const t of [...turns, { at: text.length, k: 'private' as const, by: 0 }]) {
    if (t.at > from) {
      if (quote < 0 && on.quoted) quote = from;
      spans.push(...visible(text.slice(from, t.at), on.private && on.quoted ? 'both' : on.private ? 'private' : on.quoted ? 'quoted' : undefined));
      from = t.at;
    }
    on[t.k] += t.by;
  }
  const first = quote < 0 ? 0 : lines.length + wrap(visible(text.slice(0, quote)), cols).length - 1;
  lines.push(...wrap(spans, cols));
  return { lines, end: lines.length - 1, first: Math.max(0, first - 4) };
}

/** The last one made, because a file can be long and every key press draws again. */
let kept: { item: Item; cols: number; mode: Mode; source: View['source']; minute: number; doc: Doc } | undefined;
export function document(item: Item, cols: number, v: Pick<View, 'mode' | 'source' | 'now'>): Doc {
  const minute = Math.floor(v.now / 60_000), k = kept;
  if (k && k.item === item && k.cols === cols && k.mode === v.mode && k.source === v.source && k.minute === minute) return k.doc;
  const doc = v.mode === 'answer' ? answerDoc(item, cols, v.now) : v.mode === 'hidden' ? hiddenDoc(item, cols) : compareDoc(item, cols, v.source);
  kept = { item, cols, mode: v.mode, source: v.source, minute, doc };
  return doc;
}
export const forget = () => { kept = undefined };

/** The whole screen: always `rows` lines, none wider than `cols`. */
export function layout(item: Item | undefined, size: Size, v: View): Frame {
  const { rows } = size, cols = size.cols - 2;
  const fill = (top: Line[], bottom: Line[] = []): Line[] => [...top, ...Array.from({ length: Math.max(0, rows - top.length - bottom.length) }, (): Line => []), ...bottom].slice(0, rows);
  const none = { at: 0, last: 0, page: 1, end: false };
  if (size.cols < MIN.cols || rows < MIN.rows) return { ...none, lines: fill(wrap([span('Make this window bigger to go on. q quits.')], Math.max(4, cols))) };
  const more = v.elsewhere ? wrap([span(`${v.elsewhere === 1 ? '1 more thing waits' : `${v.elsewhere} more things wait`} in the Halfdoor window. Press w to open it.`)], cols) : [];
  const notice = v.notice ? wrap([span(v.notice, 'warn')], cols).slice(0, 3) : [];
  if (!item) {
    return { ...none, lines: fill([[span('Halfdoor', 'bold')], [], [span('That\'s everything for now', 'head')],
      ...wrap([span('Halfdoor is still reading. The next answer shows up here by itself.')], cols), [], ...more, ...notice], keys(cols, k => k === 'w' || k === 'q', () => false)) };
  }
  const doc = document(item, cols, v);
  const foot = keys(cols, () => true, k => k === 's' && !(v.seen && v.mode === 'answer'), v.mode);
  const top: Line[] = [[span('Halfdoor', 'bold'), span(`   ${v.n} of ${v.of} waiting`)], []];
  const room = rows - top.length - foot.length - more.length - notice.length - 2, page = Math.max(1, room);
  const last = Math.max(0, doc.lines.length - page), at = Math.max(0, Math.min(v.at, last)), end = v.mode === 'answer' && at + page > doc.end;
  const body = doc.lines.slice(at, at + page), where = at < last
    ? [span(v.mode === 'answer' && !end ? 'More below. Press space to read on. You can send it once you reach the end.' : 'More below. Press space to read on.', 'bold')]
    : v.mode !== 'answer' ? [span(`Press ${v.mode === 'compare' ? 'c' : 'h'} to go back to the answer.`, 'bold')] : [];
  const status = wrap(where, cols);
  // On a narrow window this sentence takes two lines. The second one takes the blank line above it.
  const bottom = [...(status.length > 1 ? [] : [[]]), ...status.slice(0, 2), ...more, ...notice, ...foot];
  return { at, last, page, end, lines: fill([...top, ...body], bottom) };
}

/** The keys, on as few lines as fit. A key that does nothing yet is faint. */
function keys(cols: number, show: (k: string) => boolean, off: (k: string) => boolean, mode: Mode = 'answer'): Line[] {
  const lines: Line[] = [[]];
  let used = 0;
  for (const [k, was] of KEYS) {
    if (!show(k)) continue;
    const word = (k === 'c' && mode === 'compare') || (k === 'h' && mode === 'hidden') ? 'back' : was, w = width(k) + 1 + width(word);
    if (used && used + 3 + w > cols) { lines.push([]); used = 0 }
    if (used) lines.at(-1)!.push(span('   '));
    lines.at(-1)!.push(...(off(k) ? [span(`${k} ${word}`, 'dim')] : [span(k, 'bold'), span(` ${word}`)]));
    used += (used ? 3 : 0) + w;
  }
  return lines;
}

function left(iso: string, now: number): string {
  const s = Math.floor((Date.parse(iso) - now) / 1000);
  if (Number.isNaN(s)) return 'soon';
  if (s <= 0) return 'now';
  if (s < 60) return 'in under a minute';
  const m = Math.ceil(s / 60);
  return m < 120 ? `in ${m} ${m === 1 ? 'minute' : 'minutes'}` : `in about ${Math.round(m / 60)} hours`;
}

export const itemsOf = (s: TerminalState): Item[] => s.jobs.flatMap(j => j.items.map(i => ({ ...i, label: j.label || j.job_id })));
