/** What the model app says about a model: its size, how much it can read at once, and something to recognize a changed one by. Asks for facts only and sends nothing but the model's name. */
import { z } from 'zod';
import { isMade, known } from '../guide/catalog.ts';

export const Facts = z.strictObject({
  origin: z.string(), app: z.enum(['ollama', 'lmstudio', 'other']),
  /** The same while the model is the same, as far as the app lets us tell. */
  print: z.string(),
  bytes: z.number().positive().optional(), /** Of parameters. */ billions: z.number().positive().optional(),
  /** One that Halfdoor made, and still just as it was made. */ made: z.literal(true).optional(),
  /** The most it can read at once, in tokens. */ context: z.number().int().positive().optional(),
});
export type Facts = z.infer<typeof Facts>;
/** Can we notice that a model was replaced under the same name? Ollama gives a fingerprint of the files. LM Studio gives only size and packing. */
export const noticesChange = (f: Facts): 'yes' | 'partly' | 'no' => f.app === 'ollama' ? 'yes' : f.app === 'lmstudio' ? 'partly' : 'no';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Json : {};
const list = (v: unknown): Json[] => Array.isArray(v) ? v.map(obj) : [];
const str = (v: unknown) => typeof v === 'string' && v ? v : undefined;
const size = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
const whole = (v: unknown) => { const n = size(v); return n && Number.isInteger(n) ? n : undefined };

/** "8.0B", "270M", or a name such as "mistral-7b-instruct". Of "30b-a3b" the first is the whole model. */
export function billions(s: string | undefined): number | undefined {
  const m = /(?:^|[^a-z0-9.])(?:(\d{1,2})x)?(\d{1,4}(?:\.\d{1,2})?)\s?([bm])(?![a-z0-9])/i.exec(s ?? '');
  const n = m && Number(m[2]) * (m[1] ? Number(m[1]) : 1) / (/m/i.test(m[3]!) ? 1000 : 1);
  return n || undefined;
}
/** Most models people run are packed to a little over half a byte for each parameter. */
const fromBytes = (bytes: number | undefined) => bytes && Math.round(bytes / 0.6e9 * 10) / 10;

export async function readFacts(origin: string, name: string, wait = 3000): Promise<Facts | undefined> {
  const signal = AbortSignal.timeout(wait);
  const get = async (path: string, body?: object): Promise<Json | undefined> => {
    try {
      const r = await fetch(origin + path, { redirect: 'error', signal, ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
      return r.ok ? obj(await r.json()) : undefined;
    } catch { return undefined }
  };
  const names = [name, `${name}:latest`], make = (f: Omit<Facts, 'origin'>): Facts => ({ origin, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) } as Facts);

  const tags = await get('/api/tags'), t = list(tags?.models).find(m => names.includes(String(m.name)));
  const digest = str(t?.digest);
  if (t && digest) {
    const show = await get('/api/show', { model: name }), info = obj(show?.model_info), recipe = known(name)?.make, bytes = size(t.size);
    const count = size(info['general.parameter_count']);
    return make({
      app: 'ollama', print: `ollama:${digest}`, bytes, billions: count ? count / 1e9 : billions(str(obj(t.details).parameter_size)) ?? billions(name) ?? fromBytes(bytes),
      ...(recipe && isMade(recipe, str(show?.modelfile) ?? '') && { made: true as const }),
      context: whole(info[`${str(info['general.architecture'])}.context_length`]),
    });
  }
  const isIt = (m: Json) => [m.key, m.id, m.selected_variant, ...list(m.loaded_instances).map(i => i.id)].includes(name);
  const now = list((await get('/api/v1/models'))?.models).find(isIt);
  if (now) {
    const bytes = size(now.size_bytes), q = obj(now.quantization);
    return make({
      app: 'lmstudio', print: `lmstudio:${[now.key, now.selected_variant, now.format, q.name, bytes].map(x => x ?? '').join('|')}`, bytes,
      billions: billions(str(now.params_string)) ?? billions(name) ?? fromBytes(bytes), context: whole(now.max_context_length),
    });
  }
  const old = list((await get('/api/v0/models'))?.data).find(isIt);
  if (old) return make({ app: 'lmstudio', print: `lmstudio:${[old.id, old.arch, old.quantization].map(x => x ?? '').join('|')}`, billions: billions(name), context: whole(old.max_context_length) });
  // Any other app that speaks the same language: only its list of names is sure to be there.
  if (list((await get('/v1/models'))?.data).some(m => m.id === name)) return make({ app: 'other', print: `other:${origin}|${name}`, billions: billions(name) });
  return undefined;
}
