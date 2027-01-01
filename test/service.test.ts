import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { buildSite } from '../service/build.ts';
import { serve } from '../service/serve.ts';
import { fromLink, LINK_MINUTES, lock, matchCode, newSession, parts, toLink, unlock, validId } from '../service/src/box.ts';
import { fillBack, gather, pieces, prepare, result } from '../service/src/details.ts';
import type { Choices } from '../service/src/details.ts';
import { around, choose, EACH, join as sent, MOST_LINES, toLines, topRow } from '../service/src/lines.ts';
import { createService } from '../service/src/server.ts';
import { memoryStore } from '../service/src/store.ts';

const secret = 'a'.repeat(40), origin = 'https://example.test';
const choices: Choices = { groups: new Set(['names', 'contact', 'numbers', 'health']), words: [], shown: new Set() };

test('a link is signed, expires, and carries the question after the #', async () => {
  const now = Date.now(), s = await newSession(secret, now), { id } = parts(s);
  assert.equal(await validId(secret, id, now), 'ok');
  assert.equal(await validId(secret, id, now + LINK_MINUTES * 60_000 + 2000), 'expired');
  assert.equal(await validId('b'.repeat(40), id, now), 'bad');
  assert.equal(await validId(secret, `x${id.slice(1)}`, now), 'bad');
  const url = new URL(`${origin}/${toLink(s, 'Wie lange? “Kündigung” 日本')}`);
  assert.equal(url.pathname + url.search, '/');
  assert.deepEqual(fromLink(url.hash), { session: s, question: 'Wie lange? “Kündigung” 日本' });
  assert.equal(fromLink('#nonsense~abc'), undefined);
  assert.match(await matchCode(s), /^\d{4}$/);
});

test('a locked answer opens only with its own key and under its own id', async () => {
  const a = await newSession(secret), b = await newSession(secret), data = await lock(a, 'Clause 7');
  assert.ok(!Buffer.from(data).includes('Clause'));
  assert.equal(await unlock(a, data), 'Clause 7');
  await assert.rejects(unlock(b, data));
  await assert.rejects(unlock(`${parts(b).id}.${parts(a).key}`, data));
});

test('Claude asks, the person sends, Claude collects, and it is gone when taken back', async () => {
  const { origin, close } = await serve({ dir: tmpdir() });
  const client = new Client({ name: 'test', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ['ask_private_document', 'get_private_lines']);
    for (const t of tools) { assert.ok(t.title); assert.equal(t.annotations?.readOnlyHint, true); assert.ok(t.description!.length < 800) }
    const call = async (name: string, args: Record<string, unknown>) => await client.callTool({ name, arguments: args }) as { isError?: boolean; structuredContent?: Record<string, string>; content: { text?: string }[] };
    const { link, session, code } = (await call('ask_private_document', { question: 'How much notice?' })).structuredContent!;
    assert.deepEqual(fromLink(new URL(link!).hash), { session, question: 'How much notice?' });
    assert.equal(await matchCode(session!), code);
    assert.equal((await call('get_private_lines', { session })).structuredContent!.status, 'nothing_yet');
    const at = `${origin}/api/text/${parts(session!).id}`, put = async (from: string) => (await fetch(at, { method: 'PUT', headers: { origin: from }, body: await lock(session!, '[name 1] gives 14 days.') })).status;
    assert.equal(await put('https://elsewhere.test'), 403);
    assert.equal(await put(origin), 204);
    assert.deepEqual((({ status, lines }) => ({ status, lines }))((await call('get_private_lines', { session })).structuredContent!), { status: 'ready', lines: '[name 1] gives 14 days.' });
    const wrong = `${parts(session!).id}.${'A'.repeat(43)}`;
    assert.equal((await call('get_private_lines', { session: wrong })).isError, true);
    assert.equal((await fetch(at, { method: 'DELETE', headers: { origin } })).status, 204);
    assert.equal((await call('get_private_lines', { session })).structuredContent!.status, 'nothing_yet');
  } finally { await client.close(); await close() }
});

test('the server takes only links it made, small answers, and deletes them after ten minutes', async () => {
  let now = Date.now();
  const store = memoryStore(() => now), service = createService({ origin, secret, store, now: () => now });
  const s = await newSession(secret, now), put = async (id: string, body: Uint8Array<ArrayBuffer>) => (await service(new Request(`${origin}/api/text/${id}`, { method: 'PUT', headers: { origin }, body }))).status;
  assert.equal(await put(parts(await newSession('c'.repeat(40), now)).id, await lock(s, 'x')), 400);
  assert.equal(await put(parts(s).id, new Uint8Array(100_000)), 413);
  assert.equal(await put(parts(s).id, new Uint8Array(3)), 400);
  assert.equal(await put(parts(s).id, await lock(s, 'x')), 204);
  assert.ok(await store.get(parts(s).id));
  now += 10 * 60_000 + 1;
  assert.equal(await store.get(parts(s).id), undefined);
  now += LINK_MINUTES * 60_000;
  assert.equal(await put(parts(s).id, await lock(s, 'x')), 410);
  assert.equal((await service(new Request(`${origin}/elsewhere`))).status, 404);
});

