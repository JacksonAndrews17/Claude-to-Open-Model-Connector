/** Mail to plain text. mailText and htmlText are pure, so live mail can use them too. */
import { decompressRTF } from '@kenjiuno/decompressrtf';
import { MsgReader } from '@kenjiuno/msgreader';
import PostalMime from 'postal-mime';
import type { Address } from 'postal-mime';

export interface Mail {
  from?: string; to?: string; cc?: string; bcc?: string; date?: string; subject?: string;
  text?: string; html?: string; attachments: string[];
}

const MAX_TEXT = 5 * 1024 * 1024;

// A header must not be able to pretend to be another header or the body.
const oneLine = (s: string) => s.replace(/[\x00-\x20\x7f-\x9f\u2028\u2029]+/g, ' ').trim();
/** Anything other than spaces and the invisible padding that mail senders use. */
const hasContent = (s: string | undefined): s is string => !!s && /[^\s\u00ad\u034f\u200b-\u200f\u2060\ufeff\0]/.test(s);

/** `Name <address>`, or whichever of the two there is. */
export function mailAddress(name?: string, address?: string): string {
  const n = oneLine(name ?? '');
  const a = oneLine(address ?? '');
  if (!a || !n || n === a) return a || n;
  // A comma in a name would read as two people.
  return `${/[,;<>]/.test(n) ? `"${n.replaceAll('"', "'")}"` : n} <${a}>`;
}

export function mailText(m: Mail): string {
  const head = ([['From', m.from], ['To', m.to], ['Cc', m.cc], ['Bcc', m.bcc], ['Date', m.date], ['Subject', m.subject]] as const)
    .flatMap(([k, v]) => v && oneLine(v) ? [`${k}: ${oneLine(v)}`] : []);
  const body = hasContent(m.text) ? m.text.replace(/\r\n?/g, '\n').replaceAll('\0', '').trim() : m.html ? htmlText(m.html) : '';
  const rest = [...(body ? [body] : []), ...m.attachments.map(a => `[Attachment not read: ${oneLine(a) || 'unnamed'}]`)];
  return [...head, ...(head.length && rest.length ? [''] : []), ...rest].join('\n');
}

/** A message with nothing to read gives '', whoever it was from. */
function finish(m: Mail): string {
  if (!hasContent(m.subject) && !m.attachments.length && !hasContent(m.text) && !(m.html && hasContent(htmlText(m.html)))) return '';
  const text = mailText(m);
  if (text.length > MAX_TEXT) throw new Error('too much text');
  return text;
}

// ---------- HTML ----------

const ENTITIES = new Map<string, string>(Object.entries({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', pound: '£', euro: '€', yen: '¥', cent: '¢', curren: '¤',
  copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', times: '×', divide: '÷', frac12: '½', frac14: '¼', frac34: '¾',
  middot: '·', bull: '•', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”',
  bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›', sect: '§', para: '¶', micro: 'µ', iexcl: '¡', iquest: '¿',
  ordf: 'ª', ordm: 'º', sup1: '¹', sup2: '²', sup3: '³', prime: '′', minus: '−', larr: '←', rarr: '→', le: '≤', ge: '≥', ne: '≠',
  ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', zwnj: '', zwj: '', lrm: '', rlm: '',
  OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ',
}));
// The accented letters of Latin-1, in code point order from U+00C0.
('Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ' +
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml ' +
  'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml')
  .split(' ').forEach((name, i) => ENTITIES.set(name, String.fromCharCode(0xc0 + i)));
// These are often written without the semicolon.
const BARE = new Set(['amp', 'lt', 'gt', 'quot', 'nbsp', 'pound', 'copy']);
/** What Windows-1252 puts at 0x80 to 0x9F. */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const c1 = (s: string) => s.replace(/[\x80-\x9f]/g, c => CP1252[c.charCodeAt(0) - 0x80]!);

