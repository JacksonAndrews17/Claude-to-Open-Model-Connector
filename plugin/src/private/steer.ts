/**
 * A small model that only says whether a text seems to hold words meant to steer an AI. The person adds it, and everything works
 * without it. It can't say where the words are, and it misses many, so it is a reason to look and never a reason to change
 * anything. Measured in wiki/specialists.md.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { LwError } from '../contract/common.ts';
import { download, modelsDir, present } from './specialist-files.ts';
import { createRunner } from './specialist-host.ts';
import type { ModelFiles } from './specialist-host.ts';
import { pieces } from './specialist-model.ts';
import type { PageSteer } from './types.ts';

const AT = 'https://huggingface.co/patronus-studio/wolf-defender-prompt-injection-edge/resolve/5ad6f87229f61dc293d0c7dee2e8ce09396adf81/';
/** Exactly these bytes, as their maker published them. Anything else is refused. */
export const STEER_FILES = [
  { name: 'steer.onnx', url: `${AT}onnx/int8_int4_embeddings_x86_weight_only/model.onnx`, bytes: 63_756_207, sha256: '94068c581c389ea3f1bbe0231d8e6e135793b2a19f725b54207684962f8fd2a8' },
  { name: 'steer-words.json', url: `${AT}tokenizer.json`, bytes: 15_265_650, sha256: 'b3f42c219f2199c2c79649d4a8dee96a1868db65f15ab83fc47978a485e1ade3' },
] as const;
export const STEER_MB = 79;
/** Short pieces find the most in long files. */
const PIECE = 1200;
/** As its maker set it. Not tuned here. */
const SURE = 0.5;

export interface Steer {
  /** Whether it is on this computer and turned on. */ readonly ready: boolean;
  /** Takes as long for a file with such words as for one without. Not complete when it could not look at all of it. */
  look(text: string, signal: AbortSignal): Promise<{ found: boolean; complete: boolean }>;
  state(): PageSteer;
  add(): void; stop(): void; remove(): void; close(): void;
}

/** `files`, `script` and `from` exist for tests. */
export function createSteer(o: { home: string; on: () => boolean; files?: ModelFiles; script?: string; quietMs?: number; list?: readonly { name: string; url: string; bytes: number; sha256: string }[] }): Steer {
  const list = o.list ?? STEER_FILES, here = o.files ?? (() => { const f = present(modelsDir(o.home), list); return f && { model: f[0]!, words: f[1]! } });
  const runner = createRunner<number>(here, 'steer-child', r => typeof r === 'number' && r >= 0 && r <= 1, { ...(o.script && { script: o.script }), ...(o.quietMs && { quietMs: o.quietMs }) });
  let getting: { abort: AbortController; done: number } | undefined, failed = false, before: Promise<void> = Promise.resolve();
  return {
    get ready() { return o.on() && !!here() },
    async look(text, signal) {
      let found = false;
      const complete = await runner.each(text, pieces(text, PIECE), signal, sure => { found ||= sure > SURE });
      // Files that went away in the meantime looked at nothing.
      return { found, complete: complete && !!here() };
    },
    state: () => getting ? { state: 'downloading', mb: STEER_MB, done: getting.done } : { state: here() ? 'here' : failed ? 'failed' : 'missing', mb: STEER_MB },
    add() {
      if (getting || here()) return;
      const g = getting = { abort: new AbortController(), done: 0 };
      failed = false;
      // One that was just stopped first clears up after itself.
      before = before.then(() => { g.abort.signal.throwIfAborted(); return download(modelsDir(o.home), list, { signal: g.abort.signal, progress: n => { g.done = n } }) })
        .catch(() => { if (getting === g) failed = true }).finally(() => { if (getting === g) getting = undefined });
    },
    stop() { getting?.abort.abort(); getting = undefined },
    remove() {
      if (getting) throw new LwError('bad_input', 'It is still downloading. Stop that first.');
      runner.rest();
      for (const f of list) rmSync(join(modelsDir(o.home), f.name), { force: true, maxRetries: 5, retryDelay: 100 });
    },
    close() { getting?.abort.abort(); runner.close() },
  };
}
