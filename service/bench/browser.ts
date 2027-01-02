/** Runs the page's own models on the invented files in a real browser: /bench.html?files=10&levels=light,standard,strong */
import { graphicsChip, Helper } from '../page/helper.ts';
import { prepare } from '../src/details.ts';
import { LEVELS } from '../src/files.ts';
import type { Level } from '../src/files.ts';
import { offer } from '../src/lines.ts';
import { Doc } from '../src/work.ts';
const q = new URLSearchParams(location.search), log = document.getElementById('log')!;
const say = async (line: object) => { log.textContent += `${JSON.stringify(line)}\n`; await fetch('/bench/result', { method: 'POST', body: JSON.stringify(line) }) };
const files = await (await fetch('/bench/files')).json() as { file: string; text: string; asks: string[] }[];
await say({ start: navigator.userAgent, cores: navigator.hardwareConcurrency, isolated: crossOriginIsolated, graphics: await graphicsChip() });
const h = new Helper();
for (const level of (q.get('levels')?.split(',') ?? Object.keys(LEVELS)) as Level[]) {
  h.use(level);
  const t = performance.now();
  try {
    await h.start(); await h.details();
    await say({ level, load_ms: Math.round(performance.now() - t) });
    for (const f of files.slice(0, Number(q.get('files') ?? 10))) {
      const text = prepare(f.text), a = performance.now(), d = new Doc(text), picked = offer(d.lines, await h.rank(f.asks, d.lines)), b = performance.now();
      for (let i; (i = d.next(false)) !== undefined;) d.read(i, await h.find(d.piece(i)));
      // The same details as on another computer mean that the chip works them out correctly.
      await say({ level, file: f.file, chars: text.length, picked: picked.length, found: d.found().map(s => s.value).sort().join('|').length, pick_ms: Math.round(b - a), find_ms: Math.round(performance.now() - b) });
    }
    await say({ level, seconds_a_page: h.pace });
  } catch (e) { await say({ level, failed: String(e) }) }
}
await say({ finished: true }); document.title = 'Finished';
