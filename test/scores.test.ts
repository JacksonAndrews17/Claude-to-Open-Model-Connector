import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { KindScore, LwError, TOOLS, WORK_KINDS } from '../src/contract/index.ts';
import type { WorkKind } from '../src/contract/index.ts';
import type { ModelClient } from '../src/core/api.ts';
import { billions, readFacts } from '../src/scores/facts.ts';
import { guess, measured, range } from '../src/scores/rules.ts';
import { createScores } from '../src/scores/scores.ts';
import type { ScoresOptions } from '../src/scores/scores.ts';
import { TESTED } from '../src/scores/tested.ts';
import { fields, markRows, markText, TASKS } from '../src/scores/tasks.ts';
import type { FormTask, Task, WriteTask } from '../src/scores/tasks.ts';
import { finish, job, me, setup } from './helpers.ts';
import { startPage } from '../src/private/page.ts';
import { call } from './private-helpers.ts';
import { KIND } from '../src/work/ask.ts';

const until = async (ok: () => unknown, ms = 5000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) assert.fail('took too long'); await new Promise(r => setTimeout(r, 5)) } };
const rowsOf = (t: FormTask) => t.want.map(w => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
/** Answers a form task right, by looking the answer up. */
const right = (user: string): string => {
  const t = TASKS.find(x => user.includes(x.text) && user.includes(x.ask) && (x.kind !== 'check' || user.includes(x.claim)))!;
  return t.kind === 'write' ? 'No.' : JSON.stringify(t.kind === 'check' ? { right: t.right, why: '' } : { items: rowsOf(t) });
};

/** A stand-in for Ollama's own address, whose model can be swapped. */
async function ollama(t: TestContext, o: { name?: string } = {}) {
  const s = { digest: 'aaa', size: 5e9, up: true, name: o.name ?? 'brand-new:latest' };
  const server = createServer((req, res) => {
    if (!s.up) return void req.socket.destroy();
    const body = req.url === '/api/tags' ? { models: [{ name: s.name, digest: s.digest, size: s.size, details: { parameter_size: '8.2B' } }] }
      : req.url === '/api/show' ? { model_info: { 'general.architecture': 'new', 'new.context_length': 65536 } } : undefined;
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(body ?? {}));
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); server.closeAllConnections() });
  return Object.assign(s, { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
}
/** `age` lets the next refresh ask again. */
function make(t: TestContext, origin: string, o: Partial<ScoresOptions> & { answer?: (user: string) => string; name?: string } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'hd-scores-')), asked: string[] = [], told: string[] = [];
  const model: ModelClient = { async chat({ before = [], user: last, system }) { if (last.includes('Only list what the task asks')) return { text: '{"asked":[]}', cut_off: false }; const user = [...before.map(x => x.content), last].join('\n\n'); asked.push(user); told.push(system.startsWith(KIND.check) ? system : last); return { text: (o.answer ?? right)(user), cut_off: false } }, async probe() { return { context_tokens: 8192 } } };
  const open = () => createScores({ home, use: () => ({ model, name: o.name ?? 'brand-new', origin }), needed: () => false, stopped: () => false, pauseMs: 2, ...o });
  let s = open();
  t.after(() => { s.close(); rmSync(home, { recursive: true, force: true }) });
  return { home, asked, told, get s() { return s }, restart() { s.close(); s = open() }, file: () => readFileSync(join(home, 'scores.json'), 'utf8') };
}
const of = (list: KindScore[], kind: string) => list.find(s => s.kind === kind)!;

test('there are 20 different tasks of each kind, and the right answer to each form passes', () => {
  for (const k of WORK_KINDS) assert.equal(TASKS.filter(t => t.kind === k).length, 20, k);
  assert.equal(new Set(TASKS.map(t => t.text + t.ask + (t.kind === 'check' ? t.claim : ''))).size, 100);
  for (const t of TASKS) if (t.kind !== 'write' && t.kind !== 'check') {
    const rows = rowsOf(t);
    assert.ok(markRows(t, rows), t.ask);
    assert.ok(!markRows(t, []) && !markRows(t, [...rows, rows[0]!]), 'left out or added');
    for (const [k, c] of Object.entries(t.choices ?? {})) for (const v of Object.values(rows[0]!)) assert.ok(c.includes(String(v)), `${k} ${v}`);
    assert.ok(!JSON.stringify(fields(t)).includes('description'));
  }
  // Always saying the same thing must not look like skill.
  assert.equal(TASKS.filter(t => t.kind === 'check' && t.right).length, 10);
  assert.equal(TASKS.filter(t => t.kind === 'judge' && Object.values(t.want[0]!)[0] === true).length, 5);
});

