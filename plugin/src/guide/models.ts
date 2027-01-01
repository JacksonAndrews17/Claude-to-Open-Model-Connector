/** Step 1 of setup: which model suits this computer, and downloading it with Ollama. Ollama does the downloading, not Halfdoor. */
import { LwError } from '../contract/index.ts';

export interface Offer { name: string; gb: number; /** Smallest memory it is suggested for, in GB. */ memory: number; about: string; /** What people see first. */ tier: 'Light' | 'Standard' | 'Stronger' }
/** Sizes are from ollama.com/library/qwen3.5. Only these can be downloaded from the page. */
export const OFFERS: readonly Offer[] = [
  { tier: 'Light', name: 'qwen3.5:2b', gb: 2.7, memory: 0, about: 'The smallest, for computers that can\'t run Standard. Got about 20 of 40 short contracts fully right in our test, so check every answer.' },
  { tier: 'Standard', name: 'qwen3.5:4b', gb: 3.4, memory: 11, about: 'Got 33 of 40 short contracts fully right in our test. The safe choice for 16 GB of memory.' },
  { tier: 'Stronger', name: 'qwen3.5:9b', gb: 6.6, memory: 22, about: 'Got 38 of 40 short contracts fully right in our test. Takes about twice as long as Standard and used about 10 GB of memory.' },
];

/** Models whose misses in finding private details we measured: wiki/stage-0.md, "What gets past redaction". The same model in another app can be packed differently, so only these exact names count. Light was measured only with the extra privacy check beside it. */
export const hidingTested = (extraCheck: boolean): string[] => ['qwen3.5:4b', ...(extraCheck ? ['qwen3.5:2b'] : [])];

const LIGHT = OFFERS[0]!.name;
/** Light is a fallback. A computer with room for Standard is never pointed to it. */
export const isFallback = (name: string, memoryGb: number): boolean => name.replace(/:latest$/, '') === LIGHT && suggest(memoryGb) !== LIGHT;

/** The largest one this computer has room for. Some memory is always taken by other programs, so 16 GB can report as 15. */
export const suggest = (memoryGb: number): string => OFFERS.findLast(o => memoryGb >= o.memory)!.name;

export interface Download { name: string; state: 'running' | 'done' | 'failed' | 'cancelled'; done: number; total: number; message?: string }
export interface Puller { now(): Download | undefined; start(origin: string, name: string, finished: () => unknown): void; cancel(): void; busy(): boolean }

export function createPuller(): Puller {
  let d: Download | undefined, abort: AbortController | undefined;

  async function run(mine: Download, origin: string, signal: AbortSignal): Promise<void> {
    const res = await fetch(`${origin}/api/pull`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: mine.name, stream: true }), redirect: 'error', signal,
    });
    if (!res.ok || !res.body) throw new LwError('model_error', 'Ollama would not start the download. Open Ollama, check that it is up to date, and try again.');
    // A model comes in several pieces, each with its own size.
    const parts = new Map<string, { done: number; total: number }>();
    const read = (line: string) => {
      let e: { status?: unknown; digest?: unknown; total?: unknown; completed?: unknown; error?: unknown };
      try { e = JSON.parse(line) } catch { return false }
      if (e.error) throw new LwError('model_error', 'Ollama could not finish the download. Check your internet connection and free disk space, then try again.');
      if (typeof e.digest === 'string' && typeof e.total === 'number') {
        parts.set(e.digest, { total: e.total, done: typeof e.completed === 'number' ? e.completed : 0 });
        mine.total = [...parts.values()].reduce((n, p) => n + p.total, 0);
        mine.done = [...parts.values()].reduce((n, p) => n + p.done, 0);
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
    start(origin, name, finished) {
      if (d?.state === 'running') throw new LwError('bad_input', 'A download is already running.');
      if (!OFFERS.some(o => o.name === name)) throw new LwError('bad_input', 'That model is not in the list.');
      const mine: Download = d = { name, state: 'running', done: 0, total: 0 };
      const stop = abort = new AbortController();
      run(mine, origin, stop.signal).then(async () => { await finished(); mine.state = 'done' }).catch((e: unknown) => {
        mine.state = stop.signal.aborted ? 'cancelled' : 'failed';
        if (mine.state === 'failed') mine.message = e instanceof LwError ? e.message : 'Ollama stopped answering. Open it, then press Download to try again.';
      });
    },
    cancel() { abort?.abort() },
  };
}
