import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { jobSummary } from '../src/core/record.ts';
import { lengthRule, readChoices, readWork } from '../src/private/choices.ts';
import { readAgreed } from '../src/private/agreed.ts';
import { formPath, writeForm } from '../src/private/form.ts';
import { STANDARD } from '../src/private/rules.ts';
import { call, office, redactorModel, signIn } from './private-helpers.ts';

const yes = { confirm: true };

test('a choice is kept, changes nothing else, and anything unknown is refused', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o), set = (b: object) => s.post('/api/settings', b);
  assert.equal((await s.get('/api/settings')).json.choices.waiting, 'open');
  assert.equal((await set({ look: 'dark' })).status, 200);
  assert.equal((await set({ waiting: 'nothing', length: 'short' })).status, 200);
  assert.equal((await set({ parallel: 4, expires_minutes: 30 })).status, 200);
  const now = (await s.get('/api/settings')).json;
  assert.deepEqual([now.choices.look, now.choices.waiting, now.choices.home, now.work.parallel, now.work.expires_minutes, now.work.timeout_seconds], ['dark', 'nothing', '3d', 4, 30, 240]);
  assert.match(lengthRule(o.home), /short/);
  const config = JSON.parse(readFileSync(join(o.home, 'config.json'), 'utf8'));
  assert.equal(config.sources[0].path, o.docs, 'the rest of the settings file stays');
  // What would let Claude see more is not on this call.
  for (const bad of [{ max_release_chars: 9000 }, { allow_local_network: true }, { level: 'auto' }, { bypass_minutes: 90 }, { look: 'green' }, { parallel: 99 }, { expires_minutes: 99_999 }]) assert.equal((await set(bad)).status, 400, JSON.stringify(bad));
  assert.match((await call(o.page.port, 'GET', '/')).body, /<html lang="en" data-theme="dark">/);
  assert.ok(!o.claudeSees().includes('dark'));
});

test('a damaged file or an unknown value counts as never chosen', async t => {
  const o = await office(); t.after(() => o.close());
  writeFileSync(join(o.home, 'choices.json'), '{"look":"plaid","home":"simple"}');
  assert.deepEqual([readChoices(o.home).look, readChoices(o.home).home], ['auto', 'simple']);
  writeFileSync(join(o.home, 'choices.json'), 'null');
  assert.equal(readChoices(o.home).home, '3d');
});

test('putting every setting back is never looser, and keeps the own words', async t => {
  const o = await office({ level: 'auto' }); t.after(() => o.close());
  o.levels.changePrivacy('docs', { file_names: 'shown', folder_name: 'shown', hide: ['dates'], words: ['Bluefinch'] }, yes);
  const s = await signIn(o);
  await s.post('/api/settings', { look: 'dark', timeout_seconds: 60 });
  assert.equal((await s.post('/api/settings-reset', {})).status, 200);
  const p = o.levels.privacy('docs'), f = o.levels.folders()[0]!;
  assert.equal(f.level, 'ask_every');
  assert.deepEqual([p.file_names, p.folder_name, p.words], ['hidden', 'hidden', ['Bluefinch']]);
  for (const k of [...STANDARD.hide, 'dates'] as const) assert.ok(p.hide.includes(k), k);
  assert.deepEqual([readChoices(o.home).look, readWork(o.home).timeout_seconds], ['auto', 240]);
});

test('only the signed-in page reaches the settings', async t => {
  const o = await office(); t.after(() => o.close());
  assert.equal((await call(o.page.port, 'GET', '/api/settings')).status, 401);
  assert.equal((await call(o.page.port, 'POST', '/api/settings', { look: 'dark' })).status, 401);
  const key = randomBytes(32).toString('base64url'), s = await signIn(o);
  const { id } = o.page.terminal.ask(createHash('sha256').update(key).digest('hex'));
  assert.equal((await s.post('/api/terminal-allow', { id })).status, 200);
  const got = o.page.terminal.claim(id, key);
  assert.ok(got.state === 'allowed');
  const headers = { 'x-lw-token': got.token };
  for (const [m, p] of [['GET', '/api/settings'], ['GET', '/api/summary?job=job_1'], ['POST', '/api/settings'], ['POST', '/api/settings-reset'], ['POST', '/api/model']] as const)
    assert.equal((await call(o.page.port, m, p, m === 'POST' ? {} : undefined, headers)).status, 403, p);
});

