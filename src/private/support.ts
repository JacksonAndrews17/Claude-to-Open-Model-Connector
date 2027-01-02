/**
 * "Copy details for support": what someone who helps needs to know, and nothing about what the person works on. Only numbers,
 * versions and words from fixed lists go in. Never text from a file, a file's or folder's name or place, a job's name, an address, a word
 * the person added, or a line of the technical log, which can hold any of those.
 */
import { release, totalmem } from 'node:os';
import type { ErrorCode, Event } from '../contract/index.ts';
import { ErrorCode as Codes } from '../contract/index.ts';
import { known } from '../guide/catalog.ts';
import { fromFile } from './news.ts';
import type { PageModels, PageState } from './types.ts';

/** Where people can write to. If it is empty, the app points to the public page for questions. */
export const SUPPORT_EMAIL = 'jacksonandrews569@gmail.com';
export const ISSUES = 'https://github.com/JacksonAndrews17/Halfdoor/issues';

const SYSTEM: Partial<Record<NodeJS.Platform, string>> = { darwin: 'Mac', win32: 'Windows', linux: 'Linux' };
const WEEK = 7 * 86_400_000;
const yes = (v: unknown) => v ? 'yes' : 'no';
const counted = (list: string[]) => [...new Set(list)].map(k => `${k} ${list.filter(x => x === k).length}`).join(', ') || 'none';

export interface SupportParts {
  version: string; now: number; events: Event[]; page: Pick<PageState, 'folders' | 'jobs' | 'stopped' | 'model_off' | 'model_saves' | 'other_computer' | 'form_gone'>;
  models?: PageModels; /** The small model that finds private details. */ check: boolean; updates: string;
  /** For tests. */ platform?: NodeJS.Platform; arch?: string; system?: string; node?: string; memoryGb?: number; file?: boolean;
}

export function supportText(p: SupportParts): string {
  const { platform = process.platform, arch = process.arch, system = release(), node = process.version, memoryGb = totalmem() / 1024 ** 3, file = fromFile() } = p;
  const since = p.events.filter(e => p.now - Date.parse(e.ts) < WEEK), codes = new Set<string>(Codes.options);
  const problems = since.flatMap(e => 'error_code' in e && typeof e.error_code === 'string' && codes.has(e.error_code) ? [e.error_code as ErrorCode] : []);
  const ended = since.flatMap(e => e.type === 'job.done' ? ['finished'] : e.type === 'job.with_person' ? ['kept in Halfdoor'] : e.type === 'job.failed' ? ['stopped early'] : e.type === 'job.cancelled' ? ['cancelled'] : []);
  // A name the person gave a model can say anything, so only the ones Halfdoor offers are named.
  const chosen = p.models?.chosen, offer = chosen && known(chosen.name), folders = p.page.folders.filter(f => f.kind !== 'mail'), mail = p.page.folders.length - folders.length;
  return [
    `Halfdoor ${p.version}, ${file ? 'desktop download' : 'plugin or own copy'}`,
    `Computer: ${SYSTEM[platform] ?? 'another system'} ${/^\d{1,5}(\.\d{1,6}){0,3}/.exec(system)?.[0] ?? ''} (${arch}), ${Math.round(memoryGb)} GB of memory`,
    `Node.js ${node}`,
    `Model apps open: ${p.models?.apps.map(a => `${a.app} with ${a.models.length} ${a.models.length === 1 ? 'model' : 'models'}`).join(', ') || 'none'}`,
    `Model: ${!chosen ? 'none chosen' : `${offer?.name ?? 'one that is not in Halfdoor\'s list'}, ${chosen.ready ? 'can be reached' : 'can\'t be reached'}`}`,
    `Model on another computer: ${yes(p.page.other_computer)}`,
    `Not answering when last asked: ${yes(p.page.model_off)}`,
    `Waiting for a choice about saved text: ${yes(p.page.model_saves === 'ask')}`,
    `Extra privacy check: ${p.check ? 'there' : 'not there'}`,
    `Private folders: ${folders.filter(f => f.mode === 'private').length}, open folders: ${folders.filter(f => f.mode === 'open').length}, mailboxes: ${mail}`,
    `Folders waiting for a choice: ${(p.page.form_gone ?? []).length}`,
    `Checking: ${counted(p.page.folders.filter(f => f.mode === 'private').map(f => f.level))}`,
    `Everything stopped: ${yes(p.page.stopped)}`,
    `Answers waiting: ${p.page.jobs.reduce((n, j) => n + j.items.length, 0)}`,
    `Jobs in the last 7 days: ${counted(ended)}`,
    `Problems in the last 7 days: ${counted(problems)}`,
    `Looks for new versions: ${p.updates}`,
  ].join('\n');
}
