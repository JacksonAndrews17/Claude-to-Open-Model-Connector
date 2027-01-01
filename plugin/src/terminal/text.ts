/** Text made safe and measured for a terminal, where a stray character can move the cursor, hide words or answer for the person. */

export type Style = 'bold' | 'dim' | 'label' | 'warn' | 'head' | 'odd' | 'private' | 'quoted' | 'both' | 'edge';
export interface Span { text: string; style?: Style }
export type Line = Span[];

/** The same characters the page marks (UNSEEN in pages/approval/10-blocks.js). Escape is one of them, so nothing in an answer can command the terminal. */
const RUN = /((?![\n\u00a0 ])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Z}\p{Default_Ignorable_Code_Point}\u2800])\1*/gu;
const LABEL = /(\[(?:(?:name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden) \d+|hidden)\])/;

/** Text with everything unseen turned into a marker the reader can see. Every other word keeps `style`. */
export function visible(value: string, style?: Style): Span[] {
  const s = value.replace(/\r\n/g, '\n').replace(/\t/g, '    '), out: Span[] = [];
  const plain = (text: string) => { if (text) out.push({ text, ...(style && { style }) }) };
  let last = 0;
  for (const m of s.matchAll(RUN)) {
    plain(s.slice(last, m.index));
    const ch = m[1]!, times = m[0].length / ch.length;
    out.push({ text: `<hidden character U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}${times > 1 ? ` x${times}` : ''}>`, style: 'odd' });
    last = m.index + m[0].length;
  }
  plain(s.slice(last));
  return out;
}
/** The same, with labels such as [name 1] set apart. */
export const answerText = (value: string): Span[] =>
  value.split(LABEL).flatMap((part, i): Span[] => i % 2 ? [{ text: part, style: 'label' }] : visible(part));
/** For a name or a label, which has to stay in one piece. */
export const flat = (value: string): Span[] => visible(value.replace(/[\n\t]+/g, ' '));

/**
 * How many columns a character takes, guessed high when unsure. A guess that is too high only breaks
 * a line early. One that is too low would push words off the edge, and the person would approve words they never saw.
 */
export function columns(ch: string): number {
  const c = ch.codePointAt(0)!;
  if (/[\p{Mn}\p{Me}]/u.test(ch)) return 0;
  return c < 0x1100 || (c >= 0x1e00 && c < 0x2070) || (c >= 0x20a0 && c < 0x20d0) ? 1 : 2;
}
export const width = (s: string): number => { let n = 0; for (const ch of s) n += columns(ch); return n };

/** Breaks text into lines no wider than `cols`, plus at most one space, breaking at spaces where it can. No character is dropped. Lines after the first start with `indent` spaces. */
export function wrap(spans: Span[], cols: number, indent = 0): Line[] {
  const lines: Line[] = [];
  const cell = (ch: string, style?: Style) => ({ ch, style, w: columns(ch) });
  let row: ReturnType<typeof cell>[] = [], used = 0;
  const pad = () => { row = Array.from({ length: indent }, () => cell(' ')); used = indent };
  const flush = (cells: typeof row) => {
    const line: Line = [];
    for (const c of cells) { const at = line.at(-1); if (at && at.style === c.style) at.text += c.ch; else line.push({ text: c.ch, ...(c.style && { style: c.style }) }) }
    lines.push(line);
  };
  for (const s of spans) for (const ch of s.text) {
    if (ch === '\n') { flush(row); pad(); continue }
    const c = cell(ch, s.style);
    // A space right at the edge stays on its line, so the next one doesn't start with it. The layout leaves room for that.
    if (used + c.w > (ch === ' ' ? cols + 1 : cols)) {
      let cut = row.length;
      while (cut > indent && row[cut - 1]!.ch !== ' ') cut--;
      if (cut <= indent) cut = row.length; // One long word.
      const rest = row.slice(cut);
      flush(row.slice(0, cut));
      pad(); row.push(...rest); used += rest.reduce((n, x) => n + x.w, 0);
    }
    row.push(c); used += c.w;
  }
  flush(row);
  return lines;
}

const CODES: Record<Style, { plain: string; color?: string }> = {
  bold: { plain: '1' }, dim: { plain: '2' }, label: { plain: '7' }, head: { plain: '1', color: '1;36' }, edge: { plain: '0', color: '36' },
  warn: { plain: '1', color: '1;33' }, odd: { plain: '1;7', color: '1;7;35' }, private: { plain: '7', color: '30;43' }, quoted: { plain: '1;4' }, both: { plain: '1;4;7', color: '1;4;30;43' },
};
/** NO_COLOR takes away the colors only. Bold, underline and reverse stay, because they carry meaning here. */
export const paint = (line: Line, color: boolean): string =>
  line.map(s => s.style ? `\x1b[${(color && CODES[s.style].color) || CODES[s.style].plain}m${s.text}\x1b[0m` : s.text).join('');
export const bare = (line: Line): string => line.map(s => s.text).join('');
