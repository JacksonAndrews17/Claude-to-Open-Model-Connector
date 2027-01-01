/**
 * Picks the files a job should read, by looking for words in them. Plain matching on this
 * computer: no model, no index and nothing written down. It sees only what `Sources` allows.
 */
import { LwError } from '../contract/index.ts';
import type { Find } from '../contract/index.ts';
import type { SourceFile } from './api.ts';

/** How many files are read at once. A PDF or Word file also starts a process of its own. */
const AT_ONCE = 4;
/** More mentions than this in one file say nothing new about it. */
const MOST_COUNTED = 50;

export interface Hit { rel: string; /** Which of the asked-for words are there. */ words: string[] }
export interface Found {
  /** The best matches, at most `max_files`, sorted by name. */ hits: Hit[];
  /** Every file that matched. */ matched: number;
  /** Files of a wanted type that could not be read, such as scans. They may hold the words too. */ not_searched: number;
}

/** Small letters, no accents, one kind of apostrophe and single spaces, so a line break inside a phrase does not matter. */
const fold = (s: string) => s.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').replace(/[‘’ʼ]/g, '\'').toLowerCase().replace(/\s+/gu, ' ').trim();
const inName = (rel: string) => fold(rel.replace(/[_./\\-]+/g, ' '));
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

export async function findFiles(o: {
  files: SourceFile[]; find: Find; read: (rel: string) => Promise<string>; signal: AbortSignal;
  /** Called after each file, with how many are finished and how many there are. */ onProgress?: (searched: number, of: number) => void;
}): Promise<Found> {
  const { find, signal } = o;
  // Two spellings of one word would otherwise make "all" impossible to explain.
  const words = [...new Map(find.words.map(w => [fold(w), w])).entries()].filter(([w]) => w);
  const types = find.file_types && new Set(find.file_types);
  const files = types ? o.files.filter(f => types.has(typeOf(f.rel))) : o.files;
  const all: (Hit & { score: number })[] = [];
  let next = 0, searched = 0, not_searched = 0;

  async function searcher() {
    while (next < files.length) {
      if (signal.aborted) return;
      const { rel } = files[next++]!;
      const name = inName(rel);
      let text: string | undefined = '';
      if (find.look_in === 'text_and_names') {
        try { text = fold(await o.read(rel)) } catch (e) { if (!(e instanceof LwError)) throw e; text = undefined }
      }
      if (text === undefined) not_searched++;
      let score = 0;
      const has = words.filter(([w]) => {
        const named = count(name, w), n = (text ? count(text, w) : 0) + named;
        // A file with more of the different words beats one that repeats a single word.
        if (n) score += 1000 + (named ? 100 : 0) + Math.min(n, MOST_COUNTED);
        return n > 0;
      }).map(([, w]) => w);
      if (find.match === 'all' ? has.length === words.length : has.length) all.push({ rel, words: has, score });
      o.onProgress?.(++searched, files.length);
      // Names alone never wait for the disk, so this lets everything else have a turn.
      if (searched % 200 === 0) await new Promise(done => setImmediate(done));
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, searcher));
  const byName = (a: Hit, b: Hit) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0;
  const best = all.sort((a, b) => b.score - a.score || byName(a, b)).slice(0, find.max_files);
  return { hits: best.sort(byName).map(({ rel, words: w }) => ({ rel, words: w })), matched: all.length, not_searched };
}
