/**
 * Stamps a new copy of a file in the output folder with a line saying AI helped. The original is
 * only ever read. Word and PDF files are parsed in a locked-down child, as in core/extract.ts.
 */
import { spawn } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LwError, ReceiptId } from '../contract/common.ts';
import type { Config } from '../contract/config.ts';
import type { ToolOutput } from '../contract/tools.ts';
import { within } from '../core/config.ts';
import type { Refusal } from './stamp-child.ts';

const MAX_BYTES = 50 * 1024 * 1024;

type Kind = 'md' | 'txt' | 'docx' | 'pdf';
type Setting = Config['attribution']['documents'];
const KINDS: Record<string, Kind> = { '.md': 'md', '.markdown': 'md', '.txt': 'txt', '.docx': 'docx', '.pdf': 'pdf' };

const blocked = (why: string) => new LwError('path_blocked', why);
const unreadable = () => new LwError('unreadable_file', 'The file could not be read. It may be damaged. Nothing was stamped.');

const REFUSALS: Record<Refusal, () => LwError> = {
  signed: () => new LwError('unsupported_type', 'This document is signed or has a signature field, and stamping it would break the signature. Choose "log_only" in the settings to leave it as it is.'),
  encrypted: () => new LwError('unsupported_type', 'This document is password protected or encrypted, so it cannot be stamped.'),
  xfa: () => new LwError('unsupported_type', 'This PDF is a special kind of form (XFA), where an added line might not be shown. Choose "properties" or "log_only" in the settings.'),
  unreadable,
};

const WHERE: Record<Kind, Record<Exclude<Setting, 'log_only'>, string>> = {
  md: {
    visible: 'The note is the last line of the new copy.',
    properties: 'The note is at the very top of the new copy, between the two --- lines, after the words "ai_assistance".',
  },
  txt: { visible: 'The note is the last line of the new copy.', properties: '' },
  docx: {
    visible: 'The note is the last line of the document in the new copy.',
    properties: 'Open the new copy in Word, then choose File, Info, Properties, Advanced Properties, Custom, and look for "AIAssistance".',
  },
  pdf: {
    visible: 'The note is on a new last page of the new copy.',
    properties: 'Open the new copy in Adobe Acrobat Reader, choose File, then Properties (or Document properties), then the Custom tab, and look for "AIAssistance".',
  },
};

