/** The window's calls for going online: only the person's own page can use them, and loosening needs a yes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as later } from 'node:timers/promises';
import { TOOLS } from '../src/contract/index.ts';
import { me, setup } from './helpers.ts';
import { call, office, signIn } from './private-helpers.ts';

test('the choice, the words that wait and the list, through the page', async t => {
  const sent: string[] = [];
  const m = await setup({ mode: 'private', files: { 'a.md': 'Client: Ada Quill' }, model: { answer: ({ system }) => JSON.stringify(system.startsWith('You prepare') ? { searches: ['vat for Ada Quill'] } : { found: [], items: [{ rate: '20' }] }) },
    core: { online: { search: { name: 'Test search', search: async q => { sent.push(q); return [] } }, read: async url => ({ url, title: '', text: 'x' }) } } });
  const o = await office({ page: { work: m.core.work, online: m.core.online } }), s = await signIn(o);
  t.after(async () => { await o.close(); await m.close() });
  const ask = { level: 'ask_each', own_addresses: false, home_network: false };
  const folder = async () => (await s.get('/api/state')).json.folders.find((f: any) => f.source === 'docs').online.level;
  assert.equal(await folder(), 'off');
  assert.equal((await s.post('/api/online-folder', { source: 'docs', choice: ask })).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/online-folder', { source: 'docs', choice: { level: 'ask_each', buy: true }, confirm: true })).status, 400);
  assert.equal((await call(o.page.port, 'POST', '/api/online-folder', { source: 'docs', choice: ask, confirm: true })).status, 401, 'not without the page\'s own token');
  assert.equal(await folder(), 'off');

  const { job_id } = await m.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'Rates', steps: [{ id: 'rate', title: 'Rate', kind: 'judge', look_up: true, instruction: 'Which rate?', output_schema: { type: 'object', properties: { rate: { type: 'string' } } } }] }) as never);
  assert.equal((await s.post('/api/online-job', { job_id, choice: ask })).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/online-job', { job_id, choice: ask, confirm: true })).status, 200);
  await s.post('/api/work-start', { job_id });
  for (let k = 0; k < 300 && !m.core.online.waiting().length; k++) await later(10);
  const row = (await s.get('/api/state')).json.work[0];
  assert.deepEqual([row.needs, row.online.waiting[0].words, row.looked, row.online.looked], [true, 'vat for Ada Quill', 0, []]);
  assert.equal(o.page.waiting(), 1); assert.equal(o.page.due(), `work:${job_id}`);
  assert.equal((await s.post('/api/online-answer', { id: row.online.waiting[0].id, send: true, words: 'vat rate' })).status, 200);
  for (let k = 0; k < 300 && m.core.work.jobs()[0]!.state !== 'done'; k++) await later(10);
  assert.deepEqual(sent, ['vat rate']);
  assert.equal((await s.get(`/api/work?job=${job_id}`)).json.job.online.looked[0].words, 'vat rate');
  assert.equal((await s.get('/api/online')).json.lines.length, 1);
  assert.equal((await s.post('/api/online-clear', {})).json.error.code, 'needs_confirmation');
  await s.post('/api/online-clear', { confirm: true });
  assert.deepEqual((await s.get('/api/online')).json.lines, []);
  assert.ok(!JSON.stringify([await m.events(), o.events]).match(/vat (?:for|rate)|Ada/));
});
