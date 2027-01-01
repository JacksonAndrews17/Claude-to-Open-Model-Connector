/**
 * Rules for what the small model misses most: numbers in tables, the end of a card number, and names written in small
 * letters in chats and short emails. Chosen on bench/sets/first and second. They only ever add hiding.
 */
import { COMMON_WORDS } from '../../src/private/common-words.ts';
import type { Secret } from '../../src/private/redact.ts';
import type { Kind } from '../../src/private/types.ts';

const ordinary = (w: string) => COMMON_WORDS.has(w.toLowerCase().replace(/['’]s?$/, ''));
/** A word that is hardly ever anything but a name, a place or a product. */
export const unusual = (w: string): boolean => /^\p{L}[\p{L}\p{M}'’-]+$/u.test(w) && !ordinary(w) && !w.split(/[-'’]/).every(ordinary);

// What a column holds, from its heading.
const COLUMN: [RegExp, Kind][] = [
  [/e-?mail/i, 'email'], [/phone|mobile|(?:^|\W)(?:tel|cell|fax)(?:$|\W)/i, 'phone'],
  [/card|account|acct|iban|sort.?code|bank|routing/i, 'account'], [/user.?name|login|handle/i, 'name'],
  [/birth|(?:^|\W|_)dob(?:$|\W|_)|passport|licen[cs]e|national|insurance|ssn|nhs|(?:^|\W|_)(?:id|ref|reference|mrn|plate)(?:$|\W|_)|(?:customer|client|patient|member|employee|staff|policy|claim|case|invoice|order).?(?:no|number)/i, 'id'],
  [/address|street|post.?code|zip|town|city/i, 'address'],
  [/(?:^|\W|_)(?:name|surname|customer|client|patient|tenant|employee|contact|guest|member|attendee|owner|guardian|parent|pupil|student)(?:$|\W|_)/i, 'name'],
];
/** The cells of one row. Commas inside quotes don't split. */
const cells = (line: string, by: string): string[] => by === ',' ? [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => (m[1] ?? m[2] ?? '').trim()) : line.replace(/^\||\|$/g, '').split(by).map(c => c.trim());
function tables(text: string): Secret[] {
  const out: Secret[] = [], lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) for (const by of ['\t', '|', ';', ',']) {
    const head = cells(lines[i]!, by);
    if (head.length < 3 || head.some(h => h.length > 40 || /\d{3}/.test(h))) continue;
    let end = i + 1;
    while (end < lines.length && lines[end]!.trim() && cells(lines[end]!, by).length === head.length) end++;
    if (end - i < 3) continue;
    const kinds = head.map(h => COLUMN.find(([re]) => re.test(h))?.[1]);
    for (const row of lines.slice(i + 1, end)) cells(row, by).forEach((value, c) => { const kind = kinds[c]; if (kind && value.length > 1 && /[\p{L}\p{N}]/u.test(value) && !ordinary(value)) out.push({ kind, value }) });
    i = end - 1; break;
  }
  return out;
}

const NUMBERS: [RegExp, Kind][] = [
  [/(?<![\p{L}\p{N}])[A-Z]{2,5} \d{2,4}\/\d{3,8}(?![\p{L}\p{N}])/gu, 'id'],
  [/(?<=\b(?:card|account|acct|a\/c)\b[^.\d]{0,24}\b(?:ending|ends|last (?:four|4))\b[^.\d]{0,12})\d{3,5}(?!\d)/giu, 'account'],
  [/(?<=\bending (?:in )?)\d{4}(?!\d)|(?<=[*•xX]{2,} ?)\d{3,5}(?!\d)|(?<=\bcard )\d{4}(?= )/giu, 'account'],
  [/(?<![\d-])\d{2}-\d{2}-\d{2}(?![\d-])/g, 'account'],
[/(?<!\p{L})(?:room|flat|apt|apartment|plot|locker|house no)\.?:?[ \t]{1,2}(?:number |no\.? )?\d{1,4}[a-z]?(?![\p{L}\p{N}])/giu, 'address'],
  [/(?<!\p{L})(?:unit|suite|box|no|number)\.?[ \t](?:number |no\.? )?\d{1,4}[a-z]?(?= *(?:[,;)\n!?]|\.\s|\.?$)| (?:isn|is|has|have|took|said|says|who|which|was)\b)/giu, 'address'],
  [/(?<=(?<!\p{L})(?:key ?safe|door|gate|alarm|entry|access|pass ?code|pin|password|pass ?word)(?: (?:code|number|pin))?(?: is| was|:| -)? {1,2})(?=\S*\d)[^\s,.;]{3,20}/giu, 'code'],
  [/(?<=(?<!\p{L})(?:log-?in|user ?name|user ?id|insta(?:gram)?|github|twitter|tiktok|snapchat|handle|venmo|paypal)(?: is| was|:|,)? {1,2})@?[\p{L}\p{N}][\p{L}\p{N}._-]*[\p{N}._-][\p{L}\p{N}._-]*/giu, 'name'],
  [/(?<![\p{L}\p{N}.@])@[\p{L}\p{N}_](?:[\p{L}\p{N}._-]*[\p{L}\p{N}_])?/gu, 'name'],
];
const INITIAL = /(?<!\p{L})(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof)\.? \p{Lu}\.?(?![\p{L}'’])/gu;
const SPEAKER = /^(?:[[(]?\d{1,4}[\d/.:, -]*(?:[ap]m)?[\])]?\s*(?:-\s*)?)(?:~\s*)?([^:\n\d]{1,30}?)\s*:\s/gimu;
const AFTER = /(?<!\p{L})(?:tell|told|ask|asked|ring|call|text|get|with|about|from|hi|hey|hello|dear|morning|thanks|cheers|oh|and|uncle|aunt|auntie|aunty|cousin|nan|our|for|at|to|is|as in)[ \t]+(\p{Ll}[\p{Ll}\p{M}'’-]{1,14})(?!\p{L})/gimu;
const HELLO = /^(hi|hey|hello|dear|morning|good morning|afternoon)?[ \t]*(\p{L}[\p{L}\p{M}'’-]{1,14})[ \t]*[,!]/gimu;
const BYE = /(?:^|\n)(?:(?:many |with |kind |best |warm )*(?:thanks|thank you|regards|cheers|ta|best|love|sincerely|wishes)[^\n]{0,12}\n+)([^\n]{1,30})(?=\n|$)/giu;

function smallNames(text: string): Secret[] {
  const out = new Set<string>(), speakers = [...text.matchAll(SPEAKER)].map(m => m[1]!.replace(/[^\p{L}\p{M}'’ .-]/gu, '').trim()).filter(Boolean);
  const chat = speakers.length >= 4 && new Set(speakers).size < speakers.length;
  const KIN = /^(?:mum|mom|mam|dad|nan|gran|me|you|admin|system)$/i;
  if (chat) {
    for (const s of speakers) if (!KIN.test(s)) { out.add(s); for (const w of s.split(/\s+/)) if (w.length > 2 && unusual(w)) out.add(w.toLowerCase()) }
    for (const m of text.matchAll(AFTER)) { const w = m[1]!.replace(/['’]s$/, ''); if (unusual(w)) out.add(w) }
  }
  for (const m of text.matchAll(HELLO)) { const w = m[2]!; if (unusual(w) || (m[1] && !/^(?:all|there|team|everyone|everybody|both|folks|sir|sirs|madam|again|guys|class|parents?|parent|customer|tenant|resident|colleagues?|friends?|neighbou?rs?|to|from)$/i.test(w))) out.add(w) }
  for (const m of text.matchAll(BYE)) { const w = m[1]!.trim(); if (/^\p{L}[\p{L}\p{M}'’. -]*$/u.test(w) && w.split(/\s+/).length < 4 && w.split(/\s+/).some(unusual)) out.add(w) }
  for (const m of text.matchAll(INITIAL)) out.add(m[0]);
  return [...out].map(value => ({ kind: 'name', value }));
}
/** A name found anywhere is hidden in small letters too, if it isn't also an everyday word. */
export const inSmallLetters = (names: readonly Secret[]): Secret[] => [...new Set(names.filter(n => n.kind === 'name').flatMap(n => n.value.split(/[\s-]+/)).filter(w => w.length > 2 && /^\p{Lu}/u.test(w) && unusual(w)).map(w => w.toLowerCase()))].map(value => ({ kind: 'name', value }));

const STREET = new RegExp(`(?<!\\p{L})(?:\\p{Lu}[\\p{L}'’-]+ ){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Close|Court|Crescent|Terrace|Place|Square|Gardens|Grove|Mews|Row|Walk|Way|Hill|Green|Park|Boulevard|Blvd)(?!\\p{L})`, 'gu');
/**
 * Places in the text, for what has no shape of its own: one capital letter that stands for a person, and a bare number of
 * four digits or more that is not a year, an amount or a measure. Nobody can tell what such a number is, so it is hidden.
 */
export function loose(text: string): { start: number; end: number; kind: Kind }[] {
  const out: { start: number; end: number; kind: Kind }[] = [], add = (re: RegExp, kind: Kind) => { for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length, kind }) };
  add(/(?<![\p{L}\p{N}.'’&/£$€(-])(?<!(?:[Pp]lan|[Gg]rade|[Cc]lass|[Tt]ype|[Vv]itamin|[Ss]ection|[Aa]ppendix|[Ss]chedule|[Pp]art|[Oo]ption|[Bb]lock|[Hh]epatitis|[Ll]evel|[Gg]roup|[Aa]nnex|[Ee]xhibit|[Cc]ategory|[Ff]orm|[Ww]ard|[Zz]one|[Ss]ize|[Cc]lause|[Ff]igure|[Tt]able|[Ii]tem|[Ll]ot|[Ss]tage|[Gg]ate|[Ss]et|[Tt]eam|[Cc]olumn|[Pp]arty|[Bb]and|°) )[B-HJ-Z]\.?(?![\p{L}\p{N}'’&/=+)-])/gu, 'name');
  add(/(?<![\p{L}\p{N}.])(?:\p{Lu}\. ?){2,3}(?![\p{L}\p{N}])(?<!U\.K\.|U\.S\.|P\.S\.|A\.M\.|P\.M\.|N\.B\.|E\.U\.)/gu, 'name');
  add(/(?<![\p{L}\p{N}£$€.,:/-])(?!(?:19|20)\d\d(?!\d))\d{4,}(?![\p{L}\p{N}%]|[.,:]\d| ?(?:hours?|miles?|metres?|meters?|km|kg|g|mg|ml|kWh|words|people|units|steps|calories|kcal|sq|pounds|dollars|euros|days|copies|pieces|shares|options|per)(?!\p{L}))/giu, 'number');
  add(/(?<![\p{L}\p{N}£$€.,:/-])\d{1,6}\/\d{3,8}(?:\/\d{2,4})?(?![\p{L}\p{N}/])/gu, 'id');
  // Short references such as B17, TPO 114 or #52. Paper sizes, quarters and the like are left alone.
  add(/(?<![\p{L}\p{N}£$€.'’-])(?!(?:A[3-6]|Q[1-4]|H[12]|G[78]|CO2|MP3|MP4|USB|PM|AM|BST|GMT|UTC|EST|PST|GBP|USD|EUR|INR|AUD|CAD|RS|AD|BC|TV|PDF|ISO|COVID|WW[12])(?!\p{L}))[A-Z]{1,4}[ -]?\d{2,4}(?: \d{3,4})*(?![\p{L}\p{N}%]|[.,:]\d)/gu, 'id');
  add(/#\d{1,6}(?!\p{N})/gu, 'id');
  add(/(?<![\p{L}\p{N}])(?:[Nn]o|[Nn]umber)\.? ?\d{1,4}[a-z]?(?![\p{L}\p{N}%]|[.,:]\d| (?:of|more|longer|hours?|days?|weeks?|minutes?)(?!\p{L}))/gu, 'address');
  return out;
}
export const spot = (text: string): Secret[] => [...tables(text), ...[...text.matchAll(STREET)].map(m => ({ kind: 'address' as const, value: m[0] })), ...NUMBERS.flatMap(([re, kind]) => [...text.matchAll(re)].map(m => ({ kind, value: m[0].trim() }))), ...smallNames(text)];
