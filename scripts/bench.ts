/**
 * Runs the clause check on a real local model through the real engine, and scores it.
 *   node scripts/bench.ts --model qwen3.5:4b --parallel 2 --files 40 [--url http://127.0.0.1:11434/v1] [--context 4096]
 * Uses invented contracts and a temporary data folder.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { confirmSource } from '../src/core/confirm.ts';
import { createCore } from '../src/core/core.ts';
import { makeContracts } from '../src/fake-model/contracts.ts';
import { finish, SCHEMA } from '../test/helpers.ts';

const { values: v } = parseArgs({ options: {
  model: { type: 'string' }, parallel: { type: 'string', default: '1' }, files: { type: 'string', default: '40' },
  url: { type: 'string', default: 'http://127.0.0.1:11434/v1' }, context: { type: 'string' }, misses: { type: 'boolean', default: false },
  quote: { type: 'boolean', default: false }, short: { type: 'boolean', default: false },
} });
const QUOTED = { ...SCHEMA, required: ['clause', 'notice_days', 'quote'], properties: {
  clause: { type: 'string', description: 'The clause number only, such as 7' }, notice_days: { type: 'integer', description: 'The notice period in days' },
  quote: { type: 'string', description: 'The exact full sentence that sets the notice period, copied word for word' },
} };
const contracts = makeContracts(40).slice(0, Number(v.files)).map(c => ({ ...c, name: `${c.name}.md` }));
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-bench-'))), home = join(base, 'home'), docs = join(base, 'docs');
mkdirSync(home); mkdirSync(docs);
for (const c of contracts) writeFileSync(join(docs, c.name), c.text);
const src = { id: 'docs', path: docs, mode: 'open', approval_level: 'ask_every' } as const;
writeFileSync(join(home, 'config.json'), JSON.stringify({
  model: { base_url: v.url, name: v.model, max_parallel: Number(v.parallel), ...(v.context && { context_tokens: Number(v.context) }) }, sources: [src],
}));
confirmSource(home, src, docs);
const core = await createCore({ home }), app = { app: 'bench' };
try {
  const t = performance.now();
  const { job_id } = await core.startJob(app, {
    source: 'docs', label: 'Clause check', role: 'reader', split: 'per_file', output_schema: v.quote ? QUOTED : SCHEMA,
    instruction: v.short ? 'Find every clause that lets a party end the agreement with less than 30 days notice.' : 'List every clause that lets a party terminate or cancel the agreement with LESS THAN 30 days notice. Give the clause number and the notice period in days. Leave out clauses with 30 days or more, and periods that are not termination notice, such as payment or inspection.',
  });
  const r = await finish(core, job_id), seconds = (performance.now() - t) / 1000;
  let plain = 0, exact = 0, sentence = 0, rows = 0;
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  for (const c of contracts) for (const i of r.results.find(x => x.file === c.name)?.items ?? []) {
    const q = flat(String(i.quote ?? '')), all = flat(c.text), at = all.indexOf(q);
    rows++; if (/^\d+$/.test(String(i.clause))) plain++;
    if (q && at >= 0) { exact++; if (/[.]$/.test(q) && (at === 0 || /[.\d#*] $/.test(all.slice(0, at)) || /^[A-Z]/.test(q))) sentence++ }
    if (v.misses && v.quote && at < 0) console.error('not in file:', c.name, q.slice(0, 120));
  }
  let hit = 0, extra = 0, missed = 0, perfect = 0;
  for (const c of contracts) {
    const got = r.results.find(x => x.file === c.name)?.items;
    const key = (i: Record<string, unknown>) => `${String(i.clause).match(/\d+/)?.[0]}:${i.notice_days}`;
    const want = new Set(c.expected.map(e => key({ ...e }))), have = new Set((got ?? []).map(key));
    const h = [...have].filter(k => want.has(k)).length;
    hit += h; extra += have.size - h; missed += want.size - h;
    if (got && h === want.size && have.size === h) perfect++;
    else if (v.misses) console.error(c.name, 'want', [...want], 'got', got ? [...have] : 'failed');
  }
  const ms = readFileSync(join(home, 'events.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.type === 'unit.done').map(e => e.metrics.ms).sort((a, b) => a - b);
  console.log(JSON.stringify({
    model: v.model, parallel: Number(v.parallel), files: contracts.length, status: r.status, failed: r.progress.failed,
    seconds: Math.round(seconds), files_per_minute: +(60 * r.progress.done / seconds).toFixed(1), median_unit_s: +((ms[ms.length >> 1] ?? 0) / 1000).toFixed(1),
    perfect_files: perfect, ...(v.quote && { rows, clause_number_only: plain, quote_in_file: exact, whole_sentence: sentence }), found: hit, missed, extra,
    chars_in_files: contracts.reduce((n, c) => n + c.text.length, 0), chars_to_claude: (await core.floorStatus()).chars_to_claude,
  }));
} finally { await core.close(); rmSync(base, { recursive: true, force: true }) }
