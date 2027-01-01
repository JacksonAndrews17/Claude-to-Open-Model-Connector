import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { floorRoutes } from '../src/dashboard/serve.ts';

const tmp = mkdtempSync(join(tmpdir(), 'lw-serve-'));
const page = join(tmp, 'floor.html');
writeFileSync(page, '<!doctype html><html><head><title>Floor</title></head><body><header></header></body></html>');

const asked: unknown[] = [], did: string[] = [];
let broken = false, opened = 0;
const core = {
  floorStatus: async () => { if (broken) throw new Error('SECRET /some/path'); return { last_seq: 7 } as never; },
  floorEvents: async (i: unknown) => { asked.push(i); return { events: [], last_seq: 7, more: false }; },
  stopEverything: async () => { did.push('stop'); },
  cancelForPerson: (id: string) => { if (id !== 'job_1') throw new Error('SECRET'); did.push(id); },
};

const serve = async (o: Parameters<typeof floorRoutes>[0]) => {
  const routes = floorRoutes(o);
  const server = createServer((req, res) => { if (!routes(req, res)) res.writeHead(418).end(); });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  after(() => server.close());
  return (server.address() as AddressInfo).port;
};
after(() => rmSync(tmp, { recursive: true, force: true }));
let shown: string | undefined;
const port = await serve({ core, page, openApproval: show => { opened++; shown = show; } });
const plain = await serve({ core, page });

type Res = { status: number; headers: Record<string, string | string[] | undefined>; body: string };
const call = (path: string, o: { method?: string; headers?: Record<string, string>; port?: number } = {}) =>
  new Promise<Res>((resolve, reject) => {
    const p = o.port ?? port;
    request({ host: '127.0.0.1', port: p, path, method: o.method ?? 'GET', headers: o.headers }, res => {
      let body = '';
      res.on('data', d => body += d).on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
    }).on('error', reject).end();
  });

test('page: marker, CSP and headers', async () => {
  const r = await call('/floor');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('<head><meta name="lw-source" content="local" data-approval="1">'));
  assert.match(String(r.headers['content-security-policy']), /default-src 'none'.*connect-src 'self'.*frame-ancestors 'none'/);
  assert.equal(r.headers['x-frame-options'], 'DENY');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(r.headers['access-control-allow-origin'], undefined);
  const framed = await call('/floor?in=home'), rule = String(framed.headers['content-security-policy']);
  assert.match(rule, /^sandbox allow-scripts; default-src 'none'/, 'no address of its own, so it can reach nothing');
  assert.ok(!/connect-src|allow-same-origin/.test(rule));
  assert.match(rule, /frame-ancestors http:\/\/127\.0\.0\.1:\d+;/, 'only the app can show it');
  assert.ok((await call('/floor', { port: plain })).body.includes('content="local">'));
});

test('status and events', async () => {
  assert.deepEqual(JSON.parse((await call('/floor/status')).body), { last_seq: 7 });
  assert.equal((await call('/floor/events?after=3&limit=5', { headers: { host: `localhost:${port}` } })).status, 200);
  assert.equal((await call('/floor/events')).status, 200);
  assert.deepEqual(asked, [{ after: 3, limit: 5 }, { after: 0, limit: 200 }]);
  for (const q of ['after=-1', 'after=x', 'after=', 'limit=0', 'limit=501', 'after=1.5', 'other=1'])
    assert.equal((await call(`/floor/events?${q}`)).status, 400, q);
});

test('refuses other hosts, origins and methods', async () => {
  for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${plain}`])
    assert.equal((await call('/floor/status', { headers: { host } })).status, 403, host);
  for (const origin of ['http://evil.example', 'null', `http://localhost:${port}`])
    assert.equal((await call('/floor/status', { headers: { origin } })).status, 403, origin);
  assert.equal((await call('/floor/status', { headers: { origin: `http://127.0.0.1:${port}` } })).status, 200);
  assert.equal((await call('/floor/status', { method: 'DELETE' })).status, 405);
  assert.equal((await call('/floor/open-approval')).status, 405);
});

test('open-approval needs a matching Origin', async () => {
  const post = (headers = {}, p = port) => call('/floor/open-approval', { method: 'POST', headers, port: p });
  assert.equal((await post()).status, 403);
  assert.equal((await post({ origin: 'http://evil.example' })).status, 403);
  assert.equal(opened, 0);
  assert.equal((await post({ origin: `http://127.0.0.1:${port}` })).status, 204);
  assert.deepEqual([opened, shown], [1, undefined]);
  assert.equal((await call('/floor/open-approval?show=job:job_1', { method: 'POST', headers: { origin: `http://127.0.0.1:${port}` } })).status, 204);
  assert.equal(shown, 'job:job_1');
  assert.equal((await post({ origin: `http://127.0.0.1:${plain}` }, plain)).status, 404);
});

test('stop and cancel need a matching Origin and a real job', async () => {
  const post = (path: string, headers: Record<string, string> = { origin: `http://127.0.0.1:${port}` }) => call(path, { method: 'POST', headers });
  for (const p of ['/floor/stop', '/floor/cancel?job=job_1']) {
    assert.equal((await post(p, {})).status, 403);
    assert.equal((await post(p, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await call(p)).status, 405);
  }
  assert.deepEqual(did, []);
  assert.equal((await post('/floor/stop')).status, 204);
  assert.equal((await post('/floor/cancel?job=job_1')).status, 204);
  assert.deepEqual(did, ['stop', 'job_1']);
  assert.equal((await post('/floor/cancel?job=../x')).status, 400);
  const gone = await post('/floor/cancel?job=job_9');
  assert.deepEqual([gone.status, gone.body], [404, '{"error":{"code":"unknown_job"}}']);
});

test('leaves other paths alone and hides error details', async () => {
  for (const p of ['/', '/floor/', '/floorx', '/constructor']) assert.equal((await call(p)).status, 418, p);
  broken = true;
  const r = await call('/floor/status');
  broken = false;
  assert.equal(r.status, 500);
  assert.equal(r.body, '{"error":{"code":"internal"}}');
});