test('small differences in writing are fine, and wrong or made-up details are not', () => {
  const invoice = TASKS[0] as FormTask, row = { invoice: ' 2291.', date: '4 February 2027', total: 125 };
  assert.ok(markRows(invoice, [row]));
  assert.ok(!markRows(invoice, [{ ...row, total: 85 }]));
  const trip = TASKS.find(t => t.text.includes('Saltmarsh')) as FormTask;
  assert.ok(markRows(trip, [{ place: 'saltmarsh museum', date: '19 May', cost: null }]));
  assert.ok(!markRows(trip, [{ place: 'Saltmarsh Museum', date: '19 May', cost: '12' }]));
});

test('a text needs every part that was asked for, and may not promise what it was told not to', () => {
  const task = (word: string) => TASKS.find(t => t.kind === 'write' && t.text.includes(word)) as WriteTask;
  const table = task('Nadia'), good = 'Dear Nadia,\n\nI\u2019m sorry about the split leg and the missing screws in order 60214. A new leg and the screws leave our warehouse on 16 March. I can\u2019t promise that they will arrive before the 27th.\n\nThe delivery charge was our mistake, so you get 39.00 back within 7 days. The matching bench is no longer made.\n\nKind regards,\nIvo, Larkfield Furniture';
  assert.ok(markText(table, good));
  const bad: Record<string, string> = {
    'a part left out': good.replace(' The matching bench is no longer made.', ''), 'a wrong amount': good.replace('39.00', '93.00'), 'a made-up number': `${good}\nRing us on 555 0188.`,
    'a promise': good.replace('I can\u2019t promise that they will arrive before the 27th.', 'They will arrive in time for your friends.'),
    'a made-up currency': good.replace('39.00', '$39.00'), 'a gap': good.replace('Ivo', '[Your name]'), 'too long': `${good} ${'Thank you. '.repeat(90)}`,
  };
  for (const [what, text] of Object.entries(bad)) assert.ok(!markText(table, text), what);
  const list = task('Anneke'), todo = '- Bea: three quotes for the gate, by 20 May\n- Lou: paint the bench, no date given\n- Anneke: send the accounts, before 3 June\n- Summer party: nobody has taken this on yet';
  assert.ok(markText(list, todo));
  assert.ok(markText(list, `${todo}\n\nAlready done: Raj put up the new sign.`));
  assert.ok(!markText(list, `${todo}\n- Raj: put up the new sign`), 'a job that is done');
  assert.ok(!markText(list, todo.replace('Lou', 'Tomas')), 'the wrong person');
});

test('ranges, suggestions and guesses', () => {
  assert.deepEqual(range(18, 20), { low: 0.699, high: 0.972 });
  assert.deepEqual([range(0, 20).low, range(20, 20).high], [0, 1]);
  const say = (r: number, n: number, kind: WorkKind = 'sort') => measured(kind, 'short_check', { right: r, of: n }).suggestion;
  assert.deepEqual([say(18, 20), say(17, 20), say(12, 20), say(11, 20), say(10, 10)], ['good', 'check_more', 'check_more', 'better_elsewhere', 'good']);
  assert.deepEqual([say(19, 20, 'copy'), say(18, 20, 'copy'), say(896, 1000, 'copy')], ['good', 'check_more', 'check_more'], 'copying has a higher mark');
  for (const b of [undefined, 0.3, 4, 9, 30, 400]) for (const k of WORK_KINDS) { const g = KindScore.parse(guess(k, b)); assert.equal(g.suggestion, 'not_tried'); assert.ok(g.low < g.right && g.right < g.high) }
});

