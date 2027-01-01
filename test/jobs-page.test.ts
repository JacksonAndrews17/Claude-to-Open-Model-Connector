import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as later } from 'node:timers/promises';
import { LwError, TOOLS } from '../src/contract/index.ts';
import { standInSaver, standInWork } from '../src/fake-model/work.ts';
import { SHOW } from '../src/private/page.ts';
import { showFolder } from '../src/private/work-page.ts';
import { createKeptJobs } from '../src/tasks/kept.ts';
import { me, setup } from './helpers.ts';
import { call, office, signIn } from './private-helpers.ts';

async function start(t: TestContext) {
  const work = standInWork(), saver = standInSaver(), opened: string[] = [], into: (string | undefined)[] = [];
  const save = saver.save.bind(saver), kept = { home: '' };
  const o = await office({ page: {
    work, showFolder: f => { opened.push(f) },
    saver: { ...saver, save(r, as, name, to) { into.push(to); return save(r, as, name) } },
    kept: { list: () => store().list(), keep: j => store().keep(j), remove: id => store().remove(id) },
  } });
  kept.home = o.home;
  const store = () => createKeptJobs({ home: kept.home });
  t.after(() => o.close());
  return { o, work, saver, opened, into, store, s: await signIn(o) };
}

test('only the signed-in window reaches a job, not a terminal', async t => {
  const { o, s } = await start(t);
  for (const p of ['/api/work?job=job_2', '/api/work-source?job=job_2&unit=u1', '/api/kept?job=kept_1']) assert.equal((await call(o.page.port, 'GET', p)).status, 401, p);
  assert.equal((await call(o.page.port, 'POST', '/api/work-start', { job_id: 'job_3' })).status, 401);
  const key = randomBytes(32).toString('base64url'), { id } = o.page.terminal.ask(createHash('sha256').update(key).digest('hex'));
  await s.post('/api/terminal-allow', { id });
  const got = o.page.terminal.claim(id, key) as { token: string };
  assert.ok(got.token);
  const head = { 'x-lw-token': got.token };
  assert.notEqual((await call(o.page.port, 'GET', '/api/work?job=job_2', undefined, head)).status, 200);
  assert.notEqual((await call(o.page.port, 'POST', '/api/work-start', { job_id: 'job_3' }, head)).status, 200);
});

test('a job is planned, started, marked and changed, and Claude sees none of it', async t => {
  const { o, s, work } = await start(t), before = o.claudeSees();
  const state = (await s.get('/api/state')).json;
  assert.deepEqual(state.work.map((j: any) => [j.job_id, j.needs]), [['job_3', true], ['job_2', true], ['job_1', true]]);
  assert.ok(!JSON.stringify(state.work).includes('Brook Roofing'), 'answers are fetched only when a job is opened');
  assert.equal(o.page.waiting(), 3);
  assert.equal(o.page.due(), 'work:job_3');
  assert.equal((await s.post('/api/work-assign', { job_id: 'job_3', step: 'group', who: 'person' })).status, 200);
  assert.equal((await s.post('/api/work-assign', { job_id: 'job_3', step: 'table', who: 'local' })).status, 400, 'code stays code');
  assert.equal((await s.post('/api/work-start', { job_id: 'job_3' })).status, 200);
  assert.equal((await s.post('/api/work-mark', { job_id: 'job_2', unit_id: 'u2', mark: 'wrong_detail' })).status, 200);
  assert.equal((await s.post('/api/work-mark', { job_id: 'job_2', unit_id: 'u2', mark: 'great' })).status, 400);
  assert.equal((await s.post('/api/work-edit', { job_id: 'job_2', unit_id: 'u2', n: 0, change: { values: { total: 910 } } })).status, 200);
  assert.equal(work.jobs().find(j => j.job_id === 'job_2')!.marked.u2, 'wrong_detail');
  const got = (await s.get('/api/work?job=job_2')).json;
  assert.equal(got.result.rows[1].values.total, 910);
  assert.equal(got.save[0].format, 'xlsx');
  assert.match((await s.get('/api/work-source?job=job_2&unit=u2')).json.text, /Brook Roofing/);
  assert.equal(o.page.waiting(), 1, 'opened results no longer count as waiting');
  assert.equal(o.claudeSees(), before);
});

