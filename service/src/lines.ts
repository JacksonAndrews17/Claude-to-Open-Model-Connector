/**
 * Splits a document into the lines that can be picked and sent. What is sent is always the document's own words, so
 * no model can change them.
 */
/** A paragraph up to this long stays whole, such as a numbered clause. A longer one is split into sentences. */
export const WHOLE = 320;
const ENTRY = /^\s*(?:[-*•>#]|\d{1,3}[.)]\s|\(?[a-z]\)\s|\[?\d{1,2}[:/.]\d{2}|[^\s:]{1,20}:\s)/;
/** A row of a table, as an Excel sheet or a Markdown table gives it. It is never joined or cut. */
const ROW = /\|.*\|/;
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
      const table = before !== undefined && (ROW.test(l) || ROW.test(before));
      const wrapped = !columns && !table && before !== undefined && !ENTRY.test(l) && before.length > 45 && before.length > longest * .7 && !/[.!?:]\s*$/.test(before) && !before.includes(',,') && (before.match(/,/g)?.length ?? 0) < 4;
      const sameParagraph = !columns && !table && before !== undefined && !ENTRY.test(l) && before.length > 55 && longest < 100 && before.length > longest * .7;
      if (wrapped || sameParagraph) out[out.length - 1] += ` ${l.trim()}`; else out.push(l.trim());
    }
    return out;
  });
}
export function toLines(text: string, whole = WHOLE): string[] {
  return paragraphs(text).map(p => p.replace(/[ \t]+/g, ' ').trim()).filter(p => /[\p{L}\p{N}]/u.test(p))
    .flatMap(p => p.length <= whole || ROW.test(p) ? [p] : (p.match(SENTENCE) ?? [p]).map(s => s.trim()).filter(Boolean));
}

/** What the small model reads to judge one line: the line with a little of what stands before and after it. */
export const around = (lines: readonly string[], i: number): string => [lines[i - 1]?.slice(-160), lines[i], lines[i + 1]?.slice(0, 160)].filter(Boolean).join(' ');

/**
 * For each thing asked, up to EACH lines. After the first SURE_OF, a line must score within NEAR of the best one. Never more
 * than MOST_LINES before lists and tables are completed. Chosen on the six seen sets of questions, see bench/MEASUREMENTS.md.
 */
export const EACH = 5, MOST_LINES = 18, SURE_OF = 2, NEAR = 4;
/**
 * The lines to offer, in the order of the document. `scores` has one row for each thing asked and one number for each line.
 * Every row gets its best line before any row gets its second, so that no part of the question is left out.
 */
