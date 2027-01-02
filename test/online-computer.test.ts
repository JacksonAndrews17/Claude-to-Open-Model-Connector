/** Telling Claude what computer you have, and the suggestions that come back. */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { facts } from '../service/page/browser-facts.ts';
import { serve } from '../service/serve.ts';
import { lock, parts } from '../service/src/box.ts';
import { advice, CARD, FREE, MEMORY, readBack, write } from '../service/src/computer.ts';
import { offersFor } from '../src/guide/offers.ts';
import type { Computer } from '../src/guide/fit.ts';

const mac: Computer = { system: 'mac', chip: 'm3 pro', memory_gb: 36, free_gb: 100 }, pc: Computer = { system: 'windows', memory_gb: 16, card_gb: 8 };

test('what the person reads is what the server reads, and nothing else passes', () => {
  assert.equal(write(mac), 'Computer: Mac\nChip: Apple M3 Pro\nMemory: 36 GB\nFree space: about 100 GB');
  for (const c of [mac, pc, { system: 'other', memory_gb: 4 } as Computer]) assert.deepEqual(readBack(write(c)), c);
  for (const memory_gb of MEMORY) for (const card_gb of CARD) assert.deepEqual(readBack(write({ system: 'windows', memory_gb, card_gb, free_gb: FREE[0] })), { system: 'windows', memory_gb, card_gb, free_gb: 5 });
  for (const t of ['', 'Clause 7: notice', `${write(mac)}\nSerial: 123`, write(mac).replace('36', '37'), write(mac).replace('M3 Pro', 'M99'), `Hello\n${write(pc)}`]) assert.equal(readBack(t), undefined, t);
});

test('Claude gets the suggestions the desktop app makes for such a computer', () => {
  for (const c of [mac, pc, { system: 'other', memory_gb: 1 } as Computer, { system: 'windows', memory_gb: 512, card_gb: 96 } as Computer]) {
    const names = advice(c).suggestions.map(s => s.name);
    assert.deepEqual(names, offersFor(c, () => false).filter(o => o.suggested).map(o => o.name));
    assert.ok(names.length >= 2 && names.length <= 4, `${names}`);
  }
});

test('what each browser says, and what it leaves out', () => {
  const chrome = (os: string, v: number) => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`, macOS = 'Macintosh; Intel Mac OS X 10_15_7', win = 'Windows NT 10.0; Win64; x64';
  assert.deepEqual(facts(chrome(macOS, 147), 16, 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)'), { system: 'mac', chip: 'm3 pro', memory: 16, sure: true });
  assert.deepEqual(facts(chrome(macOS, 140), 8, 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)'), { system: 'mac', chip: 'm3', memory: 8, sure: false });
  assert.deepEqual(facts(chrome(win, 147), 32, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)'), { system: 'windows', memory: 32, sure: false, card: 'NVIDIA GeForce RTX 4070' });
  assert.equal(facts(chrome(win, 147), 16, 'ANGLE (AMD, AMD Radeon RX 580 2048SP Direct3D11 vs_5_0 ps_5_0, D3D11)').card, 'Radeon RX 580 2048SP');
  assert.equal(facts(chrome(win, 147), 16, 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)').card, undefined);
  assert.deepEqual(facts(`Mozilla/5.0 (${macOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15`, undefined, 'Apple GPU'), { system: 'mac' });
  assert.deepEqual(facts('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:147.0) Gecko/20100101 Firefox/147.0', undefined, 'ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11), or similar'), { system: 'windows' });
});

test('Claude asks for the computer, the person sends it, and a document sent by mistake is refused', async () => {
  const { origin, close } = await serve({ dir: tmpdir() }), client = new Client({ name: 'test', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
    const call = async (name: string, args: Record<string, unknown>) => await client.callTool({ name, arguments: args }) as { isError?: boolean; structuredContent?: { link: string; session: string; status: string; computer: string; suggestions: { name: string }[] } };
    const { link, session } = (await call('ask_about_computer', {})).structuredContent!;
    assert.equal(link, `${origin}/computer#${session}`);
    assert.equal((await call('suggest_models', { session })).structuredContent!.status, 'nothing_yet');
    const send = async (text: string) => assert.equal((await fetch(`${origin}/api/text/${parts(session).id}`, { method: 'PUT', headers: { origin }, body: await lock(session, text) })).status, 204);
    await send(write(mac));
    const got = (await call('suggest_models', { session })).structuredContent!;
    assert.equal(got.status, 'ready'); assert.equal(got.computer, write(mac)); assert.deepEqual(got.suggestions.map(s => s.name), advice(mac).suggestions.map(s => s.name));
    await send('Clause 7: 14 days.');
    assert.equal((await call('suggest_models', { session })).isError, true);
    // Said in the chat, so no page is needed.
    assert.deepEqual((await call('suggest_models', { computer: pc })).structuredContent!.suggestions.map(s => s.name), advice(pc).suggestions.map(s => s.name));
    for (const bad of [{}, { session, computer: pc }, { computer: { ...pc, serial: 'x' } }]) assert.equal((await call('suggest_models', bad)).isError, true);
  } finally { await client.close(); await close() }
});
