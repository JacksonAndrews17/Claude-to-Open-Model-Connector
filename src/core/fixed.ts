/**
 * Sentences that Halfdoor itself puts in an answer. They hold nothing from a file, so hiding leaves them alone: a model that looks
 * for names can take "Nothing" in "Nothing found." for one. The searches still run on them, or their number would show Claude
 * which files gave nothing. The person's own words are still hidden in them.
 */
export const NOTHING = 'Nothing found.';
export const FIXED = { nothing: NOTHING, no_earlier: 'Nothing earlier about this.', not_among: 'Not among what it was compared with.', expected: 'Expected, and not found.' } as const;

/** Only a whole line, or a whole value, that is exactly one of these. The model is told to say "Nothing found" too, so its last dot may be missing. */
const LINE = new RegExp(`^[ \\t]*(?:[-*\\u2022][ \\t]+)?(?:${[...Object.values(FIXED), NOTHING.slice(0, -1)].map(s => s.replace(/\./g, '\\.')).join('|')})[ \\t]*$`, 'gmu');
export const fixedLines = (text: string): { start: number; end: number }[] => [...text.matchAll(LINE)].map(m => ({ start: m.index, end: m.index + m[0].length }));
export const withoutFixed = (text: string): string => text.replace(LINE, '');
