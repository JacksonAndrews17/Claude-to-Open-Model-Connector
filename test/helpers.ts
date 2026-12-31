import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { confirmSource } from '../src/core/confirm.ts';
import { createCore } from '../src/core/core.ts';
import type { CoreOptions } from '../src/core/core.ts';
import type { Core } from '../src/core/api.ts';
import type { Event } from '../src/contract/index.ts';
import { startFakeModel } from '../src/fake-model/server.ts';
import type { FakeModelOptions } from '../src/fake-model/server.ts';

export const me = { app: 'test-client' };
export const SCHEMA = { type: 'object', properties: { clause: { type: 'string' }, notice_days: { type: 'integer' } }, required: ['clause', 'notice_days'] };

export interface SetupOptions { files?: Record<string, string>; model?: FakeModelOptions; parallel?: number; confirm?: boolean; mode?: 'open' | 'private'; context?: number; core?: Partial<CoreOptions> }

/** A temporary data folder with one source called "docs", a fake model and a running core. */
export async function setup(o: SetupOptions = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-')));
  const home = join(base, 'home'), docs = join(base, 'docs');
  mkdirSync(home); mkdirSync(docs);
  for (const [n, t] of Object.entries(o.files ?? { 'a.md': 'alpha', 'b.md': 'beta', 'c.md': 'gamma' })) writeFileSync(join(docs, n), t);
  const fake = await startFakeModel(o.model);
  const src = { id: 'docs', path: docs, mode: o.mode ?? 'open', approval_level: 'ask_every' } as const;
  const writeConfig = (extra: object = {}) => writeFileSync(join(home, 'config.json'), JSON.stringify({
    model: { base_url: fake.url, name: 'fake-model', max_parallel: o.parallel ?? 2, context_tokens: o.context ?? 8192 }, sources: [src], ...extra,
  }));
  writeConfig();
  if (o.confirm !== false) confirmSource(home, src, docs);
  const open = () => createCore({ home, offlineProbeMs: 20, offlineGraceMs: 400, ...o.core });
  let core = await open();
  return {
    home, docs, fake, src, writeConfig,
    get core() { return core },
    async restart() { await core.close(); core = await open() },
    async crash() { core = await open() },
    async events(): Promise<Event[]> { const out: Event[] = []; for (;;) { const p = await core.floorEvents({ after: out.length, limit: 500 }); out.push(...p.events); if (!p.more) return out } },
    async close() { await core.close(); await fake.close(); rmSync(base, { recursive: true, force: true }) },
  };
}

export const job = { source: 'docs', label: 'Test job', instruction: 'Say what this is.', role: 'reader', split: 'per_file' } as const;

export async function finish(core: Core, job_id: string) {
  const results = [];
  let after = 0;
  for (;;) {
    const r = await core.checkJob(me, { job_id, after, wait_seconds: 10 });
    results.push(...r.results); after = r.next_after;
    if (!r.more && ['done', 'failed', 'cancelled'].includes(r.status)) return { ...r, results };
  }
}