test('the summary counts what happened and holds no text', async t => {
  const o = await office(); t.after(() => o.close());
  const ev = (e: object) => o.events.push({ v: 1, seq: o.events.length + 1, ts: '2027-01-10T14:00:00.000Z', job_id: 'job_1', ...e } as never);
  ev({ type: 'job.queued', actor: { kind: 'claude' }, label: 'Test', source_id: 'docs', mode: 'private', approval_level: 'ask_every', units: 2 });
  for (const unit_id of ['a', 'b']) ev({ type: 'unit.done', actor: { kind: 'local' }, unit_id });
  const model = redactorModel(['Mira Zanzibarova']);
  for (let i = 0; i < 2; i++) await o.submit({ source_text: 'Mira Zanzibarova wrote.', model, answer: { text: 'Mira Zanzibarova wrote twice. Mira Zanzibarova left.' } });
  const s = await signIn(o), items = (await s.get('/api/state')).json.jobs[0].items;
  const waiting = (await s.get('/api/summary?job=job_1')).json.summary;
  assert.deepEqual([waiting.sent, waiting.hidden], [0, {}], 'nothing is counted from text that still waits');
  assert.equal(o.page.waiting(), 2);
  await s.post('/api/approve', { items: [{ key: items[0].key, hash: items[0].hash }] });
  await s.post('/api/reject', { key: items[1].key });
  const r = await s.get('/api/summary?job=job_1'), got = r.json.summary;
  assert.deepEqual([got.read, got.sent, got.kept, got.alone, got.hidden], [2, 1, 1, 0, { name: 1 }]);
  assert.ok(!r.body.includes('Zanzibarova'));
  assert.equal(o.page.waiting(), 0);
  assert.deepEqual((await s.get('/api/summary?job=job_99')).json, {});
  assert.equal(jobSummary([], 'job_1', []), undefined);
});

test('a folder whose form came back empty waits for the person, and keeping it keeps every choice', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o), path = formPath(o.home, 'desktop'), gone = async () => (await s.get('/api/state')).json.form_gone;
  o.levels.changePrivacy('docs', { words: ['Bluefinch'] });
  writeForm(path, { folders: [o.docs], model: '', output: '', added: [o.docs], ask: true });
  assert.deepEqual(await gone(), ['docs']);
  assert.equal((await s.post('/api/form-folders', {})).status, 400);
  assert.equal((await s.post('/api/form-folders', { keep: true })).status, 200);
  assert.deepEqual([await gone(), o.levels.privacy('docs').words], [[], ['Bluefinch']]);
});

test('the app says when a job ended early or the model is away', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o), early = async () => (await s.get('/api/state')).json.ended_early;
  const ev = (e: object) => o.events.push({ v: 1, seq: o.events.length + 1, ts: new Date(o.clock.t).toISOString(), ...e } as never);
  const queued = (job_id: string) => ev({ type: 'job.queued', job_id, actor: { kind: 'claude' }, label: 'Rents', source_id: 'docs', mode: 'private', approval_level: 'ask_every', units: 1 });
  queued('job_1'); assert.equal(await early(), undefined);
  ev({ type: 'job.failed', job_id: 'job_1', actor: { kind: 'server' }, error_code: 'model_offline' });
  assert.deepEqual(await early(), { label: 'Rents', model_off: true });
  queued('job_2'); assert.equal(await early(), undefined, 'a newer job takes its place');
  ev({ type: 'job.failed', job_id: 'job_2', actor: { kind: 'server' }, error_code: 'internal' });
  o.clock.t += 2 * 3_600_000; assert.equal(await early(), undefined, 'old news');
});

test('agreeing that the model app saves texts needs a yes, and can be taken back', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o), kept = () => readAgreed(o.home).saved;
  assert.equal((await s.post('/api/model-saves', { agree: true })).status, 400);
  assert.equal(kept(), undefined);
  assert.equal((await s.post('/api/model-saves', { agree: true, confirm: true })).status, 200);
  assert.equal(kept(), true);
  await s.post('/api/model-saves', { agree: false });
  assert.equal(kept(), undefined);
  await s.post('/api/model-saves', { agree: true, confirm: true });
  await s.post('/api/settings-reset', {});
  assert.equal(kept(), undefined);
});
