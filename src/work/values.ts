/** Reads numbers and dates as people write them. What can be read in two ways is not read at all: a wrong guess would look as sure as a right answer. */

import type { DateOrder } from '../core/region.ts';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** One number, such as 1200, "£1,200.50", "1.200,50 EUR", "(45)" for minus 45, or "12 %". */
export function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string' || v.length > 60) return undefined;
  const found = v.normalize('NFKC').replace(/[\u2212\u2013]/g, '-').match(/\d(?:[\d.,'’ ]*\d)?/g);
  if (found?.length !== 1) return undefined;
  const s = v.normalize('NFKC').replace(/[\u2212\u2013]/g, '-'), at = s.indexOf(found[0]!), before = s.slice(0, at), after = s.slice(at + found[0]!.length);
  // "12/03", "A12" and "12b" are not amounts. "GBP 12", "12 EUR" and "12%" are.
  if (/[/\p{L}]$/u.test(before) || /^[/]|^\p{L}(?!\p{L}{1,2}(?!\p{L}))/u.test(after)) return undefined;
  let d = found[0]!.replace(/['’ ]/g, '');
  const dot = d.lastIndexOf('.'), comma = d.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) d = dot > comma ? d.replaceAll(',', '') : d.replaceAll('.', '').replace(',', '.');
  else if (comma >= 0) d = /^\d{1,3}(?:,\d{3})+$/.test(d) ? d.replaceAll(',', '') : /^\d+,\d{1,2}$/.test(d) ? d.replace(',', '.') : 'no';
  else if ((d.match(/\./g)?.length ?? 0) > 1) d = /^\d{1,3}(?:\.\d{3})+$/.test(d) ? d.replaceAll('.', '') : 'no';
  const n = Number(d);
  if (!Number.isFinite(n)) return undefined;
  return /-\s*\p{Sc}?\s*$/u.test(before) || (/\(\s*\p{Sc}?\s*$/u.test(before) && /^\s*\)/.test(after)) ? -n : n;
}

/** A calendar date as days since 1970. "03/04/2026" could be March or April, so it gives nothing unless `order` is known. */
export function toDay(v: unknown, order?: DateOrder): number | undefined {
  if (typeof v !== 'string' || v.length > 60) return undefined;
  const s = v.normalize('NFKC').trim().toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1');
  const make = (y: number, m: number, d: number) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return y > 999 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / 86_400_000 : undefined;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:t.*)?$/.exec(s);
  if (m) return make(+m[1]!, +m[2]!, +m[3]!);
  m = /^(?:\p{L}+,? )?(\d{1,2})[ -](?:of )?(\p{L}{3,9})\.?,?[ -](\d{4})$/u.exec(s);
  const month = (w: string) => { const n = MONTHS.indexOf(w.slice(0, 3)); return n >= 0 && new RegExp(`^(?:${MONTHS[n]}|january|february|march|april|june|july|august|sept|september|october|november|december)$`).test(w) ? n + 1 : 0 };
  if (m) return make(+m[3]!, month(m[2]!), +m[1]!);
  m = /^(?:\p{L}+, )?(\p{L}{3,9})\.? (\d{1,2}),? (\d{4})$/u.exec(s);
  if (m) return make(+m[3]!, month(m[1]!), +m[2]!);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (m) { const a = +m[1]!, b = +m[2]!; return a === b || b > 12 ? make(+m[3]!, a, b) : a > 12 ? make(+m[3]!, b, a) : order && make(+m[3]!, order === 'day' ? b : a, order === 'day' ? a : b) }
  return undefined;
}

/** Whole days, or whole months or years that have passed. */
export function between(from: number, to: number, unit: 'days' | 'months' | 'years'): number {
  if (unit === 'days') return to - from;
  if (to < from) return -between(to, from, unit) || 0;
  const a = new Date(from * 86_400_000), b = new Date(to * 86_400_000);
  const last = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < Math.min(a.getUTCDate(), last) ? 1 : 0);
  return unit === 'months' ? months : Math.trunc(months / 12);
}

/** For comparing text: capitals, accents, spacing and punctuation don't count. */
export const plain = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  .normalize('NFKD').replace(/\p{M}|\p{Cf}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Whether a value stands in a text. A number counts in any way it can be written. */
export function standsIn(text: string): (v: unknown) => boolean {
  const all = ` ${plain(text)} `, tight = all.replaceAll(' ', '');
  let numbers: Set<number> | undefined;
  return v => {
    if (typeof v === 'number') {
      numbers ??= new Set((text.normalize('NFKC').match(/\d(?:[\d.,'’]*\d)?/g) ?? []).map(toNumber).filter(n => n !== undefined));
      return numbers.has(Math.abs(v));
    }
    const p = plain(v);
    // Without spaces too, because a PDF can split a word. Not for short ones, which would turn up by chance.
    return !p || all.includes(` ${p} `) || (p.length >= 8 && tight.includes(p.replaceAll(' ', '')));
  };
}

const MONEY: Record<string, string> = { '£': 'gbp', gbp: 'gbp', pound: 'gbp', pounds: 'gbp', '€': 'eur', eur: 'eur', euro: 'eur', euros: 'eur', $: 'usd', usd: 'usd', '¥': 'jpy', jpy: 'jpy', yen: 'jpy' };
/** The words around a number, so that "Flat 12" is not taken for "House 12", nor 12 EUR for 12 USD. A sign and a code for the same money are one. */
export function around(v: unknown): string {
  if (typeof v !== 'string') return '';
  return (v.normalize('NFKC').toLowerCase().match(/\p{L}+|\p{Sc}/gu) ?? []).map(w => MONEY[w] ?? w).join(' ');
}
export const coin = (s: string) => Object.values(MONEY).includes(s) || /^\p{Sc}$|^(?:chf|cad|aud|nzd|sek|nok|dkk|pln|czk|huf|ron|inr|cny|hkd|sgd|aed|zar|try|brl|mxn)$/u.test(s);
/** Two amounts in different money can't be put in order. */
export const otherMoney = (a: unknown, b: unknown): boolean => { const x = around(a), y = around(b); return x !== y && coin(x) && coin(y) };

/** Whether two values say the same: as numbers, as dates, or as text where capitals, accents and punctuation don't count. */
export function same(a: unknown, b: unknown, within = 0, order?: DateOrder): boolean {
  if (plain(a) === plain(b) && plain(a) !== '') return true;
  const n = toNumber(a), m = toNumber(b);
  if (n !== undefined && m !== undefined) { const x = around(a), y = around(b); return (!x || !y || x === y) && Math.abs(n - m) <= within + 1e-9 }
  const d = toDay(a, order), e = toDay(b, order);
  return d !== undefined && d === e;
}
/** The same for everything that says the same, to group rows by. '' when nothing is there. */
export function keyOf(v: unknown, order?: DateOrder): string {
  const n = toNumber(v), w = around(v);
  return n !== undefined && (!w || coin(w)) ? String(n) : n === undefined && toDay(v, order) !== undefined ? `day ${toDay(v, order)}` : plain(v);
}

/** Whether there is a value. Models also write it out when they found nothing. */
export const stated = (v: unknown): boolean => !/^(?:|n a|null|unknown|not (?:stated|given|specified|mentioned|found|available|provided))$/.test(plain(v));
export function toYes(v: unknown): boolean | undefined {
  const p = plain(v);
  return v === true || /^(?:yes|y|true)$/.test(p) ? true : v === false || /^(?:no|n|false)$/.test(p) ? false : undefined;
}

export type Unit = 'days' | 'weeks' | 'months' | 'years';
export const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
export const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** A length of time such as 30, "30 days", "three (3) months" or "a year". Its own unit beats `unit`. Working days need a calendar of holidays, so they are not read. */
export function toSpan(v: unknown, unit: Unit): { n: number; unit: Unit } | undefined {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 10_000 ? { n: v, unit } : undefined;
  if (typeof v !== 'string' || v.length > 80) return undefined;
  const s = v.normalize('NFKC').toLowerCase();
  if (/work|business|bank|half|quarter|fortnight|hour|minute|hundred|thousand|[\p{Sc}%/]|[-\u2212\u2013]\s*\d/u.test(s)) return undefined;
  const units = [...new Set((s.match(/\b(?:day|week|month|year)(?=s?\b)/g) ?? []))], digits = s.match(/\d+(?:[.,]\d+)*/g) ?? [], w = s.match(/[a-z]+/g) ?? [];
  const said = w.flatMap(x => ONES.includes(x) ? [ONES.indexOf(x)] : TENS.includes(x) ? [(TENS.indexOf(x) + 2) * 10] : []);
  const word = said.length === 1 ? said[0] : said.length === 2 && said[0]! >= 20 && said[1]! > 0 && said[1]! < 10 ? said[0]! + said[1]! : undefined;
  if (units.length > 1 || digits.length > 1 || (said.length && word === undefined) || (digits[0] && !/^\d{1,4}$/.test(digits[0]))) return undefined;
  const n = digits[0] ? Number(digits[0]) : word ?? (units.length && /\ban? (?:calendar )?(?:day|week|month|year)\b/.test(s) ? 1 : undefined);
  if (n === undefined || (word !== undefined && word !== n) || (!units.length && w.length > said.length)) return undefined;
  return { n, unit: units[0] ? `${units[0]}s` as Unit : unit };
}
/** Moves a date. `over` says what to do when the month it lands in is too short: stay on its last day, or go on to the next one. */
export function shift(day: number, n: number, unit: Unit, over: 'last_day' | 'next_day'): number | undefined {
  let to = day + (unit === 'weeks' ? 7 * n : n);
  if (unit === 'months' || unit === 'years') {
    const a = new Date(day * 86_400_000), y = a.getUTCFullYear(), m = a.getUTCMonth() + (unit === 'years' ? 12 * n : n), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    to = over === 'last_day' || a.getUTCDate() <= last ? Date.UTC(y, m, Math.min(a.getUTCDate(), last)) / 86_400_000 : Date.UTC(y, m + 1, 1) / 86_400_000;
  }
  const t = new Date(to * 86_400_000).getUTCFullYear();
  return t >= 1000 && t <= 9999 ? to : undefined;
}
export const asDate = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);
