/**
 * Hands useful words back. The main model is asked to list whatever might be private, so it also lists due dates,
 * times, prices and job titles. This looks at each of its finds and lets go of the ones that are plainly nobody's
 * detail by how they are written. It never touches what the fixed rules, the small private-detail model or the
 * person's own words hide: where one of those hides the same words, they stay hidden.
 *
 * Letting go of everyday words in small letters was tried and left out. It gave back almost nothing, and words
 * such as "stroke" and "knee" went with it.
 */
import { healthWords } from './health.ts';
import { locate } from './redact.ts';
import type { Secret, Span } from './redact.ts';

const list = (s: string) => new Set(s.trim().split(/\s+/));
const wordsOf = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const MONTH = '(?:jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|märz|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)';
const WEEKDAY = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?';
const CLOCK = '(?:(?:[01]?\\d|2[0-3])[:.][0-5]\\d(?: ?[ap]\\.?m\\.?)?|(?:1[0-2]|[1-9]) ?[ap]\\.?m\\.?|noon|midday|midnight)';
const DAY = `(?:${WEEKDAY},? )?(?:(?:the )?\\d{1,2}(?:st|nd|rd|th|\\.)?(?: of)? ${MONTH}|${MONTH} \\d{1,2}(?:st|nd|rd|th)?)`;
const only = (...forms: string[]) => new RegExp(`^(?:${forms.join('|')})$`, 'iu');
/** A time of day, alone or as a range. */
const TIME = only(`${CLOCK}(?: ?(?:-|\u2013|to|until|and) ?${CLOCK})?`);
/** A day and month with no year, a weekday, or "the 28th", with a time or not. A date with a year is weighed in redact.ts. */
const DATE = only(`(?:${DAY}|${WEEKDAY}|(?:the )?\\d{1,2}(?:st|nd|rd|th))(?:,? (?:at |by |from )?${CLOCK}|,? a\\.?m\\.?|,? p\\.?m\\.?)?`);
/** No years: those are often an age. */
const LENGTH = only('(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve)(?: ?(?:-|\u2013|to|or) ?\\d{1,3})? ?(?:working |calendar |business )?(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?)');
const MONEY = only('(?:about |approx\\.? )?(?:[£$€₹₦] ?|(?:rs|gbp|usd|eur|aud|cad|inr|ngn|kes)\\.? ?)\\d[\\d,. ]*(?:k|m)?', '\\d[\\d,.]* ?(?:euros?|pounds?|dollars?|rupees|naira|pence|cents)');
const SHARE = only('\\d{1,3}(?:\\.\\d+)? ?(?:%|percent|per cent)');
/** "VAT" and the like, which stand in everybody's papers. */
const LETTERS = list('VAT GST PAYE USD EUR GBP PDF AGM ETA FAQ TBC TBA');

/** A day without a year can be somebody's birthday, and a length of time an age. */
const BIRTH = /(?<!\p{L})(?:birth\p{L}*|bday|b-day|born|dob|d\.o\.b|ages?|aged|(?:years?|yrs?|months?|weeks?|days?)[ -]old|turn(?:s|ed|ing)|anniversar\p{L}*|died|death|passed|married|wedding)(?!\p{L})/iu;
const BIRTHDAYS = /(?<!\p{L})(?:birth\p{L}*|bday|b-day|born|dob|d\.o\.b)(?!\p{L})/iu;
const BABY = /(?<!\p{L})(?:bab(?:y|ies)|newborn|pregnan\p{L}*|midwi\p{L}*|matern\p{L}*|antenatal|trimester|miscarr\p{L}*|bump|expecting)(?!\p{L})/iu;
/** "4.02" can be a flat and "7.30" a time. With a full stop it counts only beside "am" or "pm", or after a word such as "at". */
const DOTTED = /^\d{1,2}\.\d\d$/u, AT = /(?<!\p{L})(?:at|from|by|until|till|before|after|around|about|time)[ \t:]*$/iu;
/** What a line says about a day that was arranged, which a list of birthdays does not. */
const ARRANGED = /(?<!\p{L})(?:due|pay\p{L}*|deadline|by|before|until|from|appointment|booked|visit\p{L}*|meeting|meets?|hearing|review|inspection|starts?|ends?|closes?|opens?|deliver\p{L}*|collect\p{L}*|at)(?!\p{L})/iu;
const ROW = /(?:(?:[|;\t]|,(?! )).*){2}/u;

