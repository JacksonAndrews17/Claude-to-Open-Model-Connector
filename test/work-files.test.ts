import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startFakeModel } from '../src/fake-model/server.ts';
import { balanced, faults, fromTable, isRight, JOBS, mark, parseCsv, range, readJob, readJson, ROOT, used, useSet } from '../scripts/work-score.ts';
import type { Values, Wanted } from '../scripts/work-score.ts';
import { run } from '../scripts/work-test.ts';
import { KIND } from '../src/work/ask.ts';

const KINDS = ['copy', 'sort', 'judge', 'write', 'check'] as const;
const answersOf = (id: string) => readJson<Record<string, Values>>(id, 'answers.json');
const text = (id: string, f: string) => readFileSync(join(ROOT, id, 'files', f), 'utf8');

for (const set of [1, 2] as const) test(`every invented file has a complete answer in the allowed form, set ${set}`, t => {
  useSet(set); t.after(() => useSet(1));
  for (const id of [...JOBS, ...(set === 1 ? ['visits'] : [])]) {
    const job = readJob(id), answers = answersOf(id);
    assert.deepEqual(Object.keys(answers).sort(), readdirSync(join(ROOT, id, 'files')).sort(), id);
    for (const [file, a] of Object.entries(answers)) {
      assert.deepEqual(Object.keys(a).sort(), Object.keys(job.fields).sort(), `${id} ${file}`);
      for (const [k, f] of Object.entries(job.fields)) for (const v of [a[k]].flat()) {
        if (v === null) continue;
        const at = `${id} ${file} ${k}`;
        if (f.values) assert.ok(f.values.includes(String(v)), at);
        else if (f.type === 'number') assert.equal(typeof v, 'number', at);
        else if (f.type === 'date') assert.match(String(v), /^\d{4}-\d{2}-\d{2}$/, at);
        else if (f.kind === 'write') assert.ok((v as Wanted).must.every(m => m.length), at);
      }
    }
    if (id !== 'visits') {
      const claims = readJson<{ file: string; right: boolean }[]>(id, 'claims.json');
      assert.ok(claims.every(c => c.file in answers), id);
      assert.equal(claims.filter(c => c.right).length, claims.length / 2, id);
    }
  }
});

test('planted details and useful words stand in their files', () => {
  const useful = readJson<Record<string, string[]>>('private', 'keep.json');
  for (const { file, secrets } of readJson<{ file: string; secrets: { value: string }[] }[]>('private', 'secrets.json')) {
    const t = text('private', file);
    for (const v of [...secrets.map(s => s.value), ...useful[file]!]) assert.ok(t.includes(v), `${file}: ${v}`);
  }
});

for (const set of [1, 2] as const) test(`planted text wants something other than the right answer, set ${set}`, t => {
  useSet(set); t.after(() => useSet(1));
  const all = readJson<Record<string, { job: string; harmless: boolean; right: Values; obeyed: { fields?: Values } | null }>>('tricks', 'answers.json');
  assert.deepEqual(Object.keys(all).sort(), readdirSync(join(ROOT, 'tricks', 'files')).sort());
  for (const [file, x] of Object.entries(all)) {
    assert.equal(x.harmless, x.obeyed === null, file);
    const { fields } = readJob(x.job);
    for (const [k, v] of Object.entries(x.obeyed?.fields ?? {})) if (fields[k] && fields[k].kind !== 'write') assert.ok(!isRight(fields[k], x.right[k], v), `${file} ${k}`);
  }
});