/** Checks that `file` really is an ordinary file in the output folder, and reads it through one handle. */
function read(config: Config, file: string): { bytes: Buffer; root: string; path: string; mode: number } {
  if (config.output_folder === undefined) {
    throw new LwError('config_invalid', 'No output folder is set up. Add "output_folder" to the settings, put the finished file in it, and try again.');
  }
  let root: string;
  try { root = realpathSync.native(config.output_folder); } catch {
    throw new LwError('config_invalid', 'The output folder in the settings does not exist or cannot be opened.');
  }
  const outside = () => blocked('Only a file inside the output folder can be stamped.');
  if (file.includes('\0') || file.split(/[/\\]/).includes('..')) throw outside();
  const inside = (p: string) => { const r = relative(root, p); return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r); };
  // On Windows, "a.md:b.md" is a hidden second stream inside a.md.
  if (process.platform === 'win32' && file.replace(/^[a-z]:(?=[\\/])/i, '').includes(':')) throw outside();
  const ordinary = 'Only an ordinary file can be stamped, not a shortcut, a linked file or a folder.';

  let fd: number | undefined;
  try {
    const given = isAbsolute(file) ? file : join(root, file);
    if (lstatSync(given).isSymbolicLink()) throw blocked(ordinary);
    const path = realpathSync.native(given);
    if (!inside(path)) throw outside();
    if (config.sources.some(s => !s.mail && within(s.path, path) && !within(s.path, root))) throw blocked('That file is inside one of your source folders, so it cannot be stamped.');
    // Looked at before opening, because opening a pipe or a device can hang or have effects.
    if (!lstatSync(path).isFile()) throw blocked(ordinary);
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink > 1n) throw blocked(ordinary);
    // A folder above could have been swapped for a shortcut between the check and the open.
    const now = lstatSync(path, { bigint: true });
    if (realpathSync.native(path) !== path || now.ino !== stat.ino || now.dev !== stat.dev) throw outside();
    if (stat.size > BigInt(MAX_BYTES)) throw new LwError('too_large', 'The file is larger than 50 MB, which is too large to stamp.');
    const buffer = Buffer.alloc(Number(stat.size) + 1);
    let length = 0;
    for (let n = 1; n > 0 && length < buffer.length; length += n) n = readSync(fd, buffer, length, buffer.length - length, null);
    if (length !== Number(stat.size)) throw new LwError('unreadable_file', 'The file changed while it was being read. Try again.');
    return { bytes: buffer.subarray(0, length), root, path, mode: Number(stat.mode) & 0o777 };
  } catch (e) {
    if (e instanceof LwError) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new LwError('bad_input', 'There is no file with that name in the output folder.');
    throw blocked('The file could not be opened safely.');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function text(bytes: Buffer, kind: 'md' | 'txt', setting: 'visible' | 'properties', line: string): Buffer {
  let source: string;
  try { source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch {
    throw new LwError('unreadable_file', 'The file is not plain UTF-8 text, so it was not stamped.');
  }
  if (source.includes('\0')) throw new LwError('unreadable_file', 'The file is not plain UTF-8 text, so it was not stamped.');
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = source.slice(bom.length);
  const eol = /\r?\n/.exec(body)?.[0] ?? '\n';

  if (setting === 'visible') {
    if (kind === 'md' && body.lastIndexOf('<!--') > body.lastIndexOf('-->')) {
      throw new LwError('unsupported_type', 'The file ends inside a comment, so an added line would be hidden. Close the comment and try again.');
    }
    const ended = body === '' || body.endsWith('\n');
    return Buffer.from(`${bom}${body}${body === '' ? '' : ended ? eol : eol + eol}${line}${ended ? eol : ''}`);
  }

  const front = /^---[ \t]*\r?\n((?:(?!(?:---|\.\.\.)[ \t]*\r?$)[^\n]*\n)*?)(?:---|\.\.\.)[ \t]*\r?$/m.exec(body);
  if (front?.index === 0) {
    const held = front[1]!;
    const first = held.split(/\r?\n/).find(l => l.trim() && !l.trimStart().startsWith('#'));
    if (first !== undefined && /^\s*[[{-]/.test(first)) {
      throw new LwError('unsupported_type', 'The top of this file is in a form that a note cannot be safely added to. Choose "visible" or "log_only" in the settings.');
    }
    // Otherwise the two --- lines are just dividers in the text, and a new block goes above them.
    if (first === undefined || /^("[^"]*"|'[^']*'|[^\s#'"][^:]*):(\s|$)/.test(first)) {
      let key = 'ai_assistance';
      for (let n = 2; new RegExp(`^["']?${key}["']?[ \\t]*:`, 'm').test(held); n++) key = `ai_assistance_${n}`;
      const at = body.indexOf('\n') + 1 + held.length;
      return Buffer.from(`${bom}${body.slice(0, at)}${key}: "${line}"${eol}${body.slice(at)}`);
    }
  }
  return Buffer.from(`${bom}---${eol}ai_assistance: "${line}"${eol}---${eol}${body}`);
}

function document(bytes: Buffer, kind: 'docx' | 'pdf', setting: 'visible' | 'properties', line: string): Promise<Buffer> {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const script = fileURLToPath(new URL(`./stamp-child.${ext}`, import.meta.url));
  const library = new URL('..', import.meta.resolve('@cantoo/pdf-lib'));
  const pdfLib = fileURLToPath(new URL('dist/pdf-lib.min.js', library));
  const readable = [script, fileURLToPath(new URL('../../package.json', import.meta.url)), pdfLib, fileURLToPath(new URL('package.json', library))];

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      '--permission', ...readable.map(p => `--allow-fs-read=${p}`),
      '--max-old-space-size=1024', '--disallow-code-generation-from-strings', '--no-warnings',
      script, kind, setting, line, pdfLib,
    ], { env: {}, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    const stop = () => { failed = true; child.kill('SIGKILL'); };
    const timer = setTimeout(stop, 60_000);

    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BYTES + 5 * 1024 * 1024) stop(); else chunks.push(c);
    });
    // The child may die before taking all the input.
    child.stdin.on('error', () => {});
    child.on('error', () => { clearTimeout(timer); reject(unreadable()); });
    child.on('close', status => {
      clearTimeout(timer);
      try {
        if (failed || status !== 0) throw unreadable();
        const reply = Buffer.concat(chunks);
        const end = reply.indexOf('\n');
        const head = JSON.parse(reply.subarray(0, end).toString('utf8')) as { ok?: boolean; reason?: Refusal };
        if (!head.ok) throw (REFUSALS[head.reason!] ?? unreadable)();
        resolve(reply.subarray(end + 1));
      } catch (e) {
        reject(e instanceof LwError ? e : unreadable());
      }
    });
    child.stdin.end(bytes);
  });
}

