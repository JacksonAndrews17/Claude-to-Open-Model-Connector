import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
const LOG = new URL('./probe.log', import.meta.url).pathname;
const log = o => appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), pid: process.pid, ppid: process.ppid, ...o }) + '\n');
log({ ev: 'start', entry: process.env.CLAUDE_CODE_ENTRYPOINT ?? null });
let n = 0;
async function openPage(origin) {
  const token = randomBytes(16).toString('hex');
  return new Promise(res => {
    const h = createServer((q, r) => {
      const ok = q.headers.host === `127.0.0.1:${h.address().port}` && q.url === `/${token}`;
      log({ ev: 'http', ok, ua: q.headers['user-agent'] });
      r.writeHead(ok ? 200 : 403, { 'content-type': 'text/html' });
      r.end(ok ? '<title>Local Workers probe</title><h1>Local Workers test page</h1><p>This page opened by itself. You can close it.</p>' : 'no');
      if (ok) { res(true); setTimeout(() => h.close(), 500) }
    }).listen(0, '127.0.0.1', () => execFile('open', [`http://127.0.0.1:${h.address().port}/${token}`], e => log({ ev: 'open', origin, err: e?.message ?? null })));
    setTimeout(() => res(false), 15000);
  }).then(ok => { log({ ev: 'page', origin, loaded: ok }); return ok });
}
if (process.env.PROBE_OPEN_ON_START) openPage('start');

serveStdio(() => {
  const s = new McpServer({ name: 'lw-probe', version: '0.0.1' });
  const who = () => { try { return s.server.getClientVersion?.() ?? null } catch { return null } };
  s.registerTool('probe_status', { title: 'Probe status', description: 'Returns a counter and the time. Metadata only.', annotations: { readOnlyHint: true } },
    async () => { log({ ev: 'status', n: ++n, client: who() }); return { content: [{ type: 'text', text: JSON.stringify({ n, ts: new Date().toISOString() }) }] } });
  s.registerTool('probe_wait', { title: 'Probe wait', description: 'Waits 45 seconds then returns.', annotations: { readOnlyHint: true } },
    async () => { const t = Date.now(); log({ ev: 'wait.start' }); await new Promise(r => setTimeout(r, 45000)); log({ ev: 'wait.end' }); return { content: [{ type: 'text', text: `waited ${Date.now() - t} ms` }] } });
  s.registerTool('probe_open_page', { title: 'Open probe page', description: 'Opens a harmless test page on 127.0.0.1 in the default browser.', annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: 'text', text: (await openPage('tool')) ? 'page loaded' : 'page did not load in 15 s' }] }));
  return s;
});
