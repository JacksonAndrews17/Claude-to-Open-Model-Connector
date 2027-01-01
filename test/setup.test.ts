import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { loadConfig } from '../src/core/config.ts';
import { startFakeModel } from '../src/fake-model/server.ts';
import { goneFromForm, settleForm } from '../src/private/form.ts';
import { applyForm, findModels } from '../src/setup.ts';

function place(t: TestContext) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-setup-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const dir = (n: string) => { mkdirSync(join(base, n), { recursive: true }); return join(base, n) };
  return { home, dir, edit: (f: (c: any) => void) => { const p = join(home, 'config.json'), c = JSON.parse(readFileSync(p, 'utf8')); f(c); writeFileSync(p, JSON.stringify(c)) } };
}
const url = 'http://127.0.0.1:1234/v1';
const lm = async () => [{ app: 'LM Studio', base_url: url, models: ['small', 'big:latest'] }];
const none = async () => [];
const form = (name: string, folders: string[], model = '', output = '') => ['--form', name, '--folder', ...folders, '--model', model, '--output', output];

test('the form makes private folders at the strictest level, with ids that give no name away', async t => {
  const p = place(t), a = p.dir('Smith divorce'), b = p.dir('Accounts'), out = p.dir('out');
  await applyForm(p.home, form('desktop', [a, b], 'big', out), lm);
  const c = loadConfig(p.home);
  assert.deepEqual(c.sources, [a, b].map((path, i) => ({ id: `private-${i + 1}`, path, mode: 'private', approval_level: 'ask_every' })));
  assert.equal(c.model.name, 'big:latest'); assert.equal(c.model.base_url, url); assert.equal(c.output_folder, out);
});

test('an empty form changes nothing, however the app sends an empty field', async t => {
  const p = place(t);
  await applyForm(p.home, ['--form', 'plugin', '--folder', '', '--model', '${user_config.model}', '--output'], none);
  assert.throws(() => loadConfig(p.home), { code: 'config_invalid' });
});

test('a model installed later is picked up at the next start', async t => {
  const p = place(t), args = form('desktop', [p.dir('a')]);
  await applyForm(p.home, args, none);
  assert.equal(loadConfig(p.home).model.name, 'no-model-chosen');
  await applyForm(p.home, args, lm);
  assert.equal(loadConfig(p.home).model.name, 'small');
});

test('later edits by hand are kept, and nothing is loosened or undone', async t => {
  const p = place(t), a = p.dir('a'), b = p.dir('b');
  await applyForm(p.home, form('desktop', [a], 'small'), lm);
  p.edit(c => { c.model.name = 'mine'; c.sources[0].approval_level = 'ask_per_job'; c.approval = { expires_minutes: 5 } });
  await applyForm(p.home, form('desktop', [a, b], 'small'), lm);
  const c = loadConfig(p.home);
  assert.equal(c.model.name, 'mine'); assert.equal(c.approval.expires_minutes, 5);
  assert.deepEqual(c.sources.map(s => [s.path, s.approval_level]), [[a, 'ask_per_job'], [b, 'ask_every']]);
});

test('a folder taken out of one form goes, and one from another app or added by hand stays', async t => {
  const p = place(t), [a, b, hand] = ['a', 'b', 'hand'].map(p.dir) as [string, string, string];
  await applyForm(p.home, form('desktop', [a]), lm);
  await applyForm(p.home, form('plugin', [b]), lm);
  p.edit(c => c.sources.push({ id: 'hand', path: hand }));
  await applyForm(p.home, form('desktop', [a]), lm);
  assert.deepEqual(loadConfig(p.home).sources.map(s => s.path), [a, b, hand]);
  const c = p.dir('c');
  await applyForm(p.home, form('desktop', [c]), lm);
  assert.deepEqual(loadConfig(p.home).sources.map(s => s.path), [b, hand, c]);
});

test('a form that comes back empty forgets nothing, and the person is asked', async t => {
  const p = place(t), a = p.dir('a'), b = p.dir('b'), paths = () => loadConfig(p.home).sources.map(s => s.path);
  await applyForm(p.home, form('desktop', [a, b], 'small'), lm);
  p.edit(c => { c.sources[0].privacy = { words: ['Bluefinch'] } });
  const before = loadConfig(p.home).sources;
  for (const model of ['', 'big', '']) {
    await applyForm(p.home, form('desktop', [], model), lm);
    assert.deepEqual(loadConfig(p.home).sources, before);
    assert.deepEqual(goneFromForm(p.home), before.map(s => s.id));
  }
  // It was only empty for a while.
  await applyForm(p.home, form('desktop', [a, b], 'big'), lm);
  assert.deepEqual([goneFromForm(p.home), paths()], [[], [a, b]]);
  // The person keeps them, and is not asked again.
  await applyForm(p.home, form('desktop', []), lm);
  settleForm(p.home);
  for (const f of [[], [a], []]) await applyForm(p.home, form('desktop', f), lm);
  assert.deepEqual([goneFromForm(p.home), loadConfig(p.home).sources], [[], before]);
});

test('a folder that may not be used is left out, and the others still count', async t => {
  const p = place(t), a = p.dir('a'), said: string[] = [], real = console.error;
  console.error = (m: string) => { said.push(m) };
  try { await applyForm(p.home, form('desktop', [p.dir('Passwords'), a, join(a, 'missing')]), lm) } finally { console.error = real }
  assert.deepEqual(loadConfig(p.home).sources.map(s => s.path), [a]);
  assert.equal(said.length, 2);
});

test('only models that run here and can answer are offered', async t => {
  const fake = await startFakeModel();
  t.after(() => fake.close());
  const found = await findModels([['Fake', fake.url], ['Closed', 'http://127.0.0.1:9/v1']]);
  assert.equal(found.length, 1); assert.ok(found[0]!.models.includes('fake-model'));
});
