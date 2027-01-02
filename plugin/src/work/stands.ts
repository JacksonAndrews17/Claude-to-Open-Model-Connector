/**
 * Whether what a model wrote down stands in the file, by what it means: 2026-11-17 for "17 November 2026", 1200 for
 * "£1,200.00", 14:00 for "2pm". Where the file itself can be read in two ways, such as 03/04/2026, it says so.
 */
import type { Found as Doubtful } from './code.ts';
import type { DateOrder } from '../core/region.ts';
import { fitsMoney, moneyIn, someMoney } from './money.ts';
import type { Money } from './money.ts';
import { ONES, TENS, around, plain, standsIn, toNumber } from './values.ts';

/** `why` is a sentence for the person, when it is unclear. */
export type Stands = { is: 'yes' | 'no' } | { is: 'unclear'; why: string };
const YES: Stands = { is: 'yes' }, NO: Stands = { is: 'no' };

interface Day { y?: number; /** The year has two digits. */ short?: boolean; m: number; d?: number }
/** One date, time or amount in a text, with every way to read it. */
interface Found<T> { at: number; end: number; as: string; reads: T[]; /** A second guess at the same words. */ guess?: true }
interface Time { /** Minutes since midnight. */ min: number; /** Twelve hours later or earlier, when nothing says which half of the day. */ other?: number }
interface Amount { n: number; /** "1.200" is 1.2 in one country and 1200 in another. */ other?: number; money: Money }

/** Month names as people write them in the languages Halfdoor is likely to meet. A name that means two months is left out. */
const MONTHS = (() => {
  const all = new Map<string, number>();
  for (const l of ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'sv', 'da', 'nb', 'pl']) for (let m = 1; m <= 12; m++) for (const long of [true, false]) for (const day of [true, false]) {
    const w = new Intl.DateTimeFormat(l, { month: long ? 'long' : 'short', ...(day && { day: 'numeric' as const }), timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2026, m - 1, 5))).find(p => p.type === 'month')?.value, name = plain(w);
    if (/^\p{L}{3,}$/u.test(name)) all.set(name, [undefined, m].includes(all.get(name)) ? m : 0);
  }
  all.set('sept', 9);
  return all;
})();
const month = (w: string) => MONTHS.get(plain(w)) || undefined;
const real = (r: Day) => r.m >= 1 && r.m <= 12 && (r.d === undefined || (r.d >= 1 && r.d <= new Date(Date.UTC(r.y && !r.short ? r.y : 2024, r.m, 0)).getUTCDate()));

const TH = '(?:st|nd|rd|th|er|[.º°])?', AND = '\\s*(?:[-–—,&/]|to|and|until|bis|und|et|y|e)\\s*', OF = '(?:of |de |di |the )?';
const ISO = /(?<![\d-])(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)/gu, NUMERIC = /(?<![\d/.-])(\d{1,2})([-/.] ?)(\d{1,2})\2(\d{4}|\d{2})(?!\d|[-/.]\d)/gu;
const DAY_FIRST = new RegExp(`(?<![\\d.,:/])(?:(\\d{1,2})${TH}${AND})?(\\d{1,2})${TH}[\\s-]*${OF}(\\p{L}{3,12})\\.?(?:(,?\\s*(?:de |del )?|-)([’']?\\d{2}(?:\\d{2})?)(?![\\d:]))?`, 'giu');
const MONTH_FIRST = new RegExp(`(?<!\\p{L})(\\p{L}{3,12})\\.?[\\s-]+(?:the )?(\\d{1,2})(?!\\d)${TH}(?:${AND}(\\d{1,2})(?!\\d)${TH})?(?:,?\\s+(\\d{4})(?!\\d)|-(\\d{4}|\\d{2})(?!\\d))?`, 'giu');
const MONTH_ONLY = /(?<!\p{L})(\p{L}{3,12})\.?,?[\s-]+(?:de |del )?(\d{4})(?!\d)/giu, MONTH_NUMBER = /(?<![\d/.-])(?:(\d{4})-(\d{2})|(\d{1,2})\/(\d{4}))(?![\d/-])/gu, NO_YEAR = /(?<![\d/.-])(\d{1,2})\/(\d{1,2})(?![\d/%])/gu;

