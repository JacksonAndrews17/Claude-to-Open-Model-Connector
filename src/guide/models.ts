/** Step 1 of setup: which model suits this computer, and downloading it with Ollama. Ollama does the downloading, not Halfdoor. */
import { Readable } from 'node:stream';
import { LwError } from '../contract/index.ts';
import { isMade, known } from './catalog.ts';
import type { Recipe } from './catalog.ts';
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

  /** Makes the model from one file of what was just downloaded. Ollama checked that file against its sha256, and knows it by that alone. */
  async function make(name: string, r: Recipe, origin: string, signal: AbortSignal): Promise<void> {
    const post = async (path: string, body: object) => { const res = await fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal }); return res.ok ? await res.json() as Record<string, unknown> : undefined };
    const { from, file, ...settings } = r, m = known(name)!, license = typeof from === 'string' ? (await post('/api/show', { model: from }))?.license : `${m.license.name}\n${m.license.page}`;
    const made = await post('/api/create', { model: name, files: { 'model.gguf': `sha256:${file}` }, ...settings, ...(license !== undefined && { license }), stream: false });
    const got = made && !made.error ? await post('/api/show', { model: name }) : undefined;
    if (typeof got?.modelfile === 'string' && isMade(r, got.modelfile)) return;
    if (got) await removeModel(origin, name).catch(() => { /* it is refused below either way */ });
    throw new LwError('model_error', 'Ollama could not set this model up. Its maker may have changed the files since we tested it, or Ollama needs an update. Nothing was changed in Halfdoor.');
  }
  const has = async (origin: string, name: string, signal: AbortSignal) => { const res = await fetch(`${origin}/api/tags`, { redirect: 'error', signal }), b = await res.json() as { models?: { name?: unknown }[] }; return !!b.models?.some(m => m.name === name) };

  async function run(mine: Download, origin: string, signal: AbortSignal, free?: number): Promise<void> {
    const r = known(mine.name)?.make;
    if (!r) return fetchModel(mine, mine.name, origin, signal, free);
    if (typeof r.from !== 'string') { await bring(mine, { ...r.from, file: r.file }, origin, signal, free); return make(mine.name, r, origin, signal) }
    const had = await has(origin, r.from, signal);
    await fetchModel(mine, r.from, origin, signal, free);
    try { await make(mine.name, r, origin, signal) }
    // The parts it doesn't need go again. The file it shares with the new one stays.
    finally { if (!had) await removeModel(origin, r.from as string).catch(() => { /* it only takes up space */ }) }
  }

  /** Passes one file on to Ollama as it comes in, so it is never on the disk twice. Ollama works out the sha256 itself and keeps nothing else. Only the file's address is sent. */
  async function bring(mine: Download, f: { url: string; bytes: number; file: string }, origin: string, signal: AbortSignal, free?: number): Promise<void> {
    const to = `${origin}/api/blobs/sha256:${f.file}`;
    mine.total = f.bytes;
    if ((await fetch(to, { method: 'HEAD', redirect: 'error', signal })).ok) { mine.done = f.bytes; return }
    if (free !== undefined && f.bytes + SPARE > free) throw new LwError('too_large', `This model needs ${(f.bytes / 1e9).toFixed(1)} GB and some room to spare, and there isn't that much free space. Free some up first, or choose a smaller one.`);
    const res = await fetch(f.url, { signal }).catch(() => undefined);
    if (signal.aborted) throw new LwError('cancelled', 'Stopped.');
    if (!res?.ok || !res.body) throw new LwError('model_error', 'The model could not be downloaded from Hugging Face. Check your internet connection, then press Download to try again.');
    let wrong = false;
    const body = Readable.from((async function* () {
      for await (const c of Readable.fromWeb(res.body as never) as AsyncIterable<Buffer>) {
        if ((mine.done += c.length) > f.bytes) { wrong = true; throw new Error('too long') }
        yield c;
      }
      wrong = mine.done !== f.bytes;
    })());
    const put = await fetch(to, { method: 'POST', body: Readable.toWeb(body) as never, duplex: 'half', redirect: 'error', signal } as RequestInit).catch(() => undefined);
    if (signal.aborted) throw new LwError('cancelled', 'Stopped.');
    if (wrong || put?.status === 400) throw new LwError('model_error', 'The download was not the expected file, so it was thrown away. Press Download to try again.');
    if (!put?.ok) throw new LwError('model_error', 'The download stopped before it finished. Press Download to try again.');
  }

  async function fetchModel(mine: Download, name: string, origin: string, signal: AbortSignal, free?: number): Promise<void> {
    const res = await fetch(`${origin}/api/pull`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name, stream: true }), redirect: 'error', signal,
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
