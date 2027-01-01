/** The person's own words that are hidden in every private folder. Kept apart from confirmed.json, which older versions read. */
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { PrivateWord } from '../contract/index.ts';
import { ensureHome, replaceFile } from '../core/home.ts';

const Saved = z.strictObject({ words: z.array(PrivateWord) });
const pathOf = (home: string) => join(home, 'everywhere.json');

export function readEverywhere(home: string): string[] {
  try { return Saved.parse(JSON.parse(readFileSync(pathOf(home), 'utf8'))).words } catch { return [] }
}
export function writeEverywhere(home: string, words: string[]): void {
  ensureHome(home);
  const tmp = `${pathOf(home)}.${randomUUID()}.tmp`;
  try { writeFileSync(tmp, JSON.stringify({ words }, null, 2), { mode: 0o600, flag: 'wx' }); replaceFile(tmp, pathOf(home)) }
  finally { rmSync(tmp, { force: true }) }
}
