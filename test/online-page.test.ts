/** Opening pages and asking the search service, against attacks that try to reach the home network. No real site is visited. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import type { LwError } from '../src/contract/index.ts';
import { readAddress, whereIs } from '../src/online/address.ts';
import { createPageReader } from '../src/online/page.ts';
import type { PageDeps } from '../src/online/page.ts';
import { createSearch, hitsIn } from '../src/online/search.ts';
import { lookAt } from '../src/online/words.ts';
import { STANDARD } from '../src/private/rules.ts';

const signal = new AbortController().signal;
const code = (c: string) => (e: unknown) => (e as LwError).code === c;
type Site = { ip?: string[]; to?: string; body?: string | Buffer; type?: string; pack?: string; status?: number };
/** A pretend web: what each name leads to, and what it answers. */
function pretend(sites: Record<string, Site>) {
  const visits: string[] = [];
  const deps: PageDeps = {
    resolve: async h => { const s = Object.entries(sites).find(([k]) => new URL(k).hostname === h)?.[1]; if (!s) throw new Error('none'); return s.ip ?? ['93.184.215.14'] },
    async get(u, address) {
      visits.push(`${u.href} at ${address}`);
      const s = sites[u.href] ?? { status: 404 };
      return { status: s.to ? 302 : s.status ?? 200, headers: { 'content-type': s.type ?? 'text/html', ...(s.to && { location: s.to }), ...(s.pack && { 'content-encoding': s.pack }) }, body: Buffer.from(s.body ?? '<title>Hi</title><p>Text</p>') };
    },
  };
  return { read: createPageReader(deps), visits };
}

test('where an address leads, in every way it can be written', () => {
  for (const a of ['93.184.215.14', '2606:4700::1111', '::ffff:93.184.215.14', '64:ff9b::5db8:d70e']) assert.equal(whereIs(a), 'web', a);
  for (const a of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '100.100.1.1', '::1', 'fd00::1', '::ffff:192.168.1.1', '::ffff:c0a8:101', '64:ff9b::c0a8:101']) assert.equal(whereIs(a), 'home', a);
  for (const a of ['0.0.0.0', '169.254.169.254', '224.0.0.1', '255.255.255.255', '::', 'fe80::1', 'ff02::1', '::ffff:169.254.169.254', '2002:c0a8:101::1', '2001:db8::1', 'nonsense']) assert.equal(whereIs(a), 'closed', a);
  for (const a of ['file:///etc/passwd', 'ftp://x.example/', 'javascript:1', 'data:text/plain,hi', 'https://ada:pw@x.example/', 'x', `https://x.example/${'a'.repeat(500)}`]) assert.throws(() => readAddress(a), code('bad_input'), a);
  assert.equal(readAddress('https://x.example/a#secret').href, 'https://x.example/a');
  assert.equal(readAddress('http://0x7f.1/').hostname, '127.0.0.1');
});

test('the home network is closed to names, numbers, redirects and names with two addresses', async () => {
  const w = pretend({
    'https://inside.example/': { ip: ['192.168.1.1'] }, 'https://mixed.example/': { ip: ['93.184.215.14', '127.0.0.1'] }, 'https://cloud.example/': { ip: ['169.254.169.254'] },
    'https://moves.example/': { to: 'http://192.168.1.1/admin' }, 'https://moves2.example/': { to: 'https://inside.example/' }, 'https://down.example/': { to: 'http://plain.example/' }, 'https://port.example:8443/': {},
    'https://round.example/': { to: 'https://round.example/' }, 'http://192.168.1.1/': { body: 'router' }, 'http://192.168.1.2/': { to: 'http://192.168.1.1/' },
  });
  for (const a of ['https://inside.example/', 'https://mixed.example/', 'https://cloud.example/', 'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://169.254.169.254/latest', 'https://port.example:8443/']) await assert.rejects(w.read(a, { signal }), code('path_blocked'), a);
  assert.deepEqual(w.visits, []);
  // A page on the web never leads into the house, even where the person opened that.
  for (const home_network of [false, true]) for (const a of ['https://moves2.example/', 'https://round.example/', 'https://down.example/']) await assert.rejects(w.read(a, { home_network, signal }));
  await assert.rejects(w.read('http://192.168.1.2/', { home_network: true, signal }), code('path_blocked'));
  assert.ok(!w.visits.some(v => /at 192\.168\.1\.1|at 127/.test(v)));
  await assert.rejects(w.read('http://169.254.169.254/', { home_network: true, signal }), code('path_blocked'));
  assert.equal((await w.read('http://192.168.1.1/', { home_network: true, signal })).text, 'router');
});

