/**
 * The gate to the web. Nothing a model wants to look up leaves without the person's setting or their own yes, and it is
 * written down first. Claude has no way to any of this: no tool, event, status or error says that it exists for a job.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LwError } from '../contract/common.ts';
import { looserOnline, OFFLINE } from '../contract/online.ts';
import type { OnlineAsk, OnlineChoice, OnlineKind, OnlineLine, OnlineWarning, SearchPick, SearchState, WorkOnline } from '../contract/online.ts';
import { ensureHome, replaceFile } from '../core/home.ts';
import { readAgreed, writeAgreed } from '../private/agreed.ts';
import { readAddress } from './address.ts';
import { createPageReader } from './page.ts';
import type { PageReader, WebPage } from './page.ts';
import { createServices } from './services.ts';
import type { SearchDesk } from './services.ts';
import type { Hit, SearchService } from './search.ts';

/** Words wait for the person. The file they belong to goes back in the queue when `until` is over. */
export class Paused extends Error { readonly until: Promise<void>; constructor(until: Promise<void>) { super('waiting for the person'); this.until = until } }

export interface OnlineJob { id: string; source: string; /** The folder on disk when the job began. */ root: string; title: string }
export interface Wanted { file: string; searches: string[]; addresses: string[]; signal: AbortSignal; /** Looks at words before they go. `quick` leaves the model out. */ check(kind: 'search' | 'page', words: string, quick: boolean): Promise<{ warnings: OnlineWarning[]; private: string[] }> }
export interface Looked { pages: WebPage[]; /** What was not looked up, in a sentence each. */ missed: string[] }

export interface Online {
  /** What a folder allows now. Off for one that moved. */
  folder(source: string): OnlineChoice;
  setFolder(source: string, to: OnlineChoice, confirm?: boolean): void;
  /** For one job. `undefined` goes back to the folder's setting. */
  setJob(j: OnlineJob, to: OnlineChoice | undefined): void;
  of(j: OnlineJob): OnlineChoice;
  /** A job the person starts again keeps what they allowed the first one. */ copy(from: string, to: string): void;
  look(j: OnlineJob, w: Wanted): Promise<Looked>;
  view(j: OnlineJob): WorkOnline;
  waiting(): OnlineAsk[];
  /** `words` are the person's own version of them. */ answer(id: string, send: boolean, words?: string): void;
  /** Newest first. */ history(): OnlineLine[];
  clear(): void;
  /** Who does the searching. */ company(): SearchState; choose(pick: SearchPick, confirm?: boolean): Promise<void>; forgetKey(): void;
  /** Something is done again, so an earlier no is asked again. */ again(job_id: string): void;
  /** Everything from before this moment goes. */ prune(before: string): void;
  /** What waits for a job that ended is dropped. */ end(job_id: string): void;
  forget(job_id: string): void; forgetSource(source: string): void;
}

interface Entry { ask: OnlineAsk; state: 'waiting' | 'yes' | 'no'; by: 'asked' | 'allowed'; /** Only looked at quickly, because nobody was to be asked. */ quick: boolean; /** The setting or a stop said no, and not the person. */ rule?: true; words: string; settled: Promise<void>; done(): void }
interface Kept { job: OnlineJob; mine?: OnlineChoice; asks: Map<string, Entry>; hits: Map<string, Promise<Hit[]>>; pages: Map<string, Promise<WebPage>>; looked: OnlineLine[] }

/** Pages opened for one file, and the most lines shown. */
const MOST_PAGES = 3, MOST_LINES = 2000, MOST_WORDS = 300;

