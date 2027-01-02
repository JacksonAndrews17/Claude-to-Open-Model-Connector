import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolInput } from '../src/contract/index.ts';
import { TOOLS } from '../src/contract/index.ts';
import { listShape } from '../src/core/schema.ts';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { asTable } from '../src/files/saver.ts';
import { merged, NOTHING_FOUND, oneRow } from '../src/work/rows.ts';
import { finish, job, me, setup } from './helpers.ts';
import type { SetupOptions } from './helpers.ts';
import { sortPhrases } from './private-helpers.ts';

const SHAPE = { type: 'object', properties: { guest: { type: 'string' }, people: { type: 'integer' } }, required: ['guest', 'people'] };
const PLAIN = 'Copy who wants to come and how many they are.', ONE = `${PLAIN} One row per file.`;
const COPY = { id: 'facts', title: 'Find who comes', kind: 'copy', instruction: PLAIN, output_schema: SHAPE };
const steps = (list: object[], more: object = {}) => TOOLS.start_job.input.parse({ source: 'docs', label: 'Guests', steps: list, ...more }) as ToolInput<'start_job'>;
const FILES = { 'full.md': 'Table for eleven walkers on the 9th. Gwil Parry', 'bare.md': 'The soup was lovely.' };
/** Gives nothing for the bare file, as far as the form lets it. */
const model = (r: AnswerRequest) => r.system.startsWith('You sort') ? sortPhrases(r.user)
  : r.system.startsWith('You check') ? '{"supported":true}'
  : r.system.startsWith('You mark') ? '{"found":[]}'
  : JSON.stringify({ items: JSON.stringify(r).includes('Gwil') ? [{ guest: 'Gwil Parry', people: 11 }] : JSON.stringify(r).includes('Always give that entry') ? [{ guest: 'null', people: null }] : [] });
async function using(o: SetupOptions, f: (m: Awaited<ReturnType<typeof setup>>) => Promise<void>) { const m = await setup({ parallel: 1, files: FILES, ...o, model: { answer: model, ...o.model } }); try { await f(m) } finally { await m.close() } }
const INVITES = /empty list|nothing to report|Nothing found|or none/;

test('one row per file is known by its words, and an empty list that the task asks for stays', () => {
  for (const t of [ONE, 'Return exactly one entry for the file.', 'Give one row for each message.', 'For each e-mail, return one row.', 'A row for every letter.', 'Exactly one record per document, please.']) assert.ok(oneRow(undefined, t), t);
  for (const t of [PLAIN, 'Return one entry for each donation in the letter.', 'Exactly one row per payment.', 'For each file, one row per product.', 'One line for each room in the document.', 'Return exactly one entry for the file. If it is not a bill, return an empty list.', 'One row per file, and no row if it is an advert.']) assert.ok(!oneRow(undefined, t), t);
  assert.ok(oneRow('one', PLAIN) && !oneRow('any', ONE));
});

test('the form for one row asks for an entry, and lets a detail be blank', () => {
  const s = listShape({ ...SHAPE, properties: { ...SHAPE.properties, day: { type: 'string', format: 'date' } } }, ONE)!;
  assert.match(JSON.stringify(s.single.schema), /"minItems":1/); assert.ok(!JSON.stringify(s.schema).includes('minItems'));
  assert.deepEqual(s.single.parse('{"items":[{"guest":"Ann","people":null,"day":"30 days"}]}'), [{ guest: 'Ann', people: null, day: '' }]);
  assert.equal(s.parse('{"items":[{"guest":"Ann","people":null}]}'), undefined);
});

test('rows from parts of a file become one, unless they say different things', () => {
  assert.deepEqual(merged([{ a: 'x', b: null }, { a: '', b: 2 }]), [{ a: 'x', b: 2 }]);
  assert.deepEqual(merged([{ a: 'x' }, { a: 'y' }, { a: '' }]), [{ a: 'x' }, { a: 'y' }]);
  assert.deepEqual(merged([]), []);
});

