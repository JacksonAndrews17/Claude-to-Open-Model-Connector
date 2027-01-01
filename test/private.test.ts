import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { APPROVAL_LEVELS, LwError, TOOLS } from '../src/contract/index.ts';
import { call, office, onDisk, redactorModel, signIn } from './private-helpers.ts';

const code = (c: string) => (e: unknown) => e instanceof LwError && e.code === c;
const SECRET = 'Zanzibarova', text = `Tenant: Mira ${SECRET}. Rent is due monthly.`;
const facts = { answer: { items: [{ fact: `${SECRET} pays monthly` }] }, source_text: text, model: redactorModel([`Mira ${SECRET}`]) };
const plain = { answer: { items: [{ days: 14 }] }, source_text: 'Notice is 14 days.' };
const make = async (t: TestContext, o?: Parameters<typeof office>[0]) => { const x = await office(o); t.after(() => x.close()); return x };
const shown = (o: Awaited<ReturnType<typeof office>>) => o.desk.jobs().flatMap(j => j.items);
const pick = (i: { key: string; hash: string }) => ({ key: i.key, hash: i.hash });

test('levels 1 and 2 release nothing until the person approves, and the log carries no text or name', async t => {
  for (const level of ['ask_every', 'ask_per_job'] as const) {
    const o = await make(t, { level });
    await o.submit(facts); await o.submit(plain);
    assert.deepEqual(o.desk.results('job_1'), []);
    assert.ok(!o.claudeSees().includes(SECRET));
    const i = shown(o)[0]!;
    assert.ok(!i.text.includes(SECRET) && i.hidden.some(h => h.value.includes(SECRET)));
    o.desk.approve([pick(i)]);
    assert.equal(JSON.stringify(o.desk.results('job_1')[0]!.items, null, 2), i.text, 'Claude gets what was on screen');
    assert.equal(o.desk.results('job_1')[0]!.file, 'file_001');
    assert.ok(!o.claudeSees().includes(SECRET));
    assert.ok(!onDisk(o.home, SECRET), 'nothing waiting is on disk');
  }
});

test('level 3 lets clean short answers through and holds every kind of doubt', async t => {
  const o = await make(t, { level: 'ask_if_flagged' });
  await o.submit(plain);
  assert.equal(o.desk.results('job_1').length, 1);
  const held: [string, Parameters<typeof o.submit>[0]][] = [
    ['private_detail', facts],
    ['free_text', { answer: { text: 'All fine' } }],
    ['free_text', { answer: { items: [{ a: 'word '.repeat(40) }] } }],
    ['checker_failed', { ...plain, model: redactorModel([], { supported: false }) }],
    ['too_long', { answer: { items: Array.from({ length: 900 }, () => ({ a: 1 })) } }],
    ['check_incomplete', { ...plain, model: redactorModel([], { down: () => true }) }],
  ];
  for (const [flag, a] of held) {
    await o.submit(a);
    assert.ok(shown(o).at(-1)!.flags.includes(flag as never), flag);
  }
  assert.equal(o.desk.results('job_1').length, 1);
  assert.equal(shown(o).length, held.length);
});

test('level 4 releases redacted text, but holds it when a check broke or it is very long', async t => {
  const o = await make(t, { level: 'auto' });
  await o.submit(facts);
  assert.match(JSON.stringify(o.desk.results('job_1')), /\[name 1\] pays/);
  await o.submit({ ...facts, model: redactorModel([], { down: () => true }) });
  await o.submit({ answer: { text: 'x '.repeat(3000) } });
  assert.equal(o.desk.results('job_1').length, 1);
  assert.equal(shown(o).length, 2);
});

test('approval covers only the text that was shown, once', async t => {
  const o = await make(t);
  await o.submit(facts); await o.submit(plain);
  const [a, b] = shown(o) as [ReturnType<typeof shown>[0], ReturnType<typeof shown>[0]];
  assert.throws(() => o.desk.approve([pick(b), { key: a.key, hash: b.hash }]), code('bad_input'));
  assert.equal(o.desk.results('job_1').length, 0, 'all or nothing');
  assert.throws(() => o.desk.approve([pick(a), pick(a)]), code('bad_input'));
  assert.throws(() => o.desk.edit(a.key, a.hash, '[{"broken'), code('bad_input'));
  o.desk.edit(a.key, a.hash, '[{"fact":"pays monthly"}]');
  assert.deepEqual([o.desk.results('job_1')[0]!.items, o.desk.results('job_1')[0]!.origin], [[{ fact: 'pays monthly' }], 'mixed']);
  assert.throws(() => o.desk.edit(a.key, a.hash, a.text), code('bad_input'), 'decided items stay decided');
  assert.throws(() => o.desk.approve([pick(a)]), code('bad_input'));
  o.desk.reject(b.key);
  assert.deepEqual(o.desk.counts('job_1'), { waiting: 0, released: 1, withheld: 1 });
});