function entities(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]{1,8}|#\d{1,8}|[a-zA-Z][a-zA-Z0-9]{1,30})(;?)/g, (all, name: string, semi: string) => {
    if (name[0] === '#') {
      const n = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      if (!n || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '\ufffd';
      return c1(String.fromCodePoint(n));
    }
    return semi || BARE.has(name) ? ENTITIES.get(name) ?? all : all;
  });
}

const BLOCK = new Set(('address article aside blockquote body caption center dd details dialog div dl dt fieldset figcaption figure footer form ' +
  'h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section summary table tbody tfoot thead tr ul').split(' '));

/** Where the tag opening at `from` ends, or -1. A '>' inside a quoted value does not end it. */
function tagEnd(s: string, from: number): number {
  let quote = '';
  let valueNext = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i]!;
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '>') return i;
    // Only a quote straight after '=' opens a value, so a stray apostrophe does no harm.
    if (valueNext && (c === '"' || c === "'")) quote = c;
    valueNext = c === '=' || (valueNext && /\s/.test(c));
  }
  return -1;
}

const sameAddress = (s: string) => s.trim().toLowerCase().replace(/^(mailto:|https?:\/\/)/, '').replace(/^www\./, '').replace(/\/$/, '');

/**
 * Readable text from HTML mail. One pass with no backtracking: every search either moves
 * the position on or ends the loop, so hostile input costs no more than its length.
 */
export function htmlText(html: string): string {
  const out: string[] = [];
  /** Whether the current line holds text, and what is owed before the next piece of it. */
  let used = false;
  let cell = false;
  let bullet = false;
  let pre = 0;
  let link: { href: string; at: number } | undefined;
  let headCanEnd = true;

  const line = () => { if (used) { out.push('\n'); used = false; } cell = false; };
  function add(raw: string): void {
    let s = entities(raw);
    if (!pre) s = s.replace(/[ \t\r\n\f]+/g, ' ');
    if (!hasContent(s)) { if (used) out.push(s); return; }
    if (cell) out.push(' | ');
    if (bullet) out.push('- ');
    cell = bullet = false;
    out.push(s);
    used = !s.endsWith('\n');
  }
  function endLink(): void {
    if (!link) return;
    const shown = out.slice(link.at).join('').replace(/^[\s|-]+/, '').trim();
    const { href } = link;
    if (shown && /^(https?:|mailto:)/i.test(href) && sameAddress(shown) !== sameAddress(href)) out.push(` (${oneLine(href)})`);
    link = undefined;
  }

  let i = 0;
  let text = 0; // start of the text not yet added
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const next = html[lt + 1] ?? '';
    if (!/[a-zA-Z/!?]/.test(next)) { i = lt + 1; continue; } // a plain '<'
    add(html.slice(text, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 2);
      i = text = end < 0 ? html.length : end + 3;
      continue;
    }
    const end = next === '!' || next === '?' ? html.indexOf('>', lt) : tagEnd(html, lt + 1);
    // An unfinished tag at the end is not text.
    if (end < 0) { text = html.length; break; }
    i = text = end + 1;
    const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]{0,30})/.exec(html.slice(lt, lt + 34));
    if (!tag) continue;
    const closing = tag[1] === '/';
    const name = tag[2]!.toLowerCase();

    if (!closing && (name === 'script' || name === 'style' || name === 'title')) {
      const close = new RegExp(`</${name}`, 'gi');
      close.lastIndex = i;
      i = text = close.exec(html)?.index ?? html.length;
    } else if (!closing && name === 'head' && headCanEnd) {
      // A head that is never closed must not swallow the message, and is looked for only once.
      const close = /<\/head\b|<body\b/gi;
      close.lastIndex = i;
      const at = close.exec(html)?.index;
      if (at === undefined) headCanEnd = false;
      else i = text = at;
    } else if (name === 'br') { out.push('\n'); used = false; cell = false; }
    else if (name === 'a') {
      endLink();
      const href = !closing && /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(html.slice(lt, end));
      if (href) link = { href: entities(href[1] ?? href[2] ?? href[3] ?? '').trim(), at: out.length };
    } else if (name === 'td' || name === 'th') { if (!closing && used) cell = true; }
    else if (BLOCK.has(name)) {
      line();
      if (name === 'li') bullet = !closing;
      if (name === 'pre') pre = Math.max(0, pre + (closing ? -1 : 1));
    }
  }
  add(html.slice(text));
  endLink();

  const lines: string[] = [];
  for (const raw of out.join('').replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff\0]/g, '').split('\n')) {
    const tidy = raw.replace(/[ \t\r\f\u00a0]+/g, ' ').trim();
    if (tidy || lines.at(-1)) lines.push(tidy);
  }
  return lines.join('\n').trim();
}

