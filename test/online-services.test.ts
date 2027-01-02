/** Who does the searching: nobody until the person picks, and a key or an address of theirs goes nowhere else. Nothing here reaches a real company. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { LwError } from '../src/contract/index.ts';
import { createKeeper } from '../src/mail/keep.ts';
import type { KeyStore } from '../src/mail/keep.ts';
import { createOnline } from '../src/online/online.ts';
import { createServices, serverAddress } from '../src/online/services.ts';
import { readAgreed, writeAgreed } from '../src/private/agreed.ts';
import { resetChoices } from '../src/private/choices.ts';
import { me, setup } from './helpers.ts';
import { office, signIn } from './private-helpers.ts';

const signal = new AbortController().signal, KEY = 'BSA-made-up-key-1234567890';
const code = (c: string) => (e: unknown) => (e as LwError).code === c;
const place = (t: TestContext) => { const home = mkdtempSync(join(tmpdir(), 'hd-search-')); t.after(() => rmSync(home, { recursive: true, force: true })); return home };
const safe = (): KeyStore => { const kept = new Map<string, Buffer>(); return { async save(k, id) { kept.set(id, k); return undefined }, async load(id) { const k = kept.get(id); if (!k) throw new Error('gone'); return k } } };
const none: KeyStore = { save: async () => { throw new Error('none') }, load: async () => { throw new Error('none') } };
/** Answers every request the same and remembers what was asked. */
const net = (body: unknown, status = 200) => { const asked: { url: string; init: RequestInit }[] = []; return { asked, fetch: (async (url: string, init: RequestInit) => { asked.push({ url: String(url), init }); return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }) }) as unknown as typeof fetch } };
const key = (i: RequestInit) => new Headers(i.headers).get('x-subscription-token');

test('nobody is chosen at first, and lookups can\'t be turned on or sent before the person picks', async t => {
  const home = place(t), w = net({}), desk = createServices({ home, fetch: w.fetch, keeper: createKeeper(home, none, 'search-key.json') });
  const online = createOnline({ home, now: () => new Date(), rootOf: () => home, onWaiting() {}, search: desk });
  assert.deepEqual(online.company(), { has_key: false, key_kept: false }); assert.equal(desk.ready!(), false);
  const ask = { level: 'ask_each' as const, own_addresses: false, home_network: false };
  assert.throws(() => online.setFolder('docs', ask, true), /Choose who does the searching/);
  await assert.rejects(desk.search('vat rate', signal), code('bad_input'));
  await assert.rejects(online.choose({ service: 'parallel' }), code('needs_confirmation'));
  await online.choose({ service: 'parallel' }, true);
  online.setFolder('docs', ask, true); assert.equal(online.folder('docs').level, 'ask_each');
  // A damaged file or a server without an address counts as no choice.
  writeAgreed(home, { search: { service: 'own' } as never }); assert.equal(online.company().service, undefined);
  assert.equal(w.asked.length, 0);
});

test('Brave: the key goes to Brave only, is encrypted on the disk, and can be forgotten', async t => {
  const home = place(t), store = safe(), w = net({ web: { results: [{ url: 'https://a.example/', title: 'A', description: 'One', extra_snippets: ['Two'] }, { url: 'javascript:1', title: 'bad' }, null] } });
  const make = () => createServices({ home, fetch: w.fetch, keeper: createKeeper(home, store, 'search-key.json') });
  const desk = make();
  await assert.rejects(desk.choose({ service: 'brave' }), /Type your key/); await assert.rejects(desk.choose({ service: 'brave', key: 'with space in it' }), code('bad_input'));
  await desk.choose({ service: 'brave', key: ` ${KEY} ` });
  assert.ok(!JSON.stringify(desk.state()).includes(KEY)); assert.equal(desk.state().key_kept, true);
  for (const { name: f } of readdirSync(home, { withFileTypes: true }).filter(d => d.isFile())) assert.ok(!readFileSync(join(home, f), 'utf8').includes(KEY), f);
  const hits = await make().search('vat rate', signal);
  assert.equal(hits.length, 1); assert.match(hits[0]!.text, /One[\s\S]*Two/);
  const { url, init } = w.asked[0]!;
  assert.equal(new URL(url).origin, 'https://api.search.brave.com'); assert.equal(new URL(url).searchParams.get('q'), 'vat rate');
  assert.ok(!url.includes(KEY)); assert.equal(key(init), KEY); assert.equal(init.redirect, 'error');
  await desk.choose({ service: 'own', address: 'http://127.0.0.1:1' });
  await desk.search('x', signal); assert.equal(key(w.asked[1]!.init), null, 'another service never gets the key');
  desk.forgetKey(); assert.equal(make().state().has_key, false);
});

