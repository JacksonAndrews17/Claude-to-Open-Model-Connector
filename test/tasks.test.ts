import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOLS } from '../src/contract/index.ts';
import { loadRoles } from '../src/core/roles.ts';
import { listShape } from '../src/core/schema.ts';
import { applyPreset, PRESETS, withPreset } from '../src/private/presets.ts';
import { createHider, patternSecrets } from '../src/private/redact.ts';
import { looser, STANDARD } from '../src/private/rules.ts';
import { taskPrompt, TASKS } from '../src/tasks/tasks.ts';
import { call, office, signIn } from './private-helpers.ts';

test('every ready-made task is one start_job accepts', () => {
  const roles = loadRoles('/nowhere');
  assert.equal(new Set(TASKS.map(t => t.id)).size, TASKS.length);
  for (const t of TASKS) {
    TOOLS.start_job.input.parse({ ...t.job, source: 'docs' });
    listShape(t.job.output_schema);
    assert.ok(roles.has(t.job.role), t.id);
    assert.ok(t.id.startsWith(`${t.field}-`) && t.check, t.id);
    assert.match(taskPrompt(t, 'bills'), new RegExp(`"${t.id}".*bills`));
  }
  assert.deepEqual([...new Set(TASKS.map(t => t.field))], PRESETS.map(p => p.id));
});

test('a preset only ever adds hiding', async () => {
  const shows = { ...STANDARD, folder_name: 'shown', file_names: 'shown', hide: ['dates'], words: ['Bluebird'] } as const;
  for (const p of PRESETS) for (const from of [STANDARD, { ...shows, hide: [...shows.hide], words: [...shows.words] }]) {
    const to = withPreset(from, p);
    assert.equal(looser(from, to), false, p.id);
    assert.deepEqual(to.words, from.words);
    for (const k of [...p.hide, ...from.hide]) assert.ok(to.hide.includes(k));
  }
  const o = await office({ level: 'ask_per_job' });
  try {
    o.levels.changePrivacy('docs', { file_names: 'shown', hide: ['people'], words: ['Bluebird'] }, { confirm: true });
    const page = await signIn(o);
    assert.equal((await call(o.page.port, 'POST', '/api/preset', { source: 'docs', preset: 'law' })).status, 401);
    assert.equal((await page.post('/api/preset', { source: 'docs', preset: 'law' })).status, 200);
    const now = o.levels.privacy('docs');
    assert.deepEqual(now, { folder_name: 'hidden', file_names: 'hidden', hide: ['people', 'organisations', 'contact', 'numbers', 'health', 'amounts'], words: ['Bluebird'], codes: 'hidden' });
    assert.equal(o.levels.of('docs'), 'ask_per_job');
    assert.equal((await page.post('/api/preset', { source: 'docs', preset: 'nope' })).status, 400);
    assert.throws(() => applyPreset(o.levels, 'docs', 'nope'), /no preset/);
  } finally { await o.close() }
});

test('a short number is hidden when its label gives it away', () => {
  for (const [text, number] of [['Patient ID: 48213', '48213'], ['Claim no. 5531 was paid', '5531'], ['Case No. 2:24-cv-01234', '2:24-cv-01234'], ['Matter number 20417', '20417'],
    ['Invoice #10442', '10442'], ['Policy no: 88231-4', '88231-4'], ['EIN 12-3456789', '12-3456789']] as const)
    assert.ok(!createHider(patternSecrets(text)).hide(`It is ${number}.`).includes(number), text);
  for (const text of ['The claim of 2024 stood', 'In case 300 people come', 'Order within 120 days', 'The policy is 365 days long'])
    assert.equal(createHider(patternSecrets(text)).hide(text), text);
});
