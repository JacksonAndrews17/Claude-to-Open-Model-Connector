import { Ajv } from 'ajv';
import { LwError } from '../contract/index.ts';
import { onlyLength } from './dates.ts';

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

export interface Shape { /** For one finding, as Claude wrote it. */ one: object; schema: object; /** Fields that hold a date. */ dates: string[]; parse(text: string): Obj[] | undefined }

const DATE_ONLY = 'A calendar date only, copied exactly as written. Never a length of time such as "30 days" or "twelve months".';
/** Fields marked `"format": "date"`, and the schema with that mark turned into words the model can follow. */
function dateFields(one: Obj): { one: Obj; dates: string[] } {
  if (!isObj(one.properties)) return { one, dates: [] };
  const dates: string[] = [], properties = Object.fromEntries(Object.entries(one.properties).map(([k, p]) => {
    if (!isObj(p) || p.format !== 'date' || p.type !== 'string') return [k, p];
    dates.push(k);
    const { format: _, ...rest } = p;
    return [k, { ...rest, description: [p.description, DATE_ONLY].filter(Boolean).join(' ') }];
  }));
  return { one: { ...one, properties }, dates };
}
/** An instruction that asks for dates and says to leave lengths of time out. Small models do not keep to it by themselves. */
const NO_LENGTHS = /(?<!\p{L})(?:not?|never|don['’]t|without|exclud\w*|leave out|leaving out|ignor\w*|skip|omit)(?!\p{L})[^.;\n]{0,60}(?<!\p{L})(?:periods?|durations?|lengths? of time|time ?spans?|time limits?|intervals?)(?!\p{L})/iu;

/** Turns the schema for one finding into a checked list of findings. */
export function listShape(given: Obj, instruction = ''): Shape {
  const { one, dates } = dateFields(given);
  if (NO_LENGTHS.test(instruction) && isObj(one.properties)) for (const k of Object.keys(one.properties)) if (/(?:^|_)dates?$/i.test(k) && !dates.includes(k)) dates.push(k);
  if (JSON.stringify(one).length > 10_000) throw bad('output_schema is too long. Keep it under 10,000 characters.');
  if (one.type !== 'object') throw bad('output_schema must have type "object". It describes one finding.');
  check(one);
  const schema = {
    type: 'object', required: ['items'], additionalProperties: false,
    properties: { items: { type: 'array', items: { additionalProperties: false, ...one } } },
  };
  let valid: ReturnType<Ajv['compile']>;
  try { valid = new Ajv({ strict: true, strictRequired: false, logger: false }).compile(schema) }
  catch (e) { throw bad(`output_schema is not valid JSON Schema: ${(e as Error).message}`) }
  return {
    one, schema, dates,
    parse(text) {
      let v: unknown;
      try { v = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return undefined }
      if (!valid(v)) return undefined;
      const { items } = v as { items: Obj[] };
      return dates.length ? items.filter(i => !dates.some(k => typeof i[k] === 'string' && onlyLength(i[k]))) : items;
    },
  };
}
