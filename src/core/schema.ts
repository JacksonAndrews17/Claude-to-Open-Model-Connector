import { Ajv } from 'ajv';
import { LwError } from '../contract/index.ts';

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

export interface Shape { /** For one finding, as Claude wrote it. */ one: object; schema: object; parse(text: string): Obj[] | undefined }

/** Turns the schema for one finding into a checked list of findings. */
export function listShape(one: Obj): Shape {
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
    one, schema,
    parse(text) {
      let v: unknown;
      try { v = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return undefined }
      return valid(v) ? (v as { items: Obj[] }).items : undefined;
    },
  };
}
