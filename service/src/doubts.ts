/**
 * What the page asks the person about before anything can be sent: words still readable in the chosen lines that could
 * be private. The small model can't know whether "grace" is a person, but it is rarely blind to it: it gives the word a
 * low score. Those low scores are asked about here, the likeliest first. Never more than MOST, so a detail can still be
 * left out of the questions.
 */
import { healthWords } from '../../src/private/health.ts';
import { LABELS } from '../../src/private/specialist.ts';
import type { Mark } from '../../src/private/specialist.ts';
import type { Group, Piece } from './details.ts';
import { raised, unusual, wordName } from './spot.ts';

export interface Doubt { text: string; about: 'person' | 'place' | 'number' | 'health'; weight: number }
export const MOST = 5;
/** The lowest score the model keeps for this. What it hides by itself starts at SURE in src/private/specialist.ts. */
export const FLOOR = 0.08;

/** Words about health in a thousand characters that make a file one about health. */
const OFTEN = 2;

const ABOUT = { name: 'person', organisation: 'place', address: 'place', account: 'number', id: 'number', health: 'health' } as const;
const GROUP = { person: 'names', place: 'contact', number: 'numbers', health: 'health' } as const;
const fold = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
/** Words that are never worth a question. */
const DULL = new Set(('i me my mine you your yours he him his she her hers it its we us our ours they them their theirs who someone anyone everyone nobody one all both a an the this that these those and or of for to in on at by with from as is was be '
  + 'monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february march april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec today tomorrow yesterday '
  + 'people person everybody team staff group member members customer customers client guest guests children child kids parent parents family friend friends neighbour neighbours neighbor neighbors tenant tenants landlord owner driver manager teacher doctor nurse').split(' '));

