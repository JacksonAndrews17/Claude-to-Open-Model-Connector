/** A finished text opens in the person's mail app. Nothing in it can choose a receiver, and only the person's page can ask. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LwError } from '../src/contract/index.ts';
import { MOST, mailAddress } from '../src/private/mail-draft.ts';
import { call, office, signIn } from './private-helpers.ts';

const code = (c: string) => (e: unknown) => (e as LwError).code === c;

test('text can\'t add a receiver, a copy, an attachment or a second line to the subject', () => {
  const nasty = 'Hi & bye\r\nBcc: eve@evil.example?bcc=eve@evil.example&to=eve@evil.example&attach=/etc/passwd#x "\' %0A é 😀 \ud800';
  const url = mailAddress(nasty, nasty, 'linux'), u = new URL(url);
  assert.ok(url.startsWith('mailto:?subject=')); assert.equal(u.pathname, ''); assert.equal(u.hash, '');
  assert.match(url, /^mailto:\?subject=[\w.%-]*&body=[\w.%-]*$/);
  assert.deepEqual([...u.searchParams.keys()], ['subject', 'body']);
  assert.ok(!/[\r\n]/.test(u.searchParams.get('subject')!)); assert.match(u.searchParams.get('body')!, /^Hi & bye\r\nBcc: eve/);
});

test('an empty or too long text is refused, and Windows gets a lower limit', () => {
  assert.throws(() => mailAddress('a', ' \n'), code('bad_input'));
  assert.ok(mailAddress('a', 'x'.repeat(5_000), 'darwin').length > MOST('win32'));
  assert.throws(() => mailAddress('a', 'x'.repeat(5_000), 'win32'), code('too_large')); assert.throws(() => mailAddress('a', 'é'.repeat(20_000), 'darwin'), code('too_large'));
});

test('only the signed-in page can open one, each time with a yes, and Claude hears nothing', async t => {
  const o = await office(); t.after(() => o.close());
  const s = await signIn(o), had = o.urls.length, body = { title: 'Your rent', text: 'Dear Ada Quill' };
  assert.equal((await call(o.page.port, 'POST', '/api/mail-draft', { ...body, confirm: true })).status, 401);
  assert.equal((await s.post('/api/mail-draft', body)).json.error.code, 'needs_confirmation');
  assert.equal((await s.post('/api/mail-draft', { ...body, to: 'x@y.example', confirm: true })).status, 400);
  assert.equal(o.urls.length, had);
  assert.equal((await s.post('/api/mail-draft', { ...body, confirm: true })).status, 200);
  assert.deepEqual(o.urls.slice(had), ['mailto:?subject=Your%20rent&body=Dear%20Ada%20Quill']);
  assert.ok(!JSON.stringify(o.events).includes('Quill'));
});
