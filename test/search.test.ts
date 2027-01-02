/** start_job with find: what the person sees, and that Claude can't learn from a search what it was not given. */
import assert from 'node:assert/strict';
import { truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { Find, LwError, TOOLS } from '../src/contract/index.ts';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { finish, job, me, setup } from './helpers.ts';
import type { SetupOptions } from './helpers.ts';
import { onDisk, sortPhrases } from './private-helpers.ts';

const files = { 'a.md': 'The invoice is overdue.', 'b.md': 'A garden in spring.', 'c.md': 'Invoice paid, not overdue.', 'd.md': 'Invoice only.', 'broken.pdf': 'not a pdf' };
const find = (f: object) => Find.parse(f);
const make = async (t: TestContext, o: SetupOptions) => { const s = await setup({ files, ...o, core: { pickWaitMs: 60, ...o.core } }); t.after(() => s.close()); return s };
const refusal = (p: Promise<unknown>) => p.then(() => assert.fail('should not start'), (e: unknown) => { assert.ok(e instanceof LwError, String(e)); return { code: e.code, message: e.message } });
type S = Awaited<ReturnType<typeof setup>>;
const settled = async (s: S, id: string) => { for (;;) { const l = await (s.core as any).asks.look(id, ''); if (l.search?.done) return l; await new Promise(r => setTimeout(r, 20)) } };

test('an open folder is searched at once and Claude hears what was left out', async t => {
  const s = await make(t, { core: { pickWaitMs: 20_000 } });
  const r = await s.core.startJob(me, { ...job, find: find({ words: ['invoice', 'overdue'], match: 'all' }) });
  TOOLS.start_job.output.parse(r);
  assert.deepEqual([r.units, r.search], [2, { matched: 2, not_searched: 1 }]);
  assert.deepEqual((await finish(s.core, r.job_id)).results.map(x => x.file).sort(), ['a.md', 'c.md']);
  const top = await s.core.startJob(me, { ...job, find: find({ words: ['invoice', 'overdue'], max_files: 1 }) });
  assert.deepEqual([top.units, top.search!.matched], [1, 3]);
  const none = await refusal(s.core.startJob(me, { ...job, find: find({ words: ['zebra'] }) }));
  assert.equal(none.code, 'nothing_to_do'); assert.match(none.message, /1 could not be looked into/);
});

test('a long search in an open folder is picked up by asking again', async t => {
  const s = await make(t, { files: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`${i}.md`, 'word '.repeat(2000) + (i === 7 ? 'invoice' : '')])), core: { pickWaitMs: 1 } });
  let tries = 0;
  for (;;) {
    try { const r = await s.core.startJob(me, { ...job, find: find({ words: ['invoice'] }) }); assert.equal(r.units, 1); break }
    catch (e) { assert.ok(e instanceof LwError && ['still_searching', 'too_large'].includes(e.code), String(e)); assert.ok(++tries < 2000) }
  }
  assert.ok(tries > 0);
});

for (const mode of ['hidden', 'shown'] as const) test(`a private folder gives one answer whatever the search finds (names ${mode})`, async t => {
  const s = await make(t, { mode: 'private' });
  const core = s.core as any;
  if (mode === 'shown') core.levels.changePrivacy('docs', { file_names: 'shown' }, { confirm: true });
  const seen = [];
  for (const words of [['invoice'], ['zebra']]) {
    const i = { ...job, find: find({ words }) };
    seen.push(await refusal(s.core.startJob(me, i)));
    const id = core.asks.waiting().at(-1).id;
    const l = await settled(s, id);
    assert.equal(l.matching, words[0] === 'zebra' ? 0 : 3); assert.equal(l.search.unread, 1);
    seen.push(await refusal(s.core.startJob(me, i)));
  }
  for (const x of seen) assert.deepEqual(x, seen[0]);
  assert.equal(seen[0]!.code, 'needs_confirmation');
  const events = JSON.stringify(await s.events());
  assert.doesNotMatch(events, /zebra|invoice|job\.queued/i);
  assert.ok(!onDisk(s.home, 'zebra'), 'nothing about the search is written down');

  const i = { ...job, find: find({ words: ['invoice'] }) }, id = core.asks.waiting()[0].id;
  assert.equal(await core.asks.pick(id, ['a.md', 'b.md'], true), 1, 'only the matching one of those ticked');
  const r = await s.core.startJob(me, i);
  assert.deepEqual([r.units, r.search, r.skipped], [1, undefined, 0]);
});

test('a label is never looked up in file names, so a search can\'t tell Claude who it stands for', async t => {
  const answer = ({ system, user }: AnswerRequest) => {
    if (system.startsWith('You check')) return '{"supported": true}';
    if (system.startsWith('You sort')) return sortPhrases(user);
    const who = ['Ada Quill', 'Bo Marsh'].find(n => user.includes(n)) ?? '';
    return system.includes('"found"') || !user.includes('Name the client') ? JSON.stringify({ found: who ? [{ kind: 'name', text: who }] : [] }) : `The client is ${who}.`;
  };
  const s = await make(t, { mode: 'private', parallel: 1, files: { 'Ada Quill bill.md': 'Client: Ada Quill', 'Bo Marsh bill.md': 'Client: Bo Marsh' }, model: { answer } }), { levels } = s.core as any;
  levels.changePrivacy('docs', { file_names: 'shown' }, { confirm: true }); levels.change('docs', 'auto', { confirm: true });
  const ask = { ...job, instruction: 'Name the client.' }, first = await finish(s.core, (await s.core.startJob(me, ask)).job_id);
  const labels = first.results.map(r => /\[name \d+\]/.exec(r.text ?? '')?.[0]);
  assert.equal(new Set(labels.filter(Boolean)).size, 2, 'Claude has a label for each');
  const names = (words: string[]) => s.core.startJob(me, { ...ask, find: find({ words, look_in: 'names' }) });
  assert.equal((await names(['Quill'])).units, 1, 'what Claude can already see in a name can be searched');
  const unknown = await refusal(names(['[name 99]']));
  for (const label of labels) assert.deepEqual(await refusal(names([label!])), unknown, 'the same answer as for a label that stands for nothing');
});

test('best matches, which words each file has, and a flood of searches', async t => {
  const s = await make(t, { mode: 'private' }), { asks } = s.core as any;
  await refusal(s.core.startJob(me, { ...job, find: find({ words: ['invoice', 'overdue'], max_files: 2 }) }));
  const id = asks.waiting()[0].id, l = await settled(s, id);
  assert.deepEqual(l.files.filter((f: any) => f.matching).map((f: any) => [f.path, f.words]), [['a.md', ['invoice', 'overdue']], ['c.md', ['invoice', 'overdue']], ['d.md', ['invoice']]]);
  assert.equal(await asks.pick(id, [''], true, true), 2);
  for (const w of ['one', 'two', 'three']) assert.equal((await refusal(s.core.startJob(me, { ...job, find: find({ words: [w] }) }))).code, 'needs_confirmation');
  assert.equal((await refusal(s.core.startJob(me, { ...job, find: find({ words: ['four'] }) }))).code, 'bad_input');
  await s.core.stopEverything();
  assert.equal(asks.waiting().length, 0);
});

test('a file kept only in the cloud is not opened', { skip: process.platform === 'win32' }, async t => {
  const s = await make(t, { core: { pickWaitMs: 20_000 } }), f = join(s.docs, 'cloud.md');
  writeFileSync(f, ''); truncateSync(f, 100_000);
  const r = await s.core.startJob(me, { ...job, find: find({ words: ['garden'] }) });
  assert.deepEqual(r.search, { matched: 1, not_searched: 2 });
});