const HOME = /(?<!\p{L})(?:house|home|place|cottage|bungalow|flat|apartment|unit|farm|farmhouse|barn|lodge|villa|annexe?|cabin|shop|pub|corner|close|road|street|lane|estate|block|yard)(?!\p{L})/iu;
/** Homes that are described and not named, as in "the corner house" or "the bungalow at the rear", and flats such as 4.02. */
const HOMES = [/(?<!\p{L})(?:the|next door in the|that) (?!(?:whole|same|other|new|old|next|first|last|main|open|public|safe|right|wrong|best|only|full|care|nursing|funeral|holiday|entire|first) (?:house|home|place|flat)(?!\p{L}))(?:[\p{L}'’-]+ ){1,3}(?:house|cottage|bungalow|flat|farm|farmhouse|barn|lodge|villa|annexe?|cabin|place)(?: (?:at|on|by|opposite|behind) the [\p{L}-]+)?(?!\p{L})/giu,
  /(?<!\p{L})the (?:house|cottage|bungalow|flat|barn|lodge|annexe?|cabin) (?:at|on|by|opposite|behind|next to) the [\p{L}-]+(?!\p{L})/giu];
const FLAT = /(?<=(?<!\p{L})(?:flats?|apartments?|apt|unit|in|at|for|no\.?|and) |\()\d{1,2}\.0\d(?![\p{L}\p{N}%]|[.,:/]\d)/giu, FLATS = /(?<!\p{L})(?:flats?|apartments?|stairwell|tenants?|caretaker)(?!\p{L})/iu;

const WHEN = /(?<!\p{L})(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?!\p{L})/iu;
/** An everyday ending, as in "payslips", "billing" or "plumber". Names seldom have one. */
const EVERYDAY = /(?:ings?|ed|ers?|ors?|ies|[^s]s|tion|ment|ness|ly|able|ful|['’]\p{L}+)$/iu;
/** Short capitals that are nobody's initials. */
const SHORT = /^(?:OK|PM|AM|HR|IT|TV|ID|DJ|TBC|TBA|GST|VAT|PIN|PDF|ETA|FYI|ASAP|DIY|RE|REF|NB|PO|QTY|CO|LTD|INC|UK|US|USA|EU|NHS|NDIS|BBQ|CCTV|LED|PAT|MOT|PAYE|PTO|AGM|EGM|CEO|CFO|FAQ|RSVP|DOB|TO|NO|YES|THE|AND|FOR|NOT|ALL|ANY|DUE|NEW|OLD|OUT|OFF|PER|WIFI|USB|MON|TUE|WED|THU|FRI|SAT|SUN|[IVX]+)$/;

/** One capital letter can be a person, as in "R would want me to". I and A are words. */
const LETTER = /^[B-HJ-Z]$/;
/** A capital inside a sentence on a word that needs none, as in "yes, Ally says no". */
const INSIDE = /(?<=\p{Ll}[,;]? )\p{Lu}\p{Ll}{2,9}(?= (?:is|was|has|had|says?|said|will|would|wants?|can|could|did|does|does ?n['’]t|asked|told|thinks?|knows?|went|came|and \p{Lu}))/gu;
const CHAT = /^(?:btw|lol|haha+|omg|idk|tbh|imo|thx|ty|pls|plz|u|ur|r|k|ive|dont|cant|wont|didnt|doesnt|isnt|wasnt|im|ill|youre|theyre|thats|whats|gonna|wanna|gotta|yeah|yep|yup|nah|nope|hmm+|ugh|ffs|wtf|xx+|xo+)$/i;

/** Whether a low score is worth a question. Without this, people would be asked about boilers and padlocks. */
function worth(value: string, about: Doubt['about'], score: number, { health, low }: { health: number; low: boolean }): boolean {
  if (about === 'health') return score >= health;
  if (WHEN.test(value) && !wordName(value)) return false;
  if (about === 'number') return /\p{L}/u.test(value) && /\p{N}/u.test(value);
  const words = value.split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
  const name = words.some(w => {
    if (/^\p{Lu}{2,3}$/u.test(w)) return !SHORT.test(w);
    if (wordName(w)) return low || /^\p{Lu}/u.test(w);
    if (/^\p{Ll}/u.test(w)) return low && !SHORT.test(w.toUpperCase()) && !CHAT.test(w) && unusual(w) && w.length < 9 && !EVERYDAY.test(w);
    return unusual(w) && !/^\p{Lu}+$/u.test(w) && !EVERYDAY.test(w);
  });
  return name || (about === 'place' && HOME.test(value) && words.length > 1 && (low || (/\p{Lu}|\p{N}/u.test(value) && /\p{Ll}/u.test(value))));
}

/** A document that is largely about somebody's health. The page then says that it is weak at that. */
export const healthy = (text: string): boolean => 1000 * healthWords(text).length / Math.max(1000, text.length) >= OFTEN;

/** `list` is what the page shows for the chosen lines, `marks` what the model said about the document `text`. What the person chose not to hide is not asked about. */
export function doubts(list: readonly Piece[], text: string, marks: readonly Mark[], groups: ReadonlySet<Group>, most = MOST): Doubt[] {
  const seen = list.map(p => p.key ? '\u0000' : p.text).join(''), flat = ` ${seen.split('\u0000').map(fold).join(' \u0000 ')} `, all = new Map<string, Doubt>();
  // Only a file that is largely about somebody's health gets questions about it, or people would be asked about boilers. In small letters throughout, a name has no capital.
  const often = 1000 * healthWords(text).length / Math.max(1000, text.length), doc = { health: often >= OFTEN ? .15 : often >= OFTEN / 2 ? .4 : 1, low: raised(text) !== undefined };
  const add = (value: string, about: Doubt['about'], weight: number) => {
    const key = fold(value), words = key.split(' ');
    if (!key || (value.length < 2 && !LETTER.test(value)) || value.length > 80 || !flat.includes(` ${key} `) || words.every(w => DULL.has(w))) return;
    if (weight > (all.get(key)?.weight ?? 0)) all.set(key, { text: value, about, weight });
  };
  for (const m of marks) {
    const kind = LABELS[m.label];
    const value = text.slice(m.start, m.end).replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    // Initials such as GP are sometimes taken for an illness.
    const about = !kind ? undefined : /^\p{Lu}{2,3}$/u.test(value) ? 'person' : ABOUT[kind as keyof typeof ABOUT];
    // A health detail can wait behind a name, because many more of them are doubtful.
    if (about && groups.has(GROUP[about]) && worth(value, about, m.score, doc)) add(value, about, m.score + (about === 'health' ? 0 : .2));
  }
  if (groups.has('names')) {
    for (const m of seen.matchAll(/(?<![\p{L}\p{N}'’.&/+-])[B-HJ-Z](?= (?:is|was|has|had|says?|said|would|will|wants?|about|and|to|for|at|on)(?!\p{L}))/gu)) add(m[0], 'person', .6);
    for (const m of seen.matchAll(INSIDE)) if (!WHEN.test(m[0])) add(m[0], 'person', .45);
  }
  if (groups.has('contact')) for (const re of HOMES) for (const m of seen.matchAll(re)) add(m[0], 'place', .5);
  if (groups.has('contact') && FLATS.test(text)) for (const m of seen.matchAll(FLAT)) add(m[0], 'place', .5);
  const out: Doubt[] = [];
  // A longer wording of something already asked adds nothing, and the other way round.
  for (const [key, d] of [...all].sort((a, b) => b[1].weight - a[1].weight)) if (out.length < most && !out.some(o => ` ${fold(o.text)} `.includes(` ${key} `) || ` ${key} `.includes(` ${fold(o.text)} `))) out.push(d);
  return out;
}

/** The words around a doubt, so the person can judge it: before, the words themselves, and after. `sent` is the text with its labels. */
export function inPlace(sent: string, what: string, room = 45): [before: string, it: string, after: string] {
  const m = new RegExp(`(?<![\\p{L}\\p{N}])${fold(what).split(' ').join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`, 'iu').exec(sent);
  if (!m) return ['', what, ''];
  const start = sent.lastIndexOf('\n', m.index - 1) + 1, stop = sent.indexOf('\n', m.index + m[0].length), end = stop < 0 ? sent.length : stop;
  const from = m.index - start > room ? sent.indexOf(' ', m.index - room) + 1 || m.index : start, to = end - m.index - m[0].length > room ? sent.lastIndexOf(' ', m.index + m[0].length + room) : end;
  return [(from > start ? '… ' : '') + sent.slice(Math.min(from, m.index), m.index), m[0], sent.slice(m.index + m[0].length, Math.max(to, m.index + m[0].length)) + (to < end ? ' …' : '')];
}
