/**
 * Jobs with steps, as the Halfdoor app shows and steers them. Only the person gets here: every call needs
 * the page's own token, a connected terminal is refused, and nothing in this file answers Claude.
 */
import { spawn } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { basename, isAbsolute } from 'node:path';
import { z } from 'zod';
import { Helper, KeptJobId, looserOnline, LwError, MAX_TRIAL, Mark, OnlineChoice, SaveAs, SearchPick, StepId } from '../contract/index.ts';
import type { Online } from '../online/online.ts';
import type { KeptJobs, Work, WorkJob } from '../contract/index.ts';
import type { FileSaver } from '../files/saver.ts';
import { toKeep } from '../tasks/kept.ts';
import type { PageKept, PageSaved, PageWork, PageWorkJob } from './types.ts';

const job_id = z.string().max(40), unit_id = z.string().min(1).max(80);
const Body = {
  'work-assign': z.strictObject({ job_id, step: StepId, who: Helper }),
  'work-start': z.strictObject({ job_id }),
  'work-again': z.strictObject({ job_id, files: z.union([z.literal('all'), z.number().int().min(1).max(MAX_TRIAL)]) }),
  'work-redo': z.strictObject({ job_id, units: z.array(unit_id).min(1).max(2000), note: z.string().trim().min(1).max(2000), whole: z.literal(true).optional() }),
  'work-count': z.strictObject({ job_id, counted: z.boolean() }),
  'work-fill': z.strictObject({ job_id, step: StepId, unit_id, n: z.number().int().min(0).max(100_000), values: z.record(z.string().max(200), z.unknown()) }),
  'work-edit': z.strictObject({ job_id, unit_id, n: z.number().int().min(0).max(100_000), change: z.union([z.strictObject({ values: z.record(z.string().max(200), z.unknown()) }), z.strictObject({ text: z.string().max(400_000) })]) }),
  'work-mark': z.strictObject({ job_id, unit_id, mark: Mark }),
  'work-save': z.strictObject({ job_id, as: SaveAs, name: z.string().trim().min(1).max(200), step: StepId.optional(), into: z.string().min(1).max(200).optional() }),
  'work-keep': z.strictObject({ job_id, title: z.string().trim().min(1).max(120), for_what: z.string().trim().max(500) }),
  'kept-remove': z.strictObject({ id: KeptJobId }),
  'work-folder': z.strictObject({ job_id }),
  'work-stop': z.strictObject({ job_id }),
  'work-discard': z.strictObject({ job_id, confirm: z.boolean().default(false) }),
  'online-folder': z.strictObject({ source: z.string().min(1).max(200), choice: OnlineChoice, confirm: z.boolean().default(false) }),
  'online-job': z.strictObject({ job_id, choice: OnlineChoice.nullable(), confirm: z.boolean().default(false) }),
  'online-answer': z.strictObject({ id: z.string().max(60), send: z.boolean(), words: z.string().max(1000).optional() }),
  'online-search': SearchPick.extend({ confirm: z.boolean().default(false) }),
  'online-key-forget': z.strictObject({}),
  'online-clear': z.strictObject({ confirm: z.boolean().default(false) }),
};

