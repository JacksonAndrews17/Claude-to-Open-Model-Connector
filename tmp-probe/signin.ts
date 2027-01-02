/** Temporary: how often is a sign-in lost when the window is closed? */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as later } from 'node:timers/promises';
import { findBrowser, openForPerson, openPage } from '../src/act/browser.ts';
import { openGate } from '../src/act/gate.ts';
const program = findBrowser()!, root = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
console.log(program, execFileSync(program, ['--version', ...root]).toString().trim());
const hits: { host: string; cookie: string; at: number }[] = [];
const server = createServer((q, r) => { const host = (q.headers.host ?? '').split(':')[0]!; if (q.url === '/favicon.ico') { r.writeHead(404).end(); return } hits.push({ host, cookie: q.headers.cookie ?? '', at: Date.now() }); r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'who=me; Max-Age=9999' }).end('<title>x</title>hello') });
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
const port = (server.address() as AddressInfo).port;
const gate = await openGate({ home_network: () => false, resolve: async () => [{ address: '127.0.0.1', port }] });
const rows = (f: string) => { const c = [join(f, 'Default', 'Network', 'Cookies'), join(f, 'Default', 'Cookies')].find(existsSync); if (!c) return 'no file'; try { return execFileSync('sqlite3', [`file:${c}?mode=ro`, 'select host_key, length(value), length(encrypted_value) from cookies']).toString().trim().replace(/\n/g, ';') || 'empty' } catch (e) { return 'unreadable ' + String(e).slice(0, 80) } };
let n = 0;
async function once(head: boolean, wait: number, what: string) {
  const host = `s${++n}.test`, folder = mkdtempSync(join(tmpdir(), 'hd-p-')), flags = [...(head ? [] : ['--headless=new']), ...root]; let info = '', err = '';
  const t0 = Date.now(), b = openForPerson({ folder, gate: gate.port }, `http://${host}/`, { program, flags: [...flags, '--enable-logging=stderr'], spawn: ((p: string, a: string[], o: object) => { const c = spawn(p, a, { ...o, stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr!.on('data', d => { err += d }); c.on('exit', (code, sig) => { info = `${code}/${sig}@${Date.now() - t1}` }); return c }) as never });
  let t1 = 0;
  for (let k = 0; k < 1500 && !hits.some(h => h.host === host); k++) await later(20);
  const first = hits.find(h => h.host === host)?.at ?? 0, count = hits.filter(h => h.host === host).length;
  await later(wait); const early = rows(folder); t1 = Date.now(); await b.close(); const closed = Date.now() - t1, kept = rows(folder);
  const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); const from = hits.length; await p.go(`http://${host}/`); await p.close();
  const again = hits.slice(from).filter(h => h.host === host).map(h => h.cookie);
  const ok = again.some(c => c);
  console.log(JSON.stringify({ what, ok, load: first - t0, count, early, exit: info, closed, kept, again, ...(!ok && { err: err.slice(-1500), files: readdirSync(join(folder, 'Default')).join(' ') }) }));
  return ok;
}
const sum: Record<string, [number, number]> = {};
for (const [head, wait] of (process.env.ONLY ? [[false, 500]] : [[false, 500], [true, 500], [false, 5000], [true, 5000]]) as const) {
  const what = `${head ? 'window' : 'headless'} ${wait}`; sum[what] = [0, 0];
  for (let k = 0; k < Number(process.argv[2] ?? 4); k++) for (const ok of await Promise.all([1, 2, 3].map(() => once(head, wait, what).catch(e => { console.log('ERR', what, String(e)); return false })))) sum[what]![ok ? 0 : 1]++;
}
console.log('SUM kept/lost', JSON.stringify(sum)); process.exit(0);
