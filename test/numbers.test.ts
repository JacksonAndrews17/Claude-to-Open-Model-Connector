/** One number per detail, never used twice, and looked up only on this computer. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Find } from '../src/contract/index.ts';
import { LwError } from '../src/contract/index.ts';
import { createNumbers } from '../src/private/numbers.ts';
import { createHider } from '../src/private/redact.ts';
import { job, me, setup } from './helpers.ts';
import { office, onDisk, redactorModel, sortPhrases } from './private-helpers.ts';

const bad = (e: unknown) => e instanceof LwError && e.code === 'bad_input';
const A = 'Hana Zanzibarova', B = 'Tomas Quillfeather';

test('a detail keeps its number across files, and two details never share one', async t => {
  const o = await office({ level: 'auto' }); t.after(() => o.close());
  const say = (who: string) => o.submit({ answer: { text: `Tenant is ${who}` }, source_text: `Tenant: ${who}`, model: redactorModel([who]) });
  // Two files finishing at the same moment, then the first person again.
  await Promise.all([say(A), say(B)]); await say(A.toUpperCase());
  const label = o.desk.results('job_1').map(r => /\[name \d+\]/.exec(r.text!)![0]);
  assert.equal(label[0], label[2]);
  assert.notEqual(label[0], label[1]);
  o.desk.open({ job_id: 'job_2', label: 'Next', instruction: 'x', source: 'docs' });
  await o.submit({ job_id: 'job_2', answer: { text: B }, source_text: B, model: redactorModel([B]) });
  assert.equal(o.desk.results('job_2')[0]!.text, label[1], 'and in the next job');
});

test('a number is not used again after a restart, and names never reach the disk', t => {
  const home = mkdtempSync(join(tmpdir(), 'lw-numbers-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const one = createNumbers(home).of('a');
  assert.deepEqual([one.label('name', 'k', A), one.label('name', 'k', A), one.label('name', 'j', B), one.file(`${A}.md`)], ['[name 1]', '[name 1]', '[name 2]', 'file_001']);
  const two = createNumbers(home);
  assert.deepEqual([two.of('a').label('name', 'j', B), two.of('b').label('name', 'j', B), two.of('a').file('x')], ['[name 101]', '[name 102]', 'file_101'], 'folders do not share either');
  assert.ok(!onDisk(home, 'Zanzibarova') && !onDisk(home, 'Quillfeather'));
  writeFileSync(join(home, 'numbers.json'), 'broken');
  assert.ok(Number(/\d+/.exec(createNumbers(home).of('a').label('name', 'k', A))![0]) > 1000);
  assert.doesNotThrow(() => JSON.parse(readFileSync(join(home, 'numbers.json'), 'utf8')));
});

test('only a label Claude was sent, from the same folder, can be used in an instruction', () => {
  const all = createNumbers(), book = all.of('a'), l = book.label('name', 'k', A);
  assert.throws(() => book.fill(`Find ${l}`), bad, 'not sent yet');
  assert.equal(all.inUse, false);
  book.sent(`About ${l}.`);
  assert.equal(all.inUse, true);
  assert.equal(book.fill(`Find ${l} or ${l}`).text, `Find ${A} or ${A}`);
  assert.throws(() => all.of('b').fill(`Find ${l}`), bad);
  assert.throws(() => book.fill('Find [name 999]'), e => bad(e) && !(e as Error).message.includes('999'));
  all.forget('a');
  assert.throws(() => all.of('a').fill(l), bad);
});

test('text in a file that looks like a label is not passed on as one', () => {
  assert.equal(createHider([{ kind: 'name', value: A }]).hide(`[name 2] and [Hidden] and ${A} [note 4]`), '(name 2) and (Hidden) and [name 1] [note 4]');
});

test('through the engine: Claude uses a label in a second job, and the name goes only to the model', async t => {
  const seen: string[] = [];
  const s = await setup({ mode: 'private', confirm: false, parallel: 1, files: { 'a.md': `Tenant ${A}.`, 'b.md': 'Nobody.' }, model: { answer: r => {
    if (r.system.startsWith('You mark')) return JSON.stringify({ found: r.user.includes(A) ? [{ kind: 'name', text: A }] : [] });
    if (r.system.startsWith('You sort')) return sortPhrases(r.user);
    seen.push(JSON.stringify(r)); return `I looked for ${A}`;
  } } });
  t.after(() => s.close());
  s.core.levels.change('docs', 'auto', { confirm: true });
  const run = async (instruction: string) => {
    const { job_id } = await s.core.startJob(me, { ...job, instruction });
    for (;;) { const r = await s.core.checkJob(me, { job_id, after: 0, wait_seconds: 5 }); if (r.status === 'done') return r }
  };
  const first = await run('Who is the tenant?'), label = /\[name \d+\]/.exec(first.results[0]!.text!)![0];
  seen.length = 0;
  const next = await run(`Does ${label} appear?`);
  assert.ok(seen.every(x => x.includes(`Does ${A} appear?`)));
  // b.md does not hold the name, so only the instruction could have given it away.
  assert.deepEqual(next.results.map(r => r.text), [`I looked for ${label}`, `I looked for ${label}`]);
  assert.deepEqual(next.results.map(r => r.file), first.results.map(r => r.file));
  assert.doesNotMatch(JSON.stringify([first, next, await s.events()]), /Zanzibarova/);
  assert.ok(!onDisk(s.home, 'Zanzibarova'));
  assert.equal(s.core.holding, true);

  // A label works as a search word too: the person sees the name, and Claude learns only how many files it was given.
  const more = { ...job, find: Find.parse({ words: [label] }) }, started = s.core.startJob(me, more);
  for (;;) { const a = s.core.asks.waiting()[0]; if (a && (await s.core.asks.look(a.id, '')).search?.done) break; await new Promise(r => setTimeout(r, 10)) }
  const a = s.core.asks.waiting()[0]!;
  assert.deepEqual([a.find!.words, a.stands_for], [[A], [{ label, value: A }]]);
  assert.equal(await s.core.asks.pick(a.id, [''], true), 1);
  assert.deepEqual(Object.keys(await started).sort(), ['job_id', 'mode', 'skipped', 'units']);
});
