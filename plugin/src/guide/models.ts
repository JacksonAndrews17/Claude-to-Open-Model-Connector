/** Step 1 of setup: which model suits this computer, and downloading it with Ollama. Ollama does the downloading, not Halfdoor. */
import { LwError } from '../contract/index.ts';

export interface Offer { name: string; gb: number; /** Smallest memory it is suggested for, in GB. */ memory: number; /** The most memory it used in our tests, in GB, mostly with the extra privacy check. LIMITATIONS.md, "Memory". */ used: number; about: string; /** What people see first. */ tier: 'Light' | 'Standard' | 'Stronger' }
/** Sizes are from ollama.com/library/qwen3.5. Only these can be downloaded from the page. */
export const OFFERS: readonly Offer[] = [
  { tier: 'Light', name: 'qwen3.5:2b', gb: 2.7, memory: 0, used: 6, about: 'The smallest, for computers that can\'t run Standard. Got about half of 40 short contracts fully right in our test, and missed a few more private details than Standard. Check every answer.' },
  { tier: 'Standard', name: 'qwen3.5:4b', gb: 3.4, memory: 11, used: 8.4, about: 'Got 33 of 40 short contracts fully right in our test. The safe choice for 16 GB of memory.' },
  { tier: 'Stronger', name: 'qwen3.5:9b', gb: 6.6, memory: 22, used: 10, about: 'Got 38 of 40 short contracts fully right in our test. Takes about twice as long as Standard and used about 10 GB of memory.' },
];

/** Models whose misses in finding private details we measured: wiki/stage-0.md, "What gets past redaction". The same model in another app can be packed differently, so only these exact names count. */
export const HIDING_TESTED: readonly string[] = ['qwen3.5:2b', 'qwen3.5:4b'];

const LIGHT = 'qwen3.5:2b';
/** Light is a fallback. A computer with room for Standard is never pointed to it. */
export const isFallback = (name: string, memoryGb: number): boolean => name.replace(/:latest$/, '') === LIGHT && suggest(memoryGb) !== LIGHT;

/** The largest one this computer has room for. Some memory is always taken by other programs, so 16 GB can report as 15. */
export const suggest = (memoryGb: number): string => OFFERS.findLast(o => memoryGb >= o.memory)!.name;

/** Below this, even Light took more in our tests than the computer has to give. 8 GB can report as 7.5. */
const LEAST = 7;
export const fitsIn = (o: Offer, memoryGb: number): boolean => memoryGb >= Math.max(o.memory, LEAST);
/** What to say before a download on a computer with little memory, and what to do instead. Advice: nothing is refused. */
export function memoryNote(o: Offer, memoryGb: number): string | undefined {
  const has = `This computer has ${Math.round(memoryGb)} GB of memory`, used = `${o.tier} used up to ${o.used} GB in our tests`;
  if (fitsIn(o, memoryGb)) return o.tier === 'Light' && suggest(memoryGb) === o.name ? `${has}, and ${used}. It can be slow here. Close other programs while it works.` : undefined;
  const other = OFFERS.find(x => x.name === suggest(memoryGb))!;
  if (other !== o && o.used < memoryGb * .75) return `${has}, and ${used}. That leaves little for your other programs, so they and Halfdoor can be slow. ${other.tier} is the better choice here.`;
  return other !== o
    ? `${has}, and ${used}. That is probably too little, so it may be very slow or stop. ${other.tier} is the better choice here.`
    : `${has}, and ${used}. That is probably too little for any model Halfdoor offers, so it may be very slow or stop. A computer with 16 GB works better. If you have one at home, it can do the reading for this one: in Halfdoor, open Settings, then the model.`;
}

export async function removeModel(origin: string, name: string): Promise<void> {
  const res = await fetch(`${origin}/api/delete`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name }), redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new LwError('model_error', 'Ollama did not delete the model.');
}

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