test('size and changes are read from Ollama, both LM Studio lists, or the name', async t => {
  assert.deepEqual(['8.0B', '270M', 'mistral-7b-instruct', 'qwen3-30b-a3b', 'mixtral-8x7b', 'gemma4', 'llama3.1:8b'].map(s => billions(s)), [8, 0.27, 7, 30, 56, undefined, 8]);
  const o = await ollama(t), f = (await readFacts(o.origin, 'brand-new'))!;
  assert.deepEqual([f.app, f.print, f.billions, f.context, f.bytes], ['ollama', 'ollama:aaa', 8.2, 65536, 5e9]);
  assert.equal(await readFacts(o.origin, 'not-there'), undefined);
  let v1 = true;
  const lm = createServer((req, res) => {
    const body = req.url === '/api/v1/models' && v1 ? { models: [{ key: 'maker/thing', format: 'mlx', quantization: { name: '4bit' }, size_bytes: 9e9, params_string: '14B', max_context_length: 32768, loaded_instances: [{ id: 'my-thing' }] }] }
      : req.url === '/api/v0/models' ? { data: [{ id: 'maker/thing-14b', arch: 'x', quantization: '4bit', max_context_length: 4096 }] } : undefined;
    res.writeHead(body ? 200 : 404).end(JSON.stringify(body ?? {}));
  });
  await new Promise<void>(ok => lm.listen(0, '127.0.0.1', ok)); t.after(() => { lm.close(); lm.closeAllConnections() });
  const at = `http://127.0.0.1:${(lm.address() as AddressInfo).port}`, a = (await readFacts(at, 'my-thing'))!;
  assert.deepEqual([a.app, a.billions, a.context], ['lmstudio', 14, 32768]); assert.match(a.print, /9000000000/);
  v1 = false;
  assert.deepEqual([(await readFacts(at, 'maker/thing-14b'))!.billions, (await readFacts(at, 'maker/thing-14b'))!.context], [14, 4096]);
});

test('a model nobody listed gets a guess, then a check, then suggestions, which survive a restart', async t => {
  const o = await ollama(t), m = make(t, o.origin);
  await m.s.refresh();
  assert.ok(m.s.forPerson('brand-new').every(s => s.basis === 'guess' && s.suggestion === 'not_tried'));
  assert.ok(m.s.forPerson('never-heard-of').every(s => s.basis === 'guess'));
  m.s.start();
  assert.throws(() => m.s.start(), /already running/);
  await until(() => !m.s.running);
  assert.equal(m.asked.length, 100);
  for (const list of [m.s.forPerson('brand-new'), m.s.forClaude('brand-new')]) {
    assert.deepEqual([of(list, 'copy').basis, of(list, 'copy').right, of(list, 'copy').suggestion], ['short_check', 1, 'good']);
    assert.match(of(list, 'check').note!, /can be too high/); assert.equal(of(list, 'copy').note, undefined);
    assert.deepEqual([of(list, 'write').right, of(list, 'write').suggestion], [0, 'better_elsewhere']);
  }
  m.restart();
  assert.equal(of(m.s.forClaude('brand-new'), 'judge').tasks, 20);
  const p = m.s.page()!;
  assert.deepEqual([p.checked, p.changed, p.notices, p.billions], [true, false, 'yes', 8.2]);
});

test('a changed model loses its score and is checked again by itself, unless the person stopped that', async t => {
  const o = await ollama(t), m = make(t, o.origin);
  await m.s.refresh(); m.s.start(); await until(() => !m.s.running);
  m.s.mark({ model: 'brand-new', kind: 'copy', mode: 'open', right: true });
  const swap = async (digest: string) => { o.digest = digest; m.restart(); await m.s.refresh() };
  await swap('bbb');
  assert.equal(of(m.s.forClaude('brand-new'), 'copy').basis, 'guess');
  assert.deepEqual([m.s.running, m.s.page()!.changed, m.s.page()!.marks], [true, true, false]);
  await until(() => !m.s.running);
  assert.deepEqual([m.asked.length, m.s.page()!.changed, of(m.s.forClaude('brand-new'), 'copy').basis], [200, false, 'short_check']);
  await swap('ccc'); m.s.stop();
  await swap('ccc');
  assert.deepEqual([m.s.running, m.s.page()!.changed], [false, true]);
  await swap('aaa');
  assert.deepEqual([m.s.running, m.s.page()!.changed, m.s.page()!.marks], [false, false, true], 'the first one is known again');
});

