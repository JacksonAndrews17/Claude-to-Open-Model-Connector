/** Tells a length of time, such as "ten (10) calendar days", from a date. */
const NUMBER = 'a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half|several|few';
const AMOUNT = `(?:\\d{1,4}(?:[.,]\\d{1,2})?|(?:${NUMBER})(?:[ -](?:and[ -])?(?:${NUMBER})){0,4})`;
const LENGTH = new RegExp(`(?<![\\p{L}\\p{N}])${AMOUNT}(?:\\s{0,2}\\(\\s?${AMOUNT}\\s?\\))?[\\s-]{0,2}(?:(?:clear|full|whole|calendar|working|business|consecutive|preceding|further|more)[\\s-]{1,2}){0,2}(?:hour|day|night|week|fortnight|month|quarter|year)s?(?![\\p{L}\\p{N}])`, 'iu');

const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
  + '|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|januar|februar|märz|juni|juli|oktober|dezember';
/** Anything that could be a calendar date. Wide on purpose: a real date must never be dropped. */
const CALENDAR = new RegExp(`(?<!\\p{L})(?:${MONTH})(?!\\p{L})|(?<!\\p{N})\\d{1,4}[./-]\\d{1,2}(?:[./-]\\d{1,4})?(?!\\p{N})|(?<!\\p{N})(?:19|20)\\d\\d(?!\\p{N})|(?<!\\p{L})(?:mon|tues|wednes|thurs|fri|satur|sun)day(?!\\p{L})|\\d(?:st|nd|rd|th)(?!\\p{L})`, 'iu');

/** True when the text gives a length of time and nothing that could be a date. */
export const onlyLength = (s: string): boolean => LENGTH.test(s) && !CALENDAR.test(s);
