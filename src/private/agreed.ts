/**
 * The few choices that loosen a rule for everything at once, kept in <home>/agreed.json. They are off until the person
 * confirms them in the app. The settings file alone can't switch them on: Halfdoor uses the stricter of the two.
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Config } from '../contract/config.ts';
import { LwError } from '../contract/common.ts';
import { OnlineChoice, SearchPick } from '../contract/online.ts';
import { editConfig, loadConfig } from '../core/config.ts';
import { ensureHome, replaceFile } from '../core/home.ts';

/** Up to this length an answer may go to Claude unread, where the level allows that. */
export const USUAL_CHARS = 4000;
export const MOST_CHARS = 60_000;
/** How a folder that the person adds starts. Never a pause, which always ends. */
export const StartLevel = z.enum(['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto']);
export type StartLevel = z.infer<typeof StartLevel>;
/** `origin` is the one address agreed to, and `card` the hardware address of the computer that answered there then. */
const Other = z.strictObject({ origin: z.url(), card: z.string().regex(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/), before: z.strictObject({ base_url: z.url(), name: z.string() }).optional() });
export type Other = z.infer<typeof Other>;
/** What the local model may do on the web for one folder, tied to where that folder is. */
const Web = OnlineChoice.extend({ root: z.string() });

/**
 * Limits the person can lift, for everything at once. The first choice of each is the careful one and the one in force
 * until they choose. Every later one is looser, so it needs their yes. Add a new limit here and a row in
 * pages/approval/63-settings.js.
 */
export const LIMITS = {
  /** Answers read from a picture: always wait, or follow the folder's approval level. */
  scans: ['wait', 'level'],
  /** Answers whose checks did not finish, or that repeat how the person likes answers written. */
  unfinished: ['wait', 'level'],
  /** Who picks the files when a search could tell Claude what is in a private folder. */
  picking: ['person', 'claude'],
  /** Files left out of jobs: hidden ones, ones named like passwords and Halfdoor's own copies; all but those copies; or none. */
  files: ['usual', 'copies', 'all'],
  /** A result saved under a name that is taken. */
  same_name: ['both', 'replace'],
  /** Prices, times, days and job titles that the model lists as private and that, by how they are written, are nobody's detail: hidden too, or shown. */
  useful: ['hide', 'show'],
  /** Where results that stay with the person are until they are saved. */
  keep_results: ['memory', 'disk'],
  /** How often Claude may have the same answer done again. The person is never limited. */
  rounds: ['few', 'any'],
  /** Text in a file that looks like an instruction to an AI: the model reads the file without it, or with it while the person is told, or nobody looks. */
  planted: ['leave_out', 'tell', 'off'],
  /** Whether the small model for that is used too, once the person has added it. */
  steer_check: ['on', 'off'],
  /** When the model is asked to look for such text too, which takes another question for each file: in jobs that go online or act on websites, in every job, or never. */
  steering: ['online', 'always', 'never'],
  /** A letter or other text is written once, or then checked for all that was asked for, which takes about three times as long. */
  letters: ['once', 'checked'],
  /** What the buttons of the live view inside Claude may do: only what stops or opens, or start work and go on too. Claude could press them. */
  in_chat: ['stop', 'start'],
} as const;
export type LimitName = keyof typeof LIMITS;
export type Limits = { [K in LimitName]: (typeof LIMITS)[K][number] };
/** What Claude gets from a job with steps over all files of one private folder, the strictest first. */
export const Follow = z.enum(['nothing', 'progress', 'answers', 'doubts']);
export type Follow = z.infer<typeof Follow>;

/** Who the person picked to do the searching. */
const Search = z.strictObject({ service: SearchPick.shape.service, address: z.url().optional() }).refine(s => s.service !== 'own' || !!s.address);
const shape = { start_level: StartLevel, unread_chars: z.number().int().min(USUAL_CHARS).max(MOST_CHARS), other: Other, saved: z.literal(true),
  limits: z.record(z.string(), z.string()), follow: z.record(z.string(), z.strictObject({ root: z.string(), to: Follow })), online: z.record(z.string(), Web), search: Search };
export const AGREED_KEYS = Object.keys(shape);
export interface Agreed { start_level?: StartLevel; unread_chars?: number; other?: Other; /** Ollama may save what it reads, because Halfdoor can't prevent it here. */ saved?: true; limits?: Record<string, string>; /** By folder. `root` ties it to the folder it was chosen for. */ follow?: Record<string, { root: string; to: Follow }>; online?: Record<string, z.infer<typeof Web>>; search?: z.infer<typeof Search> }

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

/** Anything this version doesn't know counts as never chosen. */
export function readLimits(home: string): Limits {
  const had = readAgreed(home).limits ?? {};
  return Object.fromEntries(Object.entries(LIMITS).map(([k, all]) => [k, (all as readonly string[]).includes(had[k] ?? '') ? had[k] : all[0]])) as Limits;
}
export function changeLimit(home: string, name: LimitName, to: string, confirm?: boolean): void {
  const all: readonly string[] = LIMITS[name], at = all.indexOf(to);
  if (at < 0) throw new LwError('bad_input', 'That is not one of the choices.');
  const limits = readLimits(home);
  if (at > all.indexOf(limits[name])) sure(confirm);
  writeAgreed(home, { limits: { ...limits, [name]: to } });
}

/** A mailbox has no place on the disk. A folder that moved or is gone has nothing agreed. */
const rootOf = (path: string) => { if (path.startsWith('mail:')) return path; try { return realpathSync.native(path) } catch { return undefined } };
export function followOf(home: string, source: string, path: string): Follow {
  const all = readAgreed(home).follow, f = all && Object.hasOwn(all, source) ? all[source] : undefined;
  return f && f.root === rootOf(path) ? f.to : 'nothing';
}
export const atLeast = (is: Follow, wanted: Follow): boolean => Follow.options.indexOf(is) >= Follow.options.indexOf(wanted);
export function changeFollow(home: string, source: string, path: string, to: Follow, confirm?: boolean): void {
  const root = rootOf(path), was = followOf(home, source, path);
  if (root === undefined) throw new LwError('path_blocked', 'This folder could not be found on this computer.');
  if (to === 'doubts' && path.startsWith('mail:')) throw new LwError('bad_input', 'For a mailbox, Claude can get the answers, but not which ones look doubtful.');
  if (to !== was && atLeast(to, was) && confirm !== true) throw new LwError('needs_confirmation', 'This tells Claude more, so it needs your confirmation.');
  writeAgreed(home, { follow: { ...readAgreed(home).follow, [source]: { root, to } } });
}
/** For a folder that was removed, or stopped being private. */
export function dropFollow(home: string, source: string): void {
  const { [source]: gone, ...follow } = readAgreed(home).follow ?? {};
  if (gone) writeAgreed(home, { follow });
}
