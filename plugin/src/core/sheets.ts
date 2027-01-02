/**
 * Excel sheets as plain text. Shared with the browser version, so nothing from Node is used here. Cells are shown
 * roughly as Excel shows them, because a bare 45352 or 0.125 would mislead a model.
 * Hidden rows and columns are read. Comments and charts are not.
 */
import { all, elements, kid, xml } from './xml.ts';
import type { El } from './xml.ts';

const MAX_TEXT = 5 * 1024 * 1024;
const MAX_COLUMN = 16384;
/** Long sheets get cut into parts later, and a part without column names means little. */
const REPEAT_EVERY = 40;

// ---------- Number formats ----------

type Show = (n: number) => string;

/** Codes that Excel leaves out of the file. Money ids carry no symbol here, because it
 * depends on the computer that made the file, and a wrong currency is worse than none. */
const BUILT_IN: Record<number, string> = {
  9: '0%', 10: '0.00%',
  14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM',
  20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0',
  // Dates in East Asian versions of Excel.
  ...Object.fromEntries([27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58].map(id => [id, 'yyyy-mm-dd'])),
};

/** Drops the noise of binary fractions, as in 0.1 + 0.2. */
const clean = (n: number) => String(Number(n.toPrecision(15)));
const two = (n: number) => String(n).padStart(2, '0');
const CURRENCY = /[$£€¥₹₩₽₺₪฿₫₴₦]|\b(?:USD|EUR|GBP|CHF|JPY|CNY|CAD|AUD|NZD|SEK|NOK|DKK|PLN|INR|ZAR)\b|zł/;

