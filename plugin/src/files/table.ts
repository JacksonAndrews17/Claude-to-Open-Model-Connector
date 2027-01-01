/**
 * Tables as Excel and CSV files. What is in the cells comes from people's files and from a model, so
 * nothing in them may run: no cell is ever a formula.
 */
import { LwError } from '../contract/index.ts';
import { esc, HEAD, noteParts, REL, TYPES, zip } from '../private/docx.ts';

/** `mark`: someone should look at this row. */
export interface Table { columns: { title: string; type?: 'text' | 'number' | 'date' | 'yes_no' | undefined }[]; rows: { cells: unknown[]; mark: boolean }[] }

/** What Excel can hold. */
const MOST_CELL = 32_767, MOST_ROWS = 1_048_576, MOST_COLUMNS = 16_384;
/** A number written in full, short enough that Excel keeps every digit. "007" and account numbers stay text. */
const NUMBER = /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,10})?$/;
/** What a spreadsheet takes for the start of a formula, also in the wide forms used in East Asia. */
const STARTS = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u;

/** Any answer as a person would write it in a cell. */
export function plain(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join('; ');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${plain(x)}`).join(', ');
  return String(v).replace(/\r\n?/g, '\n');
}

const digits = (s: string) => s.replace(/\D/g, '').length;
function numberIn(v: unknown, type: Table['columns'][number]['type']): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  return type === 'number' && typeof v === 'string' && NUMBER.test(v.trim()) && digits(v) <= 15 ? Number(v) : undefined;
}

/** A day as Excel counts it. Nothing before March 1900, where Excel has a day that never was. */
function dayNumber(v: unknown): number | undefined {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v.trim())) return undefined;
  const t = Date.parse(`${v.trim()}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v.trim()) return undefined;
  const n = t / 86_400_000 + 25_569;
  return n >= 61 ? n : undefined;
}

/** A `'` in front keeps a spreadsheet from running it. Breaks become " / ", because a program that splits at `;` loses track of the quotes, and each new line or part could then start a cell. */
function csvCell(v: unknown, type: Table['columns'][number]['type']): string {
  const n = numberIn(v, type);
  if (n !== undefined) return String(n);
  let s = plain(v).replace(/\s*\n\s*/g, ' / ');
  if (!/^-(?:\d+(?:\.\d+)?)?$/.test(s)) {
    if (STARTS.test(s)) s = `'${s}`;
    s = s.replace(/([;\t]\s*)(?=[=+\-@＝＋－＠])/g, "$1'");
  }
  return /[",;\t']/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** With the mark at the start that makes Excel read accents properly. */
export function csv(t: Table): Buffer {
  const lines = [t.columns.map(c => csvCell(c.title, 'text')), ...t.rows.map(r => t.columns.map((c, i) => csvCell(r.cells[i], c.type)))];
  return Buffer.from(`\ufeff${lines.map(l => l.join(',')).join('\r\n')}\r\n`);
}

const letters = (n: number): string => n < 26 ? String.fromCharCode(65 + n) : letters(Math.floor(n / 26) - 1) + String.fromCharCode(65 + n % 26);

// Order of the cell styles in STYLES. Add MARKED for a row to look at.
const PLAIN = 0, TEXT = 1, QUOTED = 2, DATE = 3, MARKED = 4, TITLE = 8;
const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const style = (fill: number, kind: number) => `<xf numFmtId="${kind === DATE ? 14 : 0}" fontId="0" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"${kind === QUOTED ? ' quotePrefix="1"' : ''}><alignment vertical="top"${kind === TEXT || kind === QUOTED ? ' wrapText="1"' : ''}/></xf>`;
const solid = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
const STYLES = `${HEAD}<styleSheet xmlns="${SHEET}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
  + `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid('FFFFF0CC')}${solid('FFEDEDED')}</fills>`
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="9">${[0, 2].flatMap(fill => [PLAIN, TEXT, QUOTED, DATE].map(kind => style(fill, kind))).join('')}<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** Excel reads _x0041_ in a cell as the letter A, so text that looks like that is written another way. */
const cellText = (s: string) => esc(s.replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_'));

/** `visible` adds a second sheet with a line of text. `note` goes in the file's properties. */
export function xlsx(t: Table, o: { visible?: string | undefined; note?: string | undefined } = {}): Buffer {
  if (t.rows.length >= MOST_ROWS || t.columns.length > MOST_COLUMNS) throw new LwError('too_large', 'There are too many rows or columns for an Excel sheet. Save it as CSV.');
  const widths = t.columns.map(c => Math.min(c.title.length + 4, 40));
  const text = (ref: string, s: string, kind: number) => {
    if (s.length > MOST_CELL) throw new LwError('too_large', 'One answer is too long for a cell in Excel. Save it as CSV or as a document. Nothing was saved.');
    return `<c r="${ref}" s="${kind}" t="inlineStr"><is><t xml:space="preserve">${cellText(s)}</t></is></c>`;
  };
  const rows = t.rows.map((r, y) => `<row r="${y + 2}">${t.columns.map((c, x) => {
    const v = r.cells[x], ref = `${letters(x)}${y + 2}`, extra = r.mark ? MARKED : 0, n = numberIn(v, c.type), day = c.type === 'date' ? dayNumber(v) : undefined, s = plain(v);
    widths[x] = Math.min(60, Math.max(widths[x]!, ...s.split('\n', 20).map(l => l.length + 2)));
    if (n !== undefined || day !== undefined) return `<c r="${ref}" s="${extra + (day === undefined ? PLAIN : DATE)}"><v>${n ?? day}</v></c>`;
    return s ? text(ref, s, extra + (STARTS.test(s) ? QUOTED : TEXT)) : `<c r="${ref}" s="${extra}"/>`;
  }).join('')}</row>`);
  const last = `${letters(Math.max(t.columns.length - 1, 0))}${t.rows.length + 1}`;
  const sheets = [`${HEAD}<worksheet xmlns="${SHEET}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${widths.map((w, x) => `<col min="${x + 1}" max="${x + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData><row r="1">${t.columns.map((c, x) => text(`${letters(x)}1`, c.title, TITLE)).join('')}</row>${rows.join('')}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`];
  if (o.visible) sheets.push(`${HEAD}<worksheet xmlns="${SHEET}"><cols><col min="1" max="1" width="60" customWidth="1"/></cols><sheetData><row r="1">${text('A1', o.visible, TEXT)}</row></sheetData></worksheet>`);
  const extra = noteParts(o.note), main = `${TYPES}.spreadsheetml`;
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="${main}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${main}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${main}.worksheet+xml"/>`).join('')}${extra.type}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>${extra.rel}</Relationships>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${REL}/styles" Target="styles.xml"/>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    // Excel keeps the filter's range under this name, and may offer to repair a file without it.
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${SHEET}" xmlns:r="${REL}"><sheets>${['Results', 'About'].slice(0, sheets.length).map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
      + `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Results!$A$1:$${last.replace(/\d+/, '$$$&')}</definedName></definedNames></workbook>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, s]),
    ...extra.files,
  ]);
}
