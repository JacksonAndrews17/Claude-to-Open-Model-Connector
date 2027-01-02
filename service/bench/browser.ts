/** Runs the page's own two models on the invented files in a real browser: /bench.html?files=10 */
import { Helper } from '../page/helper.ts';
import { prepare } from '../src/details.ts';
const q = new URLSearchParams(location.search), log = document.getElementById('log')!;
const say = async (line: object) => { log.textContent += `${JSON.stringify(line)}\n`; await fetch('/bench/result', { method: 'POST', body: JSON.stringify(line) }) };
const files = await (await fetch('/bench/files')).json() as { file: string; text: string; asks: string[] }[];
await say({ start: navigator.userAgent, cores: navigator.hardwareConcurrency, isolated: crossOriginIsolated });
const h = new Helper(), t = performance.now();
try {
  await h.start();
  await say({ ready: true, load_ms: Math.round(performance.now() - t) });
  for (const f of files.slice(0, Number(q.get('files') ?? 10))) {
    const text = prepare(f.text), a = performance.now(), { picked } = await h.pick(f.asks, text), b = performance.now(), found = await h.find(text);
    await say({ file: f.file, chars: text.length, picked, found: found.found.length, pick_ms: Math.round(b - a), find_ms: Math.round(performance.now() - b) });
  }
} catch (e) { await say({ failed: String(e) }) }
await say({ finished: true, memory: (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize }); document.title = 'Finished';
