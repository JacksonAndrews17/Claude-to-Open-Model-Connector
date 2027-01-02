/**
 * Keeps a small model running in a process of its own while there is work: the one for private details, and the one in steer.ts. The process is locked down like the one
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
import { clean, modelSecrets, patternSecrets } from './redact.ts';
import { fromMarks } from './specialist.ts';
import type { Mark } from './specialist.ts';
import { keepUseful } from './useful.ts';
import { pieces } from './specialist-model.ts';

export interface Specialist {
  /** Extra details to hide. Not complete when it could not check all of the text. Before the model is on this computer there is nothing to add, and nothing incomplete. */
  find(text: string, signal: AbortSignal): Promise<Finds>;
  close(): void;
}
/** Where the model and its word pieces are, or nothing if they are not on this computer. */
export type ModelFiles = () => { model: string; words: string } | undefined;

/** What the main model and the specialist find. Each only adds to the other, unless `useful` hands the useful words of the main model back. They run side by side, because the main model uses the graphics chip and this one a single processor core. */
export async function searchBoth(text: string, a: { model: ModelClient; context: number; signal: AbortSignal }, specialist?: Specialist, useful?: { /** The file, when `text` is an answer about it. A word must be harmless in both. */ file?: string }): Promise<Finds> {
  const [main, extra] = await Promise.all([modelSecrets(text, a.model, a.context, a.signal), specialist?.find(text, a.signal)]);
  const more = extra?.secrets ?? [], others = useful ? [...more, ...patternSecrets(text), ...useful.file === undefined ? [] : patternSecrets(useful.file)] : [];
  const kept = useful ? keepUseful(text, main.secrets, others, useful.file) : main.secrets;
  return { secrets: [...kept, ...more], complete: main.complete && extra?.complete !== false };
}

interface Helper<T> { ask(text: string): Promise<T>; stop(): void; readonly gone: boolean }

const isMark = (m: unknown, length: number): m is Mark => {
  const { start, end, label, score } = (m ?? {}) as Partial<Mark>;
  return Number.isInteger(start) && Number.isInteger(end) && start! >= 0 && end! > start! && end! <= length && typeof label === 'string' && typeof score === 'number';
};

function startHelper<T>(files: { model: string; words: string }, name: string, fits: (reply: unknown, length: number) => boolean, o: { script?: string; quietMs: number }): Helper<T> {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js', code = fileURLToPath(new URL('..', import.meta.url));
  const script = o.script ?? fileURLToPath(new URL(`./${name}.${ext}`, import.meta.url));
  const home = (name: string) => dirname(dirname(fileURLToPath(import.meta.resolve(name))));
  const readable = [code, join(code, '..', 'package.json'), home('onnxruntime-web/wasm'), home('@huggingface/tokenizers'), files.model, files.words, script];
  const child: ChildProcess = spawn(process.execPath, [
    '--permission', ...readable.map(p => `--allow-fs-read=${p}`), '--max-old-space-size=1024', '--disallow-code-generation-from-strings', '--no-warnings', script, files.model, files.words,
  ], { env: {}, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let gone = false, n = 0, asked: { id: number; length: number; ok(m: T): void; no(e: Error): void } | undefined, timer: NodeJS.Timeout | undefined;
  const end = () => { if (gone) return; gone = true; clearTimeout(timer); child.kill('SIGKILL'); asked?.no(new Error('The check stopped.')); asked = undefined };
  child.on('error', end); child.on('close', end); child.stdin!.on('error', end);
  createInterface({ input: child.stdout! }).on('line', line => {
    try {
      const r = JSON.parse(line) as { id?: number; marks?: unknown };
      if (!asked || r.id !== asked.id) return;
      const a = asked;
      if (!fits(r.marks, a.length)) throw new Error('unexpected reply');
      asked = undefined; clearTimeout(timer); a.ok(r.marks as T);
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

/** All of these exist for tests. */
interface RunnerOptions { script?: string; idleMs?: number; quietMs?: number }
export interface Runner<T> {
  /** Gives the model each piece in turn. False when it could not do all of them. What came before that still counts. */
  each(text: string, pieces: readonly (readonly [start: number, end: number])[], signal: AbortSignal, got: (reply: T, start: number) => void): Promise<boolean>;
  /** Ends the process until there is work again. */ rest(): void;
  close(): void;
}
/** One process for one small model. `name` is the program it runs, and `fits` refuses replies that make no sense. */
export function createRunner<T>(files: ModelFiles, name: string, fits: (reply: unknown, length: number) => boolean, { script, idleMs = 120_000, quietMs = 120_000 }: RunnerOptions = {}): Runner<T> {
  let helper: Helper<T> | undefined, idle: NodeJS.Timeout | undefined, turn: Promise<unknown> = Promise.resolve(), closed = false, waiting = 0;
  const rest = () => { clearTimeout(idle); helper?.stop(); helper = undefined };

  async function run(text: string, all: readonly (readonly [number, number])[], signal: AbortSignal, got: (reply: T, start: number) => void): Promise<boolean> {
    const where = files();
    if (!where) return true;
    for (const [start, end] of all) {
      signal.throwIfAborted();
      if (closed) return false;
      try {
        if (!helper || helper.gone) helper = startHelper<T>(where, name, fits, { ...(script && { script }), quietMs });
        got(await helper.ask(text.slice(start, end)), start);
      } catch { return false }
    }
    return true;
  }
  return {
    each(text, all, signal, got) {
      clearTimeout(idle); waiting++;
      // One text at a time: a second copy would need as much memory again.
      const mine = turn.then(() => run(text, all, signal, got)).finally(() => {
        if (--waiting === 0) { idle = setTimeout(rest, idleMs); idle.unref() }
      });
      turn = mine.catch(() => {});
      return mine;
    },
    rest,
    close() { closed = true; rest() },
  };
}

export function createSpecialist(files: ModelFiles, o: RunnerOptions = {}): Specialist {
  const runner = createRunner<Mark[]>(files, 'specialist-child', (r, length) => Array.isArray(r) && r.every(m => isMark(m, length)), o);
  return {
    async find(given, signal) {
      const text = clean(given), marks: Mark[] = [];
      const complete = await runner.each(text, pieces(text), signal, (found, start) => { for (const m of found) marks.push({ ...m, start: start + m.start, end: start + m.end }) });
      return { secrets: fromMarks(text, marks), complete }; // What it found before it stopped is still hidden.
    },
    close: runner.close,
  };
}