test('details found in the document are hidden in the answer, and can be put back', () => {
  const doc = prepare('Agreement with Hana Abara. Contact: hana@example.com. Supplier: Birchwell Lettings Ltd.'), text = prepare('Abara may leave on 14 days notice. Write to Birchwell Lettings Ltd or hana@example.com. Abara has asthma.');
  const list = pieces(text, { ...choices, found: gather(doc) }), out = result(list);
  for (const secret of ['Abara', 'Birchwell', 'hana@', 'asthma']) assert.ok(!out.includes(secret), `${secret} in: ${out}`);
  assert.match(out, /14 days notice/);
  assert.match(fillBack('Dear [name 1], about [name 9]', list).text, /^Dear Abara, about \[name 9\]$/);
  assert.deepEqual(fillBack('[name 9]', list).missing, ['[name 9]']);
});

test('the person decides what is hidden, and a label typed in a document is not taken for ours', () => {
  const text = prepare('Hana Abara owes [name 1] £40 for the blue gate.'), list = pieces(text, choices), key = list.find(p => p.text === 'Hana Abara')!.key!;
  assert.ok(result(list).includes('(name 1)'));
  assert.ok(result(pieces(text, { ...choices, shown: new Set([key]) })).includes('Hana Abara'));
  assert.ok(!result(pieces(text, { ...choices, words: ['blue gate'] })).includes('blue gate'));
  assert.ok(result(list).includes('£40'));
  assert.ok(!result(pieces(text, { ...choices, groups: new Set(['amounts'] as const) })).includes('£40'));
});

test('the page builds with a strict policy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hd-online-'));
  try {
    await buildSite({ out: dir, models: false });
    for (const f of ['index.html', 'page.js', 'style.css', 'icon.svg', 'how.html', 'privacy.html']) assert.ok(existsSync(join(dir, f)), f);
    assert.doesNotMatch(readFileSync(join(dir, 'index.html'), 'utf8'), /<script(?![^>]*src=)|style="|\son\w+=/);
    const { origin, close } = await serve({ dir });
    try {
      const r = await fetch(origin), policy = r.headers.get('content-security-policy')!;
      assert.match(policy, /default-src 'none'/); assert.match(policy, /connect-src 'self';/);
      assert.equal((await fetch(`${origin}/privacy`)).status, 200);
      assert.equal((await fetch(`${origin}/..%2f..%2fetc%2fpasswd`)).status, 404);
    } finally { await close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
});

test('a document is split into lines without changing a word', () => {
  const doc = 'Dear Sir,\n\nThis line of the letter was wrapped by the program that wrote it, and goes\non here. It has two sentences.\n\n7. Notice. Either party may leave.\n8. Payment. Within 30 days.\n\n09:14 mum: ring me\n09:15 dad: ok';
  const lines = toLines(doc);
  assert.deepEqual(lines, ['Dear Sir,', 'This line of the letter was wrapped by the program that wrote it, and goes on here. It has two sentences.', '7. Notice. Either party may leave.', '8. Payment. Within 30 days.', '09:14 mum: ring me', '09:15 dad: ok']);
  const long = `Mr. Hale wrote to us. ${'The gate is blue and the fence is not. '.repeat(20)}`, parts = toLines(long);
  assert.equal(parts[0], 'Mr. Hale wrote to us.'); assert.equal(parts.length, 21);
  for (const d of [doc, long]) assert.equal(toLines(d).join('').replace(/\s/g, ''), d.replace(/\s/g, ''));
  assert.deepEqual(toLines(' \n ---- \n'), []);
});

test('every thing asked gets its best line first, and what is sent is in order with gaps marked', () => {
  const scores = [[9, 8, 7, 0, 0, 0], [0, 0, 0, 1, 5, 2]];
  assert.deepEqual(choose(scores, 1), [0, 4]);
  assert.deepEqual(choose(scores, 3, 3), [0, 1, 4]);
  assert.ok(choose(Array.from({ length: 7 }, (_, n) => Array.from({ length: 90 }, (_, i) => (i * (n + 3)) % 89))).length <= MOST_LINES && EACH > 0);
  const lines = ['a', 'b', 'c', 'd'];
  assert.equal(sent(lines, [0, 1, 3]), 'a\nb\n[…]\nd');
  assert.equal(around(lines, 0), 'a b'); assert.equal(around(lines, 2), 'b c d');
  assert.equal(topRow(['Customers', 'name,town,owes', 'A,B,1', 'C,D,2'], 3), 1);
  assert.equal(topRow(['Dear all, yes, and, no', 'plain'], 1), undefined);
});

test('the online version type-checks', () => {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'service'], { stdio: 'pipe' });
});
