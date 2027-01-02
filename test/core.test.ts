import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { LwError, MAX_PAGE_CHARS, TOOLS } from '../src/contract/index.ts';
import { loadConfig } from '../src/core/config.ts';
import { formPath, settleForm, writeForm } from '../src/private/form.ts';
import { finish, job, me, SCHEMA, setup } from './helpers.ts';

const code = (c: string) => (e: unknown) => e instanceof LwError && e.code === c;
const types = (ev: { type: string }[]) => ev.map(e => e.type);

test('40 contracts: right answers, events in order, receipt matches the log', async () => {
  const dir = 'fixtures/contracts', files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]));
  const expected = JSON.parse(readFileSync('fixtures/contracts-expected.json', 'utf8'));
  const s = await setup({ files, parallel: 4, model: { delayMs: 25 } });
  try {
    const started = await s.core.startJob(me, { ...job, instruction: 'List any termination clause with under 30 days notice.', output_schema: SCHEMA });
    assert.equal(started.units, 40);
    const r = await finish(s.core, started.job_id);
    TOOLS.check_job.output.parse({ ...r, results: r.results });
    assert.equal(r.status, 'done');
    assert.equal(r.results.length, 40);
    for (const x of r.results) assert.deepEqual(x.items, expected[x.file], x.file);
    assert.ok(r.results.every(x => x.origin === 'local'));
    assert.equal(s.fake.maxInFlight, 4);

    const { receipt, pr_text } = await s.core.getReceipt(me, { job_id: started.job_id, did: ['Planned'], checked: [], not_checked: ['nothing known'] });
    const ev = await s.events();
    assert.deepEqual(ev.map(e => e.seq), ev.map((_, i) => i + 1));
    assert.equal(receipt.from_log.local.units_done, ev.filter(e => e.type === 'unit.done').length);
    assert.equal(receipt.from_log.claude.chars_received, ev.reduce((n, e) => n + (e.type === 'claude.received' ? e.chars : 0), 0));
    assert.match(pr_text, /Not checked: nothing known/);
    const t = types(ev);
    assert.ok(t.lastIndexOf('unit.queued') < t.indexOf('job.started') && t.indexOf('job.started') < t.indexOf('unit.started'));
    assert.ok(t.lastIndexOf('unit.done') < t.indexOf('job.done'));
    const raw = readFileSync(join(s.home, 'events.jsonl'), 'utf8');
    assert.ok(!raw.includes('contract-') && !raw.includes('termination clause'), 'no file names or instructions in the log');
  } finally { await s.close() }
});