// ---------- .eml ----------

const MAIL_HEADERS = new Set(['from', 'to', 'cc', 'bcc', 'subject', 'date', 'sender', 'reply-to', 'message-id', 'received',
  'return-path', 'delivered-to', 'mime-version', 'content-type']);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const two = (n: number | string) => String(n).padStart(2, '0');

/** The sender's own clock and offset, not ours. Anything unusual is kept as written. */
function headerDate(raw: string): string {
  const m = /(?:^|\s)(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]{0,6}[ -](\d{4}|\d{2}) {1,3}(\d{1,2}):(\d{2})(?::\d{2})?(?: {0,3}([+-]\d{4}|[A-Za-z]{1,5}))?/
    .exec(oneLine(raw.slice(0, 200)));
  if (!m) return raw;
  const [, day, monthName, year, hour, minute, zone] = m;
  const month = MONTHS.indexOf(monthName!.toLowerCase()) + 1;
  if (!month || +day! < 1 || +day! > 31 || +hour! > 23 || +minute! > 59) return raw;
  const full = year!.length === 2 ? +year! + (+year! < 50 ? 2000 : 1900) : +year!;
  const offset = zone && (/^(gmt|ut|utc|z)$/i.test(zone) ? '+0000' : zone);
  return `${full}-${two(month)}-${two(day!)} ${two(hour!)}:${minute}${offset ? ` ${offset}` : ''}`;
}

const oneAddress = (a: Address): string => a.group
  ? `${oneLine(a.name)}: ${a.group.map(g => mailAddress(g.name, g.address)).join(', ')};`
  : mailAddress(a.name, a.address);
const addresses = (list: Address[] | undefined) => list?.map(oneAddress).filter(Boolean).join(', ') || undefined;

export async function eml(bytes: Uint8Array): Promise<string> {
  // Attached emails stay attachments. By default the library folds them into the body.
  const mail = await PostalMime.parse(bytes, { forceRfc822Attachments: true });
  if (!mail.headers.some(h => MAIL_HEADERS.has(h.key))) throw new Error('not an email');

  const attachments: string[] = [];
  for (const a of mail.attachments) {
    if (a.contentId && a.mimeType.startsWith('image/') && a.disposition !== 'attachment') continue;
    let name = a.filename;
    if (!name && a.mimeType === 'message/rfc822') {
      const inner = await PostalMime.parse(a.content, { forceRfc822Attachments: true }).catch(() => undefined);
      name = `${inner?.subject || 'attached email'}.eml`;
    }
    attachments.push(name || `unnamed ${a.mimeType}`);
  }

  const date = mail.headers.find(h => h.key === 'date')?.value;
  return finish({
    from: mail.from && oneAddress(mail.from),
    to: addresses(mail.to), cc: addresses(mail.cc), bcc: addresses(mail.bcc),
    date: date ? headerDate(date) : undefined,
    subject: mail.subject, text: mail.text, html: mail.html, attachments,
  });
}

// ---------- .msg ----------

