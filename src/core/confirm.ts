import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { APPROVAL_LEVELS, ApprovalLevel, Mode, SourceId } from '../contract/common.ts';
import type { SourceConfig } from '../contract/config.ts';
import { confirmedPath, ensureHome, homeDir } from './home.ts';

const Confirmation = z.strictObject({
  source_id: SourceId, real_path: z.string().min(1), mode: Mode, approval_level: ApprovalLevel, confirmed_at: z.iso.datetime(),
});
export type Confirmation = z.infer<typeof Confirmation>;

/** A missing or damaged file means nothing is confirmed. */
export function readConfirmed(home: string): Confirmation[] {
  try {
    return z.array(Confirmation).parse(JSON.parse(readFileSync(confirmedPath(home), 'utf8')));
  } catch {
    return [];
  }
}

export function needsConfirmation(src: SourceConfig, realPath: string, home: string = homeDir()): boolean {
  if (src.mode === 'private' && src.approval_level === 'ask_every') return false;
  const c = readConfirmed(home).find(x => x.source_id === src.id && x.real_path === realPath);
  if (!c) return true;
  return (src.mode === 'open' && c.mode !== 'open')
    || APPROVAL_LEVELS.indexOf(src.approval_level) > APPROVAL_LEVELS.indexOf(c.approval_level);
}

export function confirmSource(home: string, src: SourceConfig, realPath: string, now: Date = new Date()): void {
  ensureHome(home);
  const all: Confirmation[] = [
    ...readConfirmed(home).filter(x => x.source_id !== src.id),
    { source_id: src.id, real_path: realPath, mode: src.mode, approval_level: src.approval_level, confirmed_at: now.toISOString() },
  ];
  const tmp = `${confirmedPath(home)}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600, flag: 'wx' });
    renameSync(tmp, confirmedPath(home));
  } finally {
    rmSync(tmp, { force: true });
  }
}
