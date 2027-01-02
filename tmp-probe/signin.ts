/** Temporary: how often is a sign-in lost when the window is closed? */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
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

/** mode: term, inproc, commit (waits for the file to be written after the person is done), cdp, cdp-inproc */
async function two(mode: string) {
  const host = `m${++n}.test`, folder = mkdtempSync(join(tmpdir(), 'hd-q-')), head = n % 2 === 0, flags = [...(head ? [] : ['--headless=new']), ...root, ...(mode.includes('inproc') ? ['--enable-features=NetworkServiceInProcess2,NetworkServiceInProcess'] : [])];
  let waited = 0, closed = 0, helpers = '';
  if (mode.startsWith('cdp')) {
    const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); await p.go(`http://${host}/`); const t = Date.now(); await p.close(); closed = Date.now() - t;
  } else {
    const b = openForPerson({ folder, gate: gate.port }, `http://${host}/`, { program, flags });
    for (let k = 0; k < 1500 && !hits.some(h => h.host === host); k++) await later(20);
    await later(500 + Math.random() * 2000);
    helpers = execFileSync('sh', ['-c', `ps -axo args | grep -c "${folder}.*NetworkService" || true`]).toString().trim();
    if (mode === 'commit') { const t = Date.now(), f = join(folder, 'Default'), at = () => Math.max(...['Cookies', 'Network/Cookies', 'Cookies-wal', 'Network/Cookies-wal'].map(x => { try { return statSync(join(f, x)).mtimeMs } catch { return 0 } })); while (at() <= t && Date.now() - t < 40_000) await later(100); waited = Date.now() - t }
    const t = Date.now(); await b.close(); closed = Date.now() - t;
  }
  const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); const from = hits.length; await p.go(`http://${host}/`); await p.close();
  const ok = hits.slice(from).some(h => h.host === host && h.cookie);
  console.log(JSON.stringify({ mode, head, ok, waited, closed, helpers })); return ok;
}

/** What Chrome itself says, for the ones that are lost and the ones that are kept. */
async function three(mode: string) {
  const host = `t${++n}.test`, folder = mkdtempSync(join(tmpdir(), 'hd-r-')), flags = ['--headless=new', ...root, ...(mode.includes('mock') ? ['--use-mock-keychain'] : [])]; let err = '';
  const b = openForPerson({ folder, gate: gate.port }, `http://${host}/`, { program, flags: [...flags, '--enable-logging=stderr', '--v=0', '--vmodule=*os_crypt*=3,*keychain*=3,*cookie*=3,*encrypt*=3,*key_provider*=3'], spawn: ((p: string, a: string[], o: object) => { const c = spawn(p, a, { ...o, stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr!.on('data', d => { err += d }); return c }) as never });
  for (let k = 0; k < 1500 && !hits.some(h => h.host === host); k++) await later(20);
  await later(1500); await b.close();
  const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); const from = hits.length; await p.go(`http://${host}/`); await p.close();
  const ok = hits.slice(from).some(h => h.host === host && h.cookie);
  const lines = [...new Set(err.split('\n').filter(l => /crypt|keychain|cookie|sqlite|key_provider|OSStatus/i.test(l)).map(l => l.replace(/^\[[^\]]*?:(\w+:)/, '[$1').slice(0, 260)))];
  console.log(JSON.stringify({ mode, ok, n, lines })); return ok;
}
if (process.platform === 'darwin') for (const c of ['security list-keychains', 'security default-keychain', 'security show-keychain-info 2>&1', 'security find-generic-password -s "Chrome Safe Storage" 2>&1 | head -5 | cut -c1-100']) { try { console.log('$', c, '\n', execFileSync('sh', ['-c', c]).toString()) } catch (e) { console.log('$', c, String(e).slice(0, 200)) } }
const mode = process.argv[2]!, total = Number(process.argv[3]), each = mode.endsWith('one') ? 1 : 3; let kept = 0, lost = 0;
for (let k = 0; k < total; k += each) for (const ok of await Promise.all(Array.from({ length: each }, () => three(mode).catch(e => { console.log('ERR', String(e)); return false })))) ok ? kept++ : lost++;
console.log('SUM', mode, 'kept', kept, 'lost', lost); process.exit(0);