test('a key on a computer without a safe place stays in memory, and a refused key is said plainly', async t => {
  const home = place(t), w = net({}, 401), keeper = createKeeper(home, none, 'search-key.json'), desk = createServices({ home, fetch: w.fetch, keeper });
  await desk.choose({ service: 'brave', key: KEY });
  assert.deepEqual([desk.state().has_key, desk.state().key_kept], [true, false]);
  await assert.rejects(desk.search('x', signal), /did not accept the key/);
  const later = createServices({ home, fetch: w.fetch, keeper }); assert.equal(later.ready!(), false); await assert.rejects(later.search('x', signal), /Type it in again/);
});

test('a server of their own: the address is checked, a redirect is refused, and closed JSON is explained', async t => {
  for (const bad of ['', 'x', 'ftp://a.example', 'http://ada:pw@a.example', 'http://a.example/?q=1', 'http://a.example/#x', 'file:///etc/passwd']) assert.throws(() => serverAddress(bad), code('bad_input'), bad);
  assert.equal(serverAddress(' http://192.168.1.20:8080/searx/ '), 'http://192.168.1.20:8080/searx');
  const home = place(t), asked: string[] = []; let how = 'ok';
  const server = createServer((q, r) => { asked.push(q.url!); if (how === 'ok') r.end(JSON.stringify({ results: [{ url: 'https://b.example/', title: 'B', content: 'Text' }] })); else if (how === 'moved') r.writeHead(302, { location: 'http://127.0.0.1:1/' }).end(); else r.writeHead(403).end() });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok)); t.after(() => { server.close(); server.closeAllConnections() });
  const desk = createServices({ home, keeper: createKeeper(home, none, 'search-key.json') });
  await desk.choose({ service: 'own', address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });
  assert.deepEqual((await desk.search('vat & rate', signal)).map(h => h.url), ['https://b.example/']);
  assert.equal(asked[0], '/search?q=vat+%26+rate&format=json'); assert.match(desk.name, /your own server \(127\.0\.0\.1/);
  how = 'moved'; await assert.rejects(desk.search('x', signal)); how = 'closed'; await assert.rejects(desk.search('x', signal), /answers as JSON/);
});

test('through the window: a yes is needed, the key never comes back out, and putting everything back clears the choice', async t => {
  const m = await setup({ mode: 'private', files: { 'a.md': 'x' } }), online = createOnline({ home: m.home, now: () => new Date(), rootOf: () => m.docs, onWaiting() {}, search: createServices({ home: m.home, fetch: net({}).fetch, keeper: createKeeper(m.home, { save: async () => randomBytes(2).toString('hex'), load: none.load }, 'search-key.json') }) });
  const o = await office({ page: { work: m.core.work, online } }), s = await signIn(o);
  t.after(async () => { await o.close(); await m.close() });
  const state = async () => (await s.get('/api/state')).json.search;
  assert.deepEqual(await state(), { has_key: false, key_kept: false });
  assert.equal((await s.post('/api/online-search', { service: 'brave', key: KEY })).json.error.code, 'needs_confirmation');
  for (const bad of [{ service: 'google' }, { service: 'own', address: 'x' }, { service: 'brave', more: 1 }]) assert.equal((await s.post('/api/online-search', { ...bad, confirm: true })).status, 400);
  assert.equal((await s.post('/api/online-search', { service: 'brave', key: KEY, confirm: true })).status, 200);
  const now = await state(); assert.deepEqual([now.service, now.name, now.has_key], ['brave', 'Brave Search', true]);
  assert.ok(!JSON.stringify([(await s.get('/api/state')).json, o.events, await m.events(), await m.core.listSources(me)]).includes(KEY));
  await s.post('/api/online-key-forget', {}); assert.equal((await state()).has_key, false);
  resetChoices(m.home, o.levels); assert.equal(readAgreed(m.home).search, undefined);
});
