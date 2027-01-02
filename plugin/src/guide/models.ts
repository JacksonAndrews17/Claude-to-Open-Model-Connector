/** Step 1 of setup: which model suits this computer, and downloading it with Ollama. Ollama does the downloading, not Halfdoor. */
import { LwError } from '../contract/index.ts';
import { canDownload } from './fit.ts';

export async function removeModel(origin: string, name: string): Promise<void> {
  const res = await fetch(`${origin}/api/delete`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name }), redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new LwError('model_error', 'Ollama did not delete the model.');
}

export interface Download { name: string; state: 'running' | 'done' | 'failed' | 'cancelled'; done: number; total: number; message?: string }
export interface Puller { now(): Download | undefined; start(origin: string, name: string, finished: () => unknown, /** Free disk space in bytes, if known. */ free?: number): void; cancel(): void; busy(): boolean }

/** Left free on the disk. */
const SPARE = 2e9;

export function createPuller(): Puller {
  let d: Download | undefined, abort: AbortController | undefined;

  async function run(mine: Download, origin: string, signal: AbortSignal, free?: number): Promise<void> {
    const res = await fetch(`${origin}/api/pull`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: mine.name, stream: true }), redirect: 'error', signal,
    });
    if (!res.ok || !res.body) throw new LwError('model_error', 'Ollama would not start the download. Open Ollama, check that it is up to date, and try again.');
    // A model comes in several pieces, each with its own size.
    const parts = new Map<string, { done: number; total: number; /** On the disk already when this began. */ had: number }>();
    const read = (line: string) => {
      let e: { status?: unknown; digest?: unknown; total?: unknown; completed?: unknown; error?: unknown };
      try { e = JSON.parse(line) } catch { return false }
      if (e.error) throw new LwError('model_error', 'Ollama could not finish the download. Check your internet connection and free disk space, then try again.');
      if (typeof e.digest === 'string' && typeof e.total === 'number') {
        const done = typeof e.completed === 'number' ? e.completed : 0;
        parts.set(e.digest, { total: e.total, done, had: parts.get(e.digest)?.had ?? done });
        mine.total = [...parts.values()].reduce((n, p) => n + p.total, 0);
        mine.done = [...parts.values()].reduce((n, p) => n + p.done, 0);
        // The size of a model that isn't on our list is known only now.
        if (free !== undefined && [...parts.values()].reduce((n, p) => n + p.total - p.had, SPARE) > free) throw new LwError('too_large', `This model needs ${(mine.total / 1e9).toFixed(1)} GB and some room to spare, and there isn't that much free space. Free some up first, or choose a smaller one.`);
      }
      return e.status === 'success';
    };
    const text = new TextDecoder();
    let rest = '', ok = false;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + text.decode(chunk, { stream: true })).split('\n');
      rest = lines.pop()!;
      for (const l of lines) ok = read(l) || ok;
    }
    if (!(read(rest) || ok)) throw new LwError('model_error', 'The download stopped before it finished. Press Download to try again.');
  }

  return {
    now: () => d && { ...d },
    busy: () => d?.state === 'running',
    start(origin, name, finished, free) {
      if (d?.state === 'running') throw new LwError('bad_input', 'A download is already running.');
      if (!canDownload(name)) throw new LwError('bad_input', 'That isn\'t a model name Ollama can download to this computer. Copy it from ollama.com/library, for example "gemma4:12b". Names that end in "cloud" run on someone else\'s computer.');
      const mine: Download = d = { name, state: 'running', done: 0, total: 0 };
      const stop = abort = new AbortController();
      run(mine, origin, stop.signal, free).then(async () => { await finished(); mine.state = 'done' }).catch((e: unknown) => {
        mine.state = stop.signal.aborted ? 'cancelled' : 'failed';
        if (mine.state === 'failed') mine.message = e instanceof LwError ? e.message : 'Ollama stopped answering. Open it, then press Download to try again.';
      });
    },
    cancel() { abort?.abort() },
  };
}
