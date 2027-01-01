/**
 * Splits a document into the lines that can be picked and sent. What is sent is always the document's own words, so
 * no model can change them.
 */
/** A paragraph up to this long stays whole, such as a numbered clause. A longer one is split into sentences. */
export const WHOLE = 320;
const ENTRY = /^\s*(?:[-*•>#]|\d{1,3}[.)]\s|\(?[a-z]\)\s|\[?\d{1,2}[:/.]\d{2}|[^\s:]{1,20}:\s)/;
const SENTENCE = /.+?(?:(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|No|no|vs|etc|e\.g|i\.e|approx|Ltd|Co|Inc))[.!?]["”’)]?(?=\s+["“(]?[\p{Lu}\p{N}])|$)/gsu;

/** Joins lines that were only wrapped. Lists, forms, chats and tables keep one line each. */
function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n/).flatMap(block => {
    const lines = block.split('\n').filter(l => l.trim()), out: string[] = [];
    const longest = Math.max(...lines.map(l => l.length));
    // Columns lined up with spaces, as in a bank statement.
    const columns = lines.filter(l => /\S {2,}\S/.test(l)).length > lines.length / 3;
    for (const [i, l] of lines.entries()) {
      // A wrapped line nearly fills the width, or stops in the middle of a sentence.
      const before = lines[i - 1];
      const wrapped = !columns && before !== undefined && !ENTRY.test(l) && before.length > 45 && before.length > longest * .7 && !/[.!?:]\s*$/.test(before) && !before.includes(',,') && (before.match(/,/g)?.length ?? 0) < 4;
      const sameParagraph = !columns && before !== undefined && !ENTRY.test(l) && before.length > 55 && longest < 100 && before.length > longest * .7;
      if (wrapped || sameParagraph) out[out.length - 1] += ` ${l.trim()}`; else out.push(l.trim());
    }
    return out;
  });
}
export function toLines(text: string, whole = WHOLE): string[] {
  return paragraphs(text).map(p => p.replace(/[ \t]+/g, ' ').trim()).filter(p => /[\p{L}\p{N}]/u.test(p))
    .flatMap(p => p.length <= whole ? [p] : (p.match(SENTENCE) ?? [p]).map(s => s.trim()).filter(Boolean));
}

/** What the small model reads to judge one line: the line with a little of what stands before and after it. */
export const around = (lines: readonly string[], i: number): string => [lines[i - 1]?.slice(-160), lines[i], lines[i + 1]?.slice(0, 160)].filter(Boolean).join(' ');

/** For each thing asked, this many lines. And never more than this many lines in all. */
export const EACH = 3, MOST_LINES = 15;
/**
 * The lines to offer, in the order of the document. `scores` has one row for each thing asked and one number for each line.
 * Every row gets its best line before any row gets its second, so that no part of the question is left out.
 */
export function choose(scores: readonly (readonly number[])[], each = EACH, most = MOST_LINES): number[] {
  const orders = scores.map(s => s.map((_, i) => i).sort((a, b) => s[b]! - s[a]!)), out = new Set<number>();
  for (let n = 0; n < each; n++) for (const o of orders) if (o[n] !== undefined && out.size < most) out.add(o[n]!);
  return [...out].sort((a, b) => a - b);
}
const cells = (l: string) => l.split(/\||\t|,(?=\S)/).length;
/** Rows that say the same with other figures, as when a statement lists one shop five times. To add them up, Claude needs every one. */
export function twins(lines: readonly string[], i: number): number[] {
  const bare = (l: string) => l.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim().replace(/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}* /u, ''), mine = bare(lines[i]!);
  return mine.length > 5 && /\d/.test(lines[i]!) && lines[i]!.length < 160 ? lines.flatMap((l, n) => n !== i && bare(l) === mine ? [n] : []) : [];
}
/** The top row of the table a line is in, because a row means little without it. */
export function topRow(lines: readonly string[], i: number): number | undefined {
  const n = cells(lines[i]!);
  if (n < 3) return undefined;
  let at = i;
  while (at > 0 && cells(lines[at - 1]!) === n) at--;
  return at === i ? undefined : at;
}
/** What is offered to the person: the chosen lines, with what they need to make sense. */
export function offer(lines: readonly string[], scores: readonly (readonly number[])[]): number[] {
  const out = new Set(choose(scores));
  for (const i of [...out]) { const top = topRow(lines, i); if (top !== undefined) out.add(top); for (const n of twins(lines, i).slice(0, 30)) out.add(n) }
  return [...out].sort((a, b) => a - b);
}
/** The lines as they are sent. A gap shows where something was left out. */
export function join(lines: readonly string[], picked: readonly number[]): string {
  return picked.map((i, n) => `${n && picked[n - 1] !== i - 1 ? '[…]\n' : ''}${lines[i]}`).join('\n');
}
export const NOTHING = 'Nothing found.';
