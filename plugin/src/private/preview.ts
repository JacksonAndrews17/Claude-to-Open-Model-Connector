/**
 * Shows the person what Claude would get from one file, before any job runs. It uses the desk's
 * own hiding, so a preview and a real answer cannot disagree. Nothing here reaches Claude: no job,
 * no event, no file on disk. The last preview stays in memory for a while, so trying another word is quick.
 */
import { LwError } from '../contract/index.ts';
import type { ModelClient, Sources } from '../core/api.ts';
import { loadRoles, prompts, fixedPart } from '../core/roles.ts';
import { spot } from '../work/spot.ts';
import { budget, split } from '../core/split.ts';
import type { Desk, Finds } from './desk.ts';
import type { PagePreview } from './types.ts';
import { readWishes, wishText } from './wishes.ts';

/** With no question, the whole file is shown, and a longer piece would take a small model minutes to check. */
const MAX_PIECE_TOKENS = 6000;
const KEEP_MS = 10 * 60_000;
/** A whole drive can take minutes to list. What was found so far is enough here, and reading checks the file again. */
const LOOK_MS = 2_000;
export const MAX_FILES_LISTED = 200;
export const MAX_TRIAL_WORDS = 50;

export interface PreviewRequest { source: string; file: string; /** Which piece of a long file, from 1. */ part?: number; /** A question for the local model. Left out, the file itself is shown with its details hidden. */ instruction?: string; /** Words to try hiding, on top of the folder's own. Never saved. */ words?: string[] }
export interface Preview {
  files(source: string, find: string): Promise<{ files: string[]; total: number }>;
  run(r: PreviewRequest, signal: AbortSignal): Promise<PagePreview>;
  /** Stops a running preview and drops the one in memory. */
  forget(): void;
  readonly running: boolean;
}

export function createPreview(o: {
  home: string; desk: Pick<Desk, 'find' | 'preview' | 'handsBack'>; stopped: () => boolean; /** As in a real job. */ planted?: () => 'leave_out' | 'tell' | 'off'; steering?: () => boolean;
  /** The settings now. Throws if this folder is not private or the model is not on this computer. */
  use: (source: string) => { sources: Sources; model: ModelClient; modelName: string };
}): Preview {
  let last: { key: string; answer: string; finds: Finds } | undefined, timer: NodeJS.Timeout | undefined, current: AbortController | undefined;
  const keep = (x: typeof last) => {
    clearTimeout(timer);
    last = x;
    if (x) { timer = setTimeout(() => { last = undefined }, KEEP_MS); timer.unref() }
  };
  const cancelled = () => new LwError('cancelled', 'The preview was stopped.');

  return {
    get running() { return current !== undefined },
    forget() { current?.abort(); current = undefined; keep(undefined) },

    async files(source, find) {
      const { files } = await o.use(source).sources.list(source, LOOK_MS), want = find.normalize('NFC').toLowerCase();
      const hits = files.filter(f => f.rel.normalize('NFC').toLowerCase().includes(want));
      return { files: hits.slice(0, MAX_FILES_LISTED).map(f => f.rel), total: hits.length };
    },

    async run({ source, file, part = 1, instruction = '', words = [] }, outer) {
      if (o.stopped()) throw new LwError('floor_stopped', 'Everything is stopped. Press Start again first.');
      current?.abort(); // One at a time: the newest wins.
      const mine = current = new AbortController(), signal = AbortSignal.any([mine.signal, outer]);
      try {
        const { sources, model, modelName } = o.use(source), task = instruction.trim();
        const list = await sources.list(source, LOOK_MS);
        if (!list.counting && !list.cut && !list.files.some(f => f.rel === file)) throw new LwError('unreadable_file', 'That file is not in the folder any more, or Halfdoor can\'t read its type.');
        const { text: whole, scanned } = await sources.readAll(source, file, { signal });
        if (!whole.trim()) throw new LwError('unreadable_file', 'This file has no text in it.');
        const { context_tokens: context } = await model.probe();
        const role = loadRoles(o.home).get('reader')!, wishes = readWishes(o.home), room = budget(context, fixedPart(role, task, undefined, wishText(wishes)));
        if (room.text < 256) throw new LwError('too_large', 'The question is too long for this model.');
        const ranges = split(whole, task ? room.text : Math.min(room.text, MAX_PIECE_TOKENS)), range = ranges[part - 1];
        if (!range) throw new LwError('bad_input', 'This file has no such part.');
        const text = whole.slice(...range), useful = o.desk.handsBack(source), key = JSON.stringify([source, file, text, task, modelName, wishes, useful]);

        let found = last?.key === key ? last : undefined;
        if (!found) {
          keep(undefined);
          let answer = text;
          if (task) {
            const read = o.planted?.() === 'leave_out' ? (await spot(text, { model, context, signal, steering: !!o.steering?.() })).text : text, p = prompts(role, task, read, undefined, wishText(wishes)), reply = await model.chat({ system: p.system, before: p.before, user: p.user, max_tokens: room.answer, signal });
            if (reply.cut_off) throw new LwError('too_large', 'The model\'s answer was too long. Ask for less.');
            if (!(answer = reply.text.trim())) throw new LwError('bad_format', 'The model gave no answer. Try another question.');
          }
          found = { key, answer, finds: await o.desk.find({ source_text: text, answer: { text: answer }, model, context, signal }, useful) };
        }
        if (signal.aborted || o.stopped()) throw cancelled();
        // An unfinished check is tried again next time.
        keep(found.finds.complete ? found : undefined);
        // A message's own sender and recipients are known without the model, as in a real job.
        const known = (sources.known?.(source, file) ?? []).filter(k => !found.finds.secrets.includes(k));
        return {
          ...o.desk.preview({
            source, file, source_text: text, ...(scanned && { scanned }), answer: { text: found.answer }, finds: { ...found.finds, secrets: [...found.finds.secrets, ...known] }, words, asked: !!task, ...(task && { wishes }),
          }),
          ...(ranges.length > 1 && { part: { n: part, of: ranges.length } }),
        };
      } catch (e) { throw signal.aborted ? cancelled() : e }
      finally { if (current === mine) current = undefined }
    },
  };
}
