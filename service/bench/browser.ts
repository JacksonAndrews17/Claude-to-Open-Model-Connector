/** Runs the real workers on the invented files in a real browser. /bench.html?do=find,answer&files=40 */
import { Helper } from '../page/helper.ts';
import { CONTRACT_QUESTION } from './question.ts';
const q = new URLSearchParams(location.search), todo = (q.get('do') ?? 'find,answer').split(','), log = document.getElementById('log')!;
const say = async (line: object) => { log.textContent += `${JSON.stringify(line)}\n`; await fetch('/bench/result', { method: 'POST', body: JSON.stringify(line) }) };
type Note = { id?: number; loaded?: number; device?: string; error?: string; ms?: number; found?: unknown; answer?: string; tokens?: number[] };
function open(file: string) {
  const w = new Worker(file, { type: 'module' }), waits = new Map<number, (n: Note) => void>(); let n = 0; const got: { device?: string; loaded?: number } = {};
  w.onmessage = ({ data }: MessageEvent<Note>) => { if (data.device) got.device = data.device; if (data.loaded) { got.loaded = data.loaded; document.title = `${Math.round(data.loaded / 1e6)} MB` } if (data.id !== undefined && (data.error || data.ms !== undefined)) { waits.get(data.id)?.(data); waits.delete(data.id) } };
  w.onerror = e => { for (const f of waits.values()) f({ error: e.message || 'worker failed' }) };
  return { got, ask: (m: object) => new Promise<Note>(r => { waits.set(++n, r); w.postMessage({ ...m, id: n }) }) };
}
const files = await (await fetch('/bench/files')).json() as { contracts: { name: string; text: string }[]; sets: { set: string; file: string; text: string }[] };
const limit = Number(q.get('files') ?? 1000);
await say({ start: navigator.userAgent, cores: navigator.hardwareConcurrency, memory: (navigator as { deviceMemory?: number }).deviceMemory, gpu: !!(navigator as { gpu?: unknown }).gpu, isolated: crossOriginIsolated });
if (todo.includes('find')) {
  const w = open('/finder.js'), t = performance.now(), first = await w.ask({ text: 'Hello.' });
  await say({ finder: w.got, load_ms: Math.round(performance.now() - t), error: first.error });
  if (!first.error) for (const f of files.sets.slice(0, limit)) { const r = await w.ask({ text: f.text }); await say({ find: f.file, set: f.set, chars: f.text.length, ms: r.ms, found: r.found, error: r.error }) }
}
if (todo.includes('answer')) {
  const h = new Helper(), t = performance.now(); let loaded = 0;
  h.onload = done => { loaded = done; document.title = `${Math.round(done * 100)}% loaded` };
  try {
    await h.start();
    await say({ reader: 'ready', load_ms: Math.round(performance.now() - t) });
    for (const c of files.contracts.slice(0, limit)) { const at = performance.now(), r = await h.ask(CONTRACT_QUESTION, c.text); await say({ contract: c.name, ms: Math.round(performance.now() - at), notes: r.map(n => n.text), own: r.filter(n => n.own).length }) }
  } catch (e) { await say({ reader: 'failed', loaded, error: String(e) }) }
}
await say({ finished: true }); document.title = 'Finished';
