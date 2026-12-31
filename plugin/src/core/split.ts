/** Careful guess at tokens: 3 characters each for plain text, 1 each for anything else. Real counts are usually lower. */
export const tokens = (s: string): number => {
  let other = 0;
  for (const ch of s) if (ch.codePointAt(0)! > 0x7f) other++;
  return Math.ceil((s.length - other) / 3) + other;
};

export interface Budget { answer: number; text: number }
export const budget = (context: number, fixed: string): Budget => {
  const answer = Math.min(2048, Math.floor(context / 4));
  return { answer, text: context - answer - tokens(fixed) - 64 };
};

/** Cuts text into parts of at most `max` tokens, at a blank line, line end or space where it can, with a small overlap. */
export function split(text: string, max: number): [number, number][] {
  const parts: [number, number][] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + max * 3);
    while (tokens(text.slice(at, end)) > max) end = at + Math.max(1, Math.floor((end - at) * 0.8));
    if (end < text.length) {
      const floor = at + Math.floor((end - at) / 2);
      for (const mark of ['\n\n', '\n', ' ']) {
        const i = text.lastIndexOf(mark, end);
        if (i > floor) { end = i + mark.length; break }
      }
    }
    parts.push([at, end]);
    if (end >= text.length) break;
    at = Math.max(at + 1, end - Math.min(200, Math.floor((end - at) / 10)));
  }
  return parts;
}
