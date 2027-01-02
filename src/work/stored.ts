/**
 * Keeps jobs whose results stay with the person on this computer's disk, so that a restart doesn't lose them. Off until
 * the person chooses it. The files hold real details, in Halfdoor's own data folder, readable only by this account.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { replaceFile, storedDir } from '../core/home.ts';
import { listShape } from '../core/schema.ts';
import type { Piece, Plan } from './work.ts';

/** Goes up when the shape of a plan changes. Files of another version are left out. */
const VERSION = 1, WAIT_MS = 3_000;
export const STORED = /^(job_\d+)\.bin$/;

export interface Stored {
  /** Written soon, and only while the person wants that. */
  changed(p: Plan): void;
  gone(id: string): void;
  load(): Plan[];
  /** Writes what is still waiting. */ flush(): void;
  /** The person no longer wants this. */ clear(): void;
}

export function createStored(o: { home: string; on: () => boolean }): Stored {
  const dir = storedDir(o.home), waiting = new Map<string, Plan>(), file = (id: string) => join(dir, `${id}.bin`);
  let timer: NodeJS.Timeout | undefined;

  function write(p: Plan) {
    const { shapes: _, before: _b, ...rest } = p, bare = ({ looks: _l, ...x }: Piece) => x, /* No text of web pages on the disk. */ plan = { ...rest, pieces: p.pieces.map(bare), all: bare(p.all) }, temp = `${file(p.id)}.tmp`;
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(temp, serialize({ version: VERSION, plan }), { mode: 0o600 });
      replaceFile(temp, file(p.id));
    } catch (e) { rmSync(temp, { force: true }); console.error('a job could not be kept on the disk:', (e as Error).name) }
  }
  const flush = () => {
    clearTimeout(timer); timer = undefined;
    if (o.on()) for (const p of waiting.values()) write(p);
    waiting.clear();
  };

  return {
    flush,
    changed(p) {
      // What Claude can follow has its own rules, and its open results are on the disk anyway.
      // Halfdoor promises never to save mail, so jobs on a mailbox stay in memory.
      if (p.seen || p.root.startsWith('mail:') || !o.on()) return;
      waiting.set(p.id, p);
      timer ??= setTimeout(flush, WAIT_MS).unref();
    },
    gone(id) { waiting.delete(id); rmSync(file(id), { force: true }) },
    load() {
      if (!o.on()) return [];
      let names: string[] = [];
      try { names = readdirSync(dir).filter(f => STORED.test(f)) } catch { /* nothing kept yet */ }
      return names.flatMap(f => {
        try {
          const { version, plan } = deserialize(readFileSync(join(dir, f))) as { version: number; plan: Omit<Plan, 'shapes'> };
          if (version !== VERSION || `${plan.id}.bin` !== f) return [];
          const shapes = new Map(plan.steps.flatMap(s => s.output_schema ? [[s.id, listShape(s.output_schema, s.instruction)] as const] : []));
          return [{ ...plan, shapes, state: plan.state === 'running' ? 'stopped' as const : plan.state }];
        } catch { return [] }
      }).sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)));
    },
    clear() { clearTimeout(timer); timer = undefined; waiting.clear(); rmSync(dir, { recursive: true, force: true }) },
  };
}
