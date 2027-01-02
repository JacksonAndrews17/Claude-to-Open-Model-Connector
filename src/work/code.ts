/** The steps that Halfdoor's own code does. Nothing here runs anything that Claude or a file wrote. */
import type { CodeStep, Condition, Doubt, Value } from '../contract/index.ts';
import type { DateOrder } from '../core/region.ts';
import { missing, standing } from './stands.ts';
import { asDate, between, keyOf, otherMoney, plain, same, shift, stated, toDay, toNumber, toSpan, toYes } from './values.ts';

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

function compare(l: unknown, is: string, r: unknown, within: number, order?: DateOrder): boolean | undefined {
  if (!stated(l) || !stated(r)) return undefined;
  if (is === '=' || is === '!=') return same(l, r, within, order) === (is === '=');
  const a = toNumber(l), b = toNumber(r);
  if (a !== undefined && b !== undefined) {
    if (otherMoney(l, r)) return undefined;
    const d = a - b, near = Math.abs(d) <= within + 1e-9;
    return is === '<' ? d < 0 && !near : is === '<=' ? d < 0 || near : is === '>' ? d > 0 && !near : d > 0 || near;
  }
  const x = toDay(l, order), y = toDay(r, order);
  return x !== undefined && y !== undefined ? compare(x, is, y, 0) : undefined;
}
/** Undefined when it can't be told. */
const holds = (x: Condition, v: unknown, to: unknown, order?: DateOrder): boolean | undefined => {
  if (x.is === 'stated' || x.is === 'not_stated') return stated(v) === (x.is === 'stated');
  if (x.is === 'yes' || x.is === 'no') { const y = toYes(v); return y === undefined ? undefined : y === (x.is === 'yes') }
  return compare(v, x.is, to, x.within, order);
};

/**
 * Runs one code step. `outs` are the earlier steps, `text` the file when there is one. With `check`, the rows stay
 * as they are and what is wrong comes back as doubts. Otherwise the outcome is a new field, and only what could not be worked out is a doubt.
 */