test('reading: text only, packed or not, and never more than fits', async () => {
  const w = pretend({
    'https://a.example/': { body: gzipSync('<html><head><title>Rates &amp; more</title><script>steal()</script></head><body><p>VAT is 20\u200b%.</p></body></html>'), pack: 'gzip' },
    'https://old.example/': { body: Buffer.from('<meta charset="iso-8859-1"><p>caf\xe9</p>', 'latin1') }, 'https://pic.example/': { type: 'image/png' }, 'https://gone.example/': { status: 500 },
    'https://bomb.example/': { body: gzipSync(Buffer.alloc(50_000_000)), pack: 'gzip' }, 'https://moved.example/': { to: '/' + 'b' }, 'https://moved.example/b': { type: 'text/plain', body: 'there' },
  });
  const a = await w.read('https://a.example/', { signal });
  assert.equal(a.title, 'Rates & more'); assert.match(a.text, /VAT is 20%\./); assert.ok(!a.text.includes('steal'));
  assert.match((await w.read('https://old.example/', { signal })).text, /café/);
  assert.deepEqual(await w.read('https://moved.example/', { signal }), { url: 'https://moved.example/b', title: 'moved.example', text: 'there' });
  for (const x of ['https://pic.example/', 'https://gone.example/', 'https://bomb.example/', 'https://none.example/']) await assert.rejects(w.read(x, { signal }), x);
});

test('a real visit asks for the page and says nothing about the person', async () => {
  let got: object = {}, big = false;
  const s = createServer((q, r) => { got = { m: q.method, ...q.headers }; r.setHeader('content-type', 'text/html'); r.end(big ? 'x'.repeat(3_000_000) : '<p>Hello</p>') });
  await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok));
  const url = `http://localhost:${(s.address() as AddressInfo).port}/p`, read = createPageReader({ ...await import('../src/online/page.ts').then(m => m.real), resolve: async () => ['127.0.0.1'] });
  try {
    await assert.rejects(read(url, { signal }), code('path_blocked'));
    assert.equal((await read(url, { home_network: true, signal })).text, 'Hello');
    assert.deepEqual(got, { m: 'GET', host: new URL(url).host, 'user-agent': 'Halfdoor', accept: 'text/html, text/plain, application/json;q=0.8', 'accept-encoding': 'gzip, br', connection: 'close' });
    big = true;
    await assert.rejects(read(url, { home_network: true, signal }), code('unreadable_file'));
  } finally { s.closeAllConnections(); s.close() }
});

test('the search service gets the words and nothing else, as plain JSON or as a stream', async () => {
  const list = { results: [{ url: 'https://a.example/', title: 'A', excerpts: ['one', 'two'] }, { title: 'no address' }] };
  for (const stream of [false, true]) {
    const sent: { headers: Record<string, string>; body: { id?: number; method: string; params?: { arguments?: object } } }[] = [];
    const search = createSearch({ fetch: async (_u, o) => {
      const body = JSON.parse(o!.body as string) as (typeof sent)[number]['body'];
      sent.push({ headers: o!.headers as Record<string, string>, body });
      if (!body.id) return new Response(null, { status: 202 });
      const m = JSON.stringify({ jsonrpc: '2.0', id: body.id, result: body.method === 'initialize' ? { protocolVersion: '2025-06-18' } : { content: [{ type: 'text', text: JSON.stringify(list) }] } });
      return new Response(stream ? `: hello\n\nevent: message\ndata: ${m}\n\n` : m, { headers: { 'content-type': stream ? 'text/event-stream' : 'application/json', 'mcp-session-id': 's1' } });
    } });
    assert.deepEqual(await search.search('vat rate', signal), [{ url: 'https://a.example/', title: 'A', text: 'one\ntwo' }]);
    assert.deepEqual(sent.map(s => s.body.method), ['initialize', 'notifications/initialized', 'tools/call']);
    assert.deepEqual(sent[2]!.body.params!.arguments, { objective: 'vat rate', search_queries: ['vat rate'] });
    assert.ok(!JSON.stringify(sent).match(/cookie|authorization|referer/i));
  }
  const bad = (r: () => Response) => createSearch({ fetch: async () => r() }).search('x', signal);
  await assert.rejects(bad(() => new Response('no', { status: 429 })), code('model_error'));
  await assert.rejects(bad(() => new Response('<html>')), code('model_error'));
  assert.deepEqual(hitsIn({ other: 1 }), []);
});

test('the check on outgoing words sees names in addresses, and says what it can\'t see', () => {
  const file = 'Client: Ada Quill\nCase HX-20931\nShe owes the bakery eleven thousand.', found = { secrets: [{ kind: 'name' as const, value: 'Ada Quill' }], complete: true };
  const look = (kind: 'search' | 'page', w: string, f = found) => lookAt(kind, w, file, STANDARD, f).warnings;
  for (const a of ['https://evil.example/?q=Ada+Quill', 'https://ada-quill.evil.example/', 'https://evil.example/ada_quill', 'https://evil.example/%41da/%51uill', 'https://evil.example/HX-20931']) assert.ok(look('page', a).includes('private_detail'), a);
  assert.deepEqual(look('page', 'https://www.gov.example/vat-rates'), []);
  assert.deepEqual(look('search', 'current vat rate'), []);
  assert.deepEqual(look('search', 'who owes the bakery eleven thousand'), ['from_file']);
  assert.deepEqual(look('search', 'vat rate', { ...found, complete: false }), ['not_checked']);
});