function days(s: string): Found<Day>[] {
  const out: Found<Day>[] = [];
  const add = (m: RegExpMatchArray, reads: Day[], guess = false) => { const ok = reads.filter(real).filter((r, k, all) => all.findIndex(x => x.d === r.d && x.m === r.m && x.y === r.y) === k); if (ok.length) out.push({ at: m.index!, end: m.index! + m[0].length, as: m[0].trim(), reads: ok, ...(guess && { guess: true as const }) }) };
  const year = (w: string | undefined): Pick<Day, 'y' | 'short'> => { const t = w?.replace(/\D/g, ''); return t ? { y: Number(t), ...(t.length === 2 && { short: true }) } : {} };
  for (const m of s.matchAll(ISO)) add(m, [{ y: +m[1]!, m: +m[3]!, d: +m[4]! }]);
  for (const m of s.matchAll(NUMERIC)) add(m, [{ ...year(m[4]), m: +m[3]!, d: +m[1]! }, { ...year(m[4]), m: +m[1]!, d: +m[3]! }]);
  for (const m of s.matchAll(DAY_FIRST)) {
    const mo = month(m[3]!); if (!mo) continue;
    // In "17 November 26" the 26 may be a year.
    const unsure = m[5]?.length === 2 && m[4] !== '-';
    for (const d of [m[1], m[2]]) if (d) { add(m, [{ ...year(m[5]), m: mo, d: +d }]); if (unsure) add(m, [{ m: mo, d: +d }], true) }
  }
  for (const m of s.matchAll(MONTH_FIRST)) { const mo = month(m[1]!); if (mo) for (const d of [m[2], m[3]]) if (d) add(m, [{ ...year(m[4] ?? m[5]), m: mo, d: +d }]) }
  for (const m of s.matchAll(MONTH_ONLY)) { const mo = month(m[1]!); if (mo) add(m, [{ y: +m[2]!, m: mo }]) }
  for (const m of s.matchAll(MONTH_NUMBER)) add(m, [m[1] ? { y: +m[1], m: +m[2]! } : { y: +m[4]!, m: +m[3]! }]);
  for (const m of s.matchAll(NO_YEAR)) add(m, [{ m: +m[2]!, d: +m[1]! }, { m: +m[1]!, d: +m[2]! }]);
  return out;
}

