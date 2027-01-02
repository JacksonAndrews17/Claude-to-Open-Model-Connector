/**
 * What the small model that only finds private details says, turned into details to hide. It may
 * only add hiding: nothing here takes back what the fixed rules or the main model found.
 */
import { COMMON_WORDS } from './common-words.ts';
import { healthWords } from './health.ts';
import { bodyParts } from './organisations.ts';
import type { Secret } from './redact.ts';
import type { Kind } from './types.ts';

/** One thing the model marked. `score` is its own 0 to 1, which runs low: a clear name often gets 0.6. */
export interface Mark { start: number; end: number; label: string; score: number; /** From the model trained for Halfdoor, which weighs each word in its place. Word lists then count for less. */ own?: boolean }

/** What the model is asked to look for, and what Halfdoor calls it. Chosen by measuring, see wiki/specialists.md. Changing one changes every figure there. */
export const LABELS: Readonly<Record<string, Kind>> = {
  name: 'name', 'first name': 'name', organization: 'organisation', 'location address': 'address', 'location city': 'address',
  'account number': 'account', 'passport number': 'id', dob: 'id', condition: 'health', drug: 'health', 'medical process': 'health', username: 'name',
};
/** How sure it must be. For health that is `odd` in a text with no clear word about health. Written in small letters, or with no digit where one belongs, it must be surer. */
export const SURE = { usual: 0.3, health: 0.5, odd: 0.65, own: 0.6 } as const;

// Words that stand for anyone. A mark made only of these names nobody.
const ANYONE = new Set(('i me my mine you your yours he him his she her hers it its we us our ours they them their theirs who whom someone anyone everyone nobody one '
  + 'a an the this that these those and or of for to in on at by with from as is was be all any each every no not other both '
  + 'mr mrs ms miss mx dr prof sir madam gp mum mom mummy dad daddy mother father parent parents son daughter brother sister husband wife partner child children baby uncle aunt nan gran grandad '
  + 'client patient tenant landlord customer supplier employee employer manager director owner agent doctor nurse solicitor teacher pupil student witness claimant defendant neighbour neighbor friend colleague team staff '
  + 'office desk firm company bank school hospital clinic surgery ward department reception name address email phone number account lease room front health register civil').split(' '));
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (s: string) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const NUMBERED = new Set<Kind>(['account', 'id']);

/** The marks worth hiding, in the form the rest of Halfdoor uses. */
export function fromMarks(text: string, marks: readonly Mark[]): Secret[] {
  const out = new Map<string, Secret>();
  // It takes flour for a medicine and a flood for an illness. Where the fixed rules see nothing about health, it must be surer.
  const health = healthWords(text).length ? SURE.health : SURE.odd;
  for (const m of marks) {
    const kind = LABELS[m.label];
    if (!kind || m.score < (kind === 'health' ? health : SURE.usual)) continue;
    const value = text.slice(m.start, m.end).replace(/^[^\p{L}\p{N}+(]+|[^\p{L}\p{N})]+$/gu, '').replace(/\s*\n\s*/g, '\n');
    const words = wordsOf(value);
    const sure = m.own === true && m.score >= SURE.own;
    if (!words.length || value.length > 200 || (!sure && (value.length < 2 || words.every(w => ANYONE.has(w))))) continue;
    const usual = NUMBERED.has(kind) ? /[\p{N}@/]/u.test(value) : kind === 'health' || /[\p{Lu}\p{N}]/u.test(value) || !words.every(w => COMMON_WORDS.has(w) || ANYONE.has(w));
    if (!usual && m.score < SURE.odd) continue;
    // Only its distinctive words are hidden alone: "Line" in "Harbour Line" is an ordinary word elsewhere.
    const parts = kind === 'name' || kind === 'organisation' ? bodyParts(text, value) : undefined;
    out.set(`${kind}\0${value}`, { kind, value, ...(parts && { parts }), ...(sure && { sure }) });
  }
  return [...out.values()];
}