export function runCode(c: CodeStep, outs: ReadonlyMap<string, Out>, text: string | undefined, check: boolean, name = (from: string) => from, order?: DateOrder): { out: Out; found: Found[] } {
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

  /** Several values side by side, for each row of the longest step among them. */
  const beside = (values: Value[]) => {
    const lead = values.flatMap(v => 'step' in v ? [v.step] : []).reduce((a, b) => get(b).length > get(a).length ? b : a);
    return { lead, all: get(lead).map((row, k) => ({ row, got: values.map(v => { if (!('step' in v)) return v.value as unknown; const r = get(v.step); return (r.length === 1 ? r[0] : r[k])?.[v.field] }) })) };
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
        const ok = compare(l, c.is, r, c.within, order);
        if (ok === undefined) found.push({ row: k, code: 'unreadable_value', why: `Could not compare ${shown(l)} with ${shown(r)}.` });
        else if (!ok && check) found.push({ row: k, code: 'check_failed', why: `${p.a.name} is ${shown(l)}, which does not fit ${c.is} ${shown(r)}${'step' in c.right ? ` (${p.b.name})` : ''}.` });
        return check ? row : { ...row, [c.into]: ok ?? null };
      });
      return { out: keep(rows, p.lead ?? ''), found };
    }
    case 'date_difference': {
      const p = pairs(c.from, c.to);
      const rows = p.all.map(({ row, l, r }, k) => {
        const a = toDay(l, order), b = toDay(r, order);
        if (a === undefined) unread(k, p.a.name, l, 'The date'); else if (b === undefined) unread(k, p.b.name, r, 'The date');
        return { ...row, [c.into]: a === undefined || b === undefined ? null : between(a, b, c.unit) };
      });
      return { out: keep(rows, p.lead ?? ''), found };
    }
    case 'shift_date': {
      const p = beside([c.from, c.by]), label = (v: Value) => 'step' in v ? v.field : String(v.value);
      const rows = p.all.map(({ row, got: [from, by] }, k) => {
        const day = toDay(from, order), span = toSpan(by, c.unit), to = day === undefined || !span ? undefined : shift(day, c.direction === 'earlier' ? -span.n : span.n, span.unit, c.month_end);
        if (day === undefined) unread(k, label(c.from), from, 'The date'); else if (to === undefined) unread(k, label(c.by), by, 'The length of time');
        return { ...row, [c.into]: to === undefined ? null : asDate(to) };
      });
      return { out: keep(rows, p.lead), found };
    }
    case 'conditions': {
      const p = beside(c.of.flatMap(x => [x.value, x.to ?? { value: '' }]));
      const rows = p.all.map(({ row, got }, k) => {
        const told = c.of.map((x, n) => holds(x, got[2 * n], got[2 * n + 1], order));
        // One that settles it is enough. Otherwise a single gap leaves it open.
        const settled = told.includes(c.need === 'all' ? false : true), open = !settled && told.includes(undefined), ok = open ? undefined : settled === (c.need === 'any');
        const names = (v: boolean | undefined) => c.of.flatMap((x, n) => told[n] === v ? [`${x.value.field} is ${stated(got[2 * n]) ? shown(got[2 * n]) : 'not stated'}`] : []).join(', ');
        if (open) found.push({ row: k, code: 'unreadable_value', why: `This can't be decided: ${names(undefined)}.` });
        else if (!ok && check) found.push({ row: k, code: 'check_failed', why: c.need === 'any' ? `None of the conditions holds: ${names(false)}.` : c.need === 'all' ? `Not all conditions hold: ${names(false)}.` : `This should not be so: ${names(true)}.` });
        return check ? row : { ...row, [c.into]: ok ?? null };
      });
      return { out: keep(rows, p.lead), found };
    }
    case 'changes': {
      const mine = get(c.of), from = outs.get(c.of)?.from, earlier = c.against === 'earlier', used = new Set<number>();
      const theirs: Row[] = c.against === 'earlier' ? mine : 'step' in c.against ? get(c.against.step) : c.against.rows;
      const key = (w: Row) => c.match.every(f => stated(w[f])) ? JSON.stringify(c.match.map(f => keyOf(w[f], order))) : undefined;
      const lack = (w: Row) => c.match.filter(f => !stated(w[f])).join(', ');
      const place = (w: Row) => c.order_by === undefined ? 0 : toDay(w[c.order_by], order) ?? toNumber(w[c.order_by]);
      const diff = (now: Row, was: Row) => c.fields.flatMap(f => {
        const a = stated(was[f]), b = stated(now[f]);
        return !a && !b ? [] : !a ? [{ is: 'new', why: `${f} is ${shown(now[f])}, and was not stated` }] : !b ? [{ is: 'missing', why: `${f} is not stated, and was ${shown(was[f])}` }] : same(now[f], was[f], 0, order) ? [] : [{ is: 'different', why: `${f} is ${shown(now[f])}, and was ${shown(was[f])}` }];
      });
      /** What a row is compared with: the places of rows about the same thing. */
      const before = new Map<number, number[]>();
      if (earlier) {
        const last = new Map<string, number>();
        for (const k of mine.map((_, k) => k).filter(k => place(mine[k]!) !== undefined && key(mine[k]!) !== undefined).sort((a, b) => place(mine[a]!)! - place(mine[b]!)! || a - b)) {
          const id = key(mine[k]!)!, was = last.get(id);
          if (was !== undefined) before.set(k, [was]);
          last.set(id, k);
        }
      } else {
        const at = new Map<string, number[]>();
        theirs.forEach((w, n) => { const id = key(w); if (id !== undefined) at.set(id, [...at.get(id) ?? [], n]) });
        mine.forEach((w, k) => { const id = key(w), n = id === undefined ? undefined : at.get(id); if (n) before.set(k, n) });
      }
      const said = mine.map((w, k): { is: string | null; note: string } => {
        const open = (why: string) => { found.push({ row: k, code: 'unreadable_value', why }); return { is: null, note: '' } };
        if (key(w) === undefined) return open(`This can't be compared: ${lack(w)} is not stated.`);
        if (earlier && place(w) === undefined) return open(`This can't be put in order: ${c.order_by} says ${shown(w[c.order_by!])}.`);
        const all = before.get(k);
        if (!all) return { is: 'new', note: earlier ? 'Nothing earlier about this.' : 'Not among what it was compared with.' };
        if (!c.match.length && all.length > 1) return open('There is more than one thing to compare this with.');
        all.forEach(n => used.add(n));
        // Of several with the same name, the closest one counts.
        const [n, d] = all.map(n => [n, diff(w, theirs[n]!)] as const).reduce((a, b) => b[1].length < a[1].length ? b : a);
        if (!d.length) return { is: 'same', note: '' };
        if (earlier && c.order_by !== undefined && place(w) === place(theirs[n]!)) return open(`Two have the same ${c.order_by} and differ, so which came first can't be told.`);
        return { is: ['different', 'missing', 'new'].find(x => d.some(y => y.is === x))!, note: `${d.map(x => x.why).join('. ')}.` };
      });
      if (check) said.forEach((s, k) => {
        if (s.is === null || s.is === 'same' || (earlier && s.is === 'new' && !before.has(k))) return;
        const was = before.get(k)?.[0], file = earlier && was !== undefined ? from?.[was] : undefined;
        found.push({ row: k, code: 'check_failed', why: `${s.note}${file && file !== from?.[k] ? ` It was compared with ${name(file)}.` : ''}` });
      });
      const rows = mine.map((w, k) => check ? w : { ...w, [c.into]: said[k]!.is, [`${c.into}_note`]: said[k]!.note }), at = from && [...from];
      if (c.all_expected) theirs.forEach((w, n) => {
        if (used.has(n) || key(w) === undefined) return;
        if (check) { found.push({ code: 'check_failed', why: `Expected, and not found: ${c.match.map(f => shown(w[f])).join(', ')}.` }); return }
        rows.push({ ...Object.fromEntries(c.match.map(f => [f, w[f]])), [c.into]: 'missing', [`${c.into}_note`]: 'Expected, and not found.' }); at?.push('');
      });
      return { out: { rows, ...(at && { from: at }) }, found };
    }
    case 'duplicates': {
      const first = new Map<string, number>(), o = outs.get(c.of);
      const rows = get(c.of).map((w, k) => {
        const values = c.fields.map(f => keyOf(w[f], order)), key = JSON.stringify(values), before = values.some(v => v === '') ? undefined : first.get(key);
        if (before === undefined) { if (!first.has(key)) first.set(key, k) }
        else if (check) found.push({ row: k, code: 'check_failed', why: `The same ${c.fields.join(', ')} as ${fromOf(o, before) ? `in ${name(fromOf(o, before)!)}` : `row ${before + 1}`}.` });
        return check ? w : { ...w, [c.into]: before !== undefined };
      });
      return { out: keep(rows, c.of), found };
    }
    case 'in_file': {
      const stands = standing(text ?? '', order);
      const rows = get(c.of).map((w, k) => {
        const not = c.fields.flatMap(f => missing(w[f] === undefined || w[f] === null || w[f] === '' ? { is: 'no' } : stands(w[f]), f, shown(w[f]), k)), gone = not.some(x => x.code === 'not_in_file');
        // What is unclear counts as there, and is always said.
        found.push(...not.filter(x => check || x.code !== 'not_in_file'));
        return check ? w : { ...w, [c.into]: !gone };
      });
      return { out: keep(rows, c.of), found };
    }
    case 'sort_rows': {
      const rows = get(c.of), from = outs.get(c.of)?.from, key = (v: unknown) => toNumber(v) ?? toDay(v, order);
      const sorted = rows.map((_, k) => k).sort((x, y) => {
        const a = rows[x]![c.by], b = rows[y]![c.by], empty = (v: unknown) => v === undefined || v === null || v === '';
        if (empty(a) || empty(b)) return Number(empty(a)) - Number(empty(b));
        const n = key(a), m = key(b), d = n !== undefined && m !== undefined ? n - m : String(a).localeCompare(String(b), 'en', { numeric: true });
        return c.order === 'down' ? -d : d;
      });
      return { out: { rows: sorted.map(k => rows[k]!), ...(from && { from: sorted.map(k => from[k]!) }) }, found };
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
