/**
 * Picks the files a job should read, by looking for words in them. Plain matching on this
 * computer: no model, no index and nothing written down. It sees only what `Sources` allows.
 */
import { LwError } from '../contract/index.ts';
import type { Find } from '../contract/index.ts';
import type { SourceFile, Sources } from './api.ts';

/** How many files are read at once. A PDF or Word file also starts a process of its own. */
const AT_ONCE = 4;
/** More mentions than this in one file say nothing new about it. */
const MOST_COUNTED = 50;

export interface Hit { rel: string; /** Which of the asked-for words are there. */ words: string[]; score: number }

/** Small letters, no accents, one kind of apostrophe and single spaces, so a line break inside a phrase does not matter. */
const fold = (s: string) => s.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').replace(/[‘’ʼ]/g, '\'').toLowerCase().replace(/\s+/gu, ' ').trim();
/** "Invoices" also finds "invoice". */
const single = (w: string) => w.length > 3 ? w.replace(/s$/, '') : w;
const LETTER = /[\p{L}\p{N}]$/u;
/** These are written without spaces between words, so a word can start anywhere. */
const UNSPACED = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** How often a word starts in the text. "contract" counts "contracts" and not "subcontract". */
function count(text: string, word: string): number {
  const anywhere = UNSPACED.test(word) || !/^[\p{L}\p{N}]/u.test(word);
  let n = 0;
  for (let i = text.indexOf(word); i >= 0 && n < MOST_COUNTED; i = text.indexOf(word, i + word.length)) {
    if (anywhere || i === 0 || !LETTER.test(text.slice(Math.max(0, i - 2), i))) n++;
  }
  return n;
}

const typeOf = (rel: string) => /\.([^./]+)$/.exec(rel)?.[1]?.toLowerCase() ?? '';

/** Judges one file by its name and folders and, if given, its text. A name needs every part of a phrase, in any order and anywhere. */
export function tester(find: Find, /** Real details in the place of labels. A match with a name Claude may see would tell it what a label stands for. */ textOnly: ReadonlySet<string> = new Set()) {
  // Two spellings of one word count once, or "all" would be impossible to explain.
  const words = [...new Map(find.words.map(w => [fold(w), w])).entries()].filter(([w]) => w)
    .map(([w, asked]) => ({ asked, text: single(w), name: textOnly.has(asked) ? [] : (w.match(/[\p{L}\p{N}]+/gu) ?? []).map(single) }));
  const types = find.file_types && new Set(find.file_types);
  return {
    wanted: (rel: string) => !types || types.has(typeOf(rel)),
    test(rel: string, name: string, text = ''): Hit | undefined {
      if (types && !types.has(typeOf(rel))) return undefined;
      const n = fold(name), t = fold(text);
      let score = 0;
      const has = words.filter(w => {
        const named = w.name.length > 0 && w.name.every(p => n.includes(p)), times = t ? count(t, w.text) : 0;
        // A file with more of the different words beats one that repeats a single word.
        if (named || times) score += 1000 + (named ? 100 : 0) + times;
        return named || times > 0;
      }).map(w => w.asked);
      return has.length && (find.match === 'any' || has.length === words.length) ? { rel, words: has, score } : undefined;
    },
  };
}

/** A file's text for a search. Scanned pages are not read, because each takes about a second, so such a file counts as not fully searched. */
export async function typedText(s: Sources, id: string, rel: string): Promise<{ text: string; unread?: boolean }> {
  const { text, pages } = await s.readAll(id, rel, { outline: true });
  return { text, ...(pages?.includes(null) && { unread: true }) };
}

const byName = (a: Hit, b: Hit) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0;
/** The best matches, in the order of their names. */
export const best = (hits: Iterable<Hit>, most: number): Hit[] => [...hits].sort((a, b) => b.score - a.score || byName(a, b)).slice(0, most).sort(byName);

/** A search that may take minutes. It fills in as it goes, so what it has found can be used before it ends. */
export interface Search {
  hits: Map<string, Hit>; searched: number; of: number; done: boolean;
  /** Files that could not be read, such as scans. They may hold the words too. */ unread: number;
  /** Files kept only in the cloud, left closed because opening them would download them. */ away: number;
  /** Rejects if the folder can't be searched at all. */ finished: Promise<void>;
  stop(): void;
}

export function startSearch(o: {
  find: Find; files: () => Promise<SourceFile[]>; /** `unread` when part of the file, such as a scanned page, was left out. */ read: (rel: string) => Promise<{ text: string; unread?: boolean }>;
  /** What counts as the file's name. Left out, its real one. */ nameOf?: (rel: string) => string;
  /** Words that are looked for in the text and never in a name. */ textOnly?: ReadonlySet<string>;
}): Search {
  const { find, nameOf = rel => rel } = o, t = tester(find, o.textOnly);
  let stopped = false, next = 0;
  const s: Search = { hits: new Map(), searched: 0, of: 0, done: false, unread: 0, away: 0, finished: Promise.resolve(), stop() { stopped = true } };
  async function run() {
    const files = (await o.files()).filter(f => t.wanted(f.rel));
    s.of = files.length;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < files.length && !stopped) {
        const { rel, away } = files[next++]!;
        let text = '';
        if (find.look_in === 'text_and_names') {
          if (away) s.away++;
          else try { const r = await o.read(rel); text = r.text; if (r.unread) s.unread++ } catch (e) { if (!(e instanceof LwError)) throw e; s.unread++ }
        }
        if (stopped) return;
        const hit = t.test(rel, nameOf(rel), text);
        if (hit) s.hits.set(rel, hit);
        // Names alone never wait for the disk, so this lets everything else have a turn.
        if (++s.searched % 200 === 0) await new Promise(done => setImmediate(done));
      }
    }));
  }
  s.finished = run().catch((e: unknown) => { stopped = true; throw e }).finally(() => { s.done = true });
  // Whoever waits still sees the failure. This only keeps an unwatched one from ending the process.
  s.finished.catch(() => {});
  return s;
}
