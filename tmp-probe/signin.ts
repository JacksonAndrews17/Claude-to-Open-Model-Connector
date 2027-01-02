/** Temporary: how often is a sign-in lost when the window is closed? */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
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
const server = createServer((q, r) => { const host = (q.headers.host ?? '').split(':')[0]!; if (q.url === '/favicon.ico') { r.writeHead(404).end(); return } hits.push({ host, cookie: q.headers.cookie ?? '', at: Date.now() }); r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'who=me; Max-Age=9999' }).end('<title>x</title>hello<script>setTimeout(()=>fetch("/echo"),800)</script>') });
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

/** With Chrome's own log of the network, and the page asking again, to see if the sign-in was ever there. */
async function four() {
  const me = ++n, host = `u${me}.test`, folder = mkdtempSync(join(tmpdir(), 'hd-s-')), log = `${folder}.json`, flags = ['--headless=new', ...root];
  const b = openForPerson({ folder, gate: gate.port }, `http://${host}/`, { program, flags: [...flags, `--log-net-log=${log}`, '--net-log-capture-mode=IncludeSensitive'] });
  for (let k = 0; k < 1500 && !hits.some(h => h.host === host); k++) await later(20);
  await later(2500); await b.close();
  const first = hits.filter(h => h.host === host).map(h => h.cookie || '-').join(',');
  const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); const from = hits.length; await p.go(`http://${host}/`); await p.close();
  const ok = hits.slice(from).some(h => h.host === host && h.cookie); let ev: string[] = [];
  if (!ok || me === 1) try {
    const t = readFileSync(log, 'utf8'), names = Object.entries(JSON.parse('{' + /"logEventTypes":\s*(\{[^}]*\})/.exec(t)![0] + '}').logEventTypes).filter(([k]) => /COOKIE|STORAGE/.test(k)) as [string, number][], by = new Map(names.map(([k, v]) => [v, k]));
    ev = t.split('\n').filter(l => l.startsWith('{"')).flatMap(l => { try { const e = JSON.parse(l.replace(/,$/, '')); return by.has(e.type) && (JSON.stringify(e.params ?? {}).includes(host) || !e.params?.domain) ? [`${e.time} ${by.get(e.type)} p${e.phase} s${e.source?.id} ${JSON.stringify(e.params ?? {}).slice(0, 260)}`] : [] } catch { return [] } });
  } catch (e) { ev = [String(e).slice(0, 200)] }
  console.log(JSON.stringify({ ok, me, first, rows: ok ? '' : rows(folder), files: ok ? '' : readdirSync(join(folder, 'Default')).filter(f => /ook|Net|Trust/.test(f)).join(' ') })); ev.slice(0, 40).forEach(e => console.log('   ', e)); rmSync(log, { force: true }); return ok;
}

/** What is in the file between the two windows, and what each window says about it. warm: the folder was opened once before. */
const sql = (f: string, q: string) => { try { return execFileSync('sqlite3', [`file:${f}?mode=ro`, q], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim().replace(/\n/g, ';') } catch (e) { return 'bad: ' + String((e as any).stderr ?? e).slice(0, 120) } };
function cookieFile(folder: string) {
  const d = join(folder, 'Default'), out: Record<string, string> = {};
  for (const f of ['Cookies', 'Cookies-journal', 'Cookies-wal', 'Network/Cookies', 'Network/Cookies-journal', 'Safe Browsing Cookies']) { try { const x = statSync(join(d, f)); out[f] = `${x.size}b born ${Math.round(x.birthtimeMs) % 1e7} wrote ${Math.round(x.mtimeMs) % 1e7}` } catch { /* not there */ } }
  const c = [join(d, 'Network', 'Cookies'), join(d, 'Cookies')].find(existsSync); if (!c) return { ...out, sql: 'no file' };
  const copy = mkdtempSync(join(tmpdir(), 'hd-c-')); for (const e of ['', '-journal', '-wal']) if (existsSync(c + e)) copyFileSync(c + e, join(copy, 'C' + e));
  return { ...out, rows: sql(join(copy, 'C'), 'select host_key,length(value),length(encrypted_value),hex(substr(encrypted_value,1,3)),has_expires,is_persistent from cookies'), meta: sql(join(copy, 'C'), 'select key,value from meta'), tables: sql(join(copy, 'C'), 'select name from sqlite_master') };
}
function story(log: string, host: string) {
  try {
    const t = readFileSync(log, 'utf8'), names = Object.entries(JSON.parse('{' + /"logEventTypes":\s*(\{[^}]*\})/.exec(t)![0] + '}').logEventTypes).filter(([k]) => /COOKIE/.test(k)) as [string, number][], by = new Map(names.map(([k, v]) => [v, k.replace('COOKIE_', '')]));
    return t.split('\n').filter(l => l.startsWith('{"')).flatMap(l => { try { const e = JSON.parse(l.replace(/,$/, '')); return by.has(e.type) ? [`${Number(e.time) % 1e7} ${by.get(e.type)} p${e.phase} s${e.source?.id} ${JSON.stringify(e.params ?? {}).slice(0, 200)}`] : [] } catch { return [] } });
  } catch (e) { return [String(e).slice(0, 200)] }
}
async function five(warm: boolean) {
  const me = ++n, host = `v${me}.test`, folder = mkdtempSync(join(tmpdir(), 'hd-t-')), flags = ['--headless=new', ...root], say = ['--net-log-capture-mode=IncludeSensitive'];
  if (warm) { const w = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); await w.go(`http://warm${me}.test/`); await w.close() }
  const before = warm ? cookieFile(folder) : {}, t0 = Date.now() % 1e7;
  const b = openForPerson({ folder, gate: gate.port }, `http://${host}/`, { program, flags: [...flags, ...say, `--log-net-log=${folder}-1.json`] });
  for (let k = 0; k < 1500 && !hits.some(h => h.host === host); k++) await later(20);
  await later(2500); const open = cookieFile(folder), t1 = Date.now() % 1e7; await b.close(); const t2 = Date.now() % 1e7, shut = cookieFile(folder);
  const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags: [...flags, ...say, `--log-net-log=${folder}-2.json`] }); const from = hits.length; await p.go(`http://${host}/`); await p.close();
  const ok = hits.slice(from).some(h => h.host === host && h.cookie);
  if (!ok || me <= 2) { console.log(JSON.stringify({ ok, warm, me, t0, t1, t2, before, open, shut }, null, 1)); for (const k of [1, 2]) { console.log(' window', k); story(`${folder}-${k}.json`, host).slice(0, 30).forEach(e => console.log('   ', e)) } }
  rmSync(folder, { recursive: true, force: true }); for (const k of [1, 2]) rmSync(`${folder}-${k}.json`, { force: true }); return ok;
}

