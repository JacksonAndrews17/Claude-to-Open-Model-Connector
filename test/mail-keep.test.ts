/** What survives a restart, and what the file that holds a sign-in may say. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readConfirmed } from '../src/core/confirm.ts';
import { systemStore } from '../src/mail/keep.ts';
import { code, OWNER, room, yes } from './fake-mail.ts';
import type { Room } from './fake-mail.ts';

const file = (r: Room) => join(r.home, 'mail-signin.json');
const revoked = (r: Room) => r.fake.seen.filter(s => s.path.endsWith('/revoke')).length;

test('a sign-in held in memory only is gone after a restart', async t => {
  const r = await room(t);
  await r.ready('google');
  assert.equal(r.mail.holding(), true);
  assert.equal(existsSync(file(r)), false);
  await r.restart();
  assert.equal(r.mail.holding(), false);
  assert.equal((await r.status()).not_ready_reason, 'sign_in_needed');
  await r.connect('google', { source: 'mail-1' });
  assert.equal((await r.status()).ready, true, 'the choice made before still stands');
  r.clock.ahead += 9 * 3_600_000;
  assert.equal((await r.status()).not_ready_reason, 'sign_in_needed', 'and it is dropped after hours unused');
  assert.equal(r.mail.holding(), false);
});

test('a kept sign-in survives, and no token in the file can be read', async t => {
  const r = await room(t);
  await r.ready('microsoft', {}, { keep: true });
  assert.equal(r.mail.holding(), false);
  const text = readFileSync(file(r), 'utf8');
  for (const s of r.fake.secrets) {
    for (const how of ['utf8', 'base64', 'base64url', 'hex'] as const) assert.ok(!text.includes(Buffer.from(s).toString(how).slice(0, 24)), how);
  }
  await r.restart();
  assert.equal((await r.status()).ready, true);
  assert.equal((await r.subjects()).length, 3);
});

test('the file for kept sign-ins does not name the account', async t => {
  const r = await room(t);
  await r.ready('google', {}, { keep: true });
  assert.deepEqual(r.holding([OWNER], ['config.json', 'confirmed.json']), []);
});

test('a damaged or altered file asks for a new sign-in', async t => {
  const r = await room(t);
  await r.ready('google', {}, { keep: true });
  const good = readFileSync(file(r), 'utf8');
  const altered = () => { const f = JSON.parse(good); const e: any = Object.values(f.kept)[0]; e.data = Buffer.from(randomBytes(40)).toString('base64'); return JSON.stringify(f) };
  const short = () => { const f = JSON.parse(good); const e: any = Object.values(f.kept)[0]; e.tag = e.tag.slice(0, 6); return JSON.stringify(f) };
  for (const bad of [altered(), short(), '{', '{"id":"x","kept":{"a":null}}', good.replace(/"id": "[^"]+"/, '"id": "other"')]) {
    writeFileSync(file(r), bad);
    await r.restart();
    await assert.rejects(r.subjects(), code('sign_in_needed'), bad.slice(0, 30));
    assert.equal((await r.mail.state()).boxes[0]!.signed_in, false);
  }
  await r.connect('google', { source: 'mail-1', keep: true });
  assert.equal((await r.subjects()).length, 3);
});

for (const provider of ['google', 'microsoft'] as const) {
  test(`${provider}: signing out and disconnecting remove the sign-in, and reconnecting starts afresh`, async t => {
    const r = await room(t);
    await r.ready(provider, { days: 90 }, { keep: true });
    await r.mail.signOut('mail-1');
    assert.equal(existsSync(file(r)), false);
    assert.equal(r.store.keys.size, 0);
    await assert.rejects(r.subjects(), code('sign_in_needed'));
    assert.equal(revoked(r), provider === 'google' ? 1 : 0);

    await r.connect(provider, { source: 'mail-1', keep: true });
    r.core.levels.change('mail-1', 'auto', yes);
    r.core.levels.changePrivacy('mail-1', { file_names: 'shown' }, yes);
    await r.mail.disconnect('mail-1');
    assert.equal(existsSync(file(r)), false);
    assert.deepEqual([r.config().sources, readConfirmed(r.home)], [[], []]);
    assert.equal(revoked(r), provider === 'google' ? 2 : 0);
    await r.restart();
    await r.connect(provider);
    const s = await r.status();
    assert.deepEqual([s.source, s.ready, s.approval_level, s.file_names], ['mail-1', false, 'ask_every', 'hidden']);
    assert.deepEqual([r.scope().folders, r.scope().days], [[], 30]);
    assert.ok(!r.events().includes(OWNER));
  });
}

test('the system key store gives back what it was given', { skip: !['darwin', 'win32'].includes(process.platform) }, async () => {
  const store = systemStore(), id = `test-${randomUUID()}`, key = randomBytes(32);
  try {
    const note = await store.save(key, id);
    assert.deepEqual(await store.load(id, note), key);
  } finally { await store.drop?.(id).catch(() => {}) }
});
