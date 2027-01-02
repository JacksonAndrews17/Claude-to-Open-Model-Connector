/**
 * Finds the names of companies and other bodies by how they are written, without a model: a capitalised
 * phrase ending in a word such as "Holdings" or "Society", or one that a contract gives a role, such as
 * "(the Supplier)". It also lists the other capitalised phrases, for the model to sort.
 */
export interface NamedBody { value: string; /** Its words that are not also ordinary words in the same text. */ parts: string[] }

/** `near` is the phrase with a few words on either side. */
export interface Phrase extends NamedBody { near: string }

const list = (s: string) => new Set(s.split(/\s+/));
const SPACE = '[ \\t]{1,3}';
const CAP = '\\p{Lu}[\\p{L}\\p{M}\\p{N}\'’.-]{0,40}(?<![.\'’-])';
const RUN = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}'’-])${CAP}(?:${SPACE}(?:(?:and|of|the|for|&|\\+|de|del|la|los|und|et)${SPACE}){0,2}${CAP}){0,8}`, 'gu');

const ENDINGS = 'Holdings?|Group|Syndicate|Society|Guild|Works|Association|Assoc|Foundation|Trust|Trustees|Institut(?:e|ion)|Council|Collective|Co-?operative|Consortium|Corporation|Corp|Company|Co|Enterprises?|'
  + 'Industries|Ventures|Capital|Bank|Mutual|Union|Federation|League|Club|Charity|Church|School|Academy|College|University|Hospital|Hospice|Surgery|Clinic|Pharmacy|Studios?|Agency|Bureau|'
  + 'Consult(?:ing|ancy|ants)|Advisory|Advis[eo]rs|Technologies|Logistics|Foods|Bakery|Brewery|Foundry|Farms?|Builders|Contractors|Motors|Stores|Homes|Estates|Lettings|Chambers|Press|Publishing|Publishers|'
  + 'Partnership|Network|Alliance|Labs|Laboratories|Brothers|Bros|Ltd|Limited|LLP|LLC|Inc|PLC|Plc|plc|CIC|CIO|GmbH|AG|Pty|BV|NV|SARL|SRL|SpA';
const ENDS = new RegExp(`^(?:${ENDINGS})$`, 'u');
/** A whole name that ends the way a company's or other body's does. */
export const BODY_ENDING = new RegExp(`${SPACE}(?:${ENDINGS})$`, 'u');

const ROLES = 'supplier|customer|client|provider|contractor|sub-?contractor|consultant|vendor|purchaser|buyer|seller|landlord|tenant|lessor|lessee|licen[cs]or|licen[cs]ee|employer|employee|lender|borrower|guarantor|'
  + 'company|charity|agent|principal|distributor|manufacturer|recipient|discloser|disclosing party|receiving party|grantor|grantee|funder|partner|publisher|author|owner|operator|hirer|host|organi[sz]er|sponsor|first party|second party|parties';
// "between Anything At All (the Supplier) and something else ("the Customer")". The role gives the name away, however it is written.
const PARTY = new RegExp(`(?<=(?<!\\p{L})(?:between|and|by|with|to|from)\\s{1,3}[*_]{0,3})(?![\\s*_])((?:(?!\\sand\\s|\\sbetween\\s)[^,;:()\\n*_]){2,80})(?=[*_]{0,3}(?:,[^()\\n]{0,160})?\\s{0,2}\\(\\s?(?:(?:hereinafter|hereafter|referred to|known|together|each|as|an?|the|in this agreement)[\\s,]{1,2}){0,6}["“”'‘’*_]{0,3}(?:the\\s)?["“”'‘’*_]{0,3}(?:${ROLES})["“”'‘’*_]{0,3}\\s?\\))`, 'giu');
const BETWEEN = new RegExp(`(?<=(?<!\\p{L})between\\s{1,3}[*_]{0,3})(?:the\\s)?(${RUN.source})`, 'gu');

