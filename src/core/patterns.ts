/** Fixed redaction patterns: the first of the two passes. They miss things, so never describe them as anonymizing. */
const PATTERNS: [RegExp, string][] = [
  [/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[email]'],
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, '[account]'],
  [/\b\d{3}-\d{2}-\d{4}\b/g, '[id number]'],
  [/\b(?:\d[ -]?){12,18}\d\b/g, '[account]'],
  [/(?<![\p{L}\p{N}])(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?)?\d{2,6}(?:[ .-]\d{2,6}){1,3}(?![\p{L}\p{N}])/gu, '[phone]'],
  // A short one, such as "(555) 0142". An amount in brackets before another number looks similar, so money, decimals and, unless a word for a phone comes first, years are left alone.
  [/(?<![\p{L}(.,])(?<![\p{N}$£€¥-] ?)\([2-9]\d{2}\)[ .-]?(?!(?:19|20)\d{2}(?!\d))\d{4}(?![\p{L}\p{N}]|[.,]\d| ?[%$£€¥])/gu, '[phone]'],
  [/(?<=(?<!\p{L})(?:tel|telephone|phone|mobile|cell|landline|fax|call|ring|text)\b[^\p{N}\n]{0,12})\([2-9]\d{2}\)[ .-]?\d{4}(?![\p{L}\p{N}]|[.,]\d)/giu, '[phone]'],
  [/\b\d{7,}\b/g, '[number]'],
];
const looksLikeDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{1,2}[.-]\d{1,2}[.-]\d{2,4}$/.test(s);

const counts = (m: string, label: string) => label !== '[phone]' || (!looksLikeDate(m) && m.replace(/\D/g, '').length >= 7);

export const redactPatterns = (s: string): string =>
  PATTERNS.reduce((t, [re, to]) => t.replace(re, m => counts(m, to) ? to : m), s);

/** Where the patterns match. Matches may overlap. */
export const findPatterns = (s: string): { start: number; end: number; label: string }[] =>
  PATTERNS.flatMap(([re, label]) => [...s.matchAll(re)].filter(m => counts(m[0], label))
    .map(m => ({ start: m.index, end: m.index + m[0].length, label })));

/** One line, redacted and cut to fit, for the free text allowed in events and receipts. */
export const safeLine = (s: string, max: number): string => {
  const t = redactPatterns(s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim());
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
