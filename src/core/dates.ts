/** Tells a length of time, such as "ten (10) calendar days", from a date. */
import { NOTHING } from './fixed.ts';
const NUMBER = 'a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half|several|few';
const AMOUNT = `(?:\\d{1,4}(?:[.,]\\d{1,2})?|(?:${NUMBER})(?:[ -](?:and[ -])?(?:${NUMBER})){0,4})`;
const LENGTH = new RegExp(`(?<![\\p{L}\\p{N}])${AMOUNT}(?:\\s{0,2}\\(\\s?${AMOUNT}\\s?\\))?[\\s-]{0,2}(?:(?:clear|full|whole|calendar|working|business|consecutive|preceding|further|more)[\\s-]{1,2}){0,2}(?:hour|day|night|week|fortnight|month|quarter|year)s?(?![\\p{L}\\p{N}])`, 'iu');

const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
  + '|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|januar|februar|märz|juni|juli|oktober|dezember';
/** Anything that could be a calendar date. Wide on purpose: a real date must never be dropped. */
const CALENDAR = new RegExp(`(?<!\\p{L})(?:${MONTH})(?!\\p{L})|(?<!\\p{N})\\d{1,4}[./-]\\d{1,2}(?:[./-]\\d{1,4})?(?!\\p{N})|(?<!\\p{N})(?:19|20)\\d\\d(?!\\p{N})|(?<!\\p{L})(?:mon|tues|wednes|thurs|fri|satur|sun)day(?!\\p{L})|\\d(?:st|nd|rd|th)(?!\\p{L})`, 'iu');

/** True when the text gives a length of time and nothing that could be a date. */
export const onlyLength = (s: string): boolean => LENGTH.test(s) && !CALENDAR.test(s);

/** Words with which an instruction speaks of lengths of time. */
const LENGTHS = '(?:periods?|durations?|lengths? of time|time ?spans?|time limits?|intervals?)(?!\\p{L})';
const NOT = '(?:\\bnot|n[\'\u2019]t|\\bnever)';
/** An instruction that asks for dates and says to leave lengths of time out. Small models do not keep to it by themselves. */
const NO_LENGTHS = [
  /(?<!\p{L})(?:not?|never|don['’]t|without|exclud\w*|leave out|leaving out|ignor\w*|skip|omit)(?!\p{L})[^.;\n]{0,60}(?<!\p{L})(?:periods?|durations?|lengths? of time|time ?spans?|time limits?|intervals?)(?!\p{L})/iu,
  // The other way round: "notice periods are not dates", "if it is a length of time, do not list it".
  new RegExp(`(?<!\\p{L})${LENGTHS}[^.;\\n]{0,80}?(?:(?:is|are|do|does)\\s?${NOT}\\s(?:a\\s)?(?:dates?|calendar|count|belong)|${NOT}\\s(?:list|include|copy|count|give|return|add|write)(?:\\s(?:it|them|those|these|that|as dates?))?\\s*(?:[.;,)\\n]|$))`, 'iu'),
];
/** Or asks for nothing but dates, and never speaks of lengths of time. */
const ONLY_DATES = /(?<!\p{L})(?:(?:only|just)\s(?:[\p{L}'’]+\s){0,3}dates?|dates? only(?!\s(?:if|when|where|once|as))|calendar dates?)(?!\p{L})/iu, ANY_LENGTH = new RegExp(`(?<!\\p{L})(?:${LENGTHS}|(?:how much|amount of) notice|notice (?:needed|required|to give)|deadlines?|terms?(?!\\p{L}))`, 'iu');
/** Whether the words rule out lengths of time where a date belongs. */
export const rulesOut = (words: string): boolean => { const w = words.replace(/\b(?:e\.g|i\.e)\./gi, ' '); return NO_LENGTHS.some(r => r.test(w)) || (ONLY_DATES.test(w) && !ANY_LENGTH.test(w)) };

/** A job that wants a list of dates, and nothing beside them but what each is for. */
const ASKS_DATES = /(?<!\p{L})(?:(?:list|find|copy|extract|give|show|get|return|pick|pull|write|collect|what|which|tell)(?:\s(?:out|down|up|me|us|only|just|the|all|every|each|any|of|calendar|real|actual|specific|exact|full|important|key|main|single|are|is)){0,7}\sdates?|^\W*(?:only|just)?\s*(?:the\s)?(?:calendar\s)?dates? only|^\W*(?:only|just)\s(?:the\s)?(?:calendar\s)?dates?)(?!\p{L})/imu;
/** Anything else it asks for. Then a line with a length of time may hold that too. */
const ASKS_MORE = /(?<!\p{L})(?:also|then|summar\w*|amounts?|totals?|part(?:y|ies)|(?:and|or|plus|with)(?!\s(?:what|when|why|where|how|nothing|not?|don|leave|ignore|skip|exclude|omit|one|each|never))(?=\s))(?!\p{L})/iu;
const asksOnlyDates = (instruction: string) => ASKS_DATES.test(instruction) && rulesOut(instruction) && !ASKS_MORE.test(instruction.replace(NO_LENGTHS[0]!, ' ').replace(/(?:without|no) names/gi, ' '));

/** Nothing but figures, such as "10, 25, 60". A small model gives the numbers of notice periods like that. */
const figures = (line: string) => /^[\s\d.,;()&*•-]+$/.test(line) && /\d/.test(line);
/**
 * An answer in words without the lengths of time in it, where the job asks for dates and nothing else. A line with anything in it
 * that could be a date stays, and so does one that is neither, such as "on signature".
 */
export function datesInWords(text: string, instruction: string): string {
  if (!asksOnlyDates(instruction)) return text;
  const lines = text.split('\n'), dated = CALENDAR.test(text);
  const left = lines.flatMap(line => {
    if (!line.trim()) return [line];
    if (onlyLength(line) || (!dated && figures(line))) return [];
    const parts = line.split(/(\s*[;,]\s*)/), said = parts.filter((_, k) => k % 2 === 0);
    // Only in a plain list. In a sentence a comma joins what belongs together.
    if (said.length < 2 || !said.some(onlyLength) || said.some(x => x.trim().split(/\s+/).length > 5)) return [line];
    return [parts.reduce((out, x, k) => k % 2 || onlyLength(x) ? out : out ? out + (parts[k - 1] ?? '') + x : x, '')];
  });
  if (left.join('\n') === text) return text;
  // A heading over a list that is gone says nothing.
  return left.some(l => l.trim() && !/:\W*$/.test(l)) ? left.join('\n').trim() : NOTHING;
}