/** Jobs, as the last word. Whoever heads something, such as a manager or a secretary, is often the only one, so those stay hidden. */
const JOBS = list(`accountant administrator adviser advisor analyst apprentice architect assessor assistant associate auditor bookkeeper bricklayer builder buyer caretaker carer caseworker cashier cleaner clerk conveyancer cook
 coordinator decorator designer developer driver electrician engineer estimator executive gardener handyman inspector installer instructor interpreter investigator janitor joiner labourer laborer lecturer
 librarian lifeguard mechanic mediator officer operative operator paralegal picker planner plasterer plumber porter practitioner programmer receptionist recruiter
 representative researcher roofer scientist steward supervisor surveyor teacher technician trainer translator tutor underwriter waiter waitress warden welder worker`);
/** What may stand before the job. Anything else may be the name of a firm or a place, so the title stays hidden. */
const RANK = list(`senior junior lead trainee regional area general office project property account accounts sales customer service services support site store shop branch practice team line night day shift warehouse kitchen bar
 care family social youth community safety legal finance financial payroll credit claims loans marketing operations production quality technical it hr human resources software data web graphic civil electrical
 mechanical structural maintenance facilities housing lettings estate building construction delivery van lorry bus truck forklift school primary secondary classroom teaching learning membership and of`);

const line = (text: string, p: Span) => { const end = text.indexOf('\n', p.end); return text.slice(text.lastIndexOf('\n', p.start - 1) + 1, end < 0 ? undefined : end) };

/** True when it is a price, time, day or length of time in every place it stands, and nothing around it speaks of a birth. */
function figure(text: string, value: string, at: Span[]): boolean {
  const v = value.replace(/\s+/g, ' ');
  if (MONEY.test(v) || SHARE.test(v)) return true;
  if (TIME.test(v)) return !DOTTED.test(v) || at.every(p => AT.test(text.slice(Math.max(0, p.start - 12), p.start)));
  // In a text about health it may be how long somebody was ill.
  if (LENGTH.test(v)) return !BABY.test(text) && !healthWords(text).length && !at.some(p => BIRTH.test(line(text, p)));
  // A table of birthdays says so once, in its heading. There a day is handed back only where its own line explains it.
  const births = BIRTHDAYS.test(text) || BABY.test(text);
  return DATE.test(v) && at.every(p => { const l = line(text, p); return !BIRTH.test(l) && !BABY.test(l) && (!births || (ARRANGED.test(l) && !ROW.test(l))) });
}
/** A job title of two words or more, such as "Senior Conveyancer". */
function job(value: string): boolean {
  const w = wordsOf(value);
  return /^[\p{L} \t/&-]+$/u.test(value) && w.length > 1 && w.length < 6 && JOBS.has(w.at(-1)!) && w.slice(0, -1).every(x => RANK.has(x) || JOBS.has(x));
}

/** Whether this find of the main model is plainly nobody's detail. */
export function useful(text: string, s: Secret): boolean {
  const value = s.value.trim(), at = locate(text, { kind: 'other', value });
  if (!at.length) return false;
  // What it says about health, and what it calls an ID, may be a reading or a birth date. Only a price is plain there.
  if (s.kind === 'health' || s.kind === 'id') return MONEY.test(value);
  return LETTERS.has(value) || figure(text, value, at) || (s.kind !== 'address' && s.kind !== 'other' && job(value));
}

/** What the main model found, without the useful words. `others` is what every other check found: where one of them overlaps, nothing is handed back. `file` is what an answer is about, which says more about a word than the answer does. */
export function keepUseful(text: string, found: readonly Secret[], others: readonly Secret[] = [], file?: string): Secret[] {
  const places = (t: string) => others.flatMap(s => locate(t, s)), all = [text, ...file === undefined ? [] : [file]].map(t => ({ t, taken: places(t) }));
  const fine = (s: Secret) => all.every(({ t, taken }) => useful(t, s) && !locate(t, { kind: 'other', value: s.value }).some(a => taken.some(b => b.start < a.end && a.start < b.end)));
  return found.flatMap(s => {
    // The model sometimes runs two lines into one find, such as a job title and the email address under it.
    const lines = s.value.split('\n').filter(l => l.trim()), parts = lines.length > 1 && lines.some(l => fine({ ...s, value: l.trim() })) ? lines.map(value => ({ ...s, value: value.trim() })) : [s];
    return parts.filter(p => !fine(p));
  });
}