/** inproc: the part of Chrome that keeps cookies runs inside the browser itself. commit: waits until the file is written. fixed: always 32 s. */
const inprocess = ['--enable-features=NetworkServiceInProcess2'];
async function six(mode: string) {
  const me = ++n, host = `w${me}.test`, folder = mkdtempSync(join(tmpdir(), 'hd-v-')), flags = ['--headless=new', ...root, ...(mode === 'inproc' ? inprocess : [])];
  const b = openForPerson({ folder, gate: gate.port }, `http://${host}/`, { program, flags: [...flags, `--log-net-log=${folder}-1.json`, '--net-log-capture-mode=IncludeSensitive'] });
  for (let k = 0; k < 1500 && !hits.some(h => h.host === host); k++) await later(20);
  const t0 = Date.now(); await later(1500);
  const ps = execFileSync('ps', ['-axww', '-o', 'pid,args'], { maxBuffer: 1e8 }).toString().split('\n').filter(l => l.includes(folder)), net = ps.filter(l => l.includes('network.mojom.NetworkService'));
  const before = cookieFile(folder) as Record<string, string>; let waited = -1, stuck: unknown;
  const at = () => { try { return statSync(join(folder, 'Default', 'Cookies')).mtimeMs } catch { return 0 } };
  if (mode === 'commit') {
    while (at() < t0 && Date.now() - t0 < 42_000) await later(100); waited = Date.now() - t0;
    if (at() < t0) { let stack = ''; try { stack = execFileSync('sh', ['-c', `sudo sample ${net[0]?.trim().split(' ')[0]} 1 2>&1 | grep -iE "Thread_|sqlite|fcntl|fsync|flock|write" | head -40 | cut -c1-140`]).toString() } catch (e) { stack = String(e).slice(0, 200) } stuck = { file: cookieFile(folder), stack } }
    await later(300);
  }
  if (mode === 'fixed') await later(32_000 - (Date.now() - t0));
  const t1 = Date.now(), said = await b.close(mode === 'keep'); const closed = Date.now() - t1, shut = cookieFile(folder) as Record<string, string>;
  const p = await openPage({ folder, gate: gate.port }, () => true, { program, flags }); const from = hits.length; await p.go(`http://${host}/`); await p.close();
  const ok = hits.slice(from).some(h => h.host === host && h.cookie);
  console.log(JSON.stringify({ mode, ok, said, me, procs: ps.length, net: net.length, waited, closed, t0: t0 % 1e7 }));
  if (!ok || stuck) { console.log(JSON.stringify({ before, stuck, shut }, null, 1)); story(`${folder}-1.json`, host).slice(0, 30).forEach(e => console.log('   ', e)) }
  rmSync(folder, { recursive: true, force: true }); rmSync(`${folder}-1.json`, { force: true }); return ok;
}
const mode = process.argv[2]!, each = mode === 'inproc' ? 3 : 6, until = Date.now() + 9.5 * 60_000; let kept = 0, lost = 0;
for (let k = 0; k < Number(process.argv[3]) && Date.now() < until; k += each) for (const ok of await Promise.all(Array.from({ length: each }, () => six(mode).catch(e => { console.log('ERR', String(e)); return false })))) ok ? kept++ : lost++;
console.log('SUM', mode, 'kept', kept, 'lost', lost); process.exit(0);
