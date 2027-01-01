/** Reads numbers and dates as people write them. What can be read in two ways is not read at all: a wrong guess would look as sure as a right answer. */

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

/** A calendar date as days since 1970. "03/04/2026" could be March or April, so it gives nothing. */
export function toDay(v: unknown): number | undefined {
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
  if (m) { const a = +m[1]!, b = +m[2]!; return a === b || b > 12 ? make(+m[3]!, a, b) : a > 12 ? make(+m[3]!, b, a) : undefined }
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
