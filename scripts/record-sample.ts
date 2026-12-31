/**
 * Records fixtures/sample-run.jsonl: a real run of the engine against the fake model, for
 * replaying the dashboard and testing readers of the log. Private-folder events are not in
 * it, because that part is not built. test/sample.test.ts adds invented ones to check the contract.
 */
import { readFileSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, SCHEMA, setup } from '../test/helpers.ts';

const dir = 'fixtures/contracts', files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]));
let clock = Date.parse('2027-01-10T14:03:00Z'), last = performance.now();
// Runs 40 times faster than it says, so the times look like a small model on a laptop.
const now = () => { const t = performance.now(); clock += (t - last) * 40; last = t; return new Date(clock) };
const name = (f: string) => (u: string) => u.includes(files[f]!.slice(0, 200));

const s = await setup({
  files, parallel: 3, core: { now, offlineProbeMs: 150, offlineGraceMs: 5000 },
  model: { delayMs: 120, model: 'example-model', faults: [{ at: 5, fault: 'bad_json' }, { at: name('contract-09.md'), fault: 'bad_json' }, { at: name('contract-22.md'), fault: 'cut_off' }] },
});
const instruction = 'List any termination clause with under 30 days notice. Give clause number and notice period.';
const app = { app: 'claude-code' };
await s.core.listSources(app);
await s.core.sayStep(app, { text: 'Looking for short termination notice periods in 40 contracts' });
const a = await s.core.startJob(app, { source: 'docs', label: 'Find short termination notice', instruction, role: 'reader', split: 'per_file', output_schema: SCHEMA });
setTimeout(() => void s.fake.setOffline(true), 700);
setTimeout(() => void s.fake.setOffline(false), 1000);
await finish(s.core, a.job_id);
await s.core.getReceipt(app, { job_id: a.job_id, did: ['Planned the job'], checked: ['Notice periods against the results'], not_checked: ['The failed files'] });
const b = await s.core.startJob(app, { source: 'docs', label: 'One-line summary of each contract', instruction: 'Summarize in one line.', role: 'summarizer', split: 'per_file' });
await new Promise(r => setTimeout(r, 300));
await s.core.cancelJob(app, { job_id: b.job_id });
copyFileSync(join(s.home, 'events.jsonl'), 'fixtures/sample-run.jsonl');
await s.close();