test('doing some again counts as new results, and only as often as it may', async t => {
  const { s } = await start(t), redo = () => s.post('/api/work-redo', { job_id: 'job_2', units: ['u2'], note: 'Use the total with tax' });
  await s.get('/api/work?job=job_2');
  assert.equal((await redo()).status, 200);
  assert.equal((await s.get('/api/state')).json.work.find((j: any) => j.job_id === 'job_2').needs, true);
  const no = await redo();
  assert.equal(no.status, 400);
  assert.match(JSON.stringify(no.json), /as often as it is likely to help/);
});

test('unsaved results are removed only after a clear yes', async t => {
  const { s, work } = await start(t);
  assert.notEqual((await s.post('/api/work-discard', { job_id: 'job_2' })).status, 200);
  assert.equal(work.jobs().length, 3);
  assert.equal((await s.post('/api/work-discard', { job_id: 'job_2', confirm: true })).status, 200);
  assert.equal(work.jobs().length, 2);
  assert.equal((await s.post('/api/work-discard', { job_id: 'job_3' })).status, 200, 'nothing is lost with a job that never ran');
});

test('results are saved, and only the folder they went to can be opened', async t => {
  const { s, work, opened, into } = await start(t), job_id = 'job_2', as = { as: 'table', format: 'xlsx' };
  assert.equal((await s.post('/api/work-folder', { job_id })).status, 400, 'not saved yet');
  assert.equal((await s.post('/api/work-save', { job_id, as, name: 'Bills', folder: '/tmp' })).status, 400, 'a path is refused');
  const r = await s.post('/api/work-save', { job_id, as, name: 'Bills', into: 'papers' });
  assert.deepEqual([r.json.saved.files, r.json.saved.where, r.json.saved.failed], [['Bills.xlsx'], 'Halfdoor finished copies', 1]);
  assert.deepEqual(into, ['papers']);
  assert.equal(work.jobs().find(j => j.job_id === job_id)!.unsaved, false);
  assert.equal((await s.post('/api/work-folder', { job_id, folder: '/' })).status, 400);
  assert.equal((await s.post('/api/work-folder', { job_id })).status, 200);
  assert.deepEqual(opened, ['/made-up/Halfdoor finished copies']);
  await s.post('/api/work-start', { job_id: 'job_3' });
  assert.equal((await s.post('/api/work-save', { job_id: 'job_3', as, name: 'Early' })).status, 400, 'not while it runs');
});

