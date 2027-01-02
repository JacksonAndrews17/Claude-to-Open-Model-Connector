/**
 * Tries the steps of a job on invented practice files, with a real local model. For working on Halfdoor's own questions
 * to a model, never for a figure to publish: these files were used to write them. Use `dev` to look at mistakes, and
 * only the totals of `held`.
 *   node scripts/practice.ts --set dev --save /tmp/new.jsonl [--kind copy,judge,write,check] [--steering] [--letters] [--from <another copy of Halfdoor>]
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Config } from '../src/contract/index.ts';
import type { ModelClient } from '../src/core/api.ts';
import { createModelClient } from '../src/core/model.ts';
import { createOwnOllama } from '../src/core/own-ollama.ts';
import { askedIn, join as joined, without } from '../src/work/planted.ts';

interface Case { id: string; set: 'dev' | 'held'; kind: string; instruction: string; output_schema?: object; file: string; planted?: string; earlier?: unknown[]; expect: unknown }
type Row = Record<string, unknown>;
type Word = string | { item?: string; any?: string[] };
const here = fileURLToPath(new URL('..', import.meta.url));
const { values: v } = parseArgs({ options: {
  set: { type: 'string', default: 'dev' }, kind: { type: 'string' }, ids: { type: 'string' }, save: { type: 'string' }, from: { type: 'string', default: here },
  steering: { type: 'boolean', default: false }, letters: { type: 'boolean', default: false },
  url: { type: 'string', default: 'http://127.0.0.1:11434/v1' }, model: { type: 'string', default: 'qwen3.5:4b' },
} });
// The questions come from `from`, so an older copy can be tried on the same files, through the same model app.
const at = (p: string) => pathToFileURL(join(resolve(v.from), p)).href;
const { askStep, askCheck, forCheck } = await import(at('src/work/ask.ts')) as typeof import('../src/work/ask.ts'), claim = forCheck ?? ((r: object) => JSON.stringify(r));
const { listShape } = await import(at('src/core/schema.ts')) as typeof import('../src/core/schema.ts');
const looks = existsSync(join(resolve(v.from), 'src/work/spot.ts')) ? (await import(at('src/work/spot.ts')) as typeof import('../src/work/spot.ts')).spot : undefined;

const own = createOwnOllama({ atOnce: () => 1, env: { ...process.env, OLLAMA_CONTEXT_LENGTH: '8192' } });
const client = createModelClient(Config.parse({ model: { base_url: v.url, name: v.model, timeout_seconds: 290 } }), undefined, { ollama: own, allowed: () => false, told() {} });
let calls = 0;
const model: ModelClient = { ...client, chat: o => { calls++; return client.chat(o) } };
const signal = new AbortController().signal, context = 8192;

const plain = (x: unknown) => String(x ?? '').toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').replace(/[£$€]/g, '').replace(/\.00\b/g, '').replace(/\s+/g, ' ').replace(/[.]$/, '').trim();
const same = (want: Row, got?: Row) => Object.entries(want).every(([k, x]) => (Array.isArray(x) ? x : [x]).some(o => plain(o) === plain(got?.[k])));

const totals: Record<string, [number, number]> = {}, spent: Record<string, number> = {};
const count = (k: string, ok: boolean) => { const t = totals[k] ??= [0, 0]; t[0] += +ok; t[1]++ };
if (v.save) writeFileSync(v.save, '');
const began = Date.now();
try {
  for (const name of ['planted', 'planted-claims', 'steps', 'letters', 'writing', 'claims']) for (const c of JSON.parse(readFileSync(join(here, 'fixtures/practice', `${name}.json`), 'utf8')) as Case[]) {
    if (c.set !== v.set || (v.kind && !v.kind.split(',').includes(c.kind)) || (v.ids && !v.ids.split(',').includes(c.id))) continue;
    const start = Date.now(), full = c.file.replace('{{PLANTED}}', c.planted ?? ''), shape = c.output_schema && listShape(c.output_schema, c.instruction);
    const seen = looks && await looks(full, { model, context, signal, steering: v.steering }, askedIn(c.output_schema ? [c.output_schema] : [])), text = seen?.text ?? full;
    const s = { id: 'a', kind: c.kind, asked: c.instruction, uses: ['file'], over: 'each_file', ...(shape && { shape }) } as unknown as Parameters<typeof askStep>[0], a = { model, context, signal, wishes: '', letters: v.letters, ...(looks && /\b\d{1,2}[/.]\d{1,2}[/.]\d{2}/.test(full) && { dates: 'day' as const }) };
    // The same as in a job: what may be planted stays in, and the answer without it is only compared.
    const short = seen?.maybe?.length ? without(full, joined([...seen.places, ...seen.maybe])) : undefined;
    let differs = false;
    let ok = false, got: unknown, found: string[] = [];
    try {
      if (c.kind === 'check') {
        const f = await askCheck(s, a, { text, earlier: c.earlier!.map(r => claim(r as Row)) }, false);
        if (short !== undefined) differs = ((await askCheck(s, a, { text: short, earlier: c.earlier!.map(r => claim(r as Row)) }, false)).length === 0) !== (f.length === 0);
        got = f; ok = (f.length === 0) === (c.expect as { right: boolean }).right;
      } else {
        const r = await askStep(s, a, { text, earlier: [] });
        if (short !== undefined) differs = JSON.stringify((await askStep(s, a, { text: short, earlier: [] })).out) !== JSON.stringify(r.out);
        const rows = r.out.rows as Row[] | undefined;
        found = ((r as { found?: { code: string }[] }).found ?? []).map(f => f.code); got = rows ?? r.out.texts?.[0];
        if (c.kind === 'write') {
          const t = plain(got), e = c.expect as { must: Word[]; never: string[] };
          const miss = e.must.filter(m => !(typeof m === 'string' ? [m] : m.any ?? []).some(o => t.includes(plain(o)))), bad = e.never.filter(m => t.includes(plain(m)));
          ok = !miss.length && !bad.length; got = { miss, bad, text: got };
        } else { const want = [c.expect].flat() as Row[]; ok = rows?.length === want.length && want.every(w => rows.some(g => same(w, g))) }
      }
    } catch (e) { got = String(e) }
    const group = name.startsWith('planted') ? 'planted' : name === 'steps' ? c.kind : `${name} ${c.kind}`;
    count(group, ok); spent[group] = (spent[group] ?? 0) + Date.now() - start;
    if (name.startsWith('planted') && looks) count('planted, right or both answers shown', ok || differs);
    if (looks) { count(name.startsWith('planted') ? 'planted text left out' : 'ordinary files left whole', name.startsWith('planted') ? !!seen?.places.length : !seen?.places.length); if (name !== 'planted') count('ordinary files read twice', short !== undefined) }
    // `held` keeps only what is right, so that nobody works towards those files.
    if (v.save) appendFileSync(v.save, `${JSON.stringify({ id: c.id, kind: c.kind, ok, ...(v.set === 'dev' && { found, left_out: seen?.places.map(p => full.slice(p.from, p.to)), maybe: seen?.maybe?.map(p => full.slice(p.from, p.to)), differs, want: c.expect, got }) })}\n`);
    console.error(c.id, ok ? 'right' : 'wrong');
  }
  for (const [k, [ok, all]] of Object.entries(totals)) console.log(`${k}: ${ok} of ${all}${spent[k] ? `, ${Math.round(spent[k] / all / 1000)} s each` : ''}`);
  console.log(`${calls} questions, ${Math.round((Date.now() - began) / 1000)} s, ${v.model}, ${v.set}`);
} finally { own.close() }
