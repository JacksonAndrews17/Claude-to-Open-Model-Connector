/** The one-page record, and deleting Halfdoor's own old records. */
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { LwError } from '../src/contract/index.ts';
import type { LocalCore } from '../src/core/api.ts';
import { buildRecord } from '../src/core/record.ts';
import { finish, job, me, setup } from './helpers.ts';
import type { SetupOptions } from './helpers.ts';
import { office, signIn } from './private-helpers.ts';

const DAY = 86_400_000;
const code = (c: string) => (e: unknown) => e instanceof LwError && e.code === c;

async function make(t: TestContext, o: SetupOptions = {}) {
  const clock = { t: Date.parse('2027-01-10T14:00:00Z') }, s = await setup({ ...o, core: { now: () => new Date(clock.t) } });
  t.after(() => s.close());
  const core = () => s.core as LocalCore;
  return {
    s, clock, core, records: () => core().records,
    text: () => { try { return readFileSync(join(s.home, 'received.jsonl'), 'utf8') } catch { return '' } },
    has: (...p: string[]) => existsSync(join(s.home, ...p)),
    record: async (more: object = {}) => buildRecord(await s.events(), s.home, { from: new Date(clock.t - 400 * DAY).toISOString(), to: new Date(clock.t).toISOString(), ...more }, new Date(clock.t)),
  };
}
const openJob = async (core: LocalCore) => { const { job_id } = await core.startJob(me, job); await finish(core, job_id); return job_id };
const receipt = (core: LocalCore, job_id: string) => core.getReceipt(me, { job_id, did: ['x'], checked: [], not_checked: ['y'] });

test('the record counts what was approved, edited, held back and sent, also after the text is deleted', async t => {
  const m = await make(t, { mode: 'private', files: { 'a.md': 'alpha', 'b.md': 'beta', 'c.md': 'gamma' } }), core = m.core();
  const { job_id } = await core.startJob(me, job);
  while (core.desk.jobs()[0]?.items.length !== 3) await new Promise(f => setTimeout(f, 10));
  const [a, b, c] = core.desk.jobs()[0]!.items;
  core.desk.approve([{ key: a!.key, hash: a!.hash }]);
  core.desk.edit(b!.key, b!.hash, 'Ask [name 1] and [name 2] at [email 1]');
  core.desk.reject(c!.key);
  const got = await finish(core, job_id);
  assert.equal(got.results.length, 2);

  const r = await m.record();
  const { first, last, ...row } = r.jobs[0]!;
  const sent = (await m.s.events()).reduce((n, e) => e.type === 'claude.received' ? n + e.chars : n, 0);
  assert.deepEqual(row, { job_id, label: 'Test job', source: 'docs', mode: 'private', level: 'ask_every', answered: 3, failed: 0, approved: 1, edited: 1, rejected: 1, expired: 0, unseen: 0, bypassed: 0, sent: 2, chars: sent });
  assert.deepEqual([r.markers, r.text_gone, r.models, r.totals.sent, r.names], [{ name: 2, email: 1 }, 0, ['fake-model'], 2, { times: 0, names: 0 }]);
  assert.equal((await m.record({ source: 'other' })).jobs.length, 0);
  assert.equal((await m.record({ job: 'job_9' })).jobs.length, 0);
  assert.equal((await m.record({ to: new Date(m.clock.t - DAY).toISOString() })).jobs.length, 0);

  m.clock.t += DAY;
  core.records.remove(new Date(m.clock.t).toISOString(), ['received'], true);
  const later = await m.record();
  assert.deepEqual([later.totals, later.markers, later.text_gone], [r.totals, {}, 1]);
  assert.ok(later.names_gone_before);
  await assert.rejects(core.checkJob(me, { job_id, after: 0, wait_seconds: 0 }), code('server_restarted'), 'not in memory either');
});

test('an answer Claude reads twice is one answer in the history', async t => {
  const m = await make(t, { files: { 'a.md': 'alpha', 'b.md': 'beta' } }), core = m.core(), job_id = await openJob(core);
  await core.checkJob(me, { job_id, after: 0, wait_seconds: 0 });
  const r = await m.record();
  assert.deepEqual([r.totals.sent, r.different], [4, 2]);
});

test('a released-by-rule answer and one sent in bypass are told apart', async t => {
  const m = await make(t, { mode: 'private', files: { 'a.md': 'alpha' } }), core = m.core();
  for (const level of ['auto', 'bypass'] as const) { core.levels.change('docs', level, { confirm: true }); await openJob(core) }
  assert.deepEqual([(await m.record()).totals.unseen, (await m.record()).totals.bypassed], [1, 1]);
});