export function choose(scores: readonly (readonly number[])[], each = EACH, most = MOST_LINES): number[] {
  const orders = scores.map(s => s.map((_, i) => i).sort((a, b) => s[b]! - s[a]!)), out = new Set<number>();
  for (let n = 0; n < each; n++) for (const [k, o] of orders.entries()) if (o[n] !== undefined && out.size < most && (n < SURE_OF || scores[k]![o[n]!]! > scores[k]![o[0]!]! - NEAR)) out.add(o[n]!);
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
const ITEM = /^\s*(?:[-*•>☐☑✓□]|\[[ x]?\]|\(?\d{1,2}[.)]\s|\(?[a-z]\)\s)/i, LIST = 12;
/** The rest of a short list, with the line that opens it. Half a list of what to bring is a wrong answer. */
export function wholeList(lines: readonly string[], i: number): number[] {
  const item = (n: number) => lines[n] !== undefined && ITEM.test(lines[n]!);
  let from = i, to = i;
  if (!item(i)) { if (!/[:：]\s*$/.test(lines[i]!)) return []; to = i + 1; if (!item(to)) return lines[to] === undefined ? [] : [to]; from = to }
  while (item(from - 1)) from--;
  while (item(to + 1)) to++;
  if (to - from >= LIST) return [];
  if (from > 0 && lines[from - 1]!.length < 200) from--;
  return Array.from({ length: to - from + 1 }, (_, n) => from + n);
}
/** All of a small table once two of its rows were picked, because such a question compares or adds up. */
function smallTable(lines: readonly string[], i: number, picked: ReadonlySet<number>): number[] {
  const n = cells(lines[i]!);
  if (n < 3) return [];
  let from = i, to = i;
  while (from > 0 && cells(lines[from - 1]!) === n) from--;
  while (to + 1 < lines.length && cells(lines[to + 1]!) === n) to++;
  const rows = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  return rows.length <= 16 && rows.filter(r => picked.has(r)).length > 2 ? rows : [];
}
const MESSAGE = /^(?:\[?\d{1,4}[\d/.:, -]*(?:[ap]m)?\]?\s*(?:-\s*)?)?(?:~\s*)?[^:\n]{1,30}?:\s/i;
const WITHIN = /\b(?:within|in the next|no later than|after|from)\b[^.]{0,30}\b(?:days?|weeks?|months?)\b|\b(?:days?|weeks?|months?) (?:of|from) (?:the date|this|receipt)|\b(?:today|tomorrow|yesterday|this week|next week|next month)\b/i;
const DATED = /^(?:date\b.*\d|sent:.*\d|dated\b.*\d|(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,? )?\d{1,2}(?:st|nd|rd|th)? \p{L}{3,9},? \d{4}$|\p{L}{3,9} \d{1,2},? \d{4}$|[^.!?]{0,40}, \d{1,2} \p{L}{3,9} \d{4}$|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$)/iu;
/** What is offered to the person: the chosen lines, with what they need to make sense. */
export function offer(lines: readonly string[], scores: readonly (readonly number[])[], each = EACH, most = MOST_LINES): number[] {
  const first = choose(scores, each, most), out = new Set(first), chat = lines.length > 7 && lines.filter(l => MESSAGE.test(l)).length > lines.length * .7;
  for (const i of first) {
    const top = topRow(lines, i); if (top !== undefined) out.add(top);
    for (const n of [...twins(lines, i).slice(0, 30), ...wholeList(lines, i), ...smallTable(lines, i, new Set(first))]) out.add(n);
    // The next message is often the answer.
    if (chat && i + 1 < lines.length) out.add(i + 1);
  }
  // "Within 14 days" means nothing without the date on the letter.
  if ([...out].some(i => WITHIN.test(lines[i]!))) for (const i of lines.flatMap((l, n) => l.length < 80 && DATED.test(l) ? [n] : []).slice(0, 2)) out.add(i);
  return [...out].sort((a, b) => a - b);
}
const NEXT = /(?:[?.;]\s+|,?\s+(?:and|or|but)\s+|,\s+)(?=(?:(?:by|for|from|to|with|until|at|on|in)\s+)?(?:who|whom|whose|what|when|where|why|how|which|is|are|do|does|did|can|could|should|will|was|were|must|have|has)\b)/i;
/**
 * "What does it cost, and who pays?" asks two things, and one of them would take all the places for lines. So the question
 * is looked up whole and each part by itself. Claude names what to look for, and a person who types a question doesn't.
 */
export function inParts(question: string): string[] {
  const parts = question.split(NEXT).map(p => p.trim()).filter(p => /\S\s+\S/.test(p));
  return parts.length > 1 ? [question, ...parts.slice(0, 4)] : [question];
}
/** The lines as they are sent. A gap shows where something was left out. */
export function join(lines: readonly string[], picked: readonly number[]): string {
  return picked.map((i, n) => `${n && picked[n - 1] !== i - 1 ? '[…]\n' : ''}${lines[i]}`).join('\n');
}
export const NOTHING = 'Nothing found.';

/** Where each line stands in the document, so that only the part around it has to be read. `lines` must come from toLines(). */
export function places(text: string, lines: readonly string[]): [start: number, end: number][] {
  const at: number[] = []; let bare = '';
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i]!)) { bare += text[i]; at.push(i) }
  let from = 0;
  return lines.map(l => { const s = l.replace(/\s/g, ''), i = bare.indexOf(s, from); if (i < 0) return [0, text.length]; from = i + s.length; return [at[i]!, at[from - 1]! + 1] });
}