/** Shows a folder in Finder, Explorer or the like. Never runs what is in it. */
export function showFolder(folder: string, platform = process.platform): void {
  // Looked at again at this moment: a shortcut put there since could lead anywhere.
  if (!isAbsolute(folder) || !lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new LwError('path_blocked', 'That folder is not there any more.');
  const [program, args] = platform === 'darwin' ? ['/usr/bin/open', ['-a', 'Finder', folder]] as const
    : platform === 'win32' ? [`${process.env.SystemRoot ?? 'C:\\Windows'}\\explorer.exe`, [folder]] as const : ['/usr/bin/xdg-open', [folder]] as const;
  const child = spawn(program, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => { /* no such program here: the screen names the folder too */ });
  child.unref();
}

const ENDED = new Set<WorkJob['state']>(['done', 'failed', 'stopped']);

export interface WorkPage {
  list(): PageWork[];
  /** Jobs kept for next time, without their steps. */ kept(): PageKept[];
  /** How many jobs need the person: one to start, or results nobody looked at. */ waiting(): number;
  /** Where the window should land for the newest of those. */ due(): string | undefined;
  get(name: string, query: URLSearchParams): Promise<object> | undefined;
  /** Undefined when the call is not one of these. */
  post(name: string, raw: unknown): Promise<object> | undefined;
}

export function createWorkPage(o: { work: Work; saver?: FileSaver; kept?: KeptJobs; online?: Online; show?: (folder: string) => void }): WorkPage {
  const { work, saver, kept, online, show = showFolder } = o;
  /** Results the person opened, and where each job was last saved. Gone with the process, like the results. */
  const seen = new Set<string>(), folders = new Map<string, string>();
  /** Trials the person started from a job that still waits. "Read all" then starts that job, or it would wait for ever. */
  const from = new Map<string, string>();
  const find = (id: string) => { const j = work.jobs().find(x => x.job_id === id); if (!j) throw new LwError('unknown_job', 'That job is not here any more.'); return j };
  const resultOf = (id: string, step?: string) => { try { return work.result(id, step) } catch (e) { if (e instanceof LwError) return undefined; throw e } };
  const needs = (j: WorkJob) => j.state === 'to_start' || !!j.online?.waiting.length || (ENDED.has(j.state) && j.unsaved && !seen.has(j.job_id));
  /** Which piece belongs to which file, so a trial answer can be marked while it waits under Review. Only where a name fits one piece. */
  const unitsOf = (j: WorkJob) => {
    const r = j.trial ? resultOf(j.job_id) : undefined, by = new Map<string, Set<string>>();
    for (const x of r ? [...r.rows, ...r.documents, ...r.empty] : []) if (x.file) by.set(x.file, (by.get(x.file) ?? new Set()).add(x.unit_id));
    return [...by].flatMap(([file, u]) => u.size === 1 ? [{ file, unit_id: [...u][0]! }] : []);
  };
  const list = (): PageWork[] => work.jobs().map(j => {
    const { steps: _, online: web, ...rest } = j, units = unitsOf(j);
    // The list of what was looked up can be long, and comes with the job itself.
    return { ...rest, ...(web && { online: { ...web, looked: [] }, looked: web.looked.length }), needs: needs(j), ...(units.length && { units }) };
  });

  const web = (): Online => { if (!online) throw new LwError('internal', 'This is not available here.'); return online };

  async function run(name: keyof typeof Body, raw: unknown): Promise<object> {
    const read = <T>(s: z.ZodType<T>): T => { const p = s.safeParse(raw); if (!p.success) throw new LwError('bad_input', 'The request could not be read.'); return p.data };
    switch (name) {
      case 'work-assign': { const b = read(Body[name]); work.assign(b.job_id, b.step, b.who); break }
      case 'work-start': await work.start(read(Body[name]).job_id); break;
      case 'work-again': { const b = read(Body[name]); 
        const first = from.get(b.job_id) ?? b.job_id, waits = work.jobs().some(j => j.job_id === first && j.state === 'to_start');
        if (b.files === 'all' && waits) { await work.start(first); return { ok: true, job_id: first } }
        const id = await work.runAgain(b.job_id, b.files);
        if (waits) from.set(id, first);
        return { ok: true, job_id: id };
      }
      case 'work-redo': { const b = read(Body[name]); await work.redo(b.job_id, b.units, b.note, b.whole); seen.delete(b.job_id); break }
      case 'work-count': { const b = read(Body[name]); await work.countOthers(b.job_id, b.counted); seen.delete(b.job_id); break }
      case 'work-fill': { const b = read(Body[name]); await work.fill(b.job_id, b.step, b.unit_id, b.n, b.values); seen.delete(b.job_id); break }
      case 'work-edit': { const b = read(Body[name]); work.edit(b.job_id, b.unit_id, b.n, b.change); break }
      case 'work-mark': { const b = read(Body[name]); work.mark(b.job_id, b.unit_id, b.mark); break }
      case 'work-save': {
        const b = read(Body[name]);
        if (!saver) throw new LwError('internal', 'Saving is not available here.');
        if (find(b.job_id).state === 'running') throw new LwError('bad_input', 'Halfdoor is still working on this. Save it when that is done.');
        const s = await saver.save(work.result(b.job_id, b.step), b.as, b.name, b.into);
        folders.set(b.job_id, s.folder);
        // What an earlier step made is not the whole result.
        if (!b.step) work.saved(b.job_id);
        return { ok: true, saved: { ...s, where: basename(s.folder) } satisfies PageSaved };
      }
      case 'work-keep': {
        const b = read(Body[name]), j = find(b.job_id);
        if (!kept) throw new LwError('internal', 'Keeping a job is not available here.');
        kept.keep(toKeep(j, b.title, b.for_what));
        break;
      }
      case 'kept-remove': kept?.remove(read(Body[name]).id); break;
      case 'work-folder': {
        // The page never names a path. It can only ask for the one this job was saved in.
        const folder = folders.get(read(Body[name]).job_id);
        if (!folder) throw new LwError('bad_input', 'This job was not saved yet.');
        show(folder);
        break;
      }
      case 'work-stop': work.stop(read(Body[name]).job_id); break;
      case 'work-discard': {
        const b = read(Body[name]);
        if (find(b.job_id).unsaved && !b.confirm) throw new LwError('needs_confirmation', 'These results are not saved, and removing the job deletes them.');
        work.discard(b.job_id); seen.delete(b.job_id); folders.delete(b.job_id); from.delete(b.job_id);
        break;
      }
      case 'online-folder': { const b = read(Body[name]); web().setFolder(b.source, b.choice, b.confirm); break }
      case 'online-job': {
        const b = read(Body[name]), now = find(b.job_id).online;
        if (!now) throw new LwError('bad_input', 'No step of this job looks anything up.');
        if (looserOnline(now.choice, b.choice ?? now.folder) && !b.confirm) throw new LwError('needs_confirmation', 'This lets more leave this computer, so it needs your confirmation.');
        work.goOnline(b.job_id, b.choice ?? undefined);
        break;
      }
      case 'online-answer': { const b = read(Body[name]); web().answer(b.id, b.send, b.words); break }
      case 'online-search': { const { confirm, ...pick } = read(Body[name]); await web().choose(pick, confirm); break }
      case 'online-key-forget': read(Body[name]); web().forgetKey(); break;
      case 'online-clear': if (!read(Body[name]).confirm) throw new LwError('needs_confirmation', 'A deleted list can\'t be brought back, so this needs your confirmation.'); web().clear(); break;
    }
    return { ok: true };
  }

  return {
    list,
    kept: () => (kept?.list() ?? []).map(({ id, title, for_what }) => ({ id, title, for_what })),
    waiting: () => work.jobs().filter(needs).length,
    due: () => { const j = work.jobs().find(needs); return j && `work:${j.job_id}` },
    get(name, query) {
      const id = query.get('job') ?? '';
      if (name === 'work') return (async (): Promise<PageWorkJob> => {
        const job = find(id), step = query.get('step') || undefined, result = resultOf(id, step);
        if (result && ENDED.has(job.state)) seen.add(id);
        const others = !ENDED.has(job.state) ? [] : job.steps.flatMap(s => {
          const r = s.kind === 'check' || s.id === job.output || (s.who !== 'local' && s.who !== 'code') ? undefined : resultOf(id, s.id), made = r ? [...r.rows, ...r.documents] : [];
          return made.length ? [{ step: s.id, title: s.title, doubtful: [...made, ...r!.empty].filter(x => x.doubts?.length).length }] : [];
        });
        return { job, ...(result && { result, save: saver?.choices(result) ?? [] }), ...(others.length && { others }), ...(step && { step }) };
      })();
      if (name === 'kept') return (async () => { const k = kept?.list().find(x => x.id === id); if (!k) throw new LwError('bad_input', 'That job is not kept any more.'); return k })();
      if (name === 'online') return (async () => ({ lines: online?.history() ?? [] }))();
      if (name === 'work-source') return work.source(id, query.get('unit') ?? '');
      return undefined;
    },
    post: (name, raw) => Object.hasOwn(Body, name) ? run(name as keyof typeof Body, raw) : undefined,
  };
}