// Capitalised in paperwork without naming anyone.
const ORDINARY = list('a an the this that these those each every any all no our your their his her its my we you they he she it i and or of for to in on at by with from if when where while as but not both either neither such other '
  + 'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun '
  + 'mr mrs ms miss mx dr prof sir dear yours sincerely faithfully regards hello hi thanks please yes '
  + 'agreement contract party parties services service goods products work term terms schedule annex appendix clause section effective date invoice fee fees price notice order form '
  + 'supplier customer client provider contractor subcontractor consultant vendor purchaser buyer seller landlord tenant lessor lessee licensor licensee employer employee lender borrower guarantor agent principal distributor '
  + 'manufacturer recipient discloser grantor grantee funder partner publisher author owner operator signed name title position');
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (s: string) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Joins a line to the next when it was only wrapped, so a name over two lines is still one name. */
const unwrap = (s: string) => s.replace(/(?<=[^\n]{50})\n(?=[\p{L}\p{N}"“(])/gu, ' ');

function reader(given: string) {
  const text = unwrap(given);
  // A word that the text also writes in small letters is an ordinary word there.
  const small = new Set((text.normalize('NFKD').replace(/\p{M}/gu, '').match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu) ?? []).map(w => w.toLowerCase()));
  const plain = (w: string) => ORDINARY.has(w) || ENDS.test(w[0]!.toUpperCase() + w.slice(1)) || small.has(w);
  const trim = (s: string) => {
    let w = s.trim().split(/\s+/);
    while (w.length && ORDINARY.has(fold(w[0]!))) w = w.slice(1);
    return w.join(' ');
  };
  const body = (value: string): NamedBody => ({ value, parts: wordsOf(value).filter(w => !plain(w)) });
  return { text, plain, trim, body };
}

/** The text read last. Every detail of a long text is weighed against the same one. */
let last: { given: string; read: ReturnType<typeof reader> } | undefined;
const readOnce = (given: string) => (last?.given === given ? last : last = { given, read: reader(given) }).read;

const unique = <T extends NamedBody>(all: T[]): T[] => [...new Map(all.reverse().map(b => [b.value, b])).values()].reverse();

/** The words of a name that are not also ordinary words in this text. */
export const bodyParts = (text: string, value: string): string[] => readOnce(text).body(value).parts;

/** Names that their own form gives away. */
export function namedBodies(given: string): NamedBody[] {
  const { text, trim, body } = reader(given), out: NamedBody[] = [];
  for (const [run] of text.matchAll(RUN)) {
    // "Alder Works and Birch Guild" is one run and two names.
    const whole = trim(run), pieces = whole.split(/\s(?:and|&)\s/u).map(trim), several = pieces.filter(p => BODY_ENDING.test(p)).length > 1;
    for (const piece of new Set(several ? pieces : [whole, ...pieces])) {
      const w = piece.split(/\s+/);
      let end = w.length;
      while (end > 1 && !ENDS.test(w[end - 1]!)) end--;
      if (end < 2) continue;
      const b = body(w.slice(0, end).join(' '));
      if (b.parts.length) out.push(b);
    }
  }
  // A name in small letters has only ordinary words, so only the whole of it is hidden.
  for (const m of text.matchAll(PARTY)) {
    const b = body(trim(m[1]!));
    if (wordsOf(b.value).some(w => !ORDINARY.has(w))) out.push(b);
  }
  for (const m of text.matchAll(BETWEEN)) {
    const b = body(trim(m[1]!));
    if (b.parts.length) out.push(b);
  }
  return unique(out);
}

const MOST_PHRASES = 300;
/** Capitalised phrases that may be names. Single words count only where a capital is not expected and the word is never in small letters. */
export function namePhrases(given: string): Phrase[] {
  const { text, plain, trim, body } = reader(given), out: Phrase[] = [];
  const near = (from: number, to: number) => text.slice(Math.max(0, from - 30), to + 30).replace(/\s+/g, ' ').replace(/"/g, '\'').trim();
  for (const m of text.matchAll(RUN)) {
    const value = trim(m[0]), b = body(value);
    if (!value || !b.parts.length && wordsOf(value).every(w => ORDINARY.has(w))) continue;
    if (!/\s/.test(value)) {
      const before = text.slice(Math.max(0, m.index - 4), m.index);
      if (plain(fold(value)) || value.length < 2 || (value === m[0] && /(?:^|[.!?:]\s{1,3}|\n[\s#>*-]{0,3})$/u.test(before) && !/^\p{Lu}{2}/u.test(value))) continue;
    }
    out.push({ ...b, near: near(m.index, m.index + m[0].length) });
  }
  return unique(out).slice(0, MOST_PHRASES);
}
