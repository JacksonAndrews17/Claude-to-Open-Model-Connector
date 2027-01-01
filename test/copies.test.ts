import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { LwError } from '../src/contract/index.ts';
import type { LocalCore } from '../src/core/api.ts';
import { extract } from '../src/core/extract.ts';
import { COPIES_FOLDER } from '../src/core/sources.ts';
import { fileName, fill, KEEP_MS, standInsIn } from '../src/private/copies.ts';
import { docx } from '../src/private/docx.ts';
import { office, onDisk, redactorModel, signIn, sortPhrases } from './private-helpers.ts';
import { finish, job, me, setup } from './helpers.ts';

const FULL = 'Mira Zanzibarova', SECRET = 'Zanzibarova';
const facts = { answer: { items: [{ fact: `${SECRET} pays monthly` }] }, source_text: `Tenant: ${FULL}. Rent is due monthly.`, model: redactorModel([FULL]) };
const draft = { source: 'docs', title: 'Letter to [name 1]', text: 'Dear [name 1],\n\nYour rent is due.', format: 'txt' } as const;
const refused = (says: RegExp) => (e: unknown) => e instanceof LwError && says.test(e.message);
/** A folder with one answer already released. */
async function released(t: TestContext, a: Parameters<Awaited<ReturnType<typeof office>>['submit']>[0] = facts) {
  const o = await office(); t.after(() => o.close());
  await o.submit(a);
  o.desk.approve(o.desk.jobs()[0]!.items.map(i => ({ key: i.key, hash: i.hash })));
  return o;
}
const choice = { values: { '[name 1]': FULL }, name: 'Letter', folder: COPIES_FOLDER };

test('a draft comes back with the real name on this computer, and Claude learns nothing from it', async t => {
  const o = await released(t), told = o.copies.add(draft), [c] = o.copies.list();
  assert.ok(!JSON.stringify(told).includes(SECRET));
  assert.equal(c!.names[0]!.value, FULL, 'the full name from the file, not only the surname in the answer');
  assert.ok(!onDisk(o.home, SECRET), 'nothing on disk while it waits');
  const path = o.copies.save({ copy_id: told.copy_id, ...choice, name: `Letter to ${FULL}` });
  assert.equal(path, join(o.docs, COPIES_FOLDER, `Letter to ${FULL}.txt`));
  assert.equal(readFileSync(path, 'utf8'), `Dear ${FULL},\n\nYour rent is due.`);
  assert.ok(!o.claudeSees().includes(SECRET) && !onDisk(o.home, SECRET));
  assert.deepEqual(o.events.slice(-2).map(e => e.type), ['copy.waiting', 'copy.saved']);
  assert.throws(() => o.copies.save({ copy_id: told.copy_id, ...choice }), refused(/no longer here/));
});

test('only stand-ins Claude was given can be used, and unreleased ones look the same as made-up ones', async t => {
  const o = await office(); t.after(() => o.close());
  await o.submit(facts);
  const says = (text: string) => { try { o.copies.add({ ...draft, title: 'x', text }); return 'accepted' } catch (e) { return (e as Error).message.replace(/\d+/g, 'n') } };
  assert.equal(says('[name 1]'), says('[name 77]'));
  const i = o.desk.jobs()[0]!.items[0]!;
  // The person took the stand-in out before sending, so Claude never had it.
  o.desk.edit(i.key, i.hash, '[{"fact":"pays monthly"}]');
  assert.equal(says('[name 1]'), says('[name 77]'));
  assert.match(says('See [clause 4].'), /nothing to fill in/);
});

test('two people behind one surname are never guessed between', async t => {
  const o = await released(t, { ...facts, source_text: `Tenants: ${FULL} and Ivan ${SECRET}.`, model: redactorModel([FULL, `Ivan ${SECRET}`]) });
  const used = standInsIn(JSON.stringify(o.desk.results('job_1')))[0]!;
  const { copy_id } = o.copies.add({ ...draft, title: 'x', text: used }), n = o.copies.list()[0]!.names[0]!;
  assert.equal(n.value, undefined);
  assert.ok(n.forms.includes(FULL) && n.forms.includes(`Ivan ${SECRET}`));
  assert.throws(() => o.copies.save({ copy_id, ...choice, values: {} }), refused(/Choose what/));
});

test('a waiting draft goes after a day, and forgetting stops every stand-in Claude has', async t => {
  const o = await released(t);
  o.copies.add(draft);
  o.clock.t += KEEP_MS;
  assert.deepEqual(o.copies.list(), []);
  assert.ok(o.copies.add(draft) && o.desk.namesKept);
  o.copies.clear(); o.desk.forgetNames();
  assert.equal(o.desk.namesKept, false);
  assert.throws(() => o.copies.add(draft), refused(/cannot be looked up/));
  await o.submit(facts);
  assert.match(o.desk.jobs()[0]!.items[0]!.text, /\[name 2\]/, 'the old number is not used again');
});

