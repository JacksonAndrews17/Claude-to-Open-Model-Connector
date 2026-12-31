/** Fixed redaction patterns: the first of the two passes. They miss things, so never describe them as anonymizing. */
const PATTERNS: [RegExp, string][] = [
  [/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[email]'],
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, '[account]'],
  [/\b\d{3}-\d{2}-\d{4}\b/g, '[id number]'],
  [/\b(?:\d[ -]?){12,18}\d\b/g, '[account]'],
  [/(?<![\p{L}\p{N}])(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?)?\d{2,5}(?:[ .-]\d{2,5}){1,3}(?![\p{L}\p{N}])/gu, '[phone]'],
  [/\b\d{7,}\b/g, '[number]'],
];
const looksLikeDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{1,2}[.-]\d{1,2}[.-]\d{2,4}$/.test(s);

export const redactPatterns = (s: string): string =>
  PATTERNS.reduce((t, [re, to]) => t.replace(re, m =>
    (to === '[phone]' && (looksLikeDate(m) || m.replace(/\D/g, '').length < 7)) ? m : to), s);

/** One line, redacted and cut to fit, for the free text allowed in events and receipts. */
export const safeLine = (s: string, max: number): string => {
  const t = redactPatterns(s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim());
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