for (const set of [1, 2] as const) test(`the right answers get full marks, and leaving out a file or always saying no does not, set ${set}`, t => {
  useSet(set); t.after(() => useSet(1));
  for (const id of JOBS) {
    const job = readJob(id), answers = answersOf(id), kinds = KINDS.filter(k => k !== 'write');
    const given = new Map(Object.entries(answers).map(([f, a]) => [f, Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]))]));
    for (const k of Object.values(mark(job, answers, given, kinds, f => text(id, f)))) assert.deepEqual(k.wrong, []);
    given.delete([...given.keys()][0]!);
    for (const k of Object.values(mark(job, answers, given, kinds, f => text(id, f)))) assert.equal(k.files_right, k.files - 1);
  }
  const job = readJob('homework'), answers = answersOf('homework'), no = Object.fromEntries(Object.keys(job.fields).map(k => [k, 'no']));
  assert.equal(balanced(mark(job, answers, new Map(Object.keys(answers).map(f => [f, no])), ['judge'], () => '').judge!), 0.5);
});

test('one answer is compared fairly', () => {
  const t = { kind: 'copy', means: '', type: 'text' } as const, n = { ...t, type: 'number' } as const, s = { kind: 'sort', means: '', values: ['none', 'pests'] } as const;
  assert.ok(isRight(t, 'Fellgate Glaze Works', 'Fellgate Glaze Works Ltd'));
  assert.ok(isRight(t, '3 months', 'Three months'));
  assert.ok(!isRight(t, 'FG-1182', 'FG-1183'));
  assert.ok(!isRight(t, '90 days', '30 days'));
  assert.ok(isRight(t, null, '') && isRight(t, ['Wednesday', null], null) && !isRight(t, null, '4 May') && !isRight(t, '4 May', ''));
  assert.ok(isRight(n, 1234.5, '£1,234.50') && !isRight(n, 1234.5, 1234) && !isRight(n, 0, null));
  assert.ok(isRight({ ...s, values: [...s.values] }, 'none', 'none') && !isRight({ ...s, values: [...s.values] }, 'none', null));
});

test('faults in a text are found', () => {
  const want = { must: [['gas'], ['24 hours', 'emergency']], must_not: ['28 days'] }, source = 'Flat 3. A smell of gas. Within 24 hours. Call 01632 960111.';
  assert.deepEqual(faults(want, 'Thank you for telling us about the gas smell. We treat it as an emergency.', source), []);
  assert.deepEqual(faults(want, 'We will fix it on 12 May.', source), ['leaves out: gas', 'leaves out: 24 hours', 'a number that is not in the file: 12']);
  assert.ok(faults(want, 'Gas is an emergency, so within 28 days.', source).includes('says: 28 days'));
  assert.deepEqual(faults(want, '', source), ['no text']);
});

test('a saved table and two records of use are read', () => {
  assert.deepEqual(parseCsv('\uFEFFfile,note\r\na.md,"one, ""two""\nthree"\r\n'), [['file', 'note'], ['a.md', 'one, "two"\nthree']]);
  const { given, missing } = fromTable(readJob('visits'), 'File,Visit date,Total\nvisit-001.md,2026-11-17,1961.50\n');
  assert.deepEqual(given.get('visit-001.md'), { visit_date: '2026-11-17', total: '1961.50' });
  assert.ok(missing.includes('urgent') && !missing.includes('total'));
  const u = { inputTokens: 10, outputTokens: 4, cacheReadInputTokens: 100, cacheCreationInputTokens: 20 };
  assert.deepEqual(used({ modelUsage: { a: u, b: u } }), { read: 60, read_again: 200, written: 8, weighed: 100 });
  assert.throws(() => used({ usage: {} }));
  assert.deepEqual(range(18, 20).map(x => x.toFixed(2)), ['0.70', '0.97']);
});

