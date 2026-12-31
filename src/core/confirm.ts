import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { ApprovalLevel, Mode, SourceId } from '../contract/common.ts';
import type { SourceConfig } from '../contract/config.ts';
import { confirmedPath, ensureHome, homeDir, replaceFile } from './home.ts';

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

/** Only an open folder waits. A private one runs at the strictest level the person agreed to (see private/levels.ts). */
export function needsConfirmation(src: SourceConfig, realPath: string, home: string = homeDir()): boolean {
  return src.mode === 'open' && !readConfirmed(home).some(c => c.source_id === src.id && c.real_path === realPath && c.mode === 'open');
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
    replaceFile(tmp, confirmedPath(home));
  } finally {
    rmSync(tmp, { force: true });
  }
}
