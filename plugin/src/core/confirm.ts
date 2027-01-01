import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { ApprovalLevel, Mode, SourceId } from '../contract/common.ts';
import { Privacy } from '../contract/config.ts';
import type { SourceConfig } from '../contract/config.ts';
import { confirmedPath, ensureHome, homeDir, replaceFile } from './home.ts';
import { STANDARD, strictest, tidy } from '../private/rules.ts';

const Confirmation = z.strictObject({
  source_id: SourceId, real_path: z.string().min(1), mode: Mode, approval_level: ApprovalLevel, confirmed_at: z.iso.datetime(),
  privacy: Privacy.optional(),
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

const write = (home: string, all: Confirmation[]) => {
  const tmp = `${confirmedPath(home)}.${randomUUID()}.tmp`;
  try { writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600, flag: 'wx' }); replaceFile(tmp, confirmedPath(home)) }
  finally { rmSync(tmp, { force: true }) }
};

/** Drops what was agreed for a folder the person removed themselves. */
export function forgetSource(home: string, match: { source_id?: string; real_path?: string }): void {
  const all = readConfirmed(home), rest = all.filter(c => c.source_id !== match.source_id && c.real_path !== match.real_path);
  if (rest.length !== all.length) write(home, rest);
}

/** Only an open folder waits. A private one runs at the strictest level the person agreed to (see private/levels.ts). */
export function needsConfirmation(src: SourceConfig, realPath: string, home: string = homeDir()): boolean {
  return src.mode === 'open' && !readConfirmed(home).some(c => c.source_id === src.id && c.real_path === realPath && c.mode === 'open');
}

/**
 * Records what is in `src`, so pass only what the person agreed to, never the settings file's own wishes.
 * Words they asked to hide are kept even if `src` lacks them, unless `dropWords` says they removed some.
 */
export function confirmSource(home: string, src: SourceConfig, realPath: string, now: Date = new Date(), { dropWords = false } = {}): void {
  ensureHome(home);
  const words = dropWords ? [] : readConfirmed(home).find(x => x.source_id === src.id)?.privacy?.words ?? [];
  const given = src.privacy || words.length ? tidy({ ...(src.privacy ?? STANDARD), words: [...words, ...(src.privacy?.words ?? [])] }) : undefined;
  // Agreeing to an open folder says nothing about what a private one may show.
  const privacy = given && (src.mode === 'open' ? strictest(STANDARD, given) : given);
  const all: Confirmation[] = [
    ...readConfirmed(home).filter(x => x.source_id !== src.id),
    { source_id: src.id, real_path: realPath, mode: src.mode, approval_level: src.approval_level, confirmed_at: now.toISOString(), ...(privacy && { privacy }) },
  ];
  write(home, all);
}
