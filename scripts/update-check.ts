/**
 * Compares each page in wiki/update-watch.json with what was last seen. Prints JSON.
 * Costs no AI tokens, so the weekly check can stop here when nothing moved.
 * --save records what was found. Without it, nothing is written.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

interface Page { id: string; url: string; find?: string; seen?: string; failed_weeks?: number; why: string; affects: string }
const file = fileURLToPath(new URL('../wiki/update-watch.json', import.meta.url));
const watch = JSON.parse(readFileSync(file, 'utf8')) as { last_checked: string | null; pages: Page[] };

const look = async (p: Page) => {
  try {
    const r = await fetch(p.url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'local-workers-update-check' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    const now = p.find ? text.match(new RegExp(p.find))?.[1] : createHash('sha256').update(text).digest('hex').slice(0, 16);
    if (!now) throw new Error('version or date not found on the page');
    return { p, now };
  } catch (e) { return { p, error: e instanceof Error ? e.message : String(e) } }
};

const found = await Promise.all(watch.pages.map(look));
const changed = found.filter(f => f.now && f.p.seen && f.now !== f.p.seen).map(f => ({ id: f.p.id, url: f.p.url, from: f.p.seen, to: f.now, why: f.p.why, affects: f.p.affects }));
const unread = found.filter(f => f.error).map(f => ({ id: f.p.id, url: f.p.url, error: f.error, weeks_in_a_row: (f.p.failed_weeks ?? 0) + 1 }));
const first = found.filter(f => f.now && !f.p.seen).map(f => ({ id: f.p.id, now: f.now }));
console.log(JSON.stringify({ last_checked: watch.last_checked, changed, unread, first_seen: first, same: found.length - changed.length - unread.length - first.length }, null, 1));

if (process.argv.includes('--save')) {
  for (const f of found) {
    if (f.now) { f.p.seen = f.now; delete f.p.failed_weeks } else f.p.failed_weeks = (f.p.failed_weeks ?? 0) + 1;
  }
  watch.last_checked = new Date().toISOString().slice(0, 10);
  writeFileSync(file, JSON.stringify(watch, null, 2) + '\n');
}