function formatter(code: string, date1904: boolean): Show {
  // Only the first section is looked at. Quoted and escaped text is kept apart from the codes.
  const tokens: { text: string; code: boolean }[] = [];
  let bare = '';
  let symbol = '';
  let elapsed = '';
  for (const [, quoted, escaped, bracket, end, char] of code.matchAll(/"([^"]*)"|\\(.)|[_*].|\[([^\]]*)\]|(;)|(AM\/PM|A\/P|General|.)/gis)) {
    if (end) break;
    if (quoted !== undefined || escaped !== undefined) tokens.push({ text: quoted ?? escaped!, code: false });
    else if (bracket !== undefined) {
      if (/^(h+|m+|s+)$/i.test(bracket)) elapsed = bracket[0]!.toLowerCase();
      // [$£-809] carries a symbol, [$-409] only a locale, [Red] only a colour.
      else if (bracket[0] === '$') symbol ||= bracket.slice(1).split('-')[0]!;
    } else if (char !== undefined && !/^(AM\/PM|A\/P|General)$/i.test(char)) {
      tokens.push({ text: char, code: true });
      bare += char.toLowerCase();
    }
  }

  if (elapsed || /[ymdhs]/.test(bare)) return dates(bare, elapsed, date1904);
  if (bare.includes('%')) return n => `${clean(n * 100)}%`;

  symbol ||= tokens.map(t => t.text).join('').match(CURRENCY)?.[0] ?? '';
  if (symbol) {
    const decimals = /\.([0#?]+)/.exec(bare)?.[1]!.length;
    const gap = /\p{L}$/u.test(symbol) ? ' ' : '';
    return n => {
      const shown = decimals ? Math.abs(n).toFixed(Math.min(decimals, 20)) : clean(Math.abs(n));
      return `${n < 0 && /[1-9]/.test(shown) ? '-' : ''}${symbol}${gap}${shown}`;
    };
  }

  // Postcodes, phone and account numbers: 00000, 00-00-00, "ID-"0000.
  const zeros = bare.split('0').length - 1;
  if (zeros < 2 || /[.,e?/@]/.test(bare)) return clean;
  const slot = (t: { text: string; code: boolean }) => t.code && (t.text === '0' || t.text === '#');
  const first = tokens.findIndex(slot);
  return n => {
    if (!Number.isSafeInteger(n) || n < 0) return clean(n);
    const digits = String(n).padStart(zeros, '0').split('');
    let out = '';
    for (let i = tokens.length - 1; i >= 0; i--) {
      const t = tokens[i]!;
      out = (slot(t) ? (digits.pop() ?? '') : t.text) + out;
      if (i === first) out = digits.splice(0).join('') + out;
    }
    return out.trim();
  };
}

function dates(bare: string, elapsed: string, date1904: boolean): Show {
  const time = /[hs]/.test(bare);
  const day = /[yd]/.test(bare) || (!time && bare.includes('m'));
  // mm:ss shown as HH:MM would lose nearly all of a short time.
  const short = !day && bare.includes('s') && !bare.includes('h');
  return n => {
    const seconds = Math.round(Math.abs(n) * 86400);
    const minutes = Math.floor(seconds / 60);
    const sign = n < 0 && seconds ? '-' : '';
    if (elapsed === 's') return `${sign}${seconds}`;
    if (elapsed === 'm' || (short && !elapsed)) return `${sign}${minutes}:${two(seconds % 60)}`;
    if (elapsed) return `${sign}${Math.floor(minutes / 60)}:${two(minutes % 60)}`;
    // Excel has no dates before its start or after the year 9999.
    if (n < 0 || n >= 2958466) return clean(n);
    const clock = `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;
    if (!day) return clock;
    const serial = Math.floor(seconds / 86400);
    // Excel believes in 29 February 1900, so earlier days are one off from the rest.
    const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    const date = !date1904 && serial === 60 ? '1900-02-29' : new Date(start + serial * 86_400_000).toISOString().slice(0, 10);
    return time ? `${date} ${clock}` : date;
  };
}

// ---------- Cells ----------

/** Text of a shared or inline string. Phonetic guides (rPh) are left out. */
const rich = (e: El | undefined): string => elements(e).map(k =>
  k.name === 't' ? k.kids.filter(x => typeof x === 'string').join('') : k.name === 'r' ? rich(k) : '').join('');
const plain = (e: El | undefined) => e?.kids.filter(x => typeof x === 'string').join('');
/** Excel writes some characters as _x000D_. */
const unescape = (s: string) => s.replace(/_x([0-9a-fA-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
const oneLine = (s: string) => s.replace(/\r\n?|\n/g, ' / ');

/** The column in a reference such as BC12, counting from 1. */
function column(ref: string): number {
  const letters = /^([A-Z]{1,3})[0-9]+$/i.exec(ref)?.[1]?.toUpperCase();
  let n = 0;
  for (const c of letters ?? '') n = n * 26 + c.charCodeAt(0) - 64;
  if (!n || n > MAX_COLUMN) throw new Error('bad cell reference');
  return n;
}

/** A path inside the zip, with any ../ worked out. */
function join(...parts: string[]): string {
  const out: string[] = [];
  for (const p of parts.join('/').split('/')) {
    if (p === '..' && out.length && out.at(-1) !== '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

/**
 * `part` gives one file of the workbook's zip, already unpacked. With `even`, each table's rows all get the same number of
 * cells, an empty row ends a table and column names aren't repeated. The browser version finds columns of names that way.
 */
export function workbook(part: (name: string) => Uint8Array | undefined, even = false): string {
  const read = (name: string) => { const data = part(name); return data && xml(data); };
  const relations = (name: string) => all(kid(read(name), 'Relationships'), 'Relationship');
  const main = relations('_rels/.rels').find(r => r.attrs.Type?.endsWith('/officeDocument'))?.attrs.Target?.replace(/^\//, '') ?? 'xl/workbook.xml';
  const cut = main.lastIndexOf('/') + 1, dir = main.slice(0, cut);
  const rels = relations(join(dir, '_rels', `${main.slice(cut)}.rels`));
  const path = (target: string) => target.startsWith('/') ? target.slice(1) : join(dir, target);
  const related = (kind: string) => {
    const target = rels.find(r => r.attrs.Type?.endsWith(`/${kind}`))?.attrs.Target;
    return target ? read(path(target)) : undefined;
  };

  const book = kid(read(main), 'workbook');
  if (!kid(book, 'sheets')) throw new Error('not an Excel workbook');
  const date1904 = ['1', 'true'].includes(kid(book, 'workbookPr')?.attrs.date1904!);
  const strings = all(kid(related('sharedStrings'), 'sst'), 'si').map(rich);

  const styles = kid(related('styles'), 'styleSheet');
  const codes = new Map(all(kid(styles, 'numFmts'), 'numFmt').map(f => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? '']));
  const byId = new Map<number, Show>();
  const formats = all(kid(styles, 'cellXfs'), 'xf').map(xf => {
    const id = Number(xf.attrs.numFmtId ?? 0);
    let show = byId.get(id);
    if (!show) byId.set(id, show = formatter(codes.get(id) ?? BUILT_IN[id] ?? '', date1904));
    return show;
  });

  function value(c: El): string {
    const type = c.attrs.t ?? 'n';
    if (type === 'inlineStr') return unescape(rich(kid(c, 'is')));
    const v = plain(kid(c, 'v'));
    // Some writers leave an empty value where a formula was never run.
    if (v === undefined || (v === '' && type !== 'str')) return kid(c, 'f') ? '[formula not calculated]' : '';
    if (type === 's') {
      const s = strings[Number(v)];
      if (s === undefined) throw new Error('missing shared string');
      return unescape(s);
    }
    if (type === 'str') return unescape(v);
    if (type === 'b') return v === '1' || v === 'true' ? 'TRUE' : 'FALSE';
    if (type === 'e') return v;
    if (type === 'd') return v.replace(/T00:00(:00(\.0+)?)?Z?$/, '').replace(/T(\d\d:\d\d).*$/, ' $1');
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error('bad number');
    return (formats[Number(c.attrs.s ?? 0)] ?? clean)(n);
  }

  let size = 0;
  let found = false;
  const sheets: string[] = [];

  function sheet(name: string, root: El): string {
    const rows: [column: number, text: string][][] = [];
    const starts = new Set([0]);
    let left = MAX_COLUMN;
    let below = 0;
    for (const row of all(kid(root, 'sheetData'), 'row')) {
      const number = Number(row.attrs.r ?? below + 1);
      if (number !== below + 1) starts.add(rows.length);
      below = number;
      const cells: [number, string][] = [];
      let at = 0;
      for (const c of all(row, 'c')) {
        at = c.attrs.r === undefined ? at + 1 : column(c.attrs.r);
        if (at > MAX_COLUMN) throw new Error('too many columns');
        const text = value(c);
        if (!text.trim()) continue;
        cells.push([at, even ? oneLine(text).replaceAll('|', '/') : oneLine(text)]);
        left = Math.min(left, at);
      }
      if (cells.length) rows.push(cells);
      else starts.add(rows.length);
    }

    const lines: string[] = [];
    // Counted line by line, so that a few far-apart cells cannot fill the memory.
    const add = (line: string) => {
      if ((size += line.length + 1) > MAX_TEXT) throw new Error('too much text');
      lines.push(line);
    };
    add(name);
    if (even) {
      const order = [...starts].sort((a, b) => a - b);
      order.forEach((from, n) => {
        const table = rows.slice(from, order[n + 1]);
        if (!table.length) return;
        const first = Math.min(...table.map(cells => cells[0]![0]));
        const last = Math.max(...table.map(cells => cells.at(-1)![0]));
        add('');
        let titles = true;
        for (const cells of table) {
          // A title above the column names fills few of the columns, and isn't part of the table.
          if (titles && cells.length * 2 < last - first + 1) { add(cells.map(([, text]) => text).join(' | ')); continue; }
          titles = false;
          const row = new Map(cells);
          add(Array.from({ length: last - first + 1 }, (_, c) => row.get(first + c) ?? '').join(' | '));
        }
      });
      if (rows.length) found = true;
      return lines.join('\n');
    }
    let header = '';
    rows.forEach((cells, i) => {
      const out: string[] = [];
      for (const [at, text] of cells) {
        while (out.length < at - left) out.push('');
        out[at - left] = text;
      }
      const line = out.join(' | ');
      if (i === 0) header = line;
      else if (i > 1 && (i - 1) % REPEAT_EVERY === 0) add(`[Columns: ${header}]`);
      add(line);
    });
    if (rows.length) found = true;
    return lines.join('\n');
  }

  for (const s of all(kid(book, 'sheets'), 'sheet')) {
    const rel = rels.find(r => r.attrs.Id === s.attrs.id);
    if (!rel?.attrs.Target) throw new Error('missing sheet');
    // Chart sheets and old macro sheets hold no cells to read.
    if (!rel.attrs.Type?.endsWith('/worksheet')) continue;
    const root = kid(read(path(rel.attrs.Target)), 'worksheet');
    if (!root) throw new Error('missing sheet');
    const hidden = ['hidden', 'veryHidden'].includes(s.attrs.state!) ? ' (hidden)' : '';
    sheets.push(sheet(`## Sheet: ${oneLine(s.attrs.name ?? '')}${hidden}`, root));
  }
  return found ? sheets.join('\n\n') : '';
}