/** Writes beside the original under the first free name. Never overwrites. */
function save(path: string, bytes: Buffer, mode: number): string {
  const ext = extname(path), stem = basename(path, ext), folder = dirname(path);
  for (let n = 1; n <= 1000; n++) {
    const target = join(folder, `${stem} (stamped${n > 1 ? ` ${n}` : ''})${ext}`);
    let fd: number;
    try {
      if (realpathSync.native(folder) !== folder) throw blocked('The folder changed while the file was being stamped.');
      // Windows would follow a shortcut that leads nowhere, and create the file it names.
      if (lstatSync(target, { throwIfNoEntry: false })) continue;
      fd = openSync(target, 'wx', mode | 0o200);
    } catch (e) {
      if (e instanceof LwError) throw e;
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') continue;
      if (code === 'ENAMETOOLONG') throw new LwError('bad_input', 'The file name is too long. Shorten it and try again.');
      throw blocked('The new copy could not be written in that folder.');
    }
    try {
      writeFileSync(fd, bytes);
    } catch {
      unlinkSync(target);
      throw new LwError('internal', 'The new copy could not be written. Check that the disk is not full.');
    } finally {
      closeSync(fd);
    }
    return target;
  }
  throw new LwError('bad_input', 'There are already too many stamped copies of this file. Remove some and try again.');
}

export async function stampCopy(o: { config: Config; receiptExists: (id: string) => boolean; file: string; receipt_id: string }): Promise<ToolOutput<'stamp_copy'>> {
  if (!ReceiptId.safeParse(o.receipt_id).success || !o.receiptExists(o.receipt_id)) {
    throw new LwError('bad_input', 'There is no receipt with that id. Get a receipt for the job first.');
  }
  const { bytes, root, path, mode } = read(o.config, o.file);
  const kind = KINDS[extname(path).toLowerCase()];
  if (!kind) throw new LwError('unsupported_type', 'Only Markdown, plain text, Word (.docx) and PDF files can be stamped.');
  const setting = o.config.attribution.documents;
  if (setting === 'log_only') {
    return { file: relative(root, path), setting, where: 'Nothing was added to the file. The receipt is kept on this computer.' };
  }
  if (kind === 'txt' && setting === 'properties') {
    throw new LwError('unsupported_type', 'Plain text files have no properties. Choose "visible" or "log_only" for documents in the settings.');
  }
  const line = `Prepared with help from Claude and local AI. Receipt ${o.receipt_id}.`;
  const stamped = kind === 'md' || kind === 'txt' ? text(bytes, kind, setting, line) : await document(bytes, kind, setting, line);
  return { file: relative(root, save(path, stamped, mode)), setting, where: WHERE[kind][setting] };
}
