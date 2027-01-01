/**
 * Everything that is not plain text is parsed in a throwaway child process, because a parser
 * is the easiest thing to attack with a crafted file. The child gets the bytes on stdin and
 * nothing else: no environment, no writing, no child processes, no worker threads, no native
 * addons, and reading only the code it runs. Node 25 and later also deny it the network under
 * --permission. Node 24 cannot, so there the child only closes the usual network calls
 * itself. Never add --allow-addons: native code would be outside all of this. Nor
 * --allow-worker: Node warns that it weakens the rest.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LwError } from '../contract/common.ts';

export const PICTURES = ['png', 'jpg', 'jpeg'] as const;
export const DOCUMENT_KINDS = ['pdf', 'docx', 'xlsx', 'xlsm', 'eml', 'msg', ...PICTURES] as const;
export type DocumentKind = typeof DOCUMENT_KINDS[number];

/** What the child is asked. `outline`: give page sizes instead of text if reading would mean reading pictures. */
export interface Job { kind: DocumentKind; pages?: [first: number, last: number]; outline?: boolean }
export interface Reply {
  text: string;
  /** Some of it is, or may be, a program's reading of a picture, where a name can be misread. */
  scanned?: boolean;
  /** Only for `outline`: characters on each page, or null for a picture that still has to be read. */
  pages?: (number | null)[];
}

export const MAX_TEXT_BYTES = 5 * 1024 * 1024;
// JSON escaping can make the reply several times longer than the text.
const MAX_REPLY_BYTES = 6 * MAX_TEXT_BYTES + 1024;
const MAX_TOTAL_MS = 10 * 60_000;

const unreadable = () => new LwError('unreadable_file', 'A file could not be read as text.');
const noText = () => new LwError('unreadable_file', 'A file looks like a scan or a picture and has no readable text.');

const require = createRequire(import.meta.url);
/** The folder of an installed package, as seen from another one. */
function folder(name: string, from = require): string {
  const entry = from.resolve(name), inside = join('node_modules', ...name.split('/'));
  const at = entry.lastIndexOf(inside + sep);
  return at < 0 ? dirname(entry) : entry.slice(0, at + inside.length);
}
/** Only what this kind of file needs. */
function packages(kind: DocumentKind): string[] {
  const reader = () => [folder('tesseract.js-core'), folder('@tesseract.js-data/eng')];
  switch (kind) {
    case 'pdf': return [fileURLToPath(new URL('..', import.meta.resolve('unpdf'))), ...reader()];
    case 'png': case 'jpg': case 'jpeg': return reader();
    case 'eml': case 'msg': {
      const msg = createRequire(require.resolve('@kenjiuno/msgreader')), iconv = createRequire(msg.resolve('iconv-lite'));
      return [folder('postal-mime'), folder('@kenjiuno/msgreader'), folder('@kenjiuno/decompressrtf'), folder('@kenjiuno/decompressrtf', msg), folder('iconv-lite', msg), folder('safer-buffer', iconv)];
    }
    default: return [];
  }
}

/** `script` and `timeoutMs` exist for tests. The time limit is for silence: a long scan reports after each page. */
export function extractAll(bytes: Uint8Array, job: Job, o: { script?: string; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Reply> {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const script = o.script ?? fileURLToPath(new URL(`./extract-child.${ext}`, import.meta.url));
  const code = fileURLToPath(new URL('..', import.meta.url));
  const readable = [...new Set([code, join(code, '..', 'package.json'), ...packages(job.kind), script])];

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      '--permission', ...readable.map(p => `--allow-fs-read=${p}`),
      '--max-old-space-size=512', '--disallow-code-generation-from-strings', '--no-warnings',
      script, JSON.stringify(job),
    ], { env: {}, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    const stop = () => { failed = true; child.kill('SIGKILL'); };
    const timer = setTimeout(stop, o.timeoutMs ?? 30_000), total = setTimeout(stop, MAX_TOTAL_MS);
    const over = () => { clearTimeout(timer); clearTimeout(total); o.signal?.removeEventListener('abort', stop); };
    if (o.signal?.aborted) stop(); else o.signal?.addEventListener('abort', stop);

    child.stdout.on('data', (c: Buffer) => {
      timer.refresh();
      size += c.length;
      if (size > MAX_REPLY_BYTES) stop(); else chunks.push(c);
    });
    // The child may die before taking all the input.
    child.stdin.on('error', () => {});
    child.on('error', () => { over(); reject(unreadable()); });
    child.on('close', status => {
      over();
      try {
        if (failed || status !== 0) throw unreadable();
        const reply = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { [K in keyof Reply | 'reason']?: unknown };
        if (reply.reason === 'no_text') throw noText();
        if (reply.reason === 'too_long') throw new LwError('too_large', 'A scan has too many pages to read in one piece. Split long files into parts.');
        if (typeof reply.text !== 'string' || Buffer.byteLength(reply.text) > MAX_TEXT_BYTES) throw unreadable();
        resolve({
          text: reply.text, ...(reply.scanned === true && { scanned: true }),
          ...(Array.isArray(reply.pages) && { pages: reply.pages.map(n => typeof n === 'number' ? n : null) }),
        });
      } catch (e) {
        reject(e instanceof LwError ? e : unreadable());
      }
    });
    child.stdin.end(bytes);
  });
}

export const extract = async (bytes: Uint8Array, kind: DocumentKind, o?: { script?: string; timeoutMs?: number }): Promise<string> => (await extractAll(bytes, { kind }, o)).text;
