/** Which currency a text means. £ and GBP are the same, and a $ can be any of the dollars. */

/** Currencies that share a sign or a name. The sign alone fits each of them. */
const SHARED: [RegExp, string[]][] = [
  [/(?<![\p{L}$])\$|\bdollars?\b/giu, ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'TWD', 'MXN', 'ARS', 'CLP', 'COP', 'UYU', 'BRL', 'JMD', 'TTD', 'BBD', 'BSD', 'BZD', 'FJD', 'NAD', 'XCD']],
  [/£|\bpounds?\b/giu, ['GBP', 'GIP', 'FKP', 'SHP', 'EGP', 'SDG', 'SSP', 'LBP', 'SYP']],
  [/€|\beuros?\b/giu, ['EUR']],
  [/[¥￥]/gu, ['JPY', 'CNY']], [/\byen\b|円/giu, ['JPY']], [/\b(?:yuan|renminbi|RMB)\b|元/giu, ['CNY']],
  [/(?<!\p{L})kr(?!\p{L})|\b(?:kronor|kroner|krone|krona|krónur)(?!\p{L})/giu, ['SEK', 'NOK', 'DKK', 'ISK']],
  [/[₹₨]|(?<!\p{L})Rs(?!\p{L})|\brupees?\b/giu, ['INR', 'PKR', 'LKR', 'NPR', 'MUR', 'SCR']],
  [/\bpesos?\b/giu, ['MXN', 'ARS', 'CLP', 'COP', 'UYU', 'DOP', 'CUP', 'PHP']], [/₱/gu, ['PHP', 'CUP']],
  [/(?<!\p{L})(?:Fr|SFr)(?=\.|\s|\d|$)|\bfrancs?\b|\bFranken\b/gu, ['CHF', 'XOF', 'XAF', 'XPF']],
  [/₺|\b(?:lira|TL)\b/gu, ['TRY']], [/(?<!\p{L})(?:zł|złot\p{L}*|zloty)(?!\p{L})/giu, ['PLN']], [/(?<!\p{L})Kč(?!\p{L})/gu, ['CZK']], [/(?<!\p{L})Ft(?=\.|\s|$)|\bforint\b/gu, ['HUF']], [/(?<!\p{L})lei(?!\p{L})/gu, ['RON', 'MDL']], [/(?<!\p{L})лв/gu, ['BGN']],
  [/₪|\bshekels?\b/giu, ['ILS']], [/[₩￦]|\bwon\b(?=\s*$)/giu, ['KRW', 'KPW']], [/₽|(?<!\p{L})руб/giu, ['RUB']], [/₴|(?<!\p{L})грн/giu, ['UAH']], [/₦|\bnaira\b/giu, ['NGN']], [/₵|\bcedis?\b/giu, ['GHS']], [/฿|\bbaht\b/giu, ['THB']], [/₫/gu, ['VND']], [/₸/gu, ['KZT']], [/₾/gu, ['GEL']],
  [/(?<!\p{L})R(?=\s?\d|\s*$)|\brand\b(?=\s*$)/gu, ['ZAR']],
];
/** Signs and names that mean one currency only. */
const OWN: [RegExp, string][] = [
  [/(?<!\p{L})(?:USD?|U\.S\.)\s?\$|\b(?:US|U\.S\.|American|United States) dollars?\b/giu, 'USD'], [/(?<!\p{L})(?:CAD?|C)\s?\$|\bCanadian dollars?\b/giu, 'CAD'], [/(?<!\p{L})(?:AUD?|A)\s?\$|\bAustralian dollars?\b/giu, 'AUD'],
  [/(?<!\p{L})NZD?\s?\$|\bNew Zealand dollars?\b/giu, 'NZD'], [/(?<!\p{L})HKD?\s?\$|\bHong Kong dollars?\b/giu, 'HKD'], [/(?<!\p{L})(?:SGD?|S)\s?\$|\bSingapore dollars?\b/giu, 'SGD'], [/(?<!\p{L})NT\s?\$/giu, 'TWD'], [/(?<!\p{L})MX\s?\$|\bMexican pesos?\b/giu, 'MXN'], [/(?<!\p{L})R\$|\breais\b/giu, 'BRL'],
  [/\b(?:(?:pounds?|GB) sterling|sterling|British pounds?|GB£)(?!\p{L})/giu, 'GBP'], [/\bEgyptian pounds?\b/giu, 'EGP'], [/\bSwiss francs?\b/giu, 'CHF'], [/\bSwedish kron\p{L}+/giu, 'SEK'], [/\bNorwegian kron\p{L}+/giu, 'NOK'], [/\bDanish kron\p{L}+/giu, 'DKK'], [/\bIndian rupees?\b/giu, 'INR'],
];
const CODES = new Set(Intl.supportedValuesOf('currency'));

export interface Money { /** Named without doubt. */ named: Set<string>; /** Signs that fit several. */ open: string[][]; /** What is left of the text. */ rest: string }
export function moneyIn(text: string): Money {
  const named = new Set<string>(), open: string[][] = [];
  let rest = text.normalize('NFKC').replace(/(?<!\p{L})\p{Lu}{3}(?!\p{L})/gu, w => CODES.has(w) ? (named.add(w), ' ') : w);
  for (const [r, code] of OWN) rest = rest.replace(r, () => { named.add(code); return ' ' });
  for (const [r, fit] of SHARED) { let seen = false; rest = rest.replace(r, () => { seen = true; return ' ' }); if (seen) { if (fit.length === 1) named.add(fit[0]!); else open.push(fit) } }
  return { named, open, rest };
}
export const someMoney = (m: Money): boolean => m.named.size > 0 || m.open.length > 0;
/** Whether what someone wrote can be the money that stands `here`. A sign that fits several is taken as meant, unless the file names another one of them. */
export function fitsMoney(said: Money, here: Money, file: Money): boolean {
  const open = (c: string) => here.open.some(f => f.includes(c) && (file.named.has(c) || !f.some(x => file.named.has(x))));
  return said.named.size ? [...said.named].every(c => here.named.has(c) || open(c)) : said.open.every(f => f.some(c => here.named.has(c)) || here.open.some(g => g.some(c => f.includes(c))));
}