test('lists of names are counted, and a list deleted is recorded again when shown again', async t => {
  const m = await make(t, { mode: 'private' }), core = m.core();
  core.levels.changePrivacy('docs', { file_names: 'shown' }, { confirm: true });
  await core.listSources(me); await core.listSources(me);
  assert.deepEqual((await m.record()).names, { times: 1, names: 3 });
  assert.equal((await m.record({ job: 'job_1' })).names, undefined);
  m.clock.t += 1000;
  core.records.remove(new Date(m.clock.t).toISOString(), ['received'], true);
  assert.equal(m.text(), '');
  await core.listSources(me);
  assert.deepEqual((await m.record()).names, { times: 1, names: 3 });
});

test('nothing is deleted until the person chooses, and only our own records ever are', async t => {
  const m = await make(t), old = await openJob(m.core());
  await receipt(m.core(), old);
  writeFileSync(join(m.s.home, 'jobs', 'my notes.jsonl'), 'keep'); writeFileSync(join(m.s.home, 'numbers.json'), readFileSync(join(m.s.home, 'numbers.json'), { flag: 'a+' }).toString() || '{}');
  const numbers = readFileSync(join(m.s.home, 'numbers.json'), 'utf8');
  m.clock.t += 3000 * DAY;
  await m.s.restart();
  assert.ok(m.text() && m.has('jobs', `${old}.jsonl`) && m.has('receipts', 'rcpt_1.json'));
  assert.deepEqual([m.records().due(), m.records().state().rule.mode], [undefined, 'off']);

  const fresh = await openJob(m.core());
  const rule = { mode: 'auto', keep_days: 30, kinds: ['received', 'results'] } as const;
  assert.throws(() => m.records().setRule({ ...rule, kinds: [...rule.kinds] }, false), code('needs_confirmation'));
  assert.ok(m.has('jobs', `${old}.jsonl`) && !m.has('records.json'));
  m.records().setRule({ ...rule, kinds: [...rule.kinds] }, true);
  assert.deepEqual([m.has('jobs', `${old}.jsonl`), m.has('jobs', `${fresh}.jsonl`), m.has('receipts', 'rcpt_1.json')], [false, true, true], 'receipts were not chosen');
  assert.ok(!m.text().includes(`"${old}"`) && m.text().includes(`"${fresh}"`));
  assert.deepEqual(m.records().state().last!.counts, { received: 1, results: 1, receipts: 0 });
  await assert.rejects(m.core().checkJob(me, { job_id: old, after: 0, wait_seconds: 0 }), code('unknown_job'));
  assert.throws(() => m.records().setRule({ ...rule, keep_days: 7, kinds: ['received'] }, false), code('needs_confirmation'), 'sooner needs a yes');
  m.records().setRule({ ...rule, keep_days: 60, kinds: ['received', 'results'] }, false);

  m.clock.t += 61 * DAY;
  await m.s.restart();
  assert.equal(m.text(), '', 'deleted at start, without asking');
  assert.equal(m.records().state().last!.by, 'server');
  await assert.rejects(m.core().checkJob(me, { job_id: fresh, after: 0, wait_seconds: 0 }), code('unknown_job'));
  m.records().remove(new Date(m.clock.t).toISOString(), ['received', 'results', 'receipts'], true);
  assert.ok(!m.has('receipts', 'rcpt_1.json') && m.has('jobs', 'my notes.jsonl') && m.has('config.json') && m.has('confirmed.json'));
  assert.equal(readFileSync(join(m.s.home, 'numbers.json'), 'utf8'), numbers);
  for (const f of ['a.md', 'b.md', 'c.md']) assert.ok(existsSync(join(m.s.docs, f)));
  const next = await openJob(m.core());
  assert.equal(next, 'job_3', 'the log is whole, so numbers carry on');
});

test('"ask" waits for a yes, and "not now" waits a week', async t => {
  const m = await make(t), id = await openJob(m.core());
  m.records().setRule({ mode: 'ask', keep_days: 30, kinds: ['results', 'received'] }, false);
  assert.equal(m.records().due(), undefined);
  m.clock.t += 31 * DAY; await m.s.restart();
  const due = m.records().due()!;
  assert.deepEqual(due.counts, { received: 1, results: 1, receipts: 0 });
  assert.ok(m.has('jobs', `${id}.jsonl`) && m.text());
  m.records().later();
  m.clock.t += 6 * DAY; await m.s.restart();
  assert.equal(m.records().due(), undefined);
  m.clock.t += 2 * DAY; await m.s.restart();
  assert.ok(m.records().due());
  assert.throws(() => m.records().remove(due.before, due.kinds, false), code('needs_confirmation'));
  m.records().remove(due.before, due.kinds, true);
  assert.deepEqual([m.records().due(), m.text(), m.has('jobs', `${id}.jsonl`)], [undefined, '', false]);
});