test('our own tests count for the exact name in Ollama only', async t => {
  const o = await ollama(t, { name: 'qwen3.5:4b' }), nine = await ollama(t, { name: 'qwen3.5:9b' }), m = make(t, nine.origin, { name: 'qwen3.5:9b' });
  assert.equal(of(m.s.forClaude('qwen3.5:9b'), 'judge').basis, 'guess', 'not known yet which app it is in');
  await m.s.refresh();
  const s = of(m.s.forClaude('qwen3.5:9b'), 'judge');
  assert.deepEqual([s.basis, s.tasks, s.suggestion], ['tested_by_us', 40, 'good']);
  assert.match(m.s.page()!.notes.judge!.on!, /contracts/);
  assert.equal(new Set(TESTED.map(x => `${x.model} ${x.kind}`)).size, TESTED.length, 'one line for each model and kind');
  for (const x of TESTED) assert.ok(x.right <= x.of && x.model.includes(':') && /^\d{4}-\d\d-\d\d$/.test(x.when) && (!x.halfdoor || /^(\d+\.\d+\.\d+|[0-9a-f]{7})$/.test(x.halfdoor)), x.model);
  const line = { model: 'qwen3.5:4b', kind: 'copy' as const, right: 86, of: 96, when: '2027-01-03', on: 'x', halfdoor: '1.0.0' };
  for (const [digest, basis] of [['aa', 'tested_by_us'], ['bb', 'guess']] as const) {
    const n = make(t, o.origin, { name: 'qwen3.5:4b', tested: [{ ...line, digest }] });
    await n.s.refresh();
    assert.equal(of(n.s.forClaude('qwen3.5:4b'), 'copy').basis, basis, 'only for the files that were tested');
  }
  // The final run: its own figures, and both sides of a check, for the person and for Claude.
  o.digest = '7f3251fa6878aa';
  const f = make(t, o.origin, { name: 'qwen3.5:4b' });
  await f.s.refresh();
  assert.deepEqual(f.s.forClaude('qwen3.5:4b').map(s => [s.kind, s.right, s.suggestion]), [['copy', 0.903, 'check_more'], ['sort', 0.975, 'good'], ['judge', 0.786, 'check_more'], ['write', 0.412, 'better_elsewhere'], ['check', 0.639, 'check_more']]);
  assert.match(of(f.s.forPerson('qwen3.5:4b'), 'check').note!, /35 of 36 wrong answers.*25 of 36 right ones/);
  const judge = of(f.s.forClaude('qwen3.5:4b'), 'judge');
  assert.ok(judge.low < 0.6 && judge.high > 0.9, 'as unsure as 22 questions, not 468 answers');
});

test('marks from a private folder are never in what Claude gets, and nothing but counts is kept', async t => {
  const o = await ollama(t), m = make(t, o.origin), before = () => JSON.stringify(m.s.forClaude('brand-new'));
  await m.s.refresh();
  const first = before(), mark = (mode: 'open' | 'private', right: boolean, n = 1, undo?: true) => { for (let i = 0; i < n; i++) m.s.mark({ model: 'brand-new', kind: 'sort', mode, right, ...(undo && { undo }) }) };
  mark('private', false, 9);
  assert.equal(of(m.s.forPerson('brand-new'), 'sort').basis, 'guess');
  assert.equal(m.s.page()!.notes.sort!.marked, 9);
  mark('private', false, 3);
  assert.deepEqual([of(m.s.forPerson('brand-new'), 'sort').basis, of(m.s.forPerson('brand-new'), 'sort').right], ['own_files', 0]);
  assert.equal(before(), first);
  mark('open', true, 10);
  assert.deepEqual([of(m.s.forClaude('brand-new'), 'sort').right, of(m.s.forClaude('brand-new'), 'sort').tasks], [1, 10]);
  assert.equal(of(m.s.forPerson('brand-new'), 'sort').tasks, 22);
  mark('open', false, 1, true);
  assert.equal(of(m.s.forClaude('brand-new'), 'sort').tasks, 10, 'a mark that was never made can\u2019t be taken back');
  mark('open', true, 1, true);
  assert.equal(of(m.s.forClaude('brand-new'), 'sort').basis, 'guess');
  m.restart();
  assert.equal(of(m.s.forPerson('brand-new'), 'sort').tasks, 21);
  assert.deepEqual(Object.keys(JSON.parse(m.file()).marks['ollama:aaa'].private.sort).sort(), ['of', 'right', 'when']);
  m.s.forget();
  assert.equal(of(m.s.forPerson('brand-new'), 'sort').basis, 'guess');
  writeFileSync(join(m.home, 'scores.json'), '{"v":1,"marks":5}'); m.restart();
  assert.equal(of(m.s.forPerson('brand-new'), 'sort').basis, 'guess', 'a damaged file counts as empty');
});