test('received.jsonl holds exactly what Claude got', async () => {
  const s = await setup();
  try {
    const { job_id } = await s.core.startJob(me, job);
    const r = await finish(s.core, job_id);
    const lines = readFileSync(join(s.home, 'received.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.deepEqual(lines.flatMap(l => l.results), r.results);
  } finally { await s.close() }
});

test('a folder whose form in the Claude app came back empty starts nothing until the person decides', async () => {
  const s = await setup();
  try {
    const at = loadConfig(s.home).sources.find(x => x.id === job.source)!.path;
    writeForm(formPath(s.home, 'desktop'), { folders: [at], model: '', output: '', added: [at], ask: true });
    await assert.rejects(s.core.startJob(me, job), code('needs_confirmation'));
    const waiting = (await s.core.listSources(me)).sources[0]!;
    assert.deepEqual([waiting.ready, waiting.not_ready_reason], [false, 'needs_confirmation'], 'Claude is told before it tries');
    settleForm(s.home);
    await finish(s.core, (await s.core.startJob(me, job)).job_id);
  } finally { await s.close() }
});

test('an unconfirmed folder and a folder made private mid-job all give nothing', async () => {
  const u = await setup({ confirm: false });
  try {
    await assert.rejects(u.core.startJob(me, job), code('needs_confirmation'));
    assert.equal((await u.core.listSources(me)).sources[0]!.not_ready_reason, 'needs_confirmation');
  } finally { await u.close() }
  const m = await setup();
  try {
    const { job_id } = await m.core.startJob(me, job);
    m.writeConfig({ sources: [{ ...m.src, mode: 'private' }] });
    await assert.rejects(finish(m.core, job_id), code('private_mode_unavailable'));
    assert.ok(!types(await m.events()).includes('claude.received'));
  } finally { await m.close() }
});

test('bad answers get one retry, then fail and are reported', async () => {
  const s = await setup({ parallel: 1, model: { faults: [{ at: u => u.includes('beta'), fault: 'bad_json' }, { at: u => u.includes('gamma'), fault: 'cut_off' }] } });
  try {
    const { job_id } = await s.core.startJob(me, { ...job, output_schema: SCHEMA });
    const r = await finish(s.core, job_id);
    assert.equal(r.status, 'done');
    assert.deepEqual(r.failed_units.map(f => [f.file, f.error_code]), [['b.md', 'bad_format'], ['c.md', 'too_large']]);
    assert.equal(types(await s.events()).filter(t => t === 'unit.retried').length, 1);
    const { receipt } = await s.core.getReceipt(me, { job_id, did: ['x'], checked: [], not_checked: ['the failed files'] });
    assert.equal(receipt.from_log.local.units_failed, 2);
  } finally { await s.close() }
});

test('one bad reply then a good one ends well', async () => {
  const s = await setup({ parallel: 1, model: { faults: [{ at: 1, fault: 'http_500' }] } });
  try {
    const r = await finish(s.core, (await s.core.startJob(me, job)).job_id);
    assert.deepEqual([r.status, r.progress.done, r.progress.failed], ['done', 3, 0]);
  } finally { await s.close() }
});

test('every unit failing fails the job', async () => {
  const s = await setup({ model: { faults: [{ at: () => true, fault: 'http_500' }] } });
  try {
    const r = await finish(s.core, (await s.core.startJob(me, job)).job_id);
    assert.deepEqual([r.status, r.error_code, r.results.length], ['failed', 'model_error', 0]);
  } finally { await s.close() }
});

test('a job cancelled from the dashboard is logged as the person\'s doing', async () => {
  const s = await setup({ parallel: 1, model: { delayMs: 150 } });
  try {
    const { job_id } = await s.core.startJob(me, job);
    s.core.cancelForPerson(job_id);
    assert.equal((await s.core.checkJob(me, { job_id, after: 0, wait_seconds: 5 })).status, 'cancelled');
    assert.deepEqual((await s.events()).filter(e => e.type === 'job.cancelled').map(e => e.actor), [{ kind: 'person' }]);
    s.core.cancelForPerson(job_id);
    assert.equal(types(await s.events()).filter(x => x === 'job.cancelled').length, 1);
    assert.throws(() => s.core.cancelForPerson('job_99'), code('unknown_job'));
  } finally { await s.close() }
});

test('cancel and Stop everything halt work at once, and nothing follows', async () => {
  const s = await setup({ parallel: 1, model: { delayMs: 150 } });
  try {
    const a = await s.core.startJob(me, job);
    const c = await s.core.cancelJob(me, { job_id: a.job_id });
    assert.deepEqual([c.status, c.progress.cancelled, c.progress.running], ['cancelled', 3, 0]);
    const b = await s.core.startJob(me, job);
    await s.core.stopEverything();
    assert.equal((await s.core.checkJob(me, { job_id: b.job_id, after: 0, wait_seconds: 5 })).status, 'cancelled');
    await assert.rejects(s.core.startJob(me, job), code('floor_stopped'));
    await new Promise(r => setTimeout(r, 250));
    const t = types(await s.events());
    assert.ok(!t.includes('unit.done') && !t.includes('unit.failed'));
    assert.equal(t.filter(x => x === 'job.cancelled').length, 2);
    await s.restart();
    await assert.rejects(s.core.startJob(me, job), code('floor_stopped'), 'still stopped after a restart');
    await s.core.resume();
    assert.equal((await finish(s.core, (await s.core.startJob(me, job)).job_id)).status, 'done');
  } finally { await s.close() }
});

test('model going away mid-job: resumes if it comes back, fails if it does not', async () => {
  // Windows can take longer than the usual 400 ms to say that nothing answers at an address. The model would then be back, and the job already given up.
  const s = await setup({ parallel: 1, model: { delayMs: 60 }, core: { offlineGraceMs: 3_000 } });
  try {
    const a = await s.core.startJob(me, job);
    await new Promise(r => setTimeout(r, 90)); await s.fake.setOffline(true);
    await new Promise(r => setTimeout(r, 120));
    assert.equal((await s.core.floorStatus()).model.online, false);
    await s.fake.setOffline(false);
    const r = await finish(s.core, a.job_id);
    assert.deepEqual([r.status, r.progress.done], ['done', 3]);
    const b = await s.core.startJob(me, job);
    await s.fake.setOffline(true);
    const f = await finish(s.core, b.job_id);
    assert.deepEqual([f.status, f.error_code], ['failed', 'model_offline']);
    await assert.rejects(s.core.startJob(me, job), code('model_offline'));
    await s.fake.setOffline(false);
    assert.equal((await finish(s.core, (await s.core.startJob(me, job)).job_id)).status, 'done');
  } finally { await s.close() }
});

test('restart: running jobs are reported failed, finished results are still there', async () => {
  const s = await setup({ parallel: 1, model: { delayMs: 40 } });
  try {
    const done = await s.core.startJob(me, job);
    const before = await finish(s.core, done.job_id);
    const cut = await s.core.startJob(me, job);
    await s.restart();
    const r = await s.core.checkJob(me, { job_id: cut.job_id, after: 0, wait_seconds: 0 });
    assert.deepEqual([r.status, r.error_code], ['failed', 'server_restarted']);
    assert.deepEqual((await finish(s.core, done.job_id)).results, before.results);
    assert.equal((await s.core.startJob(me, job)).job_id, 'job_3');
  } finally { await s.close() }
});

test('a half-written last line is dropped; a damaged log is refused', async () => {
  const s = await setup();
  try {
    await finish(s.core, (await s.core.startJob(me, job)).job_id);
    await s.core.close();
    const f = join(s.home, 'events.jsonl'), good = readFileSync(f, 'utf8');
    writeFileSync(f, good + '{"v":1,"seq":');
    await s.crash();
    assert.ok(readFileSync(f, 'utf8').startsWith(good));
    await s.core.close();
    writeFileSync(f, good.split('\n').slice(1).join('\n'));
    await assert.rejects(s.crash());
    writeFileSync(f, good); await s.crash();
  } finally { await s.close() }
});

test('two jobs share the workers fairly', async () => {
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}.md`, 'x']));
  const s = await setup({ files, parallel: 2, model: { delayMs: 10 } });
  try {
    const a = await s.core.startJob(me, job), b = await s.core.startJob(me, job);
    await Promise.all([finish(s.core, a.job_id), finish(s.core, b.job_id)]);
    const order = (await s.events()).flatMap(e => e.type === 'unit.done' ? [e.job_id] : []);
    assert.ok(order.indexOf(b.job_id) < 6, 'the second job starts before the first ends');
    assert.equal(s.fake.maxInFlight, 2);
  } finally { await s.close() }
});

test('long files: per_file fails honestly, per_chunk covers every character', async () => {
  const long = Array.from({ length: 3000 }, (_, i) => `Line ${i} of the long file.`).join('\n');
  const s = await setup({ files: { 'long.md': long, 'short.md': 'hi' }, context: 4096 });
  try {
    const a = await finish(s.core, (await s.core.startJob(me, job)).job_id);
    assert.deepEqual(a.failed_units.map(f => [f.file, f.error_code]), [['long.md', 'too_large']]);
    const n = s.fake.requests.length;
    const b = await finish(s.core, (await s.core.startJob(me, { ...job, split: 'per_chunk' })).job_id);
    assert.deepEqual([b.status, b.progress.failed], ['done', 0]);
    const sent = JSON.stringify(s.fake.requests.slice(n));
    for (let i = 0; i < 3000; i += 7) assert.ok(sent.includes(`Line ${i} of`), `line ${i} was sent`);
    assert.match(b.results.find(r => r.file === 'long.md')!.part!, /^\d+ of \d+$/);
  } finally { await s.close() }
});

test('big results are paged and nothing is lost or repeated', async () => {
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${i}.md`, 'x']));
  const s = await setup({ files, parallel: 8, model: { answer: () => 'y'.repeat(5000) } });
  try {
    const { job_id } = await s.core.startJob(me, job);
    const seen: string[] = [];
    let after = 0, pages = 0;
    for (;;) {
      const r = await s.core.checkJob(me, { job_id, after, wait_seconds: 5 });
      assert.ok(JSON.stringify(r.results).length <= MAX_PAGE_CHARS);
      seen.push(...r.results.map(x => x.unit_id)); after = r.next_after; pages++;
      if (!r.more && r.status === 'done') break;
    }
    assert.ok(pages >= 3); assert.equal(new Set(seen).size, 30); assert.equal(seen.length, 30);
  } finally { await s.close() }
});