test('a real job of totals: try some, then all, and see the bill that was counted twice', async t => {
  const bill = (from: string, amount: number) => `Invoice\nFrom: ${from}\nAmount: ${amount}`;
  const m = await setup({ mode: 'private', files: { 'a.md': bill('Ada Quill', 40.25), 'b.md': bill('Bo Marsh', 90), 'c.md': bill('Ada Quill', 40.25), 'd.md': bill('Cy Dole', 12) },
    model: { answer: ({ system, user }) => JSON.stringify(system.startsWith('You find') ? { items: [{ from: /From: (.*)/.exec(user)![1], amount: Number(/Amount: (.*)/.exec(user)![1]) }] } : { supported: true, found: [], items: [] }) } });
  const o = await office({ page: { work: m.core.work, saver: m.core.saver } });
  t.after(async () => { await o.close(); await m.close() });
  const s = await signIn(o), ended = async (id: string) => { for (let k = 0; k < 500; k++) { if (m.core.work.jobs().find(j => j.job_id === id)!.state === 'done') return; await later(10) } assert.fail('it never ended') };
  const { job_id } = await m.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'Bills', steps: [
    { id: 'bill', title: 'Copy each bill', kind: 'copy', instruction: 'Who from, and how much?', output_schema: { type: 'object', properties: { from: { type: 'string' }, amount: { type: 'number' } }, required: ['from', 'amount'] } },
    { id: 'total', title: 'Add up', kind: 'copy', over: 'all_together', code: { do: 'sum', of: 'bill', field: 'amount' } },
    { id: 'twice', title: 'Look for doubles', kind: 'check', over: 'all_together', code: { do: 'duplicates', of: 'bill', fields: ['from', 'amount'] } },
  ] }) as never);
  const trial = (await s.post('/api/work-again', { job_id, files: 2 })).json.job_id as string;
  assert.notEqual(trial, job_id);
  await ended(trial);
  assert.equal((await s.post('/api/work-again', { job_id: trial, files: 'all' })).json.job_id, job_id, 'the waiting job starts, not a copy of it');
  await ended(job_id);
  const got = (await s.get(`/api/work?job=${job_id}`)).json;
  assert.deepEqual(got.result.rows.map((r: any) => r.values), [{ total: 182.5 }]);
  assert.deepEqual(got.others, [{ step: 'bill', title: 'Copy each bill', doubtful: 1 }]);
  assert.equal((await s.get(`/api/work?job=${job_id}&step=bill`)).json.result.rows.length, 4);
  const save = (more: object) => s.post('/api/work-save', { job_id, as: { as: 'table', format: 'csv' }, name: 'Bills', ...more });
  assert.equal((await save({ step: 'bill' })).status, 200);
  assert.ok(m.core.work.jobs().find(j => j.job_id === job_id)!.unsaved, 'the result itself is not saved yet');
  assert.deepEqual((await save({})).json.saved.files, ['Bills (2).csv']);
  assert.ok(!m.core.work.jobs().find(j => j.job_id === job_id)!.unsaved);
});

test('a job kept for next time does not say who the person chose', async t => {
  const { s, store } = await start(t);
  await s.post('/api/work-assign', { job_id: 'job_3', step: 'group', who: 'person' });
  assert.equal((await s.post('/api/work-keep', { job_id: 'job_3', title: 'Bills', for_what: 'See [name 3]' })).status, 400);
  assert.equal((await s.post('/api/work-keep', { job_id: 'job_3', title: 'Bills', for_what: 'Each month' })).status, 200);
  const k = store().list()[0]!;
  assert.equal(k.steps.find(x => x.id === 'group')!.helper, undefined);
  assert.ok(!/chosen_by|"who"|score/.test(JSON.stringify(k)));
  const listed = (await s.get('/api/state')).json.kept;
  assert.deepEqual(listed, [{ id: k.id, title: 'Bills', for_what: 'Each month' }]);
  assert.equal((await s.get(`/api/kept?job=${k.id}`)).json.steps.length, 5);
  assert.equal((await s.post('/api/kept-remove', { id: k.id })).status, 200);
  assert.equal(store().list().length, 0);
});

test('the window can open on a job, and on nothing that looks like one', () => {
  for (const ok of ['tab:work', 'work:job_12']) assert.ok(SHOW.test(ok), ok);
  for (const bad of ['work:', 'work:job_x', 'work:job_1/../x', 'work:kept_1']) assert.ok(!SHOW.test(bad), bad);
});

test('a folder is shown only if it is a real folder', async t => {
  const o = await office(); t.after(() => o.close());
  const real = join(o.docs, 'real'), link = join(o.docs, 'link');
  mkdirSync(real);
  assert.throws(() => showFolder('docs'), LwError);
  assert.throws(() => showFolder(join(o.docs, 'gone')), LwError);
  try { symlinkSync(real, link, 'junction') } catch { return }
  assert.throws(() => showFolder(link), LwError);
  rmSync(link);
});