const HALF = '\\s?([ap])\\.?\\s?m(?![\\p{L}\\d])';
const CLOCK_12 = new RegExp(`(?<![\\d:.,/£$€-])(?:(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:[-–—]|to|and|until)\\s*)?(\\d{1,2})(?:[:.](\\d{2})(?::\\d{2})?)?${HALF}`, 'giu');
const CLOCK = /(?<![\d:.,/])(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?![\d:])(?!\s?[ap]\.?\s?m(?!\p{L}))/giu, CLOCK_24 = /(?<![\d:.,/])(?:(\d{1,2})\s?(?:uhr|h)(?![\p{L}\d])|(\d{1,2})h(\d{2})(?!\d)|(\d{1,2})[.](\d{2})\s?(?:uhr|hrs?|hours)(?!\p{L})|(\d{2})(\d{2})\s?(?:uhr|hrs?|hours|h)(?!\p{L}))/giu;
const DOTTED = /(?<=(?<!\p{L})(?:at|from|until|till|by|um|ab|bis|kl)\.?\s{1,3})(\d{1,2})\.(\d{2})(?![\d.,%]|\s?[ap]\.?\s?m(?!\p{L}))/giu, O_CLOCK = /(?<!\d)(\d{1,2})\s?o[’']?\s?clock/giu, PAST = new RegExp(`(half|quarter) (past|to) (?:(${ONES.slice(1, 13).join('|')})|(\\d{1,2}))(?![\\p{L}\\d:])`, 'giu'), NOON = /(?<!\p{L})(noon|midday|midnight)(?!\p{L})/giu;

function times(s: string): Found<Time>[] {
  const out: Found<Time>[] = [];
  const add = (m: RegExpMatchArray, h: number, min: number, both = false) => { if (h < 24 && min < 60) out.push({ at: m.index!, end: m.index! + m[0].length, as: m[0].trim(), reads: [{ min: h * 60 + min, ...(both && h > 0 && h <= 12 && { other: ((h + 12) % 24) * 60 + min }) }] }) };
  for (const m of s.matchAll(CLOCK_12)) {
    const late = /p/i.test(m[5]!) ? 12 : 0, h = +m[3]!; if (h < 1 || h > 12) continue;
    add(m, h % 12 + late, +(m[4] ?? 0));
    // "2-4pm" begins at 14:00, and "11-1pm" in the morning.
    if (m[1] && +m[1] >= 1 && +m[1] <= 12) add(m, +m[1] % 12 + (+m[1] % 12 <= h % 12 ? late : 12 - late), +(m[2] ?? 0));
  }
  for (const m of s.matchAll(CLOCK)) add(m, +m[1]!, +m[2]!, !/^0/.test(m[1]!));
  for (const m of s.matchAll(CLOCK_24)) add(m, +(m[1] ?? m[2] ?? m[4] ?? m[6])!, +(m[3] ?? m[5] ?? m[7] ?? 0));
  for (const m of s.matchAll(DOTTED)) add(m, +m[1]!, +m[2]!, true);
  for (const m of s.matchAll(O_CLOCK)) add(m, +m[1]!, 0, true);
  for (const m of s.matchAll(PAST)) {
    const h = m[3] ? ONES.indexOf(m[3].toLowerCase()) : +m[4]!, by = (/^h/i.test(m[1]!) ? 30 : 15) * (/^to$/i.test(m[2]!) ? -1 : 1), t = h * 60 + by;
    if (h >= 1 && h <= 12) add(m, Math.floor(t / 60), (t + 60) % 60, true);
  }
  for (const m of s.matchAll(NOON)) add(m, /^midn/i.test(m[1]!) ? 0 : 12, 0);
  return out;
}

const NONE: Money = { named: new Set(), open: [], rest: '' };
const NUMBER = /\d(?:[\d.,'’]*\d)?/g, SPACED = /(?<![\d.,])\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?(?![\d.,]*\d)/g;
const WORDS = new RegExp(`(?<!\\p{L})(?:(${TENS.join('|')})(?:[- ](${ONES.slice(1, 10).join('|')}))?|(${ONES.join('|')}))(?!\\p{L})`, 'giu');
const TIMES: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };

function amounts(s: string): Found<Amount>[] {
  const out: Found<Amount>[] = [], known = new Map<string, Money>([['', NONE]]), beside = (w: string) => { let m = known.get(w); if (!m) known.set(w, m = moneyIn(w)); return m };
  for (const m of [...s.matchAll(NUMBER), ...s.matchAll(SPACED)]) {
    const n = toNumber(m[0]); if (n === undefined) continue;
    const at = m.index!, before = /((?:(?<!\p{L})\p{L}{1,3})?\p{Sc}|(?<!\p{L})\p{L}{1,3}\.?)\s?$/u.exec(s.slice(Math.max(0, at - 6), at))?.[1] ?? '', rest = s.slice(at + m[0].length, at + m[0].length + 24);
    const more = /^\s?(thousand|million|billion|k|mn?|bn)(?!\p{L})/iu.exec(rest), by = more && (more[1]!.length > 3 || /\p{Sc}/u.test(before)) ? TIMES[more[1]!.toLowerCase()]! : 1;
    const after = /^\s?(\p{Sc}|\p{L}+(?: \p{L}+)?)/u.exec(by === 1 ? rest : rest.slice(more![0].length))?.[1] ?? '', money = [before, /^R$/.test(before) ? `${before} 1` : '', after].map(beside).find(someMoney) ?? NONE;
    const other = /^[1-9]\d{0,2}[.,]\d{3}$/.test(m[0]) ? (m[0].includes('.') ? n * 1000 : n / 1000) : undefined, end = at + m[0].length + (by === 1 ? 0 : more![0].length);
    const put = (k: number, two?: number) => out.push({ at, end, as: s.slice(at, end), reads: [{ n: k, ...(two !== undefined && { other: two }), money }] });
    put(Number((n * by).toPrecision(15)), by === 1 ? other : undefined);
    if (/^\s?%/.test(rest)) put(Number((n / 100).toPrecision(15)));
  }
  return out;
}

const inWords = (d: Day) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, d.m - 1, d.d ?? 1)));
/** The number a match of WORDS says. */
const counted = (m: unknown[]): number => { const at = (list: string[], k: number) => list.indexOf(String(m[k]).toLowerCase()); return m[3] ? at(ONES, 3) : (at(TENS, 1) + 2) * 10 + (m[2] ? at(ONES, 2) : 0) };
/** Each number the same way, however it is written, and the words as `plain` has them. */
const level = (s: string) => ` ${plain(s.replace(WORDS, (...m) => String(counted(m))).replace(/\p{Sc}/gu, x => ` ${around(x)} `).replace(NUMBER, x => { const n = toNumber(x); return n === undefined ? x : String(n).replace('.', 'p') }))} `;
/** Words that may stand between dates and times without saying anything of their own. */
const LITTLE = /^(?:at|on|from|to|until|till|and|by|the|of|t|z|um|uhr|bis|am|le|el)$/;
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** What the file's own dates say about the order of day and month: 17/11/2026 has the day first. `mixed` when they disagree. */
export function orderIn(text: string): DateOrder | 'mixed' | undefined {
  const seen = new Set<DateOrder>();
  for (const m of text.normalize('NFKC').matchAll(NUMERIC)) {
    const a = +m[1]!, b = +m[3]!;
    // Short ones with dashes can be a bank's sort code or a part number.
    if (m[4]!.length === 2 && !m[2]!.startsWith('/')) continue;
    if (a > 12 && a <= 31 && b >= 1 && b <= 12) seen.add('day'); else if (b > 12 && b <= 31 && a >= 1 && a <= 12) seen.add('month');
  }
  return seen.size > 1 ? 'mixed' : [...seen][0];
}
/** The order to read a file in: its own, or else the usual one. */
export const orderFor = (own: DateOrder | 'mixed' | undefined, usual: DateOrder | undefined): DateOrder | undefined => own === 'mixed' ? undefined : own ?? usual;