test('silence means no: items expire', async t => {
  const o = await make(t);
  await o.submit(plain);
  const i = shown(o)[0]!;
  o.clock.t += 60 * 60_000;
  assert.throws(() => o.desk.approve([pick(i)]), code('bad_input'));
  assert.deepEqual(o.desk.counts('job_1'), { waiting: 0, released: 0, withheld: 1 });
  assert.equal(o.events.at(-1)!.type, 'gate.expired');
});

test('at ask_per_job the clock starts when the job can be reviewed', async t => {
  const o = await make(t, { level: 'ask_per_job' });
  await o.submit(plain);
  o.clock.t += 5 * 60 * 60_000;
  assert.equal(shown(o).length, 1);
  o.desk.unitsDone('job_1');
  o.clock.t += 61 * 60_000;
  assert.equal(shown(o).length, 0);
});

test('approve the rest covers this job only, still holds doubts, and ends when the level changes', async t => {
  const o = await make(t);
  await o.submit(plain);
  o.desk.approveRest('job_1', shown(o).map(pick));
  await o.submit(plain);
  assert.equal(o.desk.results('job_1').length, 2);
  await o.submit({ ...plain, model: redactorModel([], { down: () => true }) });
  assert.equal(shown(o).length, 1);
  assert.equal(o.levels.of('docs'), 'ask_every');
  o.desk.open({ job_id: 'job_2', label: 'x', instruction: 'x', source: 'docs' });
  await o.submit({ ...plain, job_id: 'job_2' });
  assert.equal(o.desk.results('job_2').length, 0);
  o.levels.change('docs', 'ask_per_job', { confirm: true });
  await o.submit(plain);
  assert.equal(o.desk.results('job_1').length, 2);
});

test('a looser level needs confirming, and waiting items keep waiting', async t => {
  const o = await make(t);
  await o.submit(plain);
  for (const l of APPROVAL_LEVELS.slice(1)) assert.throws(() => o.levels.change('docs', l), code('needs_confirmation'));
  assert.throws(() => o.levels.setMode('docs', 'open'), code('needs_confirmation'));
  o.levels.change('docs', 'auto', { confirm: true });
  assert.equal(o.desk.results('job_1').length, 0);
  await o.submit(plain);
  assert.equal(o.desk.results('job_1').length, 1);
  o.levels.change('docs', 'ask_every');
  await o.submit(plain);
  assert.equal(o.desk.results('job_1').length, 1);
});

test('editing the settings file cannot loosen anything', async t => {
  const o = await make(t);
  for (const l of APPROVAL_LEVELS.slice(1)) {
    o.writeConfig({ approval_level: l });
    assert.equal(o.levels.of('docs'), 'ask_every', l);
    assert.equal(!!o.levels.folders()[0]!.asked_for, l !== 'bypass');
  }
  o.writeConfig({ mode: 'open' });
  assert.deepEqual([o.levels.folders()[0]!.mode, o.levels.of('docs')], ['private', 'ask_every']);
  writeFileSync(join(o.home, 'config.json'), 'not json');
  assert.equal(o.levels.of('docs'), 'ask_every');

  o.writeConfig(); o.levels.change('docs', 'auto', { confirm: true });
  assert.equal(o.levels.of('docs'), 'auto');
  o.writeConfig({ approval_level: 'auto', path: o.other });
  assert.equal(o.levels.of('docs'), 'ask_every', 'another folder under the same name');
  o.writeConfig({ approval_level: 'ask_every' }); o.levels.of('docs');
  o.writeConfig({ approval_level: 'auto' });
  assert.equal(o.levels.of('docs'), 'ask_every', 'stricter once means confirming again');

  o.writeConfig(); o.levels.setMode('docs', 'open', { confirm: true });
  assert.equal(o.levels.folders()[0]!.mode, 'open');
  o.writeConfig(); o.levels.of('docs');
  o.writeConfig({ mode: 'open' });
  assert.equal(o.levels.folders()[0]!.mode, 'private', 'private once means confirming again');
});

