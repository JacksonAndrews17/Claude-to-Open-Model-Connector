/** Useful words that the main model lists as private: handed back when the person says so, and never a real detail with them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnswerRequest } from '../src/fake-model/server.ts';
import { changeLimit } from '../src/private/agreed.ts';
import { patternSecrets } from '../src/private/redact.ts';
import type { Secret } from '../src/private/redact.ts';
import type { Kind } from '../src/private/types.ts';
import { keepUseful, useful } from '../src/private/useful.ts';
import { finish, job, me, setup } from './helpers.ts';
import { sortPhrases } from './private-helpers.ts';

const s = (value: string, kind: Kind = 'number'): Secret => ({ kind, value });
const ok = (text: string, value: string, kind?: Kind) => assert.equal(useful(text, s(value, kind)), true, `${value} in "${text}"`);
const no = (text: string, value: string, kind?: Kind) => assert.equal(useful(text, s(value, kind)), false, `${value} in "${text}"`);

test('hands back prices, times, days, lengths of time and job titles', () => {
  ok('Rent of £1,140 is due.', '£1,140', 'name');
  ok('Die Miete steigt auf 228 Euro.', '228 Euro');
  ok('The fee went up by 4.5%.', '4.5%');
  ok('Fire alarm test 11:00', '11:00');
  ok('Visit on 21 January a.m.', '21 January a.m.');
  ok('Pay within 14 days.', '14 days', 'name');
  ok('The AGM is on 6 October at 7.30.', '7.30');
  ok('Kind regards\nAda Quill\nSenior Conveyancer', 'Senior Conveyancer', 'name');
  ok('£1,140 plus VAT', 'VAT', 'name');
  ok('The bill was £312.80 after her operation.', '£312.80', 'health');
});

test('keeps what may be a birthday, an age, a flat, a name or something about health', () => {
  no('Bo turns six on 3 May.', '3 May');
  no('Name | Birthday | Voice\nAda | 3 May | alto\nBo | 1 Dec, from noon | bass', '3 May');
  no('Name | Birthday | Voice\nAda | 3 May | alto\nBo | 1 Dec, from noon | bass', '1 Dec');
  no('DOB 2 June 2011', '2 June 2011', 'id');
  no('The baby is due on 9 March.', '9 March');
  no('She is 31 weeks now and the midwife came.', '31 weeks');
  no('He is 11 months old.', '11 months');
  no('The leak is in 4.02 again.', '4.02', 'address');
  no('Off work with a chest infection for 6 weeks.', '6 weeks');
  no('Ask for May at the desk.', 'May at the desk', 'name');
  no('June rang.', 'June', 'name');
  no('Lunch with Mark.', 'Mark', 'name');
  no('He is a Marlow Farm worker.', 'Marlow Farm worker', 'name');
  no('She has had a stroke.', 'stroke', 'name');
  no('See the school counsellor.', 'school counsellor', 'name');
  no('Ring 07700 900 142', '900 142');
  no('Friday is 8 years', '8 years');
  no('Nothing of it is here.', '£90');
});

test('a day is handed back only if it is harmless everywhere in the file', () => {
  ok('The deposit is due on 3 May. We meet on 3 May.', '3 May');
  no('The deposit is due on 3 May.\nBo was born on 3 May.', '3 May');
});

test('what another check hides stays hidden, and an answer is read with its file', () => {
  const text = 'Invoice for Ada Quill. Pay £90 by 6 June.', list = [s('Ada Quill', 'name'), s('£90'), s('6 June')], left = (...a: Parameters<typeof keepUseful>) => keepUseful(...a).map(x => x.value);
  assert.deepEqual(left(text, list), ['Ada Quill']);
  assert.deepEqual(left(text, list, [s('6 June', 'id')]), ['Ada Quill', '6 June']);
  // The answer says only the day. The file says whose birthday it is, or doesn't have it at all.
  assert.deepEqual(left('By 6 June', [s('6 June')], [], 'Bo\u2019s birthday is 6 June.'), ['6 June']);
  assert.deepEqual(left('By 6 June', [s('6 June')], [], 'Nothing about a day.'), ['6 June']);
  assert.deepEqual(left('By 6 June', [s('6 June')], patternSecrets(text), text), []);
});

test('two lines in one find: the job title comes back and the address under it does not', () => {
  const text = 'Ada Quill\nSenior Conveyancer\na.quill@firm', found = keepUseful(text, [s('Senior Conveyancer\na.quill@firm', 'name')]);
  assert.deepEqual(found.map(x => x.value), ['a.quill@firm']);
});

const TEXT = 'Invoice for Ada Quill.\nPay £90 by 6 June, or ring at 11:00.';
const model = ({ system, user }: AnswerRequest) => system.startsWith('You check another') ? '{"supported": true}' : system.startsWith('You sort') ? sortPhrases(user)
  : system.startsWith('You mark') ? JSON.stringify({ found: ['Ada Quill', '£90', '6 June', '11:00'].filter(x => user.includes(x)).map(text => ({ kind: 'name', text })) }) : TEXT;

async function sent(change: (m: Awaited<ReturnType<typeof setup>>) => void): Promise<string> {
  const m = await setup({ mode: 'private', files: { 'bill.md': TEXT }, model: { answer: model }, parallel: 1 });
  try {
    m.core.levels.change('docs', 'auto', { confirm: true });
    change(m);
    const { job_id } = await m.core.startJob(me, job);
    return JSON.stringify((await finish(m.core, job_id)).results);
  } finally { await m.close() }
}
const show = (m: { home: string }) => changeLimit(m.home, 'useful', 'show', true);

test('Claude gets the useful words only after the person chose that, and never the name', async () => {
  const before = await sent(() => {}), after = await sent(show);
  for (const w of ['6 June', '11:00']) { assert.ok(!before.includes(w), w); assert.ok(after.includes(w), w) }
  for (const r of [before, after]) assert.ok(r.includes('Invoice for [name 1]') && !r.includes('Quill'), r);
});

test('a folder where dates or amounts are hidden stays as it was', async () => {
  for (const hide of ['dates', 'amounts'] as const) {
    const r = await sent(m => { show(m); m.core.levels.changePrivacy('docs', { hide: [...m.core.levels.privacy('docs').hide, hide] }, { confirm: true }) });
    for (const w of ['6 June', '11:00', ...hide === 'amounts' ? ['£90'] : []]) assert.ok(!r.includes(w), `${w} with ${hide} hidden`);
  }
});

test('words the person added stay hidden', async () => {
  const r = await sent(m => { show(m); m.core.levels.changePrivacy('docs', { words: ['6 June'] }) });
  assert.ok(!r.includes('6 June') && r.includes('£90'), r);
});