test('a job still waiting keeps its records', async t => {
  const m = await make(t, { mode: 'private', files: { 'a.md': 'alpha', 'b.md': 'beta' } }), core = m.core();
  const { job_id } = await core.startJob(me, job);
  while (core.desk.jobs()[0]?.items.length !== 2) await new Promise(f => setTimeout(f, 10));
  const [a] = core.desk.jobs()[0]!.items;
  core.desk.approve([{ key: a!.key, hash: a!.hash }]);
  await core.checkJob(me, { job_id, after: 0, wait_seconds: 0 });
  m.clock.t += 60_000;
  core.records.remove(new Date(m.clock.t).toISOString(), ['received', 'results', 'receipts'], true);
  assert.ok(m.text().includes(job_id));
  assert.equal(core.desk.jobs()[0]!.items.length, 1);
});

test('damage deletes nothing by surprise: a broken rule, unreadable lines, and a folder that is a link', async t => {
  const m = await make(t), id = await openJob(m.core()), home = m.s.home;
  writeFileSync(join(home, 'records.json'), '{"mode":"auto","keep_days":0}');
  m.clock.t += 400 * DAY; await m.s.restart();
  assert.ok(m.records().state().broken && m.text());

  appendFileSync(join(home, 'received.jsonl'), 'half a line\n');
  utimesSync(join(home, 'received.jsonl'), new Date(m.clock.t), new Date(m.clock.t));
  m.records().remove(new Date(m.clock.t - DAY).toISOString(), ['received'], true);
  assert.equal(m.text(), 'half a line\n', 'its age is not known, so it stays');
  m.clock.t += 5000;
  m.records().remove(new Date(m.clock.t).toISOString(), ['received'], true);
  assert.equal(m.text(), '', 'deleting everything takes it too');

  const elsewhere = join(m.s.docs, 'elsewhere');
  mkdirSync(elsewhere); writeFileSync(join(elsewhere, `${id}.jsonl`), 'mine');
  rmSync(join(home, 'jobs'), { recursive: true });
  symlinkSync(elsewhere, join(home, 'jobs'), 'junction');
  m.records().remove(new Date(m.clock.t).toISOString(), ['results'], true);
  assert.ok(existsSync(join(elsewhere, `${id}.jsonl`)));
});

test('the page makes the record and deletes only with a confirmation', async t => {
  const o = await office(); t.after(() => o.close());
  const p = await signIn(o);
  const line = { ts: '2027-01-01T10:00:00.000Z', tool: 'list_sources', mode: 'private', chars: 9, results: [{ source: 'docs', names: ['a', 'b'] }] };
  writeFileSync(join(o.home, 'received.jsonl'), JSON.stringify(line) + '\n');
  const range = 'from=2027-01-01T00:00:00.000Z&to=2027-01-10T23:59:59.999Z';
  assert.deepEqual((await p.get(`/api/record?${range}`)).json.names, { times: 1, names: 2 });
  for (const bad of ['/api/record', '/api/record?from=x&to=y', `/api/record?${range}&more=1`, '/api/records-plan?days=-1&kinds=received', '/api/records-plan?days=1&kinds=config']) assert.equal((await p.get(bad)).status, 400, bad);
  const plan = (await p.get('/api/records-plan?days=5&kinds=received,results')).json;
  assert.deepEqual(plan.counts, { received: 1, results: 0, receipts: 0 });
  assert.equal((await p.post('/api/records-delete', { before: plan.before, kinds: plan.kinds })).json.error.code, 'needs_confirmation');
  assert.equal((await p.post('/api/records-delete', { before: '2030-01-01T00:00:00Z', kinds: ['received'], confirm: true })).status, 400);
  assert.equal((await p.post('/api/records-rule', { mode: 'off', keep_days: 30, kinds: [] })).status, 200);
  assert.equal((await p.post('/api/records-rule', { mode: 'ask', keep_days: 5, kinds: ['received'] })).status, 200);
  assert.deepEqual((await p.get('/api/state')).json.records_due.counts, plan.counts);
  assert.equal((await p.post('/api/records-delete', { before: plan.before, kinds: plan.kinds, confirm: true })).status, 200);
  assert.deepEqual([(await p.get('/api/received')).json.entries, (await p.get('/api/state')).json.records_due], [[], undefined]);
  assert.equal((await p.get('/api/records')).json.last.by, 'person');
});