test('real work goes first, a stop keeps finished kinds, and Claude sees no check while it runs', async t => {
  let needed = true, n = 0;
  const o = await ollama(t), m = make(t, o.origin, { needed: () => needed, answer: u => { if (++n === 25) needed = true; return right(u) } });
  await m.s.refresh(); m.s.start();
  await until(() => m.s.page()!.check!.waiting);
  assert.equal(m.asked.length, 0);
  needed = false;
  await until(() => m.asked.length === 25 && m.s.page()!.check!.waiting);
  assert.equal(of(m.s.forPerson('brand-new'), 'copy').basis, 'short_check');
  assert.equal(of(m.s.forClaude('brand-new'), 'copy').basis, 'guess');
  m.s.stop();
  assert.deepEqual([m.s.running, m.s.page()!.check!.state], [false, 'stopped']);
  for (const list of [m.s.forPerson('brand-new'), m.s.forClaude('brand-new')]) assert.deepEqual([of(list, 'copy').basis, of(list, 'sort').basis], ['short_check', 'guess'], 'half a kind doesn\u2019t count');
});

test('the check tells the model what a real step tells it, and a check made with other words no longer counts', async t => {
  const m = make(t, (await ollama(t)).origin);
  await m.s.refresh(); m.s.start(); await until(() => !m.s.running);
  assert.equal(of(m.s.forPerson('brand-new'), 'copy').basis, 'short_check');
  assert.equal(m.told.length, 100);
  TASKS.forEach((x, i) => assert.ok(m.told[i]!.startsWith(KIND[x.kind]), x.kind));
  writeFileSync(join(m.home, 'scores.json'), m.file().replace(/"set":\d+/, '"set":1'));
  m.restart();
  assert.equal(of(m.s.forPerson('brand-new'), 'copy').basis, 'guess');
});

test('unusable answers count as wrong, and a model app that fails ends the check', async t => {
  const o = await ollama(t), few: Task[] = WORK_KINDS.map(k => TASKS.find(x => x.kind === k)!);
  const bad = make(t, o.origin, { tasks: few, answer: () => 'I think so.' });
  await bad.s.refresh(); bad.s.start(); await until(() => !bad.s.running);
  assert.equal(of(bad.s.forPerson('brand-new'), 'copy').right, 0);
  for (const code of ['model_error', 'model_offline'] as const) {
    const m = make(t, o.origin, { answer: () => { throw new LwError(code, 'It went away.') } });
    await m.s.refresh(); m.s.start(); await until(() => !m.s.running);
    assert.deepEqual([m.s.page()!.check!.state, m.s.page()!.check!.why, m.asked.length], ['failed', 'It went away.', code === 'model_error' ? 3 : 1]);
    assert.equal(of(m.s.forPerson('brand-new'), 'copy').basis, 'guess');
  }
  o.up = false;
  const off = make(t, o.origin);
  await off.s.refresh();
  assert.throws(() => off.s.start(), { code: 'model_offline' });
});

