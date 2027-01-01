import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { KeptJob, SERVED_TOOLS, Steps, TOOLS } from '../src/contract/index.ts';
import { codeReads } from '../src/contract/work.ts';
import type { KeptJob as Kept } from '../src/contract/index.ts';
import { listShape } from '../src/core/schema.ts';
import { SAMPLE_STEPS, standInWork } from '../src/fake-model/work.ts';
import { INSTRUCTIONS } from '../src/mcp/server.ts';
import { jobPrompt, JOBS } from '../src/tasks/jobs.ts';
import { createKeptJobs, holdsName, keptPath, MAX_KEPT, toKeep } from '../src/tasks/kept.ts';
import { TASKS } from '../src/tasks/tasks.ts';

const at = async (run: (home: string) => unknown) => { const home = mkdtempSync(join(tmpdir(), 'lw-')); try { await run(home) } finally { rmSync(home, { recursive: true, force: true }) } };
const bills: Omit<Kept, 'id'> = { title: 'Monthly bills', for_what: 'Supplier bills at the end of a month', steps: SAMPLE_STEPS, output: { step: 'table', save: { as: 'table', format: 'xlsx' } } };

test('every ready-made job with steps is one start_job accepts, and can be kept', () => {
  assert.equal(new Set([...JOBS, ...TASKS].map(j => j.id)).size, JOBS.length + TASKS.length);
  for (const j of JOBS) {
    TOOLS.start_job.input.parse({ source: 'docs', label: j.label, steps: j.steps, result: j.result, trial: 3 });
    KeptJob.parse({ id: 'kept_1', title: j.title, for_what: j.does, steps: j.steps, output: { step: j.result } });
    assert.ok(j.id.startsWith(`${j.field}-`) && j.check && j.adapt, j.id);
    assert.match(jobPrompt(j, 'bills'), new RegExp(`bills.*"${j.id}"`));
    for (const s of j.steps) if (s.output_schema) listShape(s.output_schema);
    // A code step that names a field no earlier step gives would only ever make doubts.
    const fields = new Map<string, string[]>();
    for (const s of j.steps) {
      const c = s.code, gives = (id: string) => fields.get(id)!, need = (id: string, ...f: string[]) => { for (const x of f) assert.ok(gives(id).includes(x), `${j.id} ${s.id}: ${id} has no ${x}`) };
      let out = Object.keys(s.output_schema?.properties ?? {});
      if (c) {
        for (const id of codeReads(c)) assert.ok(s.uses.includes(id), `${j.id} ${s.id} uses ${id}`);
        if (c.do === 'sum') { need(c.of, c.field, ...c.by ? [c.by] : []); out = [...c.by ? [c.by] : [], c.into] }
        if (c.do === 'compare') for (const v of [c.left, c.right]) if ('step' in v) need(v.step, v.field);
        if (c.do === 'duplicates' || c.do === 'in_file') need(c.of, ...c.fields);
        if (c.do === 'fill_template') need(c.of, ...[...c.template.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]!));
        if (c.do === 'join') out = [...gives(c.left), ...gives(c.right)];
      }
      fields.set(s.id, out);
    }
  }
});

test('a kept job is there next time, and an id is never used twice', () => at(home => {
  const kept = createKeptJobs({ home });
  assert.deepEqual(kept.list(), []);
  assert.equal(kept.keep(bills).id, 'kept_1');
  assert.throws(() => kept.keepForClaude({ ...bills, title: ' monthly  bills ' }), /that title/);
  kept.remove('kept_1');
  assert.equal(kept.keepForClaude(bills).id, 'kept_2');
  assert.deepEqual(createKeptJobs({ home }).list(), [{ ...bills, id: 'kept_2' }]);
  for (let n = 1; n < MAX_KEPT; n++) kept.keep({ ...bills, title: `Bills ${n}` });
  assert.throws(() => kept.keep({ ...bills, title: 'One more' }), /up to/);
}));

test('a kept job holds no labels and no file names', () => at(home => {
  const kept = createKeptJobs({ home, names: () => ['clients/Zanzibarova hearing.docx', 'invoice.pdf', 'scan0042.pdf'] });
  const withText = (instruction: string) => ({ ...bills, steps: Steps.parse([{ ...SAMPLE_STEPS[0]!, instruction }]), output: { step: 'details' } });
  for (const keep of [kept.keep, kept.keepForClaude]) {
    for (const bad of [{ ...bills, title: 'Bills of [name 3]' }, withText('List payments to [Organisation 2].')]) assert.throws(() => keep(bad), /label/);
    for (const bad of [{ ...bills, for_what: 'For report.final.PDF' }, withText('Look at Invoice.pdf first.')]) assert.throws(() => keep(bad), /name of a file/);
  }
  assert.throws(() => kept.keep({ ...bills, title: 'Zanzibarova  Hearing' }), /name of a file/);
  assert.throws(() => kept.keep(withText('As in scan0042, copy the total.')), /name of a file/);
  // For Claude the answer is the same whether or not a file has that name.
  assert.equal(kept.keepForClaude({ ...bills, title: 'Zanzibarova hearing' }).id, 'kept_1');
  assert.equal(kept.keep({ ...withText('Copy the total of each invoice, in any .pdf file.'), title: 'Invoices' }).id, 'kept_2');
  assert.equal(holdsName('hearings', ['hearing 7.docx']), false);
}));

test('a list that can\'t be read is never written over', () => at(home => {
  writeFileSync(keptPath(home), '{"last": 3, "jobs": [], "newer": true}');
  const kept = createKeptJobs({ home });
  assert.deepEqual(kept.list(), []);
  assert.throws(() => kept.keep(bills), { code: 'config_invalid' });
  assert.ok(existsSync(keptPath(home)) && readFileSync(keptPath(home), 'utf8').includes('newer'));
}));

test('keeping a job does not say who the person chose for a step', () => {
  const work = standInWork(), before = toKeep(work.jobs()[0]!, 'Bills', 'Bills');
  work.assign('job_3', 'group', 'person');
  const job = work.jobs()[0]!;
  assert.equal(job.steps.find(s => s.id === 'group')!.who, 'person');
  assert.deepEqual(toKeep(job, 'Bills', 'Bills'), before);
  KeptJob.parse({ ...before, id: 'kept_1' });
});

test('Claude Code gets all of the guidance', () => {
  // It cuts descriptions and server instructions off at 2 KB.
  assert.ok(Buffer.byteLength(INSTRUCTIONS) <= 2048, `${Buffer.byteLength(INSTRUCTIONS)}`);
  for (const t of SERVED_TOOLS) assert.ok(Buffer.byteLength(TOOLS[t].description) <= 2048, t);
});
