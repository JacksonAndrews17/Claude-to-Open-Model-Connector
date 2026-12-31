/**
 * Word and PDF files are parsed in a throwaway child process, because a parser is the
 * easiest thing to attack with a crafted file. The child gets the bytes on stdin and
 * nothing else: no environment, no writing, no child processes, no native addons, and
 * reading only the code it runs. Node 25 and later also deny it the network under
 * --permission. Node 24 cannot, so there the child only closes the usual network calls
 * itself. Never add --allow-addons: native code would be outside all of this.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LwError } from '../contract/common.ts';

export type DocumentKind = 'pdf' | 'docx';

export const MAX_TEXT_BYTES = 5 * 1024 * 1024;
// JSON escaping can make the reply several times longer than the text.
const MAX_REPLY_BYTES = 6 * MAX_TEXT_BYTES + 1024;

const unreadable = () => new LwError('unreadable_file', 'A file could not be read as text.');
const noText = () => new LwError('unreadable_file', 'A file looks like a scan or a picture and has no readable text.');

/** `script` and `timeoutMs` exist for tests. */
export function extract(bytes: Uint8Array, kind: DocumentKind, o: { script?: string; timeoutMs?: number } = {}): Promise<string> {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const script = o.script ?? fileURLToPath(new URL(`./extract-child.${ext}`, import.meta.url));
  const code = fileURLToPath(new URL('..', import.meta.url));
  const unpdf = fileURLToPath(new URL('..', import.meta.resolve('unpdf')));
  const readable = [code, join(code, '..', 'package.json'), unpdf, script];

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      '--permission', ...readable.map(p => `--allow-fs-read=${p}`),
      '--max-old-space-size=512', '--disallow-code-generation-from-strings', '--no-warnings',
      script, kind,
    ], { env: {}, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    const stop = () => { failed = true; child.kill('SIGKILL'); };
    const timer = setTimeout(stop, o.timeoutMs ?? 30_000);

    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_REPLY_BYTES) stop(); else chunks.push(c);
    });
    // The child may die before taking all the input.
    child.stdin.on('error', () => {});
    child.on('error', () => { clearTimeout(timer); reject(unreadable()); });
    child.on('close', status => {
      clearTimeout(timer);
      try {
        if (failed || status !== 0) throw unreadable();
        const reply = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { text?: unknown; reason?: unknown };
        if (reply.reason === 'no_text') throw noText();
        if (typeof reply.text !== 'string' || Buffer.byteLength(reply.text) > MAX_TEXT_BYTES) throw unreadable();
        resolve(reply.text);
      } catch (e) {
        reject(e instanceof LwError ? e : unreadable());
      }
    });
    child.stdin.end(bytes);
  });
}