test('unsafe or wrong output_schema is refused before anything runs', async () => {
  const s = await setup();
  try {
    for (const bad of [{ type: 'array' }, { type: 'object', properties: { a: { type: 'string', pattern: '(a+)+$' } } }, { type: 'object', properties: { a: { $ref: 'http://x' } } }, { type: 'object', nonsense: 1 }])
      await assert.rejects(s.core.startJob(me, { ...job, output_schema: bad }), code('bad_schema'), JSON.stringify(bad));
    // A field may be called "pattern"; only the keyword is refused.
    assert.equal((await finish(s.core, (await s.core.startJob(me, { ...job, output_schema: { type: 'object', properties: { pattern: { type: 'string' } } } })).job_id)).status, 'done');
  } finally { await s.close() }
});

test('text Claude wrote is redacted in events and receipts', async () => {
  const s = await setup();
  try {
    const { job_id } = await s.core.startJob(me, { ...job, label: 'Mail zed@example.test or 0123 456 7890' });
    await finish(s.core, job_id);
    await s.core.sayStep(me, { text: 'Writing to zed@example.test\nnow' });
    const { receipt } = await s.core.getReceipt(me, { job_id, did: ['Wrote to zed@example.test'], checked: [], not_checked: ['x'] });
    const all = JSON.stringify([await s.events(), receipt, await s.core.floorStatus()]);
    assert.ok(!all.includes('zed@') && !all.includes('456 7890'));
  } finally { await s.close() }
});

