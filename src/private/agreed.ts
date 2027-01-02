/**
 * The few choices that loosen a rule for everything at once, kept in <home>/agreed.json. They are off until the person
 * confirms them in the app. The settings file alone can't switch them on: Halfdoor uses the stricter of the two.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Config } from '../contract/config.ts';
import { LwError } from '../contract/common.ts';
import { OnlineChoice } from '../contract/online.ts';
import { editConfig, loadConfig } from '../core/config.ts';
import { ensureHome, replaceFile } from '../core/home.ts';

/** Up to this length an answer may go to Claude unread, where the level allows that. */
export const USUAL_CHARS = 4000;
export const MOST_CHARS = 16_000;
/** How a folder that the person adds starts. Never a pause, which always ends. */
export const StartLevel = z.enum(['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto']);
export type StartLevel = z.infer<typeof StartLevel>;
/** `origin` is the one address agreed to, and `card` the hardware address of the computer that answered there then. */
const Other = z.strictObject({ origin: z.url(), card: z.string().regex(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/), before: z.strictObject({ base_url: z.url(), name: z.string() }).optional() });
export type Other = z.infer<typeof Other>;
/** What the local model may do on the web for one folder, tied to where that folder is. */
const Web = OnlineChoice.extend({ root: z.string() });
const shape = { start_level: StartLevel, unread_chars: z.number().int().min(USUAL_CHARS).max(MOST_CHARS), other: Other, saved: z.literal(true), online: z.record(z.string(), Web) };
export interface Agreed { start_level?: StartLevel; unread_chars?: number; other?: Other; /** Ollama may save what it reads, because Halfdoor can't prevent it here. */ saved?: true; online?: Record<string, z.infer<typeof Web>> }

const path = (home: string) => join(home, 'agreed.json');
/** Anything missing or damaged counts as never agreed. */
export function readAgreed(home: string): Agreed {
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(readFileSync(path(home), 'utf8')) as Record<string, unknown> } catch { return {} }
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(shape)) { const p = s.safeParse(raw?.[k]); if (p.success) out[k] = p.data }
  return out as Agreed;
}
export function writeAgreed(home: string, change: Partial<Agreed>): void {
  ensureHome(home);
  const temp = `${path(home)}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify({ ...readAgreed(home), ...change }, null, 2) + '\n', { mode: 0o600 });
  replaceFile(temp, path(home));
}

const sure = (confirm: boolean | undefined) => { if (confirm !== true) throw new LwError('needs_confirmation', 'This checks less, so it needs your confirmation.') };
const ORDER = StartLevel.options;
export const startLevel = (home: string): StartLevel => readAgreed(home).start_level ?? 'ask_every';
export function changeStart(home: string, to: StartLevel, confirm?: boolean): void {
  if (ORDER.indexOf(to) > ORDER.indexOf(startLevel(home))) sure(confirm);
  writeAgreed(home, { start_level: to });
}

/** The settings file can lower the limit by itself, and raise it only as far as the person agreed. */
export const unreadChars = (home: string, c: Config): number => Math.min(c.approval.max_release_chars, readAgreed(home).unread_chars ?? USUAL_CHARS);
export function changeUnread(home: string, to: number, confirm?: boolean): void {
  if (to > unreadChars(home, loadConfig(home))) sure(confirm);
  // A crash in between leaves the lower one.
  const write = () => editConfig(home, raw => { raw.approval = { ...(raw.approval as object | undefined), max_release_chars: to } });
  write();
  writeAgreed(home, { unread_chars: Math.max(to, USUAL_CHARS) });
}