test('bypass ends on time, mid-job, on restart and if the folder is swapped', async t => {
  const o = await make(t);
  const bypass = () => o.levels.change('docs', 'bypass', { confirm: true, minutes: 30 });
  for (const minutes of [0, 481, 1.5, NaN]) assert.throws(() => o.levels.change('docs', 'bypass', { confirm: true, minutes }), code('bad_input'));
  bypass();
  await o.submit(facts);
  assert.match(JSON.stringify(o.desk.results('job_1')), new RegExp(SECRET), 'bypass has no protection');

  const late = await o.desk.review(o.answer(facts));
  o.clock.t += 30 * 60_000;
  late();
  assert.equal(o.desk.results('job_1').length, 1, 'ran out while a file was being read');
  assert.deepEqual(shown(o).at(-1)!.flags.includes('check_incomplete'), true);
  assert.equal(o.levels.of('docs'), 'ask_every');
  assert.ok(o.events.some(e => e.type === 'gate.level_changed' && e.actor.kind === 'server' && e.from === 'bypass'));

  bypass(); o.writeConfig({ path: o.other });
  assert.equal(o.levels.of('docs'), 'ask_every');
  o.writeConfig(); bypass(); o.restart();
  assert.equal(o.levels.of('docs'), 'ask_every');
  assert.ok(!readFileSync(join(o.home, 'config.json'), 'utf8').includes('bypass'));
  bypass();
  assert.throws(() => o.levels.change('docs', 'auto'), code('needs_confirmation'), 'leaving bypass for auto is still a loosening');
});

test('Stop everything holds all of it', async t => {
  const o = await make(t);
  await o.submit(plain); await o.submit(plain);
  const [a, b] = shown(o); o.desk.approve([pick(a!)]);
  const late = await o.desk.review(o.answer(plain));
  o.desk.stop(); late();
  assert.throws(() => o.desk.results('job_1'), code('floor_stopped'));
  assert.throws(() => o.desk.approve([pick(b!)]), code('floor_stopped'));
  o.desk.resume();
  assert.throws(() => o.desk.approve([pick(b!)]), code('bad_input'), 'dropped, not kept');
});

test('no tool approves or changes a level', () => {
  assert.ok(!Object.keys(TOOLS).some(n => /approve|release|level|mode|confirm|setting/i.test(n)));
});

test('the floor may choose what is seen first, and nothing else', async t => {
  const o = await make(t), after = (show?: string) => { o.page.open(show); return o.urls.at(-1)!.split('#')[1]! };
  for (const show of ['tab:folders', 'folder:docs', 'job:job_1', 'item:job_1/item_2']) assert.ok(after(show).endsWith(`&show=${show}`), show);
  for (const show of [undefined, '', 'tab:other', 'level:auto', 'folder:../x', 'item:job_1', 'folder:docs&code=x', 'item:job_1/item_1\n', 'tab:<b>', `folder:${'a'.repeat(99)}`])
    assert.match(after(show), /^[\w-]{43}$/, String(show));
  const code = after('item:job_1/item_2').split('&')[0]!;
  assert.equal((await call(o.page.port, 'POST', '/api/session', { code })).status, 200);
  assert.equal(TOOLS.open_page.input.safeParse({ page: 'approval', show: 'job:job_1' }).success, false, 'Claude cannot choose it');
});

test('History shows the person their own file name, which Claude did not get and the disk does not hold', async t => {
  const o = await make(t), alias = o.numbers.of('docs').file('Lease for Hana.docx');
  o.events.push({ v: 1, seq: 1, ts: '2027-01-10T12:00:00.000Z', type: 'job.queued', actor: { kind: 'server' }, job_id: 'job_9', mode: 'private', source_id: 'docs', role: 'reader', label: 'Rents', units: 1, skipped: 0 } as never);
  writeFileSync(join(o.home, 'received.jsonl'), JSON.stringify({ ts: '2027-01-10T12:01:00.000Z', job_id: 'job_9', tool: 'check_job', mode: 'private', chars: 4, results: [{ file: alias, text: '900' }, { file: 'file_999', text: '901' }] }) + '\n');
  const s = await signIn(o), [entry] = (await s.get('/api/received')).json.entries;
  assert.deepEqual([entry.label, entry.source, entry.names], ['Rents', 'docs', { [alias]: 'Lease for Hana.docx' }]);
  assert.ok(!onDisk(o.home, 'Lease for Hana'));
});