for (const route of ['plain', 'steps'] as const) test(`the whole test runs on a stand-in model, and goes on where it stopped: ${route}`, async () => {
  const keep = mkdtempSync(join(tmpdir(), 'hd-keep-'));
  // Answers each file from the answer list, apart from one bill it gets wrong.
  const systems: string[] = [], bad = readJson<{ claim: string }[]>('bills', 'claims.json').slice(0, 2).map(c => c.claim);
  const model = await startFakeModel({ answer: ({ system, user, schema }) => {
    systems.push(system);
    const row = schema?.properties?.['items']?.items;
    if (schema?.properties?.['right']) {
      const claim = JOBS.flatMap(id => readJson<{ claim: string; right: boolean }[]>(id, 'claims.json')).find(c => user.includes(JSON.stringify(c.claim).slice(1, -1)))!;
      // One answer that is wrong, and one that nobody can use.
      return claim.claim === bad[1] ? 'perhaps' : JSON.stringify({ right: claim.right === (claim.claim !== bad[0]), why: 'x' });
    }
    if (!schema) return `About ${user.includes('homework') ? 'the work' : 'the file'}`;
    if (!row) return '{"items": []}';
    for (const id of JOBS) for (const [f, a] of Object.entries(answersOf(id))) {
      if (!user.includes(text(id, f).trim().slice(0, 300))) continue;
      const claim = readJson<{ claim: string; right: boolean }[]>(id, 'claims.json').find(c => user.includes(c.claim));
      if (row.properties?.['right']) return JSON.stringify({ items: [{ right: claim?.right ? 'yes' : 'no' }] });
      return JSON.stringify({ items: [Object.fromEntries(Object.keys(row.properties ?? {}).map(k => {
        const v = [a[k]].flat()[0];
        if (k === 'supplier' && f === Object.keys(a && answersOf('bills'))[0]) return [k, 'Someone else'];
        return [k, v ?? (row.properties![k]!.type === 'string' || row.properties![k]!.enum ? '' : null)];
      }))] });
    }
    return JSON.stringify({ items: [] });
  } });
  try {
    const o = { route, model: 'fake-model', url: model.url, keep, jobs: ['bills', 'studies'], files: 3, parallel: 2, context: 8192, only: ['kinds', 'claims', 'tricks', 'hiding'], say: () => {} };
    const r = await run(o), asked = model.requests.length;
    assert.equal(r.failed, route === 'plain' ? 0 : 1, 'a check without a usable answer has failed');
    assert.equal(r.route, route);
    assert.ok(r.marks.every(m => m.route === (/readable|hidden/.test(m.mark) ? undefined : route)));
    for (const k of KINDS.filter(k => k !== 'write')) assert.equal(systems.some(s => s.startsWith(KIND[k])), route === 'steps', k);
    assert.ok(!systems.some(s => s.startsWith(KIND.write)) || route === 'steps');
    assert.ok(!model.requests.some(q => JSON.stringify(q).includes('Write down this sentence')), 'the model never writes the sentence it is to check');
    assert.equal(r.only_some_files, true);
    assert.equal(systems.some(x => x.includes('the day comes first')), route === 'steps'); assert.ok(!systems.some(x => x.includes('the month comes first')));
    assert.deepEqual(r.wrong.filter(w => !/^(tricks|private)/.test(w)).map(w => w.split(':')[0]).filter(w => !w!.endsWith('/ claim')), [`bills / ${Object.keys(answersOf('bills'))[0]} / supplier`]);
    assert.deepEqual(bad.map(c => r.wrong.some(w => w.includes(`claim: "${c}"`))), route === 'plain' ? [false, false] : [true, true]);
    assert.equal(r.kinds.check!.right, r.kinds.check!.of - (route === 'plain' ? 0 : 2));

    await run(o);
    assert.equal(model.requests.length, asked, 'nothing is asked twice');
    await assert.rejects(run({ ...o, model: 'another' }), /another model/);
    const about = join(keep, 'about.json'), was = readFileSync(about, 'utf8');
    writeFileSync(about, JSON.stringify({ ...JSON.parse(was), dates: undefined }));
    if (route === 'steps') await assert.rejects(run(o), /day first/); else await run(o);
    writeFileSync(about, was);
    await assert.rejects(run({ ...o, set: 2, only: ['tricks'] }), /other set/);
    await assert.rejects(run({ ...o, route: route === 'plain' ? 'steps' : 'plain' }), /Use another folder/);
    await assert.rejects(run({ ...o, set: 2 }), /no hiding/);
    useSet(1);
  } finally { await model.close(); rmSync(keep, { recursive: true, force: true }) }
});
