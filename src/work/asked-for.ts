/** Checks that a written text holds what it was asked to hold. Code compares, so the model that wrote it can't vouch for itself. */
import type { DateOrder } from '../core/region.ts';
import { standing } from './stands.ts';
import { plain, toDay } from './values.ts';

/** Something a text has to hold. `fact` is empty for what can't be looked up in words, such as an apology. */
export interface Asked { what: string; fact: string }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Words that say little, so a text may well put them in another way. */
const SMALL = /^(?:the|and|for|from|with|that|this|will|are|was|has|have|not|but|your|our|you|his|her|its|their|them|they|been|until|till|before|after|about|into|over|than|then|also|only|per|all|any|new|by|on|in|at|to|of|is|be|or|an|a)$/;

/** Whether a fact is in a text, also when it is put a little differently there. */
export function holds(text: string, fact: string, order?: DateOrder): boolean {
  if (!plain(fact) || standing(text, order)(fact).is === 'yes') return true;
  const has = new Set(plain(text).split(' ')), number = (w: string) => w.replace(/^0+(?=\d)/, ''), numbers = new Set([...has].map(w => number(w.replace(/(?<=\d)(?:st|nd|rd|th|am|pm|h)$/, ''))));
  const day = toDay(fact, order);
  if (day !== undefined) { const d = new Date(day * 86_400_000), month = MONTHS[d.getUTCMonth()]!; return numbers.has(String(d.getUTCDate())) && [...has].some(w => w.startsWith(month)) }
  const words = plain(fact).split(' ');
  if (words.some(w => /\d/.test(w) && !numbers.has(number(w.replace(/(?<=\d)(?:st|nd|rd|th|am|pm|h)$/, ''))) && !/^0+$/.test(w))) return false;
  const main = words.filter(w => !/\d/.test(w) && !SMALL.test(w));
  return !main.length || main.filter(w => [...has].some(h => h === w || (w.length > 4 && h.startsWith(w.slice(0, Math.max(4, w.length - 3)))))).length >= main.length * 0.5;
}

export const leftOut = (asked: readonly Asked[], text: string, order?: DateOrder): Asked[] => asked.filter(x => x.fact && !holds(text, x.fact, order));