/** The Encoding Standard's name for a Windows code page number. */
function charset(page: number | undefined): string {
  if (page === 65001) return 'utf-8';
  if (page === 1200) return 'utf-16le';
  if (page === 874 || (page! >= 1250 && page! <= 1258)) return `windows-${page}`;
  if (page! >= 28592 && page! <= 28606) return `iso-8859-${page! - 28590}`;
  const other: Record<number, string> = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 20866: 'koi8-r', 50220: 'iso-2022-jp', 51932: 'euc-jp', 54936: 'gb18030' };
  return other[page!] ?? 'windows-1252';
}

function decode(bytes: Uint8Array, page: number | undefined): string {
  const name = charset(page);
  const text = new TextDecoder(name).decode(bytes);
  // Some Node releases read windows-1252 as Latin-1.
  return name === 'windows-1252' ? c1(text) : text;
}

const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf',
  'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'themedata', 'datastore', 'xmlnstbl', 'fldinst']);
const RTF_WORDS: Record<string, string> = { par: '\n', line: '\n', row: '\n', sect: '\n', page: '\n', tab: '\t', cell: ' | ',
  emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”' };

/**
 * Enough of RTF for mail: the words and line breaks. Outlook often wraps the original HTML
 * in RTF (\fromhtml1); then the HTML is put back together and read as HTML.
 */
function rtfText(rtf: string): string {
  const fromHtml = /\\fromhtml1/.test(rtf.slice(0, 500));
  const page = Number(/\\ansicpg(\d{1,5})/.exec(rtf.slice(0, 500))?.[1] ?? 1252);
  // `hidden` is the RTF-only copy inside wrapped HTML. `uc` is the length of a \u fallback.
  let state = { skip: false, hidden: false, uc: 1 };
  const stack: (typeof state)[] = [];
  let out = '';
  let bytes: number[] = [];
  let fallback = 0;
  const flush = () => { if (bytes.length) { out += decode(new Uint8Array(bytes), page); bytes = []; } };
  const put = (s: string) => { if (!state.skip && !state.hidden) { flush(); out += s; } };
  const byte = (n: number) => { if (fallback) fallback--; else if (!state.skip && !state.hidden) bytes.push(n); };

  const token = /\\([a-zA-Z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|[\r\n]+|([^\\{}\r\n])/g;
  for (let m; (m = token.exec(rtf));) {
    const [, word, number, hex, symbol, brace, char] = m;
    if (char) byte(char.charCodeAt(0));
    else if (hex) byte(parseInt(hex, 16));
    else if (brace) {
      fallback = 0;
      if (brace === '{') stack.push({ ...state });
      else state = stack.pop() ?? state;
    } else if (symbol) {
      if (symbol === '*') {
        // An optional group, except that wrapped HTML keeps its tags in one.
        if (!(fromHtml && rtf.startsWith('\\htmltag', token.lastIndex))) state.skip = true;
      } else put(symbol === '~' ? '\u00a0' : symbol === '_' ? '-' : symbol === '-' ? '' : symbol === '\r' || symbol === '\n' ? '\n' : symbol);
    } else if (word) {
      const n = Number(number);
      if (word === 'bin') token.lastIndex += Math.max(0, n || 0);
      else if (word === 'u' && number) { put(String.fromCharCode(n & 0xffff)); fallback = state.uc; }
      else if (word === 'uc') state.uc = Math.max(0, n || 0);
      else if (word === 'htmlrtf') state.hidden = n !== 0 || !number;
      else if (RTF_SKIP.has(word)) state.skip = true;
      else if (Object.hasOwn(RTF_WORDS, word)) put(RTF_WORDS[word]!);
    }
    if (out.length + bytes.length > MAX_TEXT) throw new Error('too much text');
  }
  flush();
  return fromHtml ? htmlText(out) : out.replace(/\n{3,}/g, '\n\n').trim();
}

type MsgData = ReturnType<InstanceType<typeof MsgReader>['getFileData']>;

/** The ANSI code page that goes with a Windows language, for files that do not name one. */
function localePage(locale = 0): number | undefined {
  if (locale === 0x0404 || locale === 0x0c04 || locale === 0x1404) return 950;
  const byLanguage: Record<number, number> = { 0x01: 1256, 0x04: 936, 0x05: 1250, 0x08: 1253, 0x0d: 1255, 0x0e: 1250, 0x11: 932,
    0x12: 949, 0x15: 1250, 0x19: 1251, 0x1e: 874, 0x1f: 1254, 0x22: 1251, 0x25: 1257, 0x26: 1257, 0x27: 1257, 0x2a: 1258 };
  return byLanguage[locale & 0x3ff];
}

function readMsg(bytes: Uint8Array, ansiEncoding: string): MsgData {
  const reader = new MsgReader(new Uint8Array(bytes).buffer);
  reader.parserConfig = { ansiEncoding };
  const data = reader.getFileData();
  if (data.error) throw new Error(data.error);
  return data;
}

function msgTime(value: string | undefined): string | undefined {
  const d = new Date(value ?? '');
  // An unset time reads as the year 1601.
  return d.getUTCFullYear() >= 1970 ? `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC` : undefined;
}

export function msg(bytes: Uint8Array): string {
  let data = readMsg(bytes, 'windows-1252');
  // Older files hold text in the sender's code page, named or implied inside the file itself.
  const page = data.messageCodepage ?? localePage(data.messageLocaleId);
  if (page && page !== 1252 && page !== 1200) data = readMsg(bytes, charset(page));

  const smtp = (...list: (string | undefined)[]) => list.find(a => a?.includes('@') && !a.startsWith('/'));
  const to = (kind: string) => (data.recipients ?? [])
    .filter(r => ((r as { recipType?: string }).recipType ?? 'to') === kind)
    .map(r => mailAddress(r.name, smtp(r.smtpAddress, r.email))).filter(Boolean).join(', ') || undefined;

  const text = data.body;
  let html = data.bodyHtml;
  if (!html && data.html) html = decode(data.html, data.internetCodepage);
  let rtf = '';
  if (!hasContent(text) && !html && data.compressedRtf?.length) {
    // The stated raw size, checked before anything is expanded.
    const size = new DataView(new Uint8Array(data.compressedRtf).buffer).getUint32(4, true);
    if (size > 4 * MAX_TEXT || data.compressedRtf.length > MAX_TEXT) throw new Error('too much text');
    rtf = rtfText(Buffer.from(decompressRTF(Array.from(data.compressedRtf))).toString('latin1'));
  }

  const attachments = (data.attachments ?? []).flatMap(a => {
    if (a.innerMsgContent) return [a.innerMsgContentFields?.subject || a.name || 'attached message'];
    const name = a.fileName || a.fileNameShort || a.name || 'unnamed';
    const picture = /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(name) || (a as { attachMimeTag?: string }).attachMimeTag?.startsWith('image/');
    const shownInBody = a.attachmentHidden || (a.pidContentId && html?.includes(`cid:${a.pidContentId}`));
    return picture && a.pidContentId && shownInBody ? [] : [name];
  });

  const from = mailAddress(data.senderName, smtp(data.senderSmtpAddress, data.senderEmail, data.sentRepresentingSmtpAddress));
  // Any OLE file opens, so a renamed spreadsheet would otherwise pass as an empty message.
  if (!data.messageClass && !data.subject && !text && !html && !rtf && !from && !attachments.length && !data.recipients?.length) {
    throw new Error('not an Outlook message');
  }
  return finish({
    from: from || undefined, to: to('to'), cc: to('cc'), bcc: to('bcc'),
    date: msgTime(data.clientSubmitTime) ?? msgTime(data.messageDeliveryTime),
    subject: data.subject, text: hasContent(text) ? text : rtf || undefined, html, attachments,
  });
}