test('check_job stops waiting when its caller goes away', async () => {
  const s = await setup({ parallel: 1, model: { delayMs: 400 } });
  try {
    const { job_id } = await s.core.startJob(me, job), a = new AbortController(), t = Date.now();
    setTimeout(() => a.abort(), 30);
    await s.core.checkJob(me, { job_id, after: 0, wait_seconds: 45 }, a.signal);
    assert.ok(Date.now() - t < 300);
  } finally { await s.close() }
});

test('status before any job says whether the model app is there', async () => {
  const s = await setup();
  try { assert.equal((await s.core.floorStatus()).model.online, true) } finally { await s.close() }
  const gone = await setup();
  try {
    await gone.fake.setOffline(true);
    const status = await gone.core.floorStatus();
    assert.equal(status.model.online, false);
    await gone.fake.setOffline(false);
    assert.equal((await finish(gone.core, (await gone.core.startJob(me, job)).job_id)).status, 'done', 'an offline answer does not block the next job');
  } finally { await gone.close() }
});

test('the model is told the fields and what each one means', async () => {
  const x = await setup({ files: { 'a.md': 'alpha' } });
  try {
    const schema = { type: 'object', required: ['quote'], properties: { quote: { type: 'string', description: 'The exact full sentence' } } };
    await finish(x.core, (await x.core.startJob(me, { ...job, output_schema: schema })).job_id);
    const asked = JSON.stringify(x.fake.requests.at(-1)!.messages);
    assert.match(asked, /The exact full sentence/);
    await finish(x.core, (await x.core.startJob(me, job)).job_id);
    assert.doesNotMatch(JSON.stringify(x.fake.requests.at(-1)!.messages), /JSON Schema/);
  } finally { await x.close() }
});