export function createOnline(o: { home: string; now: () => Date; /** The folder a source is now. */ rootOf(source: string): string | undefined; onWaiting(): void; search?: SearchService | SearchDesk; read?: PageReader }): Online {
  const { home, now, rootOf, onWaiting, search = createServices({ home }), read = createPageReader() } = o;
  /** Missing with a stand-in for the web. */
  const desk = 'state' in search ? search as SearchDesk : undefined;
  const path = join(home, 'online.jsonl'), jobs = new Map<string, Kept>();
  const kept = (j: OnlineJob): Kept => { let k = jobs.get(j.id); if (!k) jobs.set(j.id, k = { job: j, asks: new Map(), hits: new Map(), pages: new Map(), looked: [] }); return k };

  function folder(source: string, root = rootOf(source)): OnlineChoice {
    const held = readAgreed(home).online, a = held && Object.hasOwn(held, source) ? held[source] : undefined;
    if (!a || root === undefined || a.root !== root) return OFFLINE;
    const { root: _, ...choice } = a;
    return choice;
  }
  const of = (j: OnlineJob): OnlineChoice => rootOf(j.source) !== j.root ? OFFLINE : jobs.get(j.id)?.mine ?? folder(j.source);
  const entries = () => [...jobs.values()].flatMap(k => [...k.asks.values()].map(e => ({ k, e })));
  const settle = (e: Entry, state: 'yes' | 'no', by: 'asked' | 'allowed' = 'asked') => { if (e.state !== 'waiting') return; e.state = state; e.by = by; e.done() };
  const may = (c: OnlineChoice, kind: 'search' | 'page') => c.level !== 'off' && (kind === 'search' || c.own_addresses);
  const free = (c: OnlineChoice, e: Pick<Entry, 'ask' | 'quick'>) => c.level === 'allow' || (c.level === 'ask_if_private' && !e.quick && !e.ask.warnings.length);
  /** Words that a looser setting let through and a stricter one now would not. Their yes came from the person, or it doesn't count any more. */
  const stale = (k: Kept, e: Entry) => e.state === 'yes' && e.by === 'allowed' && !(e.ask.kind === 'search' ? k.hits : k.pages).has(e.words) && !free(of(k.job), e);
  const refuse = (e: Entry) => { if (e.state === 'waiting') { e.rule = true; settle(e, 'no') } };
  /** What waits follows a changed setting at once, in both directions. */
  function again() {
    for (const { k, e } of entries()) if (e.state === 'waiting') {
      const c = of(k.job);
      if (!may(c, e.ask.kind)) refuse(e); else if (free(c, e)) settle(e, 'yes', 'allowed');
    }
  }

  /** Written down before it is sent: if this fails, nothing goes out. */
  function note(k: Kept, w: Wanted, e: Entry, kind: OnlineKind, words: string, to: string) {
    const line: OnlineLine = { ts: now().toISOString(), job_id: k.job.id, source: k.job.source, title: k.job.title, file: w.file, kind, words, to, by: e.by, warnings: kind === 'result' || words !== e.ask.words ? [] : e.ask.warnings };
    ensureHome(home);
    appendFileSync(path, JSON.stringify(line) + '\n', { mode: 0o600 });
    k.looked.push(line);
  }
  /** The same words go out once for each job, and a failure can be tried again. */
  function once<T>(held: Map<string, Promise<T>>, key: string, send: () => Promise<T>): Promise<T> {
    let p = held.get(key);
    if (!p) { held.set(key, p = send()); p.catch(() => held.delete(key)) }
    return p;
  }

  async function decide(k: Kept, w: Wanted, kind: 'search' | 'page', words: string): Promise<Entry> {
    const key = `${kind} ${words}`, had = k.asks.get(key);
    const over = (e: Entry) => stale(k, e) || (e.rule && may(of(k.job), kind));
    if (had && !over(had)) return had;
    let quick: boolean, seen: Awaited<ReturnType<Wanted['check']>>;
    // Made stricter in the meantime: then the full look is needed after all.
    do { quick = of(k.job).level === 'allow'; seen = await w.check(kind, words, quick); w.signal.throwIfAborted() } while (quick && of(k.job).level !== 'allow');
    const { warnings, private: hidden } = seen;
    // Another file can have asked the same while this one was looked at.
    const since = k.asks.get(key);
    if (since && !over(since)) return since;
    const c = of(k.job);
    let done = () => {};
    const settled = new Promise<void>(ok => { done = ok });
    const e: Entry = { ask: { id: randomUUID(), job_id: k.job.id, file: w.file, kind, words, warnings, private: hidden }, state: 'waiting', by: 'asked', quick, words, settled, done };
    k.asks.set(key, e);
    if (!may(c, kind)) refuse(e); else if (free(c, e)) settle(e, 'yes', 'allowed'); else onWaiting();
    return e;
  }

  const needsCompany = (to: OnlineChoice) => { if (to.level !== 'off' && !online.company().service) throw new LwError('bad_input', 'Choose who does the searching first.') };

  const online: Online = {
    folder: source => folder(source), of,
    setFolder(source, to, confirm) {
      const root = rootOf(source), was = folder(source);
      if (root === undefined) throw new LwError('unknown_source', 'That folder is not available now.');
      if (looserOnline(was, to) && confirm !== true) throw new LwError('needs_confirmation', 'This lets more leave this computer, so it needs your confirmation.');
      needsCompany(to);
      writeAgreed(home, { online: { ...readAgreed(home).online, [source]: { ...to, root } } });
      // Stricter for the folder is stricter for the jobs on it too.
      for (const k of jobs.values()) if (k.job.source === source && k.mine && looserOnline(was, to) === false && looserOnline(to, k.mine)) delete k.mine;
      again();
    },
    setJob(j, to) {
      if (to && rootOf(j.source) !== j.root) throw new LwError('bad_input', 'Jobs on this one can\'t look things up online.');
      if (to) needsCompany(to);
      const k = kept(j); if (to) k.mine = to; else delete k.mine; again();
    },
    copy(from, to) { const k = jobs.get(from); if (k?.mine) kept({ ...k.job, id: to }).mine = k.mine },

    async look(j, w) {
      const k = kept(j), missed: string[] = [], short = (s: string) => `“${s.length > 80 ? `${s.slice(0, 80)}…` : s}”`;
      const searches = [...new Set(w.searches)], addresses: string[] = [];
      if (of(j).own_addresses) for (const a of new Set(w.addresses)) { try { addresses.push(readAddress(a).href) } catch { missed.push(`${short(a)} was not opened, because it is not an address Halfdoor opens.`) } }
      const all: { kind: 'search' | 'page'; e: Entry }[] = [];
      for (const words of searches) all.push({ kind: 'search', e: await decide(k, w, 'search', words) });
      for (const a of addresses) all.push({ kind: 'page', e: await decide(k, w, 'page', a) });
      const open = all.filter(x => x.e.state === 'waiting').map(x => x.e.settled);
      if (open.length) throw new Paused(Promise.all(open).then(() => {}));

      const pages: WebPage[] = [], found: { e: Entry; hits: Hit[] }[] = [];
      for (const { kind, e } of all) {
        // The setting as it is at this moment, and not as it was when the words were looked at.
        const c = of(j);
        if (e.state === 'no' || !may(c, kind)) { missed.push(`${short(e.ask.words)} was not ${kind === 'search' ? 'looked up' : 'opened'}, because it was not allowed.`); continue }
        w.signal.throwIfAborted();
        // Made stricter while others went out: these are asked about after all. What went out already isn't sent twice.
        if (stale(k, e)) return online.look(j, w);
        try {
          if (kind === 'search' && search.ready?.() === false) throw new LwError('bad_input', 'No search company is ready. Choose one in the Halfdoor app.');
          if (kind === 'search') found.push({ e, hits: await once(k.hits, e.words, () => { note(k, w, e, 'search', e.words, search.name); return search.search(e.words, w.signal) }) });
          else pages.push(await once(k.pages, e.words, () => { note(k, w, e, 'page', e.words, new URL(e.words).hostname); return read(e.words, { home_network: c.home_network, signal: w.signal }) }));
        } catch (x) {
          w.signal.throwIfAborted();
          missed.push(`${short(e.words)} could not be ${kind === 'search' ? 'looked up' : 'opened'}${x instanceof LwError ? `: ${x.message}` : '. The service or the connection may be down.'}`);
        }
      }
      // The first pages of each search in turn, in the service's own order. No model picks them, so no page can.
      const turn = Array.from({ length: Math.max(0, ...found.map(f => f.hits.length)) }, (_, n) => found.flatMap(f => f.hits[n] ? [{ e: f.e, hit: f.hits[n] }] : [])).flat();
      const seen = new Set(pages.map(p => p.url));
      let left = MOST_PAGES;
      for (const { e, hit } of turn) {
        if (!left) break;
        let u: string;
        try { u = readAddress(hit.url).href } catch { continue }
        if (seen.has(u)) continue;
        seen.add(u); left--;
        const c = of(j);
        if (!may(c, 'search') || (e.by === 'allowed' && !free(c, e))) { missed.push('Not every page was opened, because the setting was made stricter.'); break }
        w.signal.throwIfAborted();
        try { pages.push(await once(k.pages, u, () => { note(k, w, e, 'result', u, new URL(u).hostname); return read(u, { signal: w.signal }) })) }
        // What the service says of it is better than nothing.
        catch { w.signal.throwIfAborted(); if (hit.text) pages.push({ url: u, title: hit.title, text: hit.text }) }
      }
      if (found.length && !pages.length) missed.push('The search found no page that could be read.');
      return { pages, missed };
    },

    view(j) { const k = jobs.get(j.id); return { choice: of(j), own: !!k?.mine, folder: folder(j.source), waiting: [...k?.asks.values() ?? []].filter(e => e.state === 'waiting').map(e => e.ask), looked: [...k?.looked ?? []] } },
    waiting: () => entries().filter(x => x.e.state === 'waiting').map(x => x.e.ask),
    answer(id, send, words) {
      const e = entries().find(x => x.e.ask.id === id && x.e.state === 'waiting')?.e;
      if (!e) throw new LwError('bad_input', 'That is not waiting any more.');
      if (send && words !== undefined) {
        const own = words.replace(/\s+/g, ' ').trim();
        if (!own || own.length > MOST_WORDS * 2) throw new LwError('bad_input', 'Type what to look up first, in a few words.');
        e.words = e.ask.kind === 'page' ? readAddress(own).href : own;
      }
      settle(e, send ? 'yes' : 'no');
    },
    history() {
      let text = '';
      try { text = readFileSync(path, 'utf8') } catch { return [] }
      return text.split('\n').flatMap(l => { try { return l ? [JSON.parse(l) as OnlineLine] : [] } catch { return [] } }).reverse().slice(0, MOST_LINES);
    },
    clear() { rmSync(path, { force: true }); for (const k of jobs.values()) k.looked = [] },
    prune(before) {
      let text = '';
      try { text = readFileSync(path, 'utf8') } catch { return }
      const lines = text.split('\n').filter(Boolean), keep = lines.filter(l => { try { return (JSON.parse(l) as OnlineLine).ts >= before } catch { return false } });
      if (keep.length === lines.length) return;
      const temp = `${path}.${process.pid}.tmp`;
      writeFileSync(temp, keep.map(l => l + '\n').join(''), { mode: 0o600 });
      replaceFile(temp, path);
    },
    end(id) { for (const e of jobs.get(id)?.asks.values() ?? []) refuse(e) },
    again(id) { const asks = jobs.get(id)?.asks; for (const [key, e] of asks ?? []) if (e.state === 'no') asks!.delete(key) },
    company: () => desk ? desk.state() : { service: 'own', name: search.name, has_key: false, key_kept: false },
    async choose(pick, confirm) {
      if (confirm !== true) throw new LwError('needs_confirmation', 'This changes who gets your searches, so it needs your confirmation.');
      await desk?.choose(pick);
    },
    forgetKey() { desk?.forgetKey() },
    forget(id) { online.end(id); jobs.delete(id) },
    forgetSource(source) {
      for (const k of [...jobs.values()]) if (k.job.source === source) online.forget(k.job.id);
      const { [source]: gone, ...rest } = readAgreed(home).online ?? {};
      if (gone) writeAgreed(home, { online: rest });
    },
  };
  return online;
}
