import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIXED, NOTHING } from '../src/core/fixed.ts';
import { createHider } from '../src/private/redact.ts';
import type { Secret } from '../src/private/redact.ts';
import { hiding } from '../src/private/rules.ts';
import { finish, job, me, setup } from './helpers.ts';
import { sortPhrases } from './private-helpers.ts';

const name = (value: string): Secret => ({ kind: 'name', value });

test('no word of a sentence that Halfdoor wrote is taken for a detail', () => {
  for (const s of [...Object.values(FIXED), 'Nothing found', '- Nothing found.']) for (const wrong of [s, ...s.match(/\p{L}+/gu)!]) {
    const h = createHider([name(wrong)]);
    assert.equal(h.hide(s), s, `${s} / ${wrong}`); assert.deepEqual(h.hidden(), []);
    assert.equal(h.hide(`Letter one.\n\n${s}\n\nLetter two.`), `Letter one.\n\n${s}\n\nLetter two.`);
  }
});

test('only the exact sentence on a line of its own is left alone', () => {
  const h = createHider([name('Nothing'), name('Ada Quill')]);
  for (const s of ['Nothing found. Ada Quill signed it.', 'Nothing found by Ada Quill', 'Nothing', 'Ada Quill: Nothing found.', 'Nothing found.\nAda Quill', 'NOTHING FOUND. Nothing']) {
    const out = h.hide(s);
    assert.match(out, /\[\p{Ll}+ \d\]/u, s); assert.ok(!out.includes('Quill'), s);
  }
  assert.equal(h.hide('Nothing found.\nNothing'), 'Nothing found.\n[name 1]');
});

test('a word the person always hides is hidden there too', () => {
  const h = createHider([], hiding({ folder_name: 'hidden', file_names: 'hidden', hide: ['people'], words: ['found'], codes: 'hidden' }, ''));
  assert.ok(!h.hide(NOTHING).includes('found'));
});

test('dates only, in a private folder: a file without one says so, and takes as many questions as before', async t => {
  const s = await setup({ mode: 'private', files: { 'a.md': 'Ada Quill gives 30 days notice.' }, model: { answer: ({ system, user }) => system.startsWith('You sort') ? sortPhrases(user)
    : system.startsWith('You mark') ? JSON.stringify({ found: ['Nothing', 'Ada Quill'].filter(x => user.includes(x)).map(text => ({ kind: 'name', text })) })
      : '30 days' } });
  t.after(() => s.close());
  s.core.levels.change('docs', 'auto', { confirm: true });
  const run = async (instruction: string) => { const from = s.fake.requests.length, r = await finish(s.core, (await s.core.startJob(me, { ...job, instruction })).job_id); return { text: r.results[0]!.text, questions: s.fake.requests.slice(from).filter(q => JSON.stringify(q.messages).includes('You mark')).length } };
  const none = await run('List only the calendar dates in this file.'), some = await run('List the notice periods.');
  assert.equal(none.text, NOTHING); assert.equal(some.text, '30 days');
  assert.equal(none.questions, some.questions);
});

test('an answer that is only such a sentence is not marked as holding a private detail', async t => {
  for (const shown of [false, true]) {
    const s = await setup({ mode: 'private', files: { 'a.md': 'x' }, model: { answer: ({ system, user }) => system.startsWith('You sort') ? sortPhrases(user) : system.startsWith('You mark') ? JSON.stringify({ found: user.includes('Nothing') ? [{ kind: 'name', text: 'Nothing' }] : [] }) : 'Nothing found.' } });
    t.after(() => s.close());
    if (shown) s.core.levels.changePrivacy('docs', { hide: [] }, { confirm: true });
    const { job_id } = await s.core.startJob(me, job);
    for (let k = 0; k < 300 && !s.core.desk.counts(job_id).waiting; k++) await new Promise(r => setTimeout(r, 10));
    const item = s.core.desk.jobs()[0]!.items[0]!;
    assert.equal(item.text, NOTHING); assert.deepEqual(item.hidden, []); assert.deepEqual(item.flags, ['free_text']);
  }
});
