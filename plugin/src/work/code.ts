/** The steps that Halfdoor's own code does. Nothing here runs anything that Claude or a file wrote. */
import type { CodeStep, Doubt, Value } from '../contract/index.ts';
import { between, plain, standsIn, toDay, toNumber } from './values.ts';

export type Row = Record<string, unknown>;
/** What one step made of one file, or of all of them together. */
export type Out = { rows: Row[]; /** The unit each row came from, for a step over all files. */ from?: string[] } | { texts: string[]; from?: string[] };
/** `row` is the row it is about, in the step that was looked at. */
export type Found = Omit<Doubt, 'step'> & { row?: number };

/** An answer in words counts as a row with one field, called after its step. */
export const rowsOf = (o: Out | undefined, step: string): Row[] => !o ? [] : 'rows' in o ? o.rows : o.texts.map(t => ({ [step]: t }));
const fromOf = (o: Out | undefined, k: number) => o?.from?.[k];
const shown = (v: unknown) => v === undefined || v === null || v === '' ? 'nothing' : `"${String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 60)}"`;
const round = (n: number) => Math.round(n * 1e6) / 1e6;

function compare(l: unknown, is: string, r: unknown, within: number): boolean | undefined {
  const a = toNumber(l), b = toNumber(r);
  if (a !== undefined && b !== undefined) {
    const d = a - b, same = Math.abs(d) <= within + 1e-9;
    return is === '=' ? same : is === '!=' ? !same : is === '<' ? d < 0 && !same : is === '<=' ? d < 0 || same : is === '>' ? d > 0 && !same : d > 0 || same;
  }
  const x = toDay(l), y = toDay(r);
  if (x !== undefined && y !== undefined) return compare(x, is, y, 0);
  if (l === undefined || l === null || l === '' || r === undefined || r === null || r === '') return undefined;
  return is === '=' ? plain(l) === plain(r) : is === '!=' ? plain(l) !== plain(r) : undefined;
}

/**
 * Runs one code step. `outs` are the earlier steps, `text` the file when there is one. With `check`, the rows stay
 * as they are and what is wrong comes back as doubts. Otherwise the outcome is a new field, and only what could not be worked out is a doubt.
 */