/** Reads a text once, for many values. `order` settles dates such as 03/04/2026. */
export function standing(text: string, order?: DateOrder): (v: unknown) => Stands {
  const s = text.normalize('NFKC'), literal = standsIn(text), once = <T>(make: () => T) => { let x: T | undefined; return () => x ??= make() };
  const allDays = once(() => days(s)), allTimes = once(() => times(s)), allAmounts = once(() => amounts(s)), flat = once(() => level(s)), money = once(() => moneyIn(s));
  const counts = once(() => new Set([...[...s.matchAll(WORDS)].map(counted), ...allDays().flatMap(d => d.reads.flatMap(r => r.y !== undefined && !r.short ? [r.y] : []))]));
  const years = once(() => new Set((s.match(/(?<!\d)(?:19|20)\d\d(?!\d)/g) ?? []).map(Number)));

  const likely = (f: Found<Day>): Found<Day> => order && f.reads.length > 1 ? { ...f, reads: [f.reads[order === 'day' ? 0 : 1]!] } : f;
  function day(v: Found<Day>): Stands {
    const first = order ? fits(likely(v), likely) : NO;
    if (first.is === 'yes') return YES;
    const open = fits(v, f => f);
    // It is there in the other order only, or has no year.
    if (first.is === 'unclear' || !order || open.is === 'no') return first.is === 'unclear' ? first : open;
    const o = allDays().find(f => f.reads.length > 1 && v.reads.some(r => f.reads.some(q => q.m === r.m && q.d === r.d)));
    return o ? { is: 'unclear', why: `The file says "${o.as}", which is more likely ${inWords(likely(o).reads[0]!)}.` } : { is: 'unclear', why: 'The answer could be two dates.' };
  }
  function fits(v: Found<Day>, as: (f: Found<Day>) => Found<Day>): Stands {
    let best = NO;
    for (const o of allDays().map(as)) for (const r of v.reads) for (const q of o.reads) {
      if (r.m !== q.m || (r.d !== undefined && r.d !== q.d)) continue;
      if (r.y !== undefined && q.y !== undefined && (r.short || q.short ? r.y % 100 !== q.y % 100 : r.y !== q.y)) continue;
      const year = r.y === undefined || q.y !== undefined || (years().size === 1 && years().has(r.y));
      // Two ways to read both, in the same order, is the same thing copied.
      const one = (v.reads.length === 1 && o.reads.length === 1) || (v.reads.length === o.reads.length && v.reads.every((x, k) => x.m === o.reads[k]!.m && x.d === o.reads[k]!.d));
      if (one && year) return YES;
      best = { is: 'unclear', why: one ? `The file says "${o.as}" without a year.` : o.reads.length > 1 ? `The file says "${o.as}", which could be two dates.` : `The file says "${o.as}", and the answer could be two dates.` };
    }
    return best;
  }
  function time(v: Found<Time>): Stands {
    const a = v.reads[0]!; let best = NO;
    for (const o of allTimes()) {
      const b = o.reads[0]!;
      if (a.min === b.min && (a.other === undefined || b.other !== undefined || a.min >= 720 === b.min >= 720)) return YES;
      if (a.min === b.other || a.other === b.min) best = { is: 'unclear', why: `The file says "${o.as}", and it is not clear if that is morning or afternoon.` };
    }
    return best;
  }
  function amount(a: Amount): Stands {
    let best = NO; const n = Math.abs(a.n);
    for (const o of allAmounts()) {
      const b = o.reads[0]!;
      // Without money beside it, the file has to name it somewhere. Money it never names was made up.
      if (someMoney(a.money) && !fitsMoney(a.money, someMoney(b.money) ? b.money : money(), money())) continue;
      if (Math.abs(n - b.n) < 1e-9) return YES;
      if (b.other !== undefined && Math.abs(n - b.other) < 1e-9 || (a.other !== undefined && Math.abs(a.other - b.n) < 1e-9)) best = { is: 'unclear', why: `The file says "${o.as}", and the answer reads that as another amount than it may be.` };
    }
    return best;
  }

  return v => {
    if (literal(v) && !(typeof v === 'string' && /\p{Sc}/u.test(v) && !plain(v))) return YES;
    if (typeof v === 'number') return counts().has(Math.abs(v)) ? YES : amount({ n: v, money: NONE });
    if (typeof v !== 'string' || v.length > 500) return NO;
    // Only a currency, such as GBP where the file has £.
    const m = v.length <= 40 && !/\d/.test(v) ? moneyIn(v) : NONE;
    if (someMoney(m) && !plain(m.rest)) return fitsMoney(m, money(), money()) ? YES : NO;
    if (!/\d|noon|midday|midnight/i.test(v)) return NO;
    if (flat().includes(level(v))) return YES;
    const t = v.normalize('NFKC').trim();
    if (t.length > 120) return NO;
    // All dates and times in it have to stand in the file, and nothing else may be left.
    const ds: Found<Day>[] = [], ts: Found<Time>[] = [];
    let left = t;
    const take = <T>(from: (x: string) => Found<T>[], to: Found<T>[]) => {
      let at = -1, end = -1;
      // "17-19 November 2026" is two dates in the same words.
      for (const f of from(left).filter(x => !x.guess).sort((a, b) => a.at - b.at || b.end - a.end)) if (f.at >= end || (f.at === at && f.end === end)) { to.push(f); at = f.at; end = f.end }
      for (const f of to) left = left.slice(0, f.at) + ' '.repeat(f.end - f.at) + left.slice(f.end);
    };
    take(days, ds); take(times, ts);
    if (ds.length || ts.length) {
      const words = plain(left).split(' ').filter(w => w && !LITTLE.test(w)), on = new Set(ds.flatMap(f => f.reads.map(r => r.d && r.y && !r.short ? WEEK[new Date(Date.UTC(r.y, r.m - 1, r.d)).getUTCDay()]! : '')).filter(Boolean));
      if (words.every(w => w.length >= 3 && [...on].some(x => x.startsWith(w)))) {
        const all = [...ds.map(day), ...ts.map(time)];
        return all.find(x => x.is === 'no') ?? all.find(x => x.is === 'unclear') ?? YES;
      }
    }
    const its = amounts(t), one = its[0];
    const beside = one ? `${t.slice(0, one.at)} ${t.slice(one.end)}` : '';
    // Only an amount, with nothing but its money beside it.
    if (one && its.every(x => x.at === one.at) && /^[\s\p{P}]*$/u.test(moneyIn(beside).rest.replace(/%/g, ''))) return amount({ ...one.reads[0]!, money: moneyIn(beside) });
    return NO;
  };
}

/** What to tell the person about a value that is not in the file, or may not be. */
export const missing = (s: Stands, field: string, value: string, row: number): Doubtful[] => s.is === 'yes' ? [] : s.is === 'unclear'
  ? [{ row, code: 'unreadable_value', why: `${field} says ${value}. ${s.why}` }] : [{ row, code: 'not_in_file', why: `${field} says ${value}, and that does not stand in the file.` }];
