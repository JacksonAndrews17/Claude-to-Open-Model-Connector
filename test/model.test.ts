import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { Config } from '../src/contract/config.ts';
import { createModelClient } from '../src/core/model.ts';

type Reply = { status?: number; body?: unknown; location?: string } | 'hang' | 'reset';
type Routes = Record<string, Reply>;
const servers: ReturnType<typeof createServer>[] = [];
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });

async function serve(routes: Routes, extra: object = {}) {
  const seen: { path: string; body: any }[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let text = '';
    req.on('data', c => { text += c; });
    req.on('end', () => {
      seen.push({ path: req.url!, body: text ? JSON.parse(text) : undefined });
      const r: Reply = routes[req.url!] ?? { status: 404, body: 'no' };
      if (r === 'hang') return;
      if (r === 'reset') return void req.socket.destroy();
      res.writeHead(r.status ?? 200, r.location ? { location: r.location } : {});
      res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {}));
    });
  });
  servers.push(server);
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  const config = Config.parse({ model: { base_url: `http://127.0.0.1:${port}/v1`, name: 'tiny', ...extra } });
  return { config, seen, client: createModelClient(config) };
}

const answer = (content: unknown, finish_reason = 'stop'): Reply => ({ body: { choices: [{ finish_reason, message: { content } }] } });
const models: Reply = { body: { data: [{ id: 'tiny' }] } };
const ollama = (show: Reply, rest: Routes = {}): Routes => ({
  '/v1/models': models, '/api/version': { body: { version: '0.9' } }, '/api/show': show, '/v1/chat/completions': answer('ok'), ...rest,
});
const ask = (client: ReturnType<typeof createModelClient>, signal = new AbortController().signal, schema?: object) =>
  client.chat({ system: 's', user: 'PRIVATE', max_tokens: 9, signal, ...(schema && { schema }) });

test('chat sends the agreed request', async () => {
  const { client, seen } = await serve({ '/v1/chat/completions': answer('<think>hmm\n</think>\n{"a":1}') });
  assert.deepEqual(await ask(client, undefined, { type: 'object' }), { text: '{"a":1}', cut_off: false });
  assert.deepEqual(seen.at(-1)!.body, {
    model: 'tiny', messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'PRIVATE' }],
    temperature: 0, stream: false, max_tokens: 9, reasoning_effort: 'none',
    response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: { type: 'object' } } },
  });
  await ask(client);
  assert.equal('response_format' in seen.at(-1)!.body, false);
});

test('cut off answers', async () => {
  const { client } = await serve({ '/v1/chat/completions': answer('half', 'length') });
  assert.equal((await ask(client)).cut_off, true);
});

test('HTTP errors, bad replies and redirects are model_error', async () => {
  const other = await serve({ '/steal': answer('stolen') });
  const steal = other.config.model.base_url.replace('/v1', '/steal');
  for (const reply of [{ status: 500, body: 'PRIVATE echo' }, { body: 'not json' }, { body: {} }, answer(null),
    { status: 307, location: steal }] as Reply[]) {
    const { client } = await serve({ '/v1/chat/completions': reply });
    await assert.rejects(ask(client), (e: any) => e.code === 'model_error' && !e.message.includes('PRIVATE'));
  }
  assert.equal(other.seen.length, 0);
});

test('offline, reset, timeout and cancel', async () => {
  const gone = createModelClient(Config.parse({ model: { base_url: 'http://127.0.0.1:1/v1', name: 'tiny' } }));
  await assert.rejects(ask(gone), { code: 'model_offline' });
  await assert.rejects(gone.probe(), { code: 'model_offline' });
  const reset = await serve({ '/v1/chat/completions': 'reset' });
  await assert.rejects(ask(reset.client), { code: 'model_offline' });
  const hang = await serve({ '/v1/chat/completions': 'hang' });
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(ask(hang.client, stop.signal), { code: 'cancelled' });
  await assert.rejects(ask(hang.client, AbortSignal.abort()), { code: 'cancelled' });
  // The schema floor is 5 seconds; a shorter value keeps the test quick.
  const quick = createModelClient({ ...hang.config, model: { ...hang.config.model, timeout_seconds: 0.2 } });
  await assert.rejects(ask(quick), { code: 'model_timeout' });
});

