/**
 * Whether a step gives one row for each file, or as many as there are. A small model that may answer with an empty list
 * does so for files that do hold something, so it is only offered where a file can rightly give nothing.
 */
const ROW = String.raw`(?:rows?|entr(?:y|ies)|records?|lines?|results?|items?|objects?|findings?)`, THING = String.raw`(?:files?|documents?|e-?mails?|messages?|letters?)`;
/** "One row per file", "exactly one entry for the file", "for each message, give one row". "One entry for each donation" is another thing. */
const ONE = [
  new RegExp(String.raw`(?<!\p{L})(?:one|1|a|a single)\s+(?:single\s+|separate\s+)?${ROW}\s+(?:for\s+|per\s+|from\s+|to\s+(?:a|each|every)\s+)(?:each\s+|every\s+|the\s+(?:whole\s+)?|this\s+(?:whole\s+)?|a\s+)?${THING}(?!\p{L})`, 'iu'),
  new RegExp(String.raw`(?<!\p{L})(?:exactly|always|only|just)\s+(?:one|1|a single)\s+${ROW}(?!\p{L})(?!\s+(?:for|per)\s+(?:each|every)(?!\s+${THING}))(?!\s+per\s+(?!${THING}))`, 'iu'),
  new RegExp(String.raw`(?<!\p{L})(?:for|from)\s+(?:each|every)\s+${THING},?\s+(?:\p{L}+\s+){0,2}?(?:exactly\s+|only\s+)?(?:one|1|a single)\s+${ROW}(?!\p{L})(?!\s+(?:for|per)\s)`, 'iu'),
];
/** The task itself says that a file may give nothing. */
const NOTHING = new RegExp(String.raw`(?<!\p{L})(?:(?:an?|the)\s+empty\s+(?:list|answer|result|array)|(?:return|give|answer(?:\s+with)?|report|write|list)\s+(?:nothing|no\s+${ROW})|skip\s+(?:it|(?:the|this|that)\s+${THING})|no\s+${ROW}\s+(?:if|when|for)|one\s+${ROW}\s+or\s+none|(?:zero|none)\s+or\s+(?:one|more))(?!\p{L})|\[\s*\]`, 'iu');

export const mayBeEmpty = (task: string): boolean => NOTHING.test(task);
/** What was set on the step counts. Otherwise the words do, and an empty list that the task asks for wins. */
export const oneRow = (set: 'one' | 'any' | undefined, task: string): boolean => set ? set === 'one' : !mayBeEmpty(task) && ONE.some(r => r.test(task));

const blank = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && /^\s*(?:not stated|none|unknown|n\/a|null|-)?\s*$/i.test(v)) || (Array.isArray(v) && v.every(blank));
/** A row in which nothing was found. */
export const isBlank = (row: Record<string, unknown>): boolean => Object.values(row).every(blank);
/** Rows from the parts of a long file, put together where they don't contradict each other. */
export function merged(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const out: Record<string, unknown> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r)) {
    if (!blank(out[k]) && !blank(v) && JSON.stringify(out[k]) !== JSON.stringify(v)) return rows.filter(x => !isBlank(x));
    if (!(k in out) || blank(out[k])) out[k] = v;
  }
  return rows.length ? [out] : [];
}
/** Fixed sentences, because Claude gets them in an open folder. */
export const NOTHING_FOUND = 'The model found nothing in this file. It can miss things, so look whether that is right.';