export function runCode(c: CodeStep, outs: ReadonlyMap<string, Out>, text: string | undefined, check: boolean, name = (from: string) => from): { out: Out; found: Found[] } {
  const found: Found[] = [], get = (id: string) => rowsOf(outs.get(id), id);
  const keep = (rows: Row[], id: string): Out => { const from = outs.get(id)?.from; return { rows, ...(from && { from: [...from] }) } };
  const unread = (row: number, field: string, v: unknown, what: string) => { found.push({ row, code: 'unreadable_value', why: `${what} "${field}" could not be read: it says ${shown(v)}.` }) };
  /** The values of both sides, row by row. A side with one row, or a fixed value, counts for every row. */
  const pairs = (l: Value, r: Value) => {
    const side = (v: Value) => 'step' in v ? { rows: get(v.step), pick: (w: Row | undefined) => w?.[v.field], name: v.field, step: v.step } : { rows: undefined, pick: () => v.value as unknown, name: String(v.value), step: undefined };
    const a = side(l), b = side(r), lead = !a.rows ? b : !b.rows || a.rows.length >= b.rows.length ? a : b;
    const at = (s: typeof a, k: number) => s.pick(s.rows?.length === 1 ? s.rows[0] : s.rows?.[k]);
    return { lead: lead.step, a, b, all: (lead.rows ?? []).map((row, k) => ({ row, l: at(a, k), r: at(b, k) })) };
  };

  switch (c.do) {
    case 'sum': {
      const groups = new Map<string, { name: unknown; total: number }>();
      if (!c.by) groups.set('', { name: undefined, total: 0 });
      get(c.of).forEach((w, k) => {
        const n = c.field === undefined ? 1 : toNumber(w[c.field]), name = c.by ? w[c.by] : undefined, key = c.by ? plain(name) : '';
        const g = groups.get(key) ?? { name, total: 0 };
        groups.set(key, g);
        if (n === undefined) unread(k, c.field!, w[c.field!], 'Left out of the total, because'); else g.total += n;
      });
      return { out: { rows: [...groups.values()].map(g => ({ ...(c.by && { [c.by]: g.name ?? '' }), [c.into]: round(g.total) })) }, found: found.map(({ row: _, ...f }) => f) };
    }
    case 'compare': {
      const p = pairs(c.left, c.right);
      const rows = p.all.map(({ row, l, r }, k) => {
        const ok = compare(l, c.is, r, c.within);
        if (ok === undefined) found.push({ row: k, code: 'unreadable_value', why: `Could not compare ${shown(l)} with ${shown(r)}.` });
        else if (!ok && check) found.push({ row: k, code: 'check_failed', why: `${p.a.name} is ${shown(l)}, which does not fit ${c.is} ${shown(r)}${'step' in c.right ? ` (${p.b.name})` : ''}.` });
        return check ? row : { ...row, [c.into]: ok ?? null };
      });
      return { out: keep(rows, p.lead ?? ''), found };
    }
    case 'date_difference': {
      const p = pairs(c.from, c.to);
      const rows = p.all.map(({ row, l, r }, k) => {
        const a = toDay(l), b = toDay(r);
        if (a === undefined) unread(k, p.a.name, l, 'The date'); else if (b === undefined) unread(k, p.b.name, r, 'The date');
        return { ...row, [c.into]: a === undefined || b === undefined ? null : between(a, b, c.unit) };
      });
      return { out: keep(rows, p.lead ?? ''), found };
    }
    case 'duplicates': {
      const first = new Map<string, number>(), o = outs.get(c.of);
      const rows = get(c.of).map((w, k) => {
        const values = c.fields.map(f => toNumber(w[f]) ?? plain(w[f])), key = JSON.stringify(values), before = values.some(v => v === '') ? undefined : first.get(key);
        if (before === undefined) { if (!first.has(key)) first.set(key, k) }
        else if (check) found.push({ row: k, code: 'check_failed', why: `The same ${c.fields.join(', ')} as ${fromOf(o, before) ? `in ${name(fromOf(o, before)!)}` : `row ${before + 1}`}.` });
        return check ? w : { ...w, [c.into]: before !== undefined };
      });
      return { out: keep(rows, c.of), found };
    }
    case 'in_file': {
      const has = standsIn(text ?? '');
      const rows = get(c.of).map((w, k) => {
        const missing = c.fields.filter(f => !has(w[f]) || w[f] === undefined || w[f] === null || w[f] === '');
        for (const f of check ? missing : []) found.push({ row: k, code: 'not_in_file', why: `${f} says ${shown(w[f])}, and that does not stand in the file.` });
        return check ? w : { ...w, [c.into]: !missing.length };
      });
      return { out: keep(rows, c.of), found };
    }
    case 'sort_rows': {
      const rows = get(c.of), from = outs.get(c.of)?.from, key = (v: unknown) => toNumber(v) ?? toDay(v);
      const order = rows.map((_, k) => k).sort((x, y) => {
        const a = rows[x]![c.by], b = rows[y]![c.by], empty = (v: unknown) => v === undefined || v === null || v === '';
        if (empty(a) || empty(b)) return Number(empty(a)) - Number(empty(b));
        const n = key(a), m = key(b), d = n !== undefined && m !== undefined ? n - m : String(a).localeCompare(String(b), 'en', { numeric: true });
        return c.order === 'down' ? -d : d;
      });
      return { out: { rows: order.map(k => rows[k]!), ...(from && { from: order.map(k => from[k]!) }) }, found };
    }
    case 'join': {
      const left = get(c.left), right = get(c.right), fa = outs.get(c.left)?.from, fb = outs.get(c.right)?.from, used = new Set<number>();
      const alone = (row: number) => { found.push({ row, code: 'unreadable_value', why: 'Nothing was found to put beside this row.' }) };
      const put = (a: Row, b: Row | undefined) => ({ ...a, ...Object.fromEntries(Object.entries(b ?? {}).filter(([k]) => k !== c.on).map(([k, v]) => [k in a ? `${c.right}_${k}` : k, v])) });
      const match = (a: Row, k: number): number => {
        const on = c.on;
        if (on) {
          const same = right.flatMap((b, n) => plain(a[on]) !== '' && plain(b[on]) === plain(a[on]) ? [n] : []);
          // Each in turn, and the last one again when the left side has more.
          return same.find(n => !used.has(n)) ?? same.at(-1) ?? -1;
        }
        if (fa && fb) return right.findIndex((_, n) => fb[n] === fa[k] && !used.has(n));
        return right.length === 1 ? 0 : k < right.length ? k : -1;
      };
      const rows = left.map((a, k) => { const n = match(a, k); if (n < 0) alone(k); else used.add(n); return put(a, right[n]) }), from = fa && [...fa];
      // What only the right side has is kept too, or it would vanish without a word.
      right.forEach((b, n) => { if (!used.has(n)) { alone(rows.length); rows.push(put(c.on ? { [c.on]: b[c.on] } : {}, b)); from?.push(fb?.[n] ?? '') } });
      return { out: { rows, ...(from && { from }) }, found };
    }
    case 'fill_template': {
      const rows = get(c.of), from = outs.get(c.of)?.from;
      const texts = rows.map((w, k) => c.template.replace(/\{\{\s*([^{}]{1,80}?)\s*\}\}/g, (gap, name: string) => {
        const v = w[name];
        if (v !== undefined && v !== null && v !== '' && typeof v !== 'object') return String(v);
        found.push({ row: k, code: 'gap', why: `Nothing was found for the gap "${name}".` });
        return gap;
      }));
      return { out: { texts, ...(from && { from: [...from] }) }, found };
    }
  }
}

/** Gaps still in a filled text. */
export const gapsIn = (text: string): string[] => [...new Set([...text.matchAll(/\{\{\s*([^{}]{1,80}?)\s*\}\}/g)].map(m => m[1]!))];