test('refuses a disallowed address even without loadConfig', () => {
  const config = Config.parse({ model: { base_url: 'http://example.com/v1', name: 'tiny' } });
  assert.throws(() => createModelClient(config), { code: 'config_invalid' });
});

test('refuses to send through an environment proxy', async () => {
  const { client, seen } = await serve({ '/v1/chat/completions': answer('ok') });
  const old = { use: process.env.NODE_USE_ENV_PROXY, proxy: process.env.HTTP_PROXY };
  process.env.NODE_USE_ENV_PROXY = '1';
  process.env.HTTP_PROXY = 'http://127.0.0.1:1';
  try {
    await assert.rejects(ask(client), { code: 'model_error' });
    assert.equal(seen.length, 0);
  } finally {
    for (const [k, v] of [['NODE_USE_ENV_PROXY', old.use], ['HTTP_PROXY', old.proxy]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('cloud names are refused before anything is sent', async () => {
  for (const name of ['big:cloud', 'gpt-oss:120b-cloud', 'X:CLOUD']) {
    const { client, seen } = await serve({ '/v1/models': models, '/v1/chat/completions': answer('ok') }, { name });
    await assert.rejects(client.probe(), { code: 'cloud_model_refused' });
    await assert.rejects(ask(client), { code: 'cloud_model_refused' });
    assert.ok(!seen.some(r => r.path === '/v1/chat/completions'));
  }
});

test('Ollama remote models and failed checks are refused', async () => {
  for (const show of [{ body: { remote_host: 'https://ollama.com' } }, { body: { remote_model: 'x' } },
    { status: 500 }, { status: 404, body: '404 page not found' }, { body: 'junk' }, { status: 401 }] as Reply[]) {
    const { client, seen } = await serve(ollama(show));
    await assert.rejects(client.probe(), { code: 'cloud_model_refused' });
    await assert.rejects(ask(client), { code: 'cloud_model_refused' });
    assert.ok(!seen.some(r => r.path === '/v1/chat/completions'));
  }
  const flaky = await serve({ '/v1/models': models, '/api/version': { status: 500 } });
  await assert.rejects(flaky.client.probe(), { code: 'model_error' });
  const dropped = await serve(ollama('reset'));
  await assert.rejects(dropped.client.probe(), { code: 'model_offline' });
});

test('Ollama local and not-installed models', async () => {
  const good = await serve(ollama({ body: { remote_host: '', details: {} } }));
  assert.deepEqual(await good.client.probe(), { context_tokens: 4096, installed: true });
  assert.equal((await ask(good.client)).text, 'ok');
  assert.deepEqual(good.seen.find(r => r.path === '/api/show')!.body, { model: 'tiny' });
  const missing = await serve(ollama({ status: 404, body: { error: "model 'tiny' not found" } }));
  await missing.client.probe();
  await assert.rejects(ask(missing.client), { code: 'model_error' });
  assert.ok(!missing.seen.some(r => r.path === '/v1/chat/completions'));
});

test('context size: setting, Ollama, LM Studio, default', async () => {
  const ps: Reply = { body: { models: [{ name: 'tiny:latest', model: 'tiny:latest', context_length: 8192 }] } };
  const lm: Reply = { body: { data: [{ id: 'tiny', loaded_context_length: 16384 }] } };
  const tokens = async (routes: Routes, extra = {}) => (await (await serve(routes, extra)).client.probe()).context_tokens;
  assert.equal(await tokens(ollama({ body: {} }, { '/api/ps': ps }), { context_tokens: 2048 }), 2048);
  assert.equal(await tokens(ollama({ body: {} }, { '/api/ps': ps })), 8192);
  assert.equal(await tokens({ '/v1/models': models, '/api/v0/models': lm }), 16384);
  // LM Studio answers unknown paths with 200 and an error.
  assert.equal(await tokens({ '/v1/models': models, '/api/version': { body: { error: 'Unexpected endpoint' } }, '/api/v0/models': lm }), 16384);
  assert.equal(await tokens({ '/v1/models': models }), 4096);
});
