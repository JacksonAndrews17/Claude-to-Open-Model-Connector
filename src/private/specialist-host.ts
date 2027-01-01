/**
 * Keeps the small private-detail model running in a process of its own while there is work. The process is locked down like the one
 * that reads files (src/core/extract.ts): it gets text on stdin and can only read its own code and the model. It is
 * WebAssembly, so it has no native code, and it goes away when it has been idle, which gives the memory back.
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { Finds } from './desk.ts';
import type { ModelClient } from '../core/api.ts';
import { clean, modelSecrets } from './redact.ts';
import { fromMarks } from './specialist.ts';
import type { Mark } from './specialist.ts';
import { pieces } from './specialist-model.ts';

export interface Specialist {
  /** Extra details to hide. Not complete when it could not check all of the text. Before the model is on this computer there is nothing to add, and nothing incomplete. */
  find(text: string, signal: AbortSignal): Promise<Finds>;
  close(): void;
}
/** Where the model and its word pieces are, or nothing if they are not on this computer. */
export type ModelFiles = () => { model: string; words: string } | undefined;

/** What the main model and the specialist find. Each only adds to the other. They run side by side, because the main model uses the graphics chip and this one a single processor core. */
export async function searchBoth(text: string, a: { model: ModelClient; context: number; signal: AbortSignal }, specialist?: Specialist): Promise<Finds> {
  const [main, extra] = await Promise.all([modelSecrets(text, a.model, a.context, a.signal), specialist?.find(text, a.signal)]);
  return { secrets: [...main.secrets, ...extra?.secrets ?? []], complete: main.complete && extra?.complete !== false };
}

interface Helper { ask(text: string): Promise<Mark[]>; stop(): void; readonly gone: boolean }

const isMark = (m: unknown, length: number): m is Mark => {
  const { start, end, label, score } = (m ?? {}) as Partial<Mark>;
  return Number.isInteger(start) && Number.isInteger(end) && start! >= 0 && end! > start! && end! <= length && typeof label === 'string' && typeof score === 'number';
};

function startHelper(files: { model: string; words: string }, o: { script?: string; quietMs: number }): Helper {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js', code = fileURLToPath(new URL('..', import.meta.url));
  const script = o.script ?? fileURLToPath(new URL(`./specialist-child.${ext}`, import.meta.url));
  const home = (name: string) => dirname(dirname(fileURLToPath(import.meta.resolve(name))));
  const readable = [code, join(code, '..', 'package.json'), home('onnxruntime-web/wasm'), home('@huggingface/tokenizers'), files.model, files.words, script];
  const child: ChildProcess = spawn(process.execPath, [
    '--permission', ...readable.map(p => `--allow-fs-read=${p}`), '--max-old-space-size=1024', '--disallow-code-generation-from-strings', '--no-warnings', script, files.model, files.words,
  ], { env: {}, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let gone = false, n = 0, asked: { id: number; length: number; ok(m: Mark[]): void; no(e: Error): void } | undefined, timer: NodeJS.Timeout | undefined;
  const end = () => { if (gone) return; gone = true; clearTimeout(timer); child.kill('SIGKILL'); asked?.no(new Error('The check stopped.')); asked = undefined };
  child.on('error', end); child.on('close', end); child.stdin!.on('error', end);
  createInterface({ input: child.stdout! }).on('line', line => {
    try {
      const r = JSON.parse(line) as { id?: number; marks?: unknown };
      if (!asked || r.id !== asked.id) return;
      const a = asked;
      if (!Array.isArray(r.marks) || !r.marks.every(m => isMark(m, a.length))) throw new Error('unexpected reply');
      asked = undefined; clearTimeout(timer); a.ok(r.marks);
    } catch { end() }
  });
  // Waiting for work must not keep the program open.
  child.unref(); (child.stdin as unknown as { unref?(): void }).unref?.(); (child.stdout as unknown as { unref?(): void }).unref?.();
  return {
    get gone() { return gone },
    stop: end,
    ask: text => new Promise((ok, no) => {
      if (gone) return no(new Error('The check stopped.'));
      asked = { id: ++n, length: text.length, ok, no };
      timer = setTimeout(end, o.quietMs);
      child.stdin!.write(JSON.stringify({ id: n, text }) + '\n');
    }),
  };
}

/** `script`, `idleMs` and `quietMs` exist for tests. */
export function createSpecialist(files: ModelFiles, { script, idleMs = 120_000, quietMs = 120_000 }: { script?: string; idleMs?: number; quietMs?: number } = {}): Specialist {
  let helper: Helper | undefined, idle: NodeJS.Timeout | undefined, turn: Promise<unknown> = Promise.resolve(), closed = false, waiting = 0;

  async function look(text: string, signal: AbortSignal): Promise<Finds> {
    const where = files(), marks: Mark[] = [];
    if (!where) return { secrets: [], complete: true };
    let complete = true;
    for (const [start, end] of pieces(text)) {
      signal.throwIfAborted();
      if (closed) return { secrets: [], complete: false };
      try {
        if (!helper || helper.gone) helper = startHelper(where, { ...(script && { script }), quietMs });
        for (const m of await helper.ask(text.slice(start, end))) marks.push({ ...m, start: start + m.start, end: start + m.end });
      } catch { complete = false; break } // What it found so far is still hidden.
    }
    return { secrets: fromMarks(text, marks), complete };
  }

  return {
    find(given, signal) {
      const text = clean(given);
      clearTimeout(idle); waiting++;
      // One text at a time: a second copy would need as much memory again.
      const mine = turn.then(() => look(text, signal)).finally(() => {
        if (--waiting === 0) { idle = setTimeout(() => { helper?.stop(); helper = undefined }, idleMs); idle.unref() }
      });
      turn = mine.catch(() => {});
      return mine;
    },
    close() { closed = true; clearTimeout(idle); helper?.stop(); helper = undefined },
  };
}
