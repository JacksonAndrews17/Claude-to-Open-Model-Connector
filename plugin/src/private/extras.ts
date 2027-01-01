/** Finds what is hidden only when the person asks: dates, amounts of money, and their own words. */
import type { Span } from './redact.ts';

/** `key` is the same for two ways of writing one thing, so both get the same label. */
export interface Extra extends Span { kind: 'date' | 'amount' | 'hidden'; key: string }
export interface ExtraOptions { dates: boolean; amounts: boolean; words: string[]; /** The file's own text, to learn amounts an answer may give as a bare number. */ source: string }

/** Lower case, no accents or invisible characters. `from` and `to` lead back to the original's indexes. */
interface Folded { text: string; s: string; from: number[]; to: number[] }

const DROP = /[\p{M}\p{Cf}\u115f\u1160]/gu;
function fold(text: string): Folded {
  let s = '', at = 0;
  const from: number[] = [], to: number[] = [];
  for (const ch of text) {
    const f = ch < '\x80' ? ch.toLowerCase()
      : ch.normalize('NFKD').replace(DROP, '').toLowerCase().replace(DROP, '').replace(/ß/g, 'ss').replace(/ς/g, 'σ');
    const end = at + ch.length;
    for (let i = 0; i < f.length; i++) { from.push(at); to.push(end) }
    // An accent typed as its own character belongs to the letter before it.
    if (!f && /\p{M}/u.test(ch)) for (let i = to.length - 1; i >= 0 && to[i] === at; i--) to[i] = end;
    s += f; at = end;
  }
  return { text, s, from, to };
}

const span = (f: Folded, start: number, end: number) => ({ start: f.from[start]!, end: f.to[end - 1]! });

// ---- The person's own words ----

// These scripts put no spaces between words, so there is no word edge to ask for.
const UNSPACED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmr}\p{scx=Mymr}]/u;
interface Word { key: string; anywhere: boolean; /** For a word with ## or a * at the end. Matches at the exact place it is tried. */ shape?: RegExp; open?: boolean }