test('History says what the labels stand for and which answers nobody read, to the person only', async t => {
  const o = await make(t, { level: 'ask_if_flagged' } as never), s = await signIn(o);
  await o.submit(facts);
  const before = (await s.get('/api/state')).json.jobs.flatMap((j: any) => j.items);
  for (const i of before) await s.post('/api/approve', { items: [{ key: i.key, hash: i.hash }] });
  const sent = o.desk.results('job_1'), label = [...o.desk.names('docs').keys()].find(l => JSON.stringify(sent).includes(l))!;
  assert.ok(label, 'the answer holds a label');
  o.events.push({ v: 1, seq: o.events.length + 1, ts: '2027-01-10T12:00:00.000Z', type: 'job.queued', actor: { kind: 'server' }, job_id: 'job_1', mode: 'private', source_id: 'docs', role: 'reader', label: 'Rents', units: 1, skipped: 0 } as never);
  o.events.push({ v: 1, seq: o.events.length + 1, ts: '2027-01-10T12:00:00.000Z', type: 'gate.auto_released', job_id: 'job_1', item: { id: 'item_77', unit_id: 'unit_77', chars: 3 } } as never);
  writeFileSync(join(o.home, 'received.jsonl'), JSON.stringify({ ts: '2027-01-10T12:01:00.000Z', job_id: 'job_1', tool: 'check_job', mode: 'private', chars: 4, results: [...sent, { item_id: 'item_77', file: 'file_1', text: 'yes' }] }) + '\n');
  const [entry] = (await s.get('/api/received')).json.entries;
  assert.equal(entry.stands_for.find((h: any) => h.label === label).value, [...o.desk.names('docs').values()].find(x => x.label === label)!.value);
  assert.ok(entry.unseen.includes('item_77'));
  for (const i of before) assert.ok(!entry.unseen.includes(i.key.split('/')[1]), 'an answer the person sent is not marked');
});

test('the page works only from its own address, with a link that works once', async t => {
  const o = await make(t), port = o.page.port;
  await o.submit(facts);
  o.page.open();
  const code1 = o.urls[0]!.split('#')[1]!;
  for (const h of [{ host: 'evil.example' }, { host: `localhost:${port}` }, { origin: 'https://evil.example' }, { origin: 'null' }])
    assert.equal((await call(port, 'POST', '/api/session', { code: code1 }, h)).status, 403);
  assert.equal((await call(port, 'POST', '/api/session', { code: code1 }, { 'content-type': 'text/plain' })).status, 415);
  const ok = await call(port, 'POST', '/api/session', { code: code1 });
  assert.equal(ok.status, 200);
  assert.equal((await call(port, 'POST', '/api/session', { code: code1 })).status, 403, 'second use');
  for (const p of ['state', 'source?item=job_1/item_1', 'received']) assert.equal((await call(port, 'GET', `/api/${p}`)).status, 401);
  for (const p of ['approve', 'approve-rest', 'edit', 'reject', 'level', 'mode', 'stop', 'resume']) assert.equal((await call(port, 'POST', `/api/${p}`, {})).status, 401);
  const front = await call(port, 'GET', '/');
  assert.match(String(front.headers['content-security-policy']), /default-src 'none'.*frame-ancestors 'none'/);
  assert.ok(![front.body, JSON.stringify(front.headers)].some(x => x.includes(SECRET) || x.includes(ok.json.token)));

  const s = await signIn(o);
  assert.equal((await call(port, 'GET', '/api/state', undefined, { 'x-lw-token': ok.json.token })).status, 401, 'a newer page ends the older one');
  o.page.open();
  const old = o.urls.at(-1)!.split('#')[1]!;
  o.clock.t += 61_000;
  assert.equal((await call(port, 'POST', '/api/session', { code: old })).status, 403, 'too old');
  const r = await call(port, 'POST', '/api/reopen', {});
  assert.deepEqual(r.json, { ok: true }, 'reopening never returns the address');
  assert.equal((await call(port, 'POST', '/api/reopen', {})).status, 429);
  assert.ok(!onDisk(o.home, s.token), 'the token is not on disk');
});

test('the page shows, approves, edits, loosens and stops', async t => {
  const o = await make(t), s = await signIn(o);
  await o.submit(facts); await o.submit(plain);
  const st = (await s.get('/api/state')).json, [a, b] = st.jobs[0].items;
  const src = (await s.get(`/api/source?item=${a.key}`)).json;
  assert.ok(src.marks.some((m: { start: number; end: number; kind: string }) => m.kind === 'private' && src.text.slice(m.start, m.end).includes(SECRET)));
  assert.equal((await s.post('/api/approve', { items: [{ key: a.key, hash: 'x' }] })).status, 400);
  assert.equal((await s.post('/api/approve', { items: [pick(a)] })).status, 200);
  assert.equal((await s.post('/api/edit', { ...pick(b), text: '[]' })).status, 200);
  assert.equal((await s.post('/api/level', { source: 'docs', level: 'auto' })).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/level', { source: 'docs', level: 'auto', confirm: true })).status, 200);
  assert.equal(o.levels.of('docs'), 'auto');
  assert.equal((await s.post('/api/stop', {})).status, 200);
  assert.equal((await s.get('/api/state')).json.stopped, true);
});