test('in the real core: list_scores never changes with private marks, and a check stops with everything else', async t => {
  const s = await setup({ mode: 'private', model: { delayMs: 5 } }); t.after(() => s.close());
  const core = s.core as Awaited<ReturnType<typeof import('../src/core/core.ts').createCore>>;
  const ask = async () => TOOLS.list_scores.output.parse(await core.listScores()), first = await ask(), logged = (await s.events()).length;
  assert.equal(first.scores.length, 5);
  for (let i = 0; i < 20; i++) core.scores.mark({ model: 'fake-model', kind: 'copy', mode: 'private', right: i > 3 });
  assert.equal(of(core.scores.forPerson('fake-model'), 'copy').basis, 'own_files');
  core.scores.start();
  assert.ok(core.busy());
  await until(() => s.fake.requests.length > 3);
  assert.deepEqual(await ask(), first);
  assert.equal((await s.events()).length, logged, 'nothing about it is logged');
  await core.stopEverything();
  assert.ok(!core.scores.running && !core.busy());
  assert.throws(() => core.scores.start(), { code: 'floor_stopped' });
});

test('a job runs in the middle of a check', async t => {
  const s = await setup({ model: { delayMs: 3 } }); t.after(() => s.close());
  const core = s.core as Awaited<ReturnType<typeof import('../src/core/core.ts').createCore>>;
  await core.scores.refresh(); core.scores.start();
  await until(() => s.fake.requests.length > 2);
  const { job_id } = await core.startJob(me, { ...job } as never);
  assert.equal((await finish(core, job_id)).results.length, 3);
  assert.ok(core.scores.running);
  await until(() => !core.scores.running, 30_000);
  assert.equal(s.fake.requests.length, 103);
});

test('only the signed-in page can read or run it', async t => {
  const s = await setup({ model: { delayMs: 5 } }); t.after(() => s.close());
  const core = s.core as Awaited<ReturnType<typeof import('../src/core/core.ts').createCore>>, urls: string[] = [];
  const page = await startPage({ home: s.home, desk: core.desk, levels: core.levels, copies: core.copies, records: core.records, scores: core.scores, settings: core.settings, stop: core.stopEverything, resume: core.resume, openBrowser: u => { urls.push(u) } });
  t.after(() => page.close());
  for (const [m, p] of [['GET', '/api/scores'], ['POST', '/api/scores-check']] as const) assert.equal((await call(page.port, m, p, m === 'POST' ? {} : undefined)).status, 401);
  page.open();
  const { token } = (await call(page.port, 'POST', '/api/session', { code: urls.at(-1)!.split(/[#&]/)[1]! })).json, h = { 'x-lw-token': token };
  assert.equal((await call(page.port, 'GET', '/api/scores', undefined, h)).json.scores.notices, 'no');
  assert.equal((await call(page.port, 'POST', '/api/scores-check', {}, h)).status, 200);
  assert.equal((await call(page.port, 'GET', '/api/scores', undefined, h)).json.scores.check.state, 'running');
  assert.equal((await call(page.port, 'POST', '/api/scores-stop', {}, h)).status, 200);
  assert.equal(core.scores.running, false);
});

test('how often right answers are doubted comes from our own full test only, whatever else the score rests on', async t => {
  const o = await ollama(t, { name: 'qwen3.5:4b' }), line = { model: 'qwen3.5:4b', kind: 'check' as const, right: 46, of: 72, when: '2027-01-02', on: 'x', digest: 'aa', doubted_right: { doubted: 25, of: 36 } };
  const m = make(t, o.origin, { name: 'qwen3.5:4b', tested: [line] }), none = make(t, o.origin, { name: 'qwen3.5:4b', tested: [], tasks: TASKS.filter(x => x.kind === 'check') });
  await m.s.refresh(); await none.s.refresh();
  for (let i = 0; i < 12; i++) m.s.mark({ model: 'qwen3.5:4b', kind: 'check', mode: 'private', right: true });
  const person = of(m.s.forPerson('qwen3.5:4b'), 'check');
  assert.deepEqual([person.basis, person.doubted_right], ['own_files', { doubted: 25, of: 36 }]); KindScore.parse(person);
  assert.deepEqual(of(m.s.forClaude('qwen3.5:4b'), 'check').doubted_right, { doubted: 25, of: 36 });
  none.s.start(); await until(() => !none.s.running);
  const s = of(none.s.forClaude('qwen3.5:4b'), 'check'); assert.deepEqual([s.basis, s.doubted_right], ['short_check', undefined]);
});
