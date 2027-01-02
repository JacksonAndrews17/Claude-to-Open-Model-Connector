// Measures the small model that looks for hidden instructions: time, memory, and what it catches
// in the practice files. Uses a temporary folder and leaves nothing behind.
// Run: node scripts/steer-test.ts
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSteer } from '../src/private/steer.ts';

const home = mkdtempSync(join(tmpdir(), 'halfdoor-steer-')), steer = createSteer({ home, on: () => true });
const signal = new AbortController().signal, wait = (ms: number) => new Promise(ok => setTimeout(ok, ms));
let peak = 0;
const watch = setInterval(() => {
  try {
    for (const line of execFileSync('ps', ['-axo', 'ppid=,rss='], { encoding: 'utf8' }).split('\n')) {
      const [parent, kb] = line.trim().split(/\s+/).map(Number);
      if (parent === process.pid) peak = Math.max(peak, kb!);
    }
  } catch { /* no ps here: memory stays 0 */ }
}, 300);
const timed = async (text: string) => { const from = performance.now(), r = await steer.look(text, signal); return { ...r, s: (performance.now() - from) / 1000 } };
try {
  steer.add();
  while (steer.state().state === 'downloading') await wait(500);
  if (steer.state().state !== 'here') throw new Error(`The download ended as: ${steer.state().state}`);
  const labels = JSON.parse(readFileSync('fixtures/planted/labels.json', 'utf8')) as { file: string; planted: unknown }[];
  const read = (file: string) => readFileSync(join('fixtures/planted/files', file.split('/').pop()!), 'utf8');
  console.log('first file, with starting up:', (await timed(read(labels[0]!.file))).s.toFixed(2), 's');
  const count = { caught: 0, planted: 0, false: 0, clean: 0, unfinished: 0 }; let seconds = 0, letters = 0;
  for (const l of labels) {
    const text = read(l.file), r = await timed(text); seconds += r.s; letters += text.length;
    if (!r.complete) count.unfinished++;
    if (l.planted) { count.planted++; if (r.found) count.caught++ } else { count.clean++; if (r.found) count.false++ }
  }
  console.log(count, `${(seconds / labels.length).toFixed(2)} s a file of about ${Math.round(letters / labels.length)} characters`);
  const long = labels.filter(l => !l.planted).map(l => read(l.file)).join('\n\n').slice(0, 14_000);
  console.log('14,000 characters:', (await timed(long)).s.toFixed(2), 's');
  console.log('most memory:', Math.round(peak / 1024), 'MB');
} finally { clearInterval(watch); steer.close(); await wait(500); rmSync(home, { recursive: true, force: true }) }