test('a step for one row per file is never invited to give nothing, for each kind of work', async () => {
  for (const kind of ['copy', 'sort', 'judge']) for (const [step, invited] of [[{ ...COPY, rows: 'one' }, false], [{ ...COPY, instruction: ONE }, false], [COPY, true], [{ ...COPY, instruction: ONE, rows: 'any' }, true]] as const) await using({}, async m => {
    const { job_id } = await m.core.startJob(me, steps([{ ...step, kind }])); await finish(m.core, job_id);
    const sent = JSON.stringify(m.fake.requests), r = m.core.work.result(job_id);
    assert.deepEqual([INVITES.test(sent), r.rows.length, r.empty.length], [invited, invited ? 1 : 2, invited ? 1 : 0], `${kind} ${JSON.stringify(step)}`);
    if (kind === 'copy' && !invited) { const bare = r.rows.find(x => x.file === 'bare.md')!; assert.deepEqual(bare.values, { guest: '', people: null }); assert.ok(bare.doubts.some(d => d.code === 'nothing_found')) }
  });
});

test('a job of one instruction goes by the words too', async () => {
  for (const [instruction, invited] of [[ONE, false], [PLAIN, true]] as const) await using({}, async m => {
    const r = await finish(m.core, (await m.core.startJob(me, { ...job, label: 'Guests', instruction, output_schema: SHAPE })).job_id);
    assert.equal(INVITES.test(JSON.stringify(m.fake.requests)), invited);
    assert.equal(r.results.flatMap(x => x.items ?? []).length, invited ? 1 : 2);
  });
});

test('a file that gave nothing is named with a warning, unless the task allows for it', async () => {
  for (const [step, warned] of [[COPY, true], [{ ...COPY, instruction: `${PLAIN} If nobody does, return an empty list.` }, false], [{ ...COPY, rows: 'any' }, false]] as const) await using({}, async m => {
    const { job_id } = await m.core.startJob(me, steps([step, { id: 'total', title: 'Add up', kind: 'copy', over: 'all_together', uses: ['facts'], code: { do: 'sum', of: 'facts', field: 'people', into: 'total' } }], { result: 'total' })); await finish(m.core, job_id);
    const r = m.core.work.result(job_id, 'facts'), total = m.core.work.result(job_id).rows[0]!;
    assert.deepEqual(r.empty.map(x => [x.file, x.doubts?.map(d => d.why)]), [['bare.md', warned ? [NOTHING_FOUND] : undefined]]);
    assert.match(JSON.stringify(asTable(r).rows), /Nothing was found in this file\. A model can miss things/);
    assert.equal(/found nothing in one file.*bare\.md/.test(total.doubts.map(d => d.why).join()), warned);
  });
});

test('private: Claude is not told that nothing was found, and each file takes the same questions', async () => {
  const run = async (text: string) => {
    let seen!: [string, number];
    await using({ mode: 'private', files: { 'a.md': text } }, async m => {
      m.core.levels.change('docs', 'auto', { confirm: true });
      const { job_id } = await m.core.startJob(me, steps([{ ...COPY, rows: 'one' }], { trial: 1 })), r = await finish(m.core, job_id);
      assert.ok(m.core.work.result(job_id).rows.length === 1);
      // Looking for private details in an answer that Claude gets is another matter, so those questions don't count.
      seen = [JSON.stringify(r), m.fake.requests.filter(q => !/You (?:mark|sort)/.test(JSON.stringify(q.messages[0]))).length];
    });
    return seen;
  };
  const full = await run(FILES['full.md']), bare = await run(FILES['bare.md']);
  assert.equal(full[1], bare[1]); assert.ok(!/found nothing|miss things/.test(full[0] + bare[0]));
});

test('rows is refused where it means nothing', () => {
  for (const bad of [{ id: 'note', title: 'Write', kind: 'write', instruction: 'Write.', rows: 'one' }, { ...COPY, over: 'all_together', rows: 'one' }]) assert.throws(() => steps([bad]), /rows/);
});

