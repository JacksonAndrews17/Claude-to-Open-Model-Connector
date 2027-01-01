/**
 * Runs the ready-made tasks on the invented files in fixtures/tasks, on a real local model, and scores the answers.
 *   node scripts/try-tasks.ts --url http://127.0.0.1:11434/v1 --model qwen3.5:4b [--task home-bills] [--save answers.json]
 * In expected.json a list of values means any of them is right, {"any": [lists]} means either list is,
 * and an "optional" entry may be left out. Free text that is not listed there, such as "what", is not compared.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { confirmSource } from '../src/core/confirm.ts';
import { createCore } from '../src/core/core.ts';
import { TASKS } from '../src/tasks/tasks.ts';
import { finish, me } from '../test/helpers.ts';

type Item = Record<string, unknown>;
type Expected = Item[] | { any: Item[][] };
const { values: v } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:11434/v1' }, model: { type: 'string', default: 'qwen3.5:4b' },
  task: { type: 'string' }, context: { type: 'string', default: '8192' }, save: { type: 'string' },
} });
const FIXTURES = fileURLToPath(new URL('../fixtures/tasks/', import.meta.url));
const expected = JSON.parse(readFileSync(join(FIXTURES, 'expected.json'), 'utf8')) as Record<string, Record<string, Record<string, Expected>>>;
const tasks = TASKS.filter(t => !v.task || t.id === v.task);
if (!tasks.length) throw new Error(`There is no task called ${v.task}.`);

const norm = (x: unknown) => String(x).trim().toLowerCase();
const same = (want: Item, got: Item) => Object.entries(want).every(([k, w]) => k === 'optional' || [w].flat().some(o => norm(o) === norm(got[k])));
/** What is wrong with one answer, as short lines. None means fully right. */
function wrong(want: Item[], got: Item[]): string[] {
  const left = [...got], missed: Item[] = [];
  for (const w of [...want].sort((a, b) => Number(!!a.optional) - Number(!!b.optional))) {
    const i = left.findIndex(g => same(w, g));
    if (i >= 0) left.splice(i, 1);
    else if (!w.optional) missed.push(w);
  }
  const lines = missed.map(w => {
    // Pairs a missed entry with the leftover answer that agrees on the most fields.
    const score = (g: Item) => Object.keys(w).filter(k => same({ [k]: w[k] }, g)).length;
    const near = left.reduce<Item | undefined>((a, g) => score(g) > (a ? score(a) : 0) ? g : a, undefined);
    if (near) left.splice(left.indexOf(near), 1);
    return `want ${JSON.stringify(w)} got ${near ? JSON.stringify(near) : 'nothing'}`;
  });
  return [...lines, ...left.map(g => `extra ${JSON.stringify(g)}`)];
}

const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-tasks-'))), data = join(base, 'data');
mkdirSync(data);
const sources = Object.keys(expected).map(field => {
  const path = join(base, field);
  cpSync(join(FIXTURES, field), path, { recursive: true });
  return { id: field, path, mode: 'open', approval_level: 'ask_every' } as const;
});
writeFileSync(join(data, 'config.json'), JSON.stringify({
  model: { base_url: v.url, name: v.model, max_parallel: 1, context_tokens: Number(v.context), timeout_seconds: 290 }, sources,
}));
for (const s of sources) confirmSource(data, s, s.path);

const core = await createCore({ home: data });
const saved: Record<string, unknown> = {}, totals: string[] = [], start = performance.now();
try {
  for (const t of tasks) {
    const t0 = performance.now(), files = expected[t.field]![t.id]!;
    const { job_id } = await core.startJob(me, { ...t.job, source: t.field });
    const done = await finish(core, job_id);
    let right = 0;
    const lines: string[] = [];
    for (const [file, want] of Object.entries(files)) {
      const answers = done.results.filter(r => r.file === file);
      const failed = done.failed_units.find(f => f.file === file);
      const got = answers.flatMap(r => r.items ?? []);
      const options = Array.isArray(want) ? [want] : want.any;
      const problems = failed || !answers.length ? [`no answer (${failed?.error_code ?? done.error_code ?? done.status})`]
        : options.map(o => wrong(o, got)).sort((a, b) => a.length - b.length)[0]!;
      if (!problems.length) right++;
      lines.push(...problems.map(p => `  ${file}: ${p}`));
    }
    saved[t.id] = done;
    totals.push(`${t.id}: ${right}/${Object.keys(files).length}`);
    console.log(`${totals.at(-1)} files fully right (${Math.round((performance.now() - t0) / 1000)} s)`);
    for (const l of lines) console.log(l);
    if (v.save) writeFileSync(v.save, JSON.stringify(saved, null, 1));
  }
  console.log(`\n${totals.join('\n')}\ntotal time: ${Math.round((performance.now() - start) / 1000)} s`);
} finally {
  await core.close();
  rmSync(base, { recursive: true, force: true });
}
