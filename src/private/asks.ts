/**
 * Jobs that wait for the person to pick the files. Claude can't be told how many files match a
 * word when names are hidden, because that count is itself a fact about the folder. So the match
 * is shown to the person, and Claude learns only what they chose.
 */
import { LwError, MAX_UNITS } from '../contract/index.ts';
import type { SourceFile, Sources } from '../core/api.ts';
import type { Hidden, PageAsk, PagePick } from './types.ts';

const KEEP_MS = 60 * 60_000, MOST_SHOWN = 300;
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** A file matches when its name or folders hold every word of at least one phrase. "Invoices" also finds "invoice". */
export function matcher(phrases: string[]): (name: string) => boolean {
  const wanted = phrases.map(p => (fold(p).match(/[\p{L}\p{N}]+/gu) ?? []).map(w => w.length > 3 ? w.replace(/s$/, '') : w)).filter(w => w.length);
  return name => { const n = fold(name); return wanted.some(ws => ws.every(w => n.includes(w))) };
}

interface Ask { id: string; key: string; source: string; path: string; label: string; instruction: string; stands_for: Hidden[]; match: string[]; until: number; chosen?: string[] | 'none'; wake: Set<() => void> }
export interface AskFor { source: string; path: string; label: string; instruction: string; stands_for: Hidden[]; match: string[] }
export interface Asks {
  /** Waits up to `ms` for the person. Undefined when they have not chosen yet: the same request later finds their choice. */
  choose(a: AskFor, ms: number, signal?: AbortSignal): Promise<string[] | undefined>;
  waiting(): PageAsk[];
  look(id: string, at: string): Promise<PagePick>;
  pick(id: string, paths: string[], matching?: boolean): Promise<number>;
  none(id: string): void;
  /** Forgets the requests for one folder, or all of them. */
  drop(source?: string): void;
}

export function createAsks(o: { sources: () => Sources; onAsk?: () => void; now?: () => number }): Asks {
  const { sources, now = Date.now } = o;
  const asks = new Map<string, Ask>();
  let count = 0;
  const sweep = () => { for (const a of asks.values()) if (now() >= a.until) remove(a) };
  const remove = (a: Ask) => { asks.delete(a.id); a.wake.forEach(f => f()) };
  const open = (id: string) => {
    sweep();
    const a = asks.get(id);
    if (!a || a.chosen) throw new LwError('bad_input', 'That request is not waiting any more.');
    return a;
  };
  const under = (rel: string, dir: string) => dir === '' || rel === dir || rel.startsWith(`${dir}/`);

  return {
    async choose(f, ms, signal) {
      sweep();
      const key = JSON.stringify([f.source, [...f.match].sort()]);
      let a = [...asks.values()].find(x => x.key === key);
      if (a && !a.chosen) Object.assign(a, { label: f.label, instruction: f.instruction, stands_for: f.stands_for, path: f.path });
      if (!a) { a = { ...f, id: `ask_${++count}`, key, until: now() + KEEP_MS, wake: new Set() }; asks.set(a.id, a) }
      if (!a.chosen) {
        o.onAsk?.();
        await new Promise<void>(ok => {
          const end = () => { clearTimeout(t); a.wake.delete(end); signal?.removeEventListener('abort', end); ok() };
          const t = setTimeout(end, ms);
          a.wake.add(end); signal?.addEventListener('abort', end);
        });
      }
      if (signal?.aborted) return undefined;
      if (!a.chosen) { if (!asks.has(a.id)) throw new LwError('cancelled', 'This request was called off.'); return undefined }
      // One choice is good for one job.
      if (!asks.delete(a.id)) return undefined;
      if (a.chosen === 'none') throw new LwError('cancelled', 'The person chose not to give any files to this job. Do not ask again unless they want to.');
      return a.chosen;
    },
    waiting() { sweep(); return [...asks.values()].filter(a => !a.chosen).map(({ id, source, path, label, instruction, stands_for, match }) => ({ id, source, path, label, instruction, stands_for, match, most: MAX_UNITS })) },
    async look(id, at) {
      const a = open(id), { files, counting } = await sources().list(a.source, 1_500), is = matcher(a.match);
      const folders = new Map<string, { path: string; files: number; matching: number }>(), here: { path: string; matching: boolean }[] = [];
      let total = 0, matching = 0;
      for (const { rel } of files) {
        const hit = is(rel);
        total++; if (hit) matching++;
        if (at && !rel.startsWith(`${at}/`)) continue;
        const rest = at ? rel.slice(at.length + 1) : rel, cut = rest.indexOf('/');
        if (cut < 0) { here.push({ path: rel, matching: hit }); continue }
        const path = (at ? `${at}/` : '') + rest.slice(0, cut), f = folders.get(path) ?? { path, files: 0, matching: 0 };
        f.files++; if (hit) f.matching++;
        folders.set(path, f);
      }
      // What Claude looked for comes first.
      const dirs = [...folders.values()].sort((x, y) => y.matching - x.matching || (x.path < y.path ? -1 : 1));
      here.sort((x, y) => Number(y.matching) - Number(x.matching));
      return { at, counting, total, matching, folders: dirs.slice(0, MOST_SHOWN), files: here.slice(0, MOST_SHOWN), more: Math.max(0, dirs.length - MOST_SHOWN) + Math.max(0, here.length - MOST_SHOWN) };
    },
    async pick(id, paths, matching = false) {
      const a = open(id), { files, counting } = await sources().list(a.source, 1_500), is = matcher(a.match);
      const chosen = files.filter((f: SourceFile) => paths.some(p => under(f.rel, p)) && (!matching || is(f.rel))).map(f => f.rel);
      if (!chosen.length) throw new LwError('bad_input', counting ? 'No files found there yet. Halfdoor is still looking through this folder, so wait a moment.' : 'There are no files there that the model can read.');
      if (chosen.length > MAX_UNITS) throw new LwError('bad_input', `That is ${chosen.length.toLocaleString('en')} files. One job can take ${MAX_UNITS.toLocaleString('en')}, so choose fewer.`);
      // Asked again after the wait above: it may have been decided in another window.
      open(id).chosen = chosen;
      a.wake.forEach(f => f());
      return chosen.length;
    },
    none(id) { const a = open(id); a.chosen = 'none'; a.wake.forEach(f => f()) },
    drop(source) { for (const a of asks.values()) if (source === undefined || a.source === source) remove(a) },
  };
}