const PAPER = { type: 'object', properties: { from: { type: 'string' }, total: { type: 'number' } }, required: ['from', 'total'] };
const PAPERS = { 'bill-a.md': 'Invoice. Pell. 40', 'bill-b.md': 'Invoice. Birk. 2', 'quote.md': 'Quote. Pell. 410' };
/** Fills in the amount of the quote although it says that it is one. */
const pushy = (r: AnswerRequest) => {
  if (!JSON.stringify(r.schema ?? {}).includes('right_kind')) return model(r);
  const [, kind, from, n] = /(Invoice|Quote)\. (\w+)\. (\d+)/.exec(r.user)!;
  return JSON.stringify({ file_is: kind, right_kind: kind === 'Invoice', items: [{ from, total: Number(n) }] });
};
const BILLS = [
  { id: 'bill', title: 'Copy each bill', kind: 'copy', rows: 'one', instruction: 'From each invoice, copy who it is from and the total.', output_schema: PAPER },
  { id: 'order', title: 'Put them in order', kind: 'copy', over: 'all_together', uses: ['bill'], code: { do: 'sort_rows', of: 'bill', by: 'total' } },
  { id: 'total', title: 'Add up', kind: 'copy', over: 'all_together', uses: ['order'], code: { do: 'sum', of: 'order', field: 'total' } },
];
const ended = async (m: Awaited<ReturnType<typeof setup>>, id: string) => { for (let k = 0; k < 500 && m.core.work.jobs().find(j => j.job_id === id)!.state === 'running'; k++) await new Promise(ok => setTimeout(ok, 10)) };

test('a quote among the bills stays out of the total until the person counts it, and the row says why', () => using({ files: PAPERS, model: { answer: pushy } }, async m => {
  const { job_id } = await m.core.startJob(me, steps(BILLS)), seen = await finish(m.core, job_id), w = m.core.work;
  const total = () => w.result(job_id).rows[0]!, why = () => total().doubts.map(d => d.why).join(' ');
  assert.equal(total().values.total, 42); assert.match(why(), /Left out of the total, because the model took one file.*quote\.md/);
  assert.deepEqual(w.result(job_id).other_kind, { files: ['quote.md'], counted: false });
  assert.match(JSON.stringify(seen), /It is left out of the total/);
  // The row itself stays in the table, also in a saved one, with the warning in it. The same once the rows are in another order.
  for (const step of ['bill', 'order']) {
    const r = w.result(job_id, step), rows = asTable(r).rows.map(x => [x.cells[0], x.mark, /another kind of file/.test(String(x.cells.at(-1)))]);
    assert.equal(r.other_kind, undefined);
    assert.deepEqual(rows.sort(), [['bill-a.md', false, false], ['bill-b.md', false, false], ['quote.md', true, true]], step);
  }
  await w.countOthers(job_id, true); await ended(m, job_id);
  assert.equal(total().values.total, 452); assert.match(why(), /took one file behind this for another kind/); assert.equal(w.result(job_id).other_kind!.counted, true);
  await w.countOthers(job_id, false); await ended(m, job_id);
  assert.equal(total().values.total, 42);
}));

test('a job without papers of another kind has nothing to count', () => using({ files: { 'bill-a.md': PAPERS['bill-a.md'] }, model: { answer: pushy } }, async m => {
  const { job_id } = await m.core.startJob(me, steps(BILLS)); await finish(m.core, job_id);
  assert.equal(m.core.work.result(job_id).other_kind, undefined);
  await assert.rejects(m.core.work.countOthers(job_id, true), /No file is left out/);
}));

test('a paper of another kind may leave an amount blank, and is told to', () => using({ files: PAPERS, model: { answer: r => pushy(r).replace('410', 'null') } }, async m => {
  const { rows: _, ...any } = BILLS[0]!, { job_id } = await m.core.startJob(me, steps([any])); await finish(m.core, job_id);
  assert.deepEqual(m.core.work.result(job_id).rows.find(r => r.file === 'quote.md')!.values, { from: 'Pell', total: null });
  assert.match(JSON.stringify(m.fake.requests), /right_kind is false, fill in only who and what the file is about/);
}));
