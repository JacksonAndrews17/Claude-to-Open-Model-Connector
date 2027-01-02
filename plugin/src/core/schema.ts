import { Ajv } from 'ajv';
import { LwError } from '../contract/index.ts';
import { onlyLength, rulesOut } from './dates.ts';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const bad = (m: string) => new LwError('bad_schema', m);

/** Keywords left out: `pattern` can hang the server on a crafted value, and `$ref` can point elsewhere. */
const REFUSED = new Set(['pattern', 'patternProperties', '$ref', '$dynamicRef', 'format', '$id', '$schema']);
const MAPS = new Set(['properties', '$defs', 'definitions', 'dependentSchemas']);

function check(s: unknown, depth = 0): void {
  if (depth > 12) throw bad('output_schema is nested too deeply.');
  if (Array.isArray(s)) { s.forEach(x => check(x, depth + 1)); return }
  if (!isObj(s)) return;
  for (const [k, v] of Object.entries(s)) {
    if (REFUSED.has(k)) throw bad(`output_schema cannot use "${k}".`);
    if (k === 'enum' || k === 'const' || k === 'default' || k === 'examples') continue;
    if (MAPS.has(k) && isObj(v)) Object.values(v).forEach(x => check(x, depth + 1));
    else check(v, depth + 1);
  }
}

export interface Shape { /** For one finding, as Claude wrote it. */ one: object; schema: object; /** Fields that hold a date. */ dates: string[]; parse(text: string): Obj[] | undefined;
  /** For a step that gives one row for each file: never an empty list, and null for what a field can't leave empty otherwise, so nothing has to be made up. */ single: { schema: object; parse(text: string): Obj[] | undefined } }

const DATE_ONLY = 'A calendar date only, copied exactly as written. Never a length of time such as "30 days" or "twelve months".';
/** Fields that hold a date: on their own, in a list, or in a list of entries. */
type DateTree = Map<string, 'one' | 'list' | DateTree>;
const isText = (p: Obj) => p.type === 'string' || (Array.isArray(p.type) && p.type.includes('string') && p.type.every(t => t === 'string' || t === 'null'));
/** `end_date`, `endDate`, `dates`, `date_as_written`, and not `what_the_date_is_for`, which may well speak of a length of time. */
function namesDate(key: string): boolean {
  const w = key.replace(/(\p{Ll})(\p{Lu})/gu, '$1_$2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return /^dates?$/.test(w.at(-1) ?? '') || /^dates?_(?:text|value|string|raw|exact|found|copied|(?:exactly_)?as_written|written|stated|as_stated|\d+)$/.test(w.join('_')) || (w.length === 1 && /^(?:when|day)$/.test(w[0]!));
}

/** Which fields hold dates, and the schema with the mark `"format": "date"` turned into words the model can follow. */
function dateFields(one: Obj, instruction: string, depth = 0): { one: Obj; tree: DateTree } {
  const tree: DateTree = new Map();
  if (!isObj(one.properties) || depth > 3) return { one, tree };
  const marked = (p: Obj) => { const { format: _, ...rest } = p; return { ...rest, description: [p.description, DATE_ONLY].filter(Boolean).join(' ') } };
  const properties = Object.fromEntries(Object.entries(one.properties).map(([k, p]) => {
    if (!isObj(p)) return [k, p];
    const named = () => namesDate(k) && (rulesOut(instruction) || (typeof p.description === 'string' && rulesOut(p.description)));
    if (isText(p)) {
      if (p.format === 'date') { tree.set(k, 'one'); return [k, marked(p)] }
      if (named()) tree.set(k, 'one');
    } else if (p.type === 'array' && isObj(p.items)) {
      if (isText(p.items)) {
        if (p.items.format === 'date') { tree.set(k, 'list'); return [k, { ...p, items: marked(p.items) }] }
        if (named()) tree.set(k, 'list');
      } else {
        const inner = dateFields(p.items, instruction, depth + 1);
        if (inner.tree.size) tree.set(k, inner.tree);
        return [k, { ...p, items: inner.one }];
      }
    }
    return [k, p];
  }));
  return { one: { ...one, properties }, tree };
}
const some = <T>(x: T | undefined): T[] => x === undefined ? [] : [x];
/** Without lengths of time where a date belongs. Undefined for an entry that was about nothing else, unless it has to stay. */
function onlyDates(row: Obj, tree: DateTree, stays: boolean): Obj | undefined {
  const out = { ...row };
  let gone = false, real = false;
  for (const [k, how] of tree) {
    const v = row[k];
    if (how === 'one') { if (typeof v !== 'string' || !v.trim()) continue; if (onlyLength(v)) { out[k] = ''; gone = true } else real = true }
    else if (Array.isArray(v)) out[k] = how === 'list' ? v.filter(x => !(typeof x === 'string' && onlyLength(x))) : v.flatMap((x: unknown): unknown[] => isObj(x) ? some(onlyDates(x, how, false)) : [x]);
  }
  // An entry with another date in it is still about something.
  return gone && !real && !stays ? undefined : out;
}

/** Fields that have to be there and can't be an empty text may be null. */
function withNulls(one: Obj): Obj {
  if (!isObj(one.properties)) return one;
  const must = new Set(Array.isArray(one.required) ? one.required : []);
  const open = (p: unknown) => isObj(p) && !(p.type === 'string' && p.enum === undefined && p.const === undefined && !p.minLength) && !(p.type === 'array' && !p.minItems);
  return { ...one, properties: Object.fromEntries(Object.entries(one.properties).map(([k, p]) => [k, must.has(k) && open(p) ? { anyOf: [p, { type: 'null' }] } : p])) };
}

/** Turns the schema for one finding into a checked list of findings. */
export function listShape(given: Obj, instruction = ''): Shape {
  const { one, tree } = dateFields(given, instruction), dates = [...tree].flatMap(([k, how]) => how === 'one' ? [k] : []);
  if (JSON.stringify(one).length > 10_000) throw bad('output_schema is too long. Keep it under 10,000 characters.');
  if (one.type !== 'object') throw bad('output_schema must have type "object". It describes one finding.');
  check(one);
  const list = (row: Obj, more: object = {}) => ({
    type: 'object', required: ['items'], additionalProperties: false,
    properties: { items: { type: 'array', ...more, items: { additionalProperties: false, ...row } } },
  });
  const schema = list(one), loose = withNulls(one);
  let valid: ReturnType<Ajv['compile']>, fits: ReturnType<Ajv['compile']>;
  try { const ajv = new Ajv({ strict: true, strictRequired: false, logger: false }); valid = ajv.compile(schema); fits = ajv.compile(list(loose)) }
  catch (e) { throw bad(`output_schema is not valid JSON Schema: ${(e as Error).message}`) }
  const read = (text: string, fit: typeof valid): Obj[] | undefined => {
    let v: unknown;
    try { v = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return undefined }
    return fit(v) ? (v as { items: Obj[] }).items : undefined;
  };
  return {
    one, schema, dates,
    parse(text) { const items = read(text, valid); return items && tree.size ? items.flatMap(i => some(onlyDates(i, tree, false))) : items },
    single: {
      schema: list(loose, { minItems: 1 }),
      // The row stays when its date is only a length of time, without that date. A small model also writes the word null for nothing.
      parse(text) { return read(text, fits)?.map(i => Object.fromEntries(Object.entries(onlyDates(i, tree, true)!).map(([k, v]) => [k, typeof v === 'string' && v.trim() === 'null' ? '' : v]))) },
        },
  };
}
