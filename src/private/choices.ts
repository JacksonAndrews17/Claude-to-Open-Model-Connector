/**
 * What the person picked under Settings. How the app looks and behaves is kept in <home>/choices.json. How the work is
 * done stays in the settings file, where it always was. Nothing here lets Claude see more: the choices that do are on
 * the approval level and privacy calls, which ask for confirmation.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { LwError } from '../contract/common.ts';
import { editConfig, loadConfig } from '../core/config.ts';
import { regionOrder } from '../core/region.ts';
import type { DateOrder } from '../core/region.ts';
import { ensureHome, replaceFile } from '../core/home.ts';
import { readAgreed, writeAgreed } from './agreed.ts';
import type { Levels } from './levels.ts';
import { createOther } from './other-computer.ts';
import { STANDARD } from './rules.ts';

const Look = z.strictObject({
  /** Colors. `auto` follows the computer. */
  look: z.enum(['auto', 'light', 'dark']).default('auto'),
  home: z.enum(['3d', 'simple']).default('3d'),
  /** When something waits: open the window, only show the icon at the top of a Mac's screen, or nothing. */
  waiting: z.enum(['open', 'icon', 'nothing']).default('open'),
  /** Keep the window above others while something waits. Mac only. */
  front: z.boolean().default(false),
  key_send: z.enum(['enter', 'shift-enter', 'off']).default('enter'),
  key_reject: z.enum(['off', 'backspace', 'shift-backspace']).default('off'),
  /** What the local model is told about the length of a written answer. */
  length: z.enum(['as_asked', 'short', 'full']).default('as_asked'),
  /** How 03/04/2026 is meant when nothing else in the file says so. `auto` follows the computer's region, and `ask` always points it out. */
  dates: z.enum(['auto', 'day', 'month', 'ask']).default('auto'),
  /** The notice about what Ollama saved earlier was read. */
  saved_seen: z.boolean().default(false),
  /** Ask GitHub once a day whether a newer version is out. Nothing is asked before the person has chosen. */
  updates: z.enum(['ask', 'on', 'off']).default('ask'),
  /** Notices the person has read and doesn't want on every screen: the address of the other computer, and that Ollama saves texts. */
  away_seen: z.string().max(200).default(''), saves_seen: z.boolean().default(false),
});
export const CHOICE_KEYS = Object.keys(Look.shape);
export type Choices = z.infer<typeof Look>;
const Work = z.strictObject({
  parallel: z.number().int().min(1).max(8), timeout_seconds: z.number().int().min(30).max(290),
  expires_minutes: z.number().int().min(1).max(10_080), documents: z.enum(['visible', 'properties', 'log_only']),
});
export type WorkChoices = z.infer<typeof Work>;
// No defaults here, or a change of one thing would reset the rest.
const shape = Look.shape;
export const Change = z.strictObject({
  look: shape.look.unwrap(), home: shape.home.unwrap(), waiting: shape.waiting.unwrap(), front: shape.front.unwrap(),
  key_send: shape.key_send.unwrap(), key_reject: shape.key_reject.unwrap(), length: shape.length.unwrap(), dates: shape.dates.unwrap(), saved_seen: shape.saved_seen.unwrap(), away_seen: shape.away_seen.unwrap(), saves_seen: shape.saves_seen.unwrap(), updates: z.enum(['on', 'off']), ...Work.shape,
}).partial();
export type Change = z.infer<typeof Change>;

const DEFAULTS: Choices = Look.parse({});
const path = (home: string) => join(home, 'choices.json');

/** A file that is missing or damaged, or a choice this version doesn't know, counts as never chosen. */
export function readChoices(home: string): Choices {
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(readFileSync(path(home), 'utf8')) as Record<string, unknown> } catch { return DEFAULTS }
  const out = { ...DEFAULTS } as Record<string, unknown>;
  for (const [k, s] of Object.entries(shape)) { const p = s.safeParse(raw?.[k]); if (p.success) out[k] = p.data }
  return out as Choices;
}
function write(home: string, c: Choices): void {
  ensureHome(home);
  const temp = `${path(home)}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
  replaceFile(temp, path(home));
}

export function readWork(home: string): WorkChoices {
  const c = loadConfig(home);
  return { parallel: c.model.max_parallel, timeout_seconds: c.model.timeout_seconds, expires_minutes: c.approval.expires_minutes, documents: c.attribution.documents };
}

export function changeChoices(home: string, change: Change): void {
  const { parallel, timeout_seconds, expires_minutes, documents, ...look } = change;
  if ([parallel, timeout_seconds, expires_minutes, documents].some(v => v !== undefined)) {
    loadConfig(home); // A file that can't be used is left as it is.
    editConfig(home, raw => {
      const part = (k: string) => (raw[k] ??= {}) as Record<string, unknown>;
      if (parallel !== undefined) part('model').max_parallel = parallel;
      if (timeout_seconds !== undefined) part('model').timeout_seconds = timeout_seconds;
      if (expires_minutes !== undefined) part('approval').expires_minutes = expires_minutes;
      if (documents !== undefined) part('attribution').documents = documents;
    });
  }
  const set = Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined));
  if (Object.keys(set).length) write(home, { ...readChoices(home), ...set });
}

/**
 * Everything as it was on the first day, which is never looser: every private folder is read answer by answer again,
 * and its names and usual details are hidden. Folders, the person's own words, mail and the chosen model stay.
 */
export function resetChoices(home: string, levels: Levels): void {
  for (const f of levels.folders()) {
    if (f.mode !== 'private') continue;
    try {
    levels.change(f.source, 'ask_every', { confirm: false });
    levels.changePrivacy(f.source, { folder_name: 'hidden', file_names: 'hidden', codes: 'hidden', hide: [...new Set([...f.privacy.hide, ...STANDARD.hide])] }, { confirm: false });
    } catch (e) { if (!(e instanceof LwError) || e.code !== 'path_blocked') throw e } // On a disk that isn't connected now.
  }
  // The ones that loosen a rule go too. Back to a model here, if there was one.
  if (readAgreed(home).other?.before) createOther(home).stop();
  writeAgreed(home, { other: undefined, start_level: undefined, unread_chars: undefined, saved: undefined, limits: undefined, follow: undefined, online: undefined, search: undefined });
  editConfig(home, raw => {
    for (const [part, keys] of [['model', ['max_parallel', 'timeout_seconds']], ['approval', ['expires_minutes', 'max_release_chars']], ['attribution', ['documents']]] as const) {
      const p = raw[part] as Record<string, unknown> | undefined;
      if (p) for (const k of keys) delete p[k];
    }
  });
  try { rmSync(path(home), { force: true }) } catch { throw new LwError('internal', 'Some settings could not be put back. Try again.') }
}

const LENGTH = {
  as_asked: '', short: '\n\nKeep a written answer short: two or three sentences, unless the task asks for another length.',
  full: '\n\nGive a full written answer that covers every point that matters, unless the task asks for another length.',
};
export const lengthRule = (home: string): string => LENGTH[readChoices(home).length];
let region: { order: DateOrder | undefined } | undefined;
/** What the computer's region does. Asked once. */
export const usualHere = (): DateOrder | undefined => (region ??= { order: regionOrder() }).order;
export function dateOrder(home: string): DateOrder | undefined { const { dates } = readChoices(home); return dates === 'auto' ? usualHere() : dates === 'ask' ? undefined : dates }