test('a copy is saved only inside the private folder, and never where Claude can read or over a file', async t => {
  const o = await released(t), { copy_id } = o.copies.add(draft), save = (folder: string) => o.copies.save({ copy_id, ...choice, folder });
  symlinkSync(o.other, join(o.docs, 'out'), 'junction');
  for (const f of ['', '.', '..', '../other', 'a/../../other', o.other, 'out', 'out/deep', '.hidden', 'a:b']) assert.throws(() => save(f), LwError, f);
  const open = join(o.docs, 'shared'); mkdirSync(open);
  const cfg = JSON.parse(readFileSync(join(o.home, 'config.json'), 'utf8'));
  writeFileSync(join(o.home, 'config.json'), JSON.stringify({ ...cfg, output_folder: open }));
  assert.throws(() => save('shared/letters'), refused(/Claude can read/));
  assert.deepEqual(readdirSync(o.other), []);
  mkdirSync(join(o.docs, 'Letters')); writeFileSync(join(o.docs, 'Letters', 'Letter.txt'), 'mine');
  assert.equal(save('Letters'), join(o.docs, 'Letters', 'Letter (2).txt'));
  assert.equal(readFileSync(join(o.docs, 'Letters', 'Letter.txt'), 'utf8'), 'mine');
});

test('filling and file names', () => {
  const v = new Map([['[name 1]', 'Ann [name 2]'], ['[name 2]', 'Bo $& Co']]);
  assert.equal(fill('[name 1], [Name 2], [ name 02 ], [name 3], [clause 1]', v), 'Ann [name 2], Bo $& Co, Bo $& Co, [name 3], [clause 1]', 'one pass, and nothing else touched');
  assert.equal(fileName('../../etc/a:b\u202e?.txt', 'docx'), 'etc a b .txt.docx');
  assert.equal(fileName('CON', 'txt'), 'Draft CON.txt');
  assert.ok(Buffer.byteLength(fileName('é'.repeat(300), 'docx')) < 200);
});

test('the Word file reads back with its text, and markup in a name stays text', async () => {
  const bytes = docx('# Notice\n\nDear **Ann <w:p/> & "Bo"**,\n1 High St\nLeeds\n\n- rent\n- 2 * 3 * 4\n\x07end', 'Note & more');
  const text = await extract(bytes, 'docx');
  assert.match(text, /Notice/);
  assert.match(text, /Dear Ann <w:p\/> & "Bo",\n1 High St\nLeeds/);
  assert.match(text, /2 \* 3 \* 4/);
  assert.ok(!text.includes('\x07'));
});

test('the page saves a draft, and only a signed-in page can', async t => {
  const o = await released(t), s = await signIn(o), { copy_id } = o.copies.add(draft);
  const state = (await s.get('/api/state')).json;
  assert.equal(state.copies[0].text, draft.text);
  assert.equal(state.names_kept, true);
  const r = await s.post('/api/copy-save', { copy_id, ...choice, text: 'My own words' });
  assert.equal(readFileSync(r.json.saved, 'utf8'), 'My own words');
  const { copy_id: second } = o.copies.add(draft);
  assert.equal((await s.post('/api/copy-discard', { copy_id: second })).status, 200);
  await s.post('/api/forget-names', {});
  assert.equal(o.desk.namesKept, false);
});

test('through the core: ids carry on after a restart, and the helper stays up only while names are kept', async t => {
  const answer = ({ system, user }: { system: string; user: string }) => system.startsWith('You sort') ? sortPhrases(user) : system.startsWith('You mark') ? JSON.stringify({ found: [{ kind: 'name', text: FULL }] }) : `The tenant is ${FULL}.`;
  const o = await setup({ mode: 'private', files: { 'a.md': `Tenant: ${FULL}` }, model: { answer } }); t.after(() => o.close());
  const local = () => o.core as LocalCore;
  for (const id of ['copy_1', 'copy_2']) {
    assert.equal(!!o.core.holding, false);
    const { job_id, units } = await o.core.startJob(me, job);
    assert.equal(units, 1, 'the saved copy is not read as one of the files');
    for (let n = 0; n < 500 && !local().desk.jobs().some(j => j.items.length); n++) await new Promise(r => setTimeout(r, 10));
    local().desk.approve(local().desk.jobs().flatMap(j => j.items).map(i => ({ key: i.key, hash: i.hash })));
    const { results } = await finish(o.core, job_id), [label] = standInsIn(JSON.stringify(results));
    const made = await o.core.fillNames(me, { source: 'docs', title: 'Reply', text: `Dear ${label},`, format: 'docx' });
    assert.equal(made.copy_id, id);
    assert.ok(o.core.holding && !o.core.busy());
    const path = local().copies.save({ copy_id: id, values: { [label!]: FULL }, name: 'Reply', folder: COPIES_FOLDER });
    assert.match(await extract(readFileSync(path), 'docx'), new RegExp(`Dear ${FULL},`));
    assert.ok(!JSON.stringify(await o.events()).includes(SECRET) && !onDisk(o.home, SECRET));
    await o.restart();
  }
  await assert.rejects(o.core.fillNames(me, { source: 'docs', title: 'x', text: '[name 1]', format: 'txt' }), { code: 'bad_input' });
});
