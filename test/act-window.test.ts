/** Acting online through the window: only the person's own page can use it, loosening needs a yes, and Claude learns nothing. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as later } from 'node:timers/promises';
import { findBrowser } from '../src/act/browser.ts';
import { NO_ACTS, TOOLS } from '../src/contract/index.ts';
import { eraseFiles } from '../src/private/erase.ts';
import { me, setup } from './helpers.ts';
import { call, office, signIn } from './private-helpers.ts';

const skip = findBrowser() ? false : 'no browser here';

for (const mode of ['private', 'open'] as const) test(`a job's results on a website, from a ${mode === 'private' ? 'private' : 'open'} folder`, { skip }, async t => {
  const got: string[] = [];
  const site = createServer((q, r) => { let b = ''; q.on('data', d => { b += d }).on('end', () => { if (q.method === 'POST') got.push(decodeURIComponent(b.replace(/\+/g, ' '))); r.writeHead(200, { 'content-type': 'text/html' }).end(q.method === 'POST' ? 'Thanks' : '<form method=post><label>Number <input name=n></label><button>Save entry</button></form>') }) });
  await new Promise<void>(ok => site.listen(0, '127.0.0.1', ok));
  t.after(() => { site.closeAllConnections(); site.close() });
  const port = (site.address() as AddressInfo).port;
  const m = await setup({ mode, files: { 'a.md': 'Bill A-1001', 'b.md': 'Bill B-2002' }, model: { answer: ({ system, user }) => {
    if (!system.startsWith('You do one task')) return JSON.stringify(system.startsWith('You find what') ? { items: [{ number: /[AB]-\d{4}/.exec(user)?.[0] ?? '' }] } : { found: [] });
    const n = /[AB]-\d{4}/.exec(user)?.[0] ?? '?', num = (l: string) => Number(new RegExp(`\\[(\\d+)\\] [^"]*"${l}"`).exec(user)?.[1]);
    return JSON.stringify({ note: '', fields: [], text: '', ...(user.includes('pressed "') ? { do: 'answer', text: 'Done.' } : user.includes('<page') ? { do: 'fill', n: num('Save entry'), fields: [{ n: num('Number'), value: n }] } : { do: 'open', text: 'portal.test' }) });
  } }, core: { acts: { browser: { flags: ['--headless=new', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])] }, resolve: async h => h === 'portal.test' ? [{ address: '127.0.0.1', port }] : [] } } });
  const o = await office({ page: { work: m.core.work, acts: m.core.acts } }), s = await signIn(o);
  t.after(async () => { await o.close(); await m.close() });
  const choice = { ...NO_ACTS, forms: 'ask_each' as const }, acts = async () => (await s.get('/api/state')).json.acts;
  assert.deepEqual((await acts()).choice, NO_ACTS, 'everything starts off');
  assert.equal((await s.post('/api/acts-choose', { choice })).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/acts-choose', { choice: { ...choice, pay: true }, confirm: true })).status, 400);
  assert.equal((await call(o.page.port, 'POST', '/api/acts-choose', { choice, confirm: true })).status, 401, 'not without the page\'s own token');
  assert.deepEqual((await acts()).choice, NO_ACTS);
  assert.equal((await s.post('/api/acts-choose', { choice, confirm: true })).status, 200);
  assert.equal((await s.post('/api/acts-site-add', { site: 'http://portal.test' })).status, 200);

  const { job_id } = await m.core.startJob(me, TOOLS.start_job.input.parse({ source: 'docs', label: 'Bills', results_to: 'person', steps: [{ id: 'n', title: 'Number', kind: 'copy', instruction: 'Copy the number.', output_schema: { type: 'object', properties: { number: { type: 'string' } } } }] }) as never);
  // A word to hide everywhere is pointed out here too, in an open folder as well.
  m.core.levels.changeEverywhere(['B-2002']);
  const body = { job_id, together: false, task: 'Enter the number at portal.test' };
  assert.equal((await s.post('/api/acts-from-job', { ...body, confirm: true })).json.error.code, 'bad_input', 'not before it is done');
  await s.post('/api/work-start', { job_id });
  for (let k = 0; k < 400 && m.core.work.jobs()[0]!.state !== 'done'; k++) await later(10);
  assert.equal(m.core.work.jobs()[0]!.state, 'done', JSON.stringify([m.core.work.jobs()[0]!.error, m.core.work.result(job_id).failures]));
  const claude = async () => JSON.stringify([await m.core.checkJob(me, { job_id } as never).catch((e: Error) => e.message), /* Its own asking is written down too. */ (await m.events()).filter(e => e.type !== 'claude.called')]), before = await claude();
  assert.equal((await s.post('/api/acts-from-job', body)).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/acts-from-job', { ...body, confirm: true })).status, 200);
  for (let k = 0; k < 2; k++) {
    // A browser's first start can take long on a busy machine.
    for (let w = 0; w < 3000 && !(m.core.acts.waiting().length && got.length === k); w++) await later(20);
    assert.ok(m.core.acts.waiting().length, JSON.stringify(m.core.acts.tasks()));
    const a = (await acts()).tasks.find((x: any) => x.asks.length).asks[0];
    assert.equal(got.length, k); assert.match(a.fields[0].value, /^[AB]-\d{4}$/); if (a.fields[0].value === 'B-2002') assert.deepEqual(a.fields[0].private, ['B-2002']);
    assert.equal(o.page.due(), 'tab:online');
    assert.equal((await s.post('/api/acts-answer', { id: a.id, to: 'yes' })).status, 200);
  }
  for (let w = 0; w < 800 && m.core.acts.busy(); w++) await later(20);
  assert.deepEqual(got.sort(), ['n=A-1001', 'n=B-2002']);
  assert.equal((await acts()).groups[0].done, 2);
  const lines = (await s.get('/api/acts-history')).json.lines;
  assert.deepEqual(lines.filter((l: any) => l.did === 'filled').map((l: any) => l.about).sort(), ['a.md', 'b.md']);
  assert.equal(await claude(), before, 'Claude sees the same as before');
  assert.ok(!JSON.stringify(o.events).includes('portal'));
});

test('"Delete everything" takes the sites, their sign-ins and the list along, and leaves what isn\'t Halfdoor\'s', () => {
  const home = mkdtempSync(join(tmpdir(), 'hd-gone-')), site = join(home, 'online-browser', 'a'.repeat(20)), own = join(home, 'online-browser', 'My photos');
  mkdirSync(site, { recursive: true }); mkdirSync(own); writeFileSync(join(site, 'Cookies'), 'x');
  writeFileSync(join(home, 'acts.json'), JSON.stringify({ choice: NO_ACTS, sites: [], known: [] }));
  writeFileSync(join(home, 'acts.jsonl'), JSON.stringify({ ts: 't', task_id: 'x', did: 'opened' }) + '\n');
  assert.deepEqual(eraseFiles(home).failed, []);
  assert.deepEqual([site, join(home, 'acts.json'), join(home, 'acts.jsonl'), own].map(f => existsSync(f)), [false, false, false, true]);
});
