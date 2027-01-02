/**
 * What the person chose to show or hide in a private folder. How details are found is in
 * redact.ts and extras.ts. This file only decides which finds are hidden.
 */
import { DETAIL_GROUPS } from '../contract/common.ts';
import type { DetailGroup } from '../contract/common.ts';
import { Privacy } from '../contract/config.ts';
import { finder } from './extras.ts';
import { clean, createHider } from './redact.ts';
import type { HiderOptions } from './redact.ts';
import type { Kind } from './types.ts';

export const STANDARD: Privacy = Privacy.parse({});

const GROUP: Partial<Record<Kind, DetailGroup>> = {
  name: 'people', organisation: 'organisations', address: 'contact', email: 'contact', phone: 'contact', link: 'contact',
  account: 'numbers', id: 'numbers', number: 'numbers', health: 'health', date: 'dates', amount: 'amounts',
};
/** Undefined for a kind that `codes` decides about, and for the person's own words, which are always hidden. */
export const groupOf = (k: Kind): DetailGroup | undefined => GROUP[k];
export const hides = (p: Privacy, k: Kind): boolean => { const g = GROUP[k]; return g ? p.hide.includes(g) : k === 'hidden' || p.codes !== 'shown' };

const wordKey = (w: string) => clean(w).toLowerCase();
/** One order and no repeats, so two equal choices compare as equal. */
export function tidy(p: Privacy): Privacy {
  const words = new Map(p.words.map(w => [wordKey(w), clean(w).trim()]));
  return { folder_name: p.folder_name, file_names: p.file_names, hide: DETAIL_GROUPS.filter(g => p.hide.includes(g)), words: [...words.values()], codes: p.codes };
}
export const samePrivacy = (a: Privacy, b: Privacy): boolean => JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));

/** The stricter of two on every point. */
export const strictest = (a: Privacy, b: Privacy): Privacy => tidy({
  folder_name: a.folder_name === 'shown' && b.folder_name === 'shown' ? 'shown' : 'hidden',
  file_names: a.file_names === 'shown' && b.file_names === 'shown' ? 'shown' : 'hidden',
  hide: [...a.hide, ...b.hide], words: [...b.words, ...a.words], codes: a.codes === 'shown' && b.codes === 'shown' ? 'shown' : 'hidden',
});
/** True when `to` shows Claude anything that `from` hides. */
export const looser = (from: Privacy, to: Privacy): boolean => !samePrivacy(strictest(from, to), to);

/** How to hide details in one text of a file, given what the person chose. `source` is the file's own text. */
export const hiding = (p: Privacy, source: string): HiderOptions => ({
  hides: k => hides(p, k),
  extras: finder({ dates: p.hide.includes('dates'), amounts: p.hide.includes('amounts'), words: p.words, source }),
});

/**
 * A folder or file name as Claude may see it: own words and anything the fixed patterns catch are
 * hidden. The model does not check names. Labels carry no number, because numbers belong to one answer.
 */
export const safeName = (p: Privacy, name: string): string =>
  createHider([], hiding(p, '')).hide(clean(name).replace(/\s+/g, ' ')).replace(/\[(\p{Ll}+) \d+\]/gu, '[$1]');