function prepare(list: string[]): Word[] {
  const out = new Map<string, Word>();
  for (const w of list) {
    const s = fold(w).s.trim(), open = /[\p{L}\p{N}#]\*$/u.test(s), parts = s.match(/#{2,}|[\p{L}\p{N}]/gu) ?? [];
    const key = parts.join('');
    if (key && (open || key.includes('#'))) {
      const shape = parts.map(p => p[0] === '#' ? `\\p{N}{${p.length}}` : p).join('');
      out.set(`${key}*${open}`, { key, anywhere: false, shape: new RegExp(shape, 'gu'), open });
    } else if (key) out.set(key, { key, anywhere: UNSPACED.test(key) || [...key.normalize('NFC')].length >= 6 });
  }
  return [...out.values()];
}

function findWords(f: Folded, words: Word[], out: Extra[]) {
  // Only letters and digits, so spacing and punctuation cannot split a word.
  let q = '', gap = 0, broken = 0;
  const at: number[] = [], gaps: number[] = [], breaks: number[] = [];
  let i = 0;
  for (const ch of f.s) {
    if (/[\p{L}\p{N}]/u.test(ch)) {
      if (gap > 3) broken++;
      for (let u = 0; u < ch.length; u++) { q += ch[u]; at.push(i + u); gaps.push(u ? 0 : gap); breaks.push(broken) }
      gap = 0;
    } else gap++;
    i += ch.length;
  }
  /** Is there a word edge just before position n of q? */
  const edge = (n: number) => n <= 0 || n >= q.length || gaps[n]! > 0 || UNSPACED.test(q[n]!) || UNSPACED.test(q[n - 1]!);
  for (const { key, anywhere, shape, open } of words) {
    if (shape) {
      shape.lastIndex = 0;
      for (let m = shape.exec(q); m; m = shape.exec(q)) {
        const j = m.index;
        // The next place to try is one further on, because this one may not start or end at a word edge.
        shape.lastIndex = j + 1;
        let end = j + m[0].length;
        if (!edge(j) || breaks[end - 1] !== breaks[j]) continue;
        if (open) while (!edge(end)) end++;
        else if (!edge(end)) continue;
        out.push({ ...span(f, at[j]!, at[end - 1]! + 1), kind: 'hidden', key: q.slice(j, end) });
      }
      continue;
    }
    for (let j = q.indexOf(key), next = 0; j >= 0; j = q.indexOf(key, next)) {
      let end = j + key.length;
      next = j + 1;
      if (breaks[end - 1] !== breaks[j]) continue;
      if (!anywhere) {
        if (!edge(j)) continue;
        if (!edge(end)) { if (q[end] === 's' && edge(end + 1)) end++; else continue }
      }
      out.push({ ...span(f, at[j]!, at[end - 1]! + 1), kind: 'hidden', key });
      next = end;
    }
  }
}

// ---- Dates. Lone years and weekday names are left alone: they are too common and say little. ----

const MONTHS = new Map<string, number>([
  'january jan enero ene janvier janv januar janner', 'february feb febrero fevrier fevr fev februar',
  'march mar marzo mars marz maerz mrz', 'april apr abril abr avril avr', 'may mayo mai', 'june jun junio juin juni',
  'july jul julio juillet juil juill juli', 'august aug agosto ago aout', 'september sep sept septiembre setiembre septembre',
  'october oct octubre octobre oktober okt', 'november nov noviembre novembre', 'december dec diciembre dic decembre dezember dez',
].flatMap((names, i) => names.split(' ').map((n): [string, number] => [n, i + 1])));
// These are also everyday words, so they count only with a capital or a year.
const PLAIN = new Set(['may', 'march', 'mar', 'mars', 'ago']);
const MONTH = `(?<m>${[...MONTHS.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}])\\.?`;
const EDGE = '(?<![\\p{L}\\p{N}])', END = '(?![\\p{L}\\p{N}])';
const YEAR = `(?<y>(?:19|20)\\d\\d)${END}`;
const ISO = new RegExp(`${EDGE}(?<y>(?:19|20)\\d\\d)([-/.])(?<mo>\\d\\d)\\2(?<d>\\d\\d)(?:[t ]\\d\\d:\\d\\d(?::\\d\\d(?:\\.\\d{1,9})?)?(?:z|[+-]\\d\\d:?\\d\\d)?)?(?![\\p{N}])`, 'gu');
const NUMERIC = /(?<![\p{L}\p{N}]|\p{N}[./-])(\d{1,2})([./-])(\d{1,2})\2((?:19|20)\d\d|\d\d)(?![\p{L}\p{N}]|[./-]\p{N})/gu;
const NAMED = [
  `${EDGE}(?<d>\\d{1,2})(?<ord>st|nd|rd|th|er|o|\\.)?(?:\\s{1,3}|-)(?<of>(?:of|de)\\s{1,3})?${MONTH}(?:(?:\\s{0,3},\\s{0,3}|\\s{1,3}(?:(?:de|del|of)\\s{1,3})?|-)${YEAR}|-(?<yy>\\d\\d)${END})?`,
  `${EDGE}${MONTH}\\s{1,3}(?<d>\\d{1,2})(?:st|nd|rd|th)?(?![\\p{L}\\p{N}]|[.,:/]\\d)(?:(?:\\s{0,3},)?\\s{0,3}${YEAR})?`,
  `${EDGE}${MONTH}(?:\\s{1,3}(?:(?:de|del|of)\\s{1,3})?|\\s{0,3},\\s{0,3}|-)${YEAR}`,
].map(p => new RegExp(p, 'dgu'));

const two = (n: number) => String(n).padStart(2, '0');
const real = (month: number, day: number) => month >= 1 && month <= 12 && day >= 1 && day <= 31;

function findDates(f: Folded, out: Extra[]) {
  // A full stop after a short month name belongs to the sentence when nothing follows it.
  const add = (m: RegExpExecArray, key: string) => out.push({ ...span(f, m.index, m.index + m[0].replace(/\.$/, '').length), kind: 'date', key });
  for (const m of f.s.matchAll(ISO)) {
    const { y, mo, d } = m.groups!;
    if (real(+mo!, +d!)) add(m, `${y}-${mo}-${d}`);
  }
  for (const m of f.s.matchAll(NUMERIC)) {
    const a = +m[1]!, b = +m[3]!, y = m[4]!;
    if (!real(b, a) && !real(a, b)) continue;
    // 10/01 is October in one country and January in another, so it keeps its own spelling as the key.
    const sure = y.length === 4 && (a > 12 || b > 12 || a === b);
    add(m, sure ? `${y}-${two(real(b, a) ? b : a)}-${two(real(b, a) ? a : b)}` : m[0]);
  }
  for (const re of NAMED) for (const m of f.s.matchAll(re)) {
    const g = m.groups!, month = MONTHS.get(g['m']!)!, year = g['y'] ?? (g['yy'] && `20${g['yy']}`);
    if (g['d'] && !real(month, +g['d'])) continue;
    const capital = /^\p{Lu}/u.test(f.text.slice(f.from[m.indices!.groups!['m']![0]]!));
    if (PLAIN.has(g['m']!) && !capital && !year && !(g['ord'] && g['of'])) continue;
    add(m, !g['d'] ? `${year}-${two(month)}` : `${year ?? '-'}-${two(month)}-${two(+g['d'])}`);
  }
}

// ---- Amounts of money ----

const SCALES: [string, number][] = [
  ['k thousand thousands mil miles mille milliers tausend tsd', 1e3], ['lakh lakhs', 1e5],
  ['m mm mn million millions millon millones mio millionen', 1e6], ['crore crores', 1e7],
  ['b bn billion billions milliard milliards milliarde milliarden mrd', 1e9], ['tn trillion trillions billon billones', 1e12],
];
const SCALE = new Map(SCALES.flatMap(([names, n]) => names.split(' ').map((w): [string, number] => [w, n])));
SCALE.set('mil millones', 1e9);
// A start must not be inside a longer number, which also keeps hostile runs of digits cheap.
const NUM = `(?<![\\p{N}]|\\p{N}[.,'’])(?<n>\\d{1,15}(?:(?:[.,'’]| (?=\\d{3}(?!\\d)))\\d{1,15}){0,8})(?!\\d)`;
const SUF = `(?:[ -]?(?<x>${[...SCALE.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}]))?`;
const CODE = 'gbp|usd|eur|chf|cad|aud|nzd|jpy|cny|rmb|inr|hkd|sgd|sek|nok|dkk|pln|czk|huf|zar|brl|mxn|krw|aed|sar|ils|rub|thb|ron|bgn|isk|idr|myr';
const UNIT = 'pounds?|sterling|quid|dollars?|euros?|pence|penny|cents?|libras?|dolares|dolar|centimos?|centimes?|francs?|franken|livres sterling|pfund|yen|yuan|rupees?';
const MONEY = [
  `(?:(?<![\\p{L}])(?:us|au|ca|nz|hk|a|c|r|s)(?=\\$))?(?:\\p{Sc}|${EDGE}(?<code>${CODE})(?![\\p{L}]))\\s{0,3}(?:[-−+]\\s?)?${NUM}${SUF}`,
  `(?<![\\p{L}])${NUM}${SUF}\\s{0,3}(?:(?:de |d['’]|of )?(?<unit>${UNIT})(?![\\p{L}])|\\p{Sc}|(?<code>${CODE})(?![\\p{L}]))`,
].map(p => new RegExp(p, 'dgu'));
const BARE = new RegExp(`(?<![\\p{L}])${NUM}${SUF}(?![\\p{L}\\p{N}]|[.,'’]\\p{N}|\\s?%)`, 'gu');
const WHOLE = new RegExp(`^\\s*(?:[-−+]\\s?)?${NUM}${SUF}\\s*$`, 'du');

/** "1,200.50" and "1.200,50" are both 1200.5. */
function parse(n: string, scaled: boolean): number {
  const s = n.replace(/[ '’]/g, ''), marks = s.match(/[.,]/g) ?? [], last = marks.at(-1);
  const at = last ? s.lastIndexOf(last) : -1;
  // A single mark before three digits groups thousands, unless a word such as "million" follows.
  const decimal = !!last && (new Set(marks).size > 1 || (marks.length === 1 && (scaled || s.length - at !== 4 || /^0[.,]/.test(s))));
  const plain = decimal ? `${s.slice(0, at).replace(/[.,]/g, '')}.${s.slice(at + 1)}` : s.replace(/[.,]/g, '');
  return Number(plain);
}
const round = (v: number) => Math.round(v * 1e6) / 1e6;

function money(f: Folded) {
  const found: (Span & { value: number; bare: number; key: string })[] = [];
  for (const re of MONEY) for (const m of f.s.matchAll(re)) {
    const g = m.groups!, code = m.indices!.groups!['code'];
    // Codes count only in capitals: "cad 3" is more often a drawing than Canadian dollars.
    if (code && /\p{Ll}/u.test(f.text.slice(f.from[code[0]]!, f.to[code[1] - 1]!))) continue;
    const bare = parse(g['n']!, !!g['x']), small = /^(?:pence|penny|cents?|centim)/.test(g['unit'] ?? '');
    const value = round(bare * (SCALE.get(g['x'] ?? '') ?? 1) / (small ? 100 : 1));
    found.push({ ...span(f, m.index, m.index + m[0].length), value, bare, key: Number.isFinite(value) ? String(value) : m[0] });
  }
  return found;
}

/** Numbers the file uses for money, each with its key. A short form such as the 1.2 of "£1.2m" counts too. */
function learn(source: string): Map<number, string> {
  const known = new Map<number, string>(), found = money(fold(source));
  for (const a of found) known.set(a.bare, a.key);
  for (const a of found) known.set(a.value, a.key);
  return known;
}

function findAmounts(f: Folded, known: Map<number, string>, out: Extra[]) {
  for (const { start, end, key } of money(f)) out.push({ start, end, kind: 'amount', key });
  if (!known.size) return;
  const add = (from: number, to: number, key: string) => out.push({ ...span(f, from, to), kind: 'amount', key });
  const lookup = (n: string, x: string | undefined, whole: boolean) => {
    const scale = SCALE.get(x ?? '') ?? 1;
    // A number field arrives as JavaScript prints it, where "1.234" is a decimal.
    for (const v of [parse(n, !!x), ...(whole && /^\d+\.\d+$/.test(n) ? [Number(n)] : [])]) {
      const key = known.get(round(v * scale));
      if (key !== undefined) return key;
    }
    return undefined;
  };
  const only = WHOLE.exec(f.s);
  if (only) {
    const key = lookup(only.groups!['n']!, only.groups!['x'], true), [from, to] = only.indices!.groups!['n']!;
    if (key !== undefined) add(from, only.indices!.groups!['x']?.[1] ?? to, key);
    return;
  }
  for (const m of f.s.matchAll(BARE)) {
    const { n, x } = m.groups!;
    // One or two digits inside a sentence are too often a count of something else.
    if (n!.replace(/\D/g, '').length < 3) continue;
    const key = lookup(n!, x, false);
    if (key !== undefined) add(m.index, m.index + m[0].length, key);
  }
}

/** Spans sorted by start. They may overlap. */
export function finder(o: ExtraOptions): (text: string) => Extra[] {
  const words = prepare(o.words), known = o.amounts ? learn(o.source) : new Map<number, string>();
  return text => {
    const out: Extra[] = [];
    if (!o.dates && !o.amounts && !words.length) return out;
    const f = fold(text);
    if (words.length) findWords(f, words, out);
    if (o.dates) findDates(f, out);
    if (o.amounts) findAmounts(f, known, out);
    return out.sort((a, b) => a.start - b.start || b.end - a.end);
  };
}
