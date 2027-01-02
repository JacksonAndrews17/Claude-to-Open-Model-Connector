/**
 * Work that Claude must not notice: whole runs of a private folder, answers the person keeps for themselves, and the
 * checks on a private trial. So is each file's part of a private job that may look things up, even when Claude gets
 * the answers, so nobody can tell a file that waited or was looked up from one that wasn't. It writes no event, shows in no status and uses no worker on the floor. It only
 * shares the model, so other jobs can be slower while it runs. LIMITATIONS.md says so.
 */
import { LwError } from '../contract/index.ts';
import type { ErrorCode } from '../contract/index.ts';
import type { ModelClient } from '../core/api.ts';
import { Paused } from '../online/online.ts';
import type { Crew } from './ask.ts';
import type { Engine, Piece, Plan, Turn } from './work.ts';

export interface UnseenRun { root: string; model: ModelClient; modelName: string; context: number; wishes: string; length?: string; crew?: Crew }
export interface UnseenJob { plan: Plan; pieces: Piece[]; run: UnseenRun; /** Everything is made already. */ checks?: true;
  /** Only the answers from single files are made here. The job goes on where Claude can follow it, and gets a code if the model can't be reached. Not called when it is stopped. */ then?(error?: ErrorCode): void;
  /** With `then`: the checks on single files are done here too. */ checked?: true;
  /** What each file said when its answer was made. */ said?(x: Piece, from: Said): void }
export interface Said { text: string; scanned?: boolean }
interface Going extends UnseenJob {
  queue: Piece[]; running: Map<Piece, AbortController>; tried: Map<Piece, string>; /** All files together are still to come. */ all: boolean;
  /** How answers were before this, for when doing them again comes to nothing. */ before: Map<Piece, Piece>;
  /** Files that wait for the person's yes to a look at the web, and those that had it. They keep what is done so far. */ parked: Set<Piece>; resumed: Set<Piece>;
  /** What a file said when its work began. It can change while it waits, and every step and check has to see the same. */ texts: Map<Piece, Said>;
  /** With several models, each does its steps for every file before the next one is opened. Nothing with one model. */ turns?: (Turn & { checks: boolean })[]; at: number; did: number;
  /** The model app went away. */ since?: number; /** The person was told that it needs their choice. */ told?: boolean; waiting?: NodeJS.Timeout;
}

export interface Unseen {
  add(j: UnseenJob): void;
  /** Ends what runs for this job. Answers that are finished stay. */
  halt(p: Plan): void; stop(): void; close(): void;
  /** After a pause, which doesn't count as time without the model. */ wentOn(): void;
  /** Something could start now. */ readonly ready: boolean;
  /** Places taken at the model. */ readonly running: number;
  readonly active: boolean;
  /** Starts one piece. */ next(): void;
}

export function createUnseen(o: {
  work(): Engine; /** Checks the folder again, then reads. */ read(p: Plan, root: string, rel: string, signal: AbortSignal): Promise<{ text: string; scanned?: boolean }>;
  /** A place at the model is free. */ onFree(): void; /** The person has to choose first whether the model may be asked. That can take as long as it takes. */ choosing(): boolean; /** Lets them know. */ onChoosing(): void; graceMs: number; retryMs: number;
}): Unseen {
  const going = new Set<Going>();
  let turn = 0;
  const ready = () => [...going].filter(g => g.queue.length && !g.waiting);

  function end(g: Going, status: 'done' | 'failed' | 'cancelled', error?: ErrorCode) {
    if (!going.delete(g)) return;
    clearTimeout(g.waiting); delete g.plan.turn;
    for (const a of g.running.values()) a.abort();
    // Where Claude can follow the job, a failure is a failure. An earlier answer was made from what the file said then.
    if (!g.then) restore(g);
    for (const x of g.pieces) { delete x.note; delete x.last }
    if (!g.then) o.work().ended(g.plan, status, error); else if (status !== 'cancelled') g.then(error);
  }
  /** An earlier answer is better than none. */
  function restore(g: Going) {
    for (const [x, was] of g.before) if (!x.done || x.fail) {
      const failed = x.fail;
      delete x.fail; Object.assign(x, was); g.before.delete(x);
      if (failed) x.doubts.push({ step: '', code: 'not_checked', why: 'Doing this again did not work, so this is the earlier answer.' });
    }
  }
  const say = (g: Going) => { if (g.turns) g.plan.turn = { n: g.at + 1, of: g.turns.length, model: g.turns[g.at]!.model, done: g.did, files: g.pieces.filter(x => x !== g.plan.all && (!x.fail || !g.at)).length } };
  function step(g: Going) {
    if (!going.has(g) || g.queue.length || g.running.size || g.parked.size) return;
    if (g.turns && g.at < g.turns.length - 1) {
      const left = g.pieces.filter(x => x !== g.plan.all && !x.fail);
      if (left.length) { g.at++; g.did = 0; g.tried.clear(); g.queue.push(...left); say(g); return }
    }
    delete g.plan.turn;
    if (g.then) { end(g, 'done'); return }
    restore(g);
    const { plan } = g, some = plan.pieces.some(x => x.done && !x.fail);
    if (g.all && some) { g.all = false; g.queue.push(plan.all); return }
    if (some && !plan.all.fail) end(g, 'done'); else end(g, 'failed', plan.all.fail ?? plan.pieces.findLast(x => x.fail)?.fail ?? 'internal');
  }

  async function run(g: Going, x: Piece) {
    const { plan: p, run: r } = g, abort = new AbortController(), all = x === p.all, work = o.work(), hint = g.tried.get(x), resumed = g.resumed.delete(x);
    g.running.set(x, abort);
    const live = () => going.has(g) && !abort.signal.aborted;
    try {
      // Read again each time, so a folder that was removed is refused.
      const now: Said = all ? { text: '' } : await o.read(p, r.root, x.rel, abort.signal);
      if (!live()) return;
      const { text, scanned } = g.texts.get(x) ?? now;
      if (!all && !g.texts.has(x)) { g.texts.set(x, now); g.said?.(x, now) }
      const ask = { ...r, signal: abort.signal };
      const turn = all ? undefined : g.turns?.[g.at];
      if (turn) {
        if (turn.checks) await work.check(p, x, text, ask, turn.steps);
        else await work.make(p, x, text, ask, { ...(scanned && { scanned }), ...(hint && { hint }), again: g.at > 0 || hint !== undefined || resumed, only: turn.steps });
        if (live()) { g.did++; say(g) }
        delete g.since; delete g.told;
        return;
      }
      if (!g.checks || (all && work.output(p).over !== 'all_together')) await work.make(p, x, text, ask, { ...(scanned && { scanned }), ...(hint && { hint }), again: hint !== undefined || resumed });
      if (live() && !g.then) await work.check(p, x, text, ask);
      g.texts.delete(x);
      delete g.since; delete g.told;
    } catch (e) {
      if (!live()) return;
      if (e instanceof Paused) {
        g.parked.add(x);
        void e.until.then(() => { if (!g.parked.delete(x) || !going.has(g)) return; g.resumed.add(x); g.queue.unshift(x); o.onFree() });
        return;
      }
      const code: ErrorCode = e instanceof LwError ? e.code : 'internal';
      if (!(e instanceof LwError)) console.error('unit failed:', (e as Error).name);
      const choosing = code === 'needs_confirmation' && o.choosing();
      if (code === 'model_offline' || choosing) {
        if (choosing) { delete g.since; if (!g.told) { g.told = true; o.onChoosing() } } else g.since ??= Date.now();
        g.queue.unshift(x);
        if (g.since !== undefined && Date.now() - g.since >= o.graceMs) end(g, 'failed', code);
        else g.waiting ??= setTimeout(() => { delete g.waiting; o.onFree() }, o.retryMs);
      } else if (hint === undefined && (code === 'bad_format' || code === 'model_error' || code === 'model_timeout')) {
        g.tried.set(x, code === 'bad_format' ? 'Your last answer did not match the required format. Follow the format exactly.' : ''); g.queue.unshift(x);
      } else if (!g.checks) { x.fail = code; x.done = true }
    } finally {
      g.running.delete(x);
      step(g); o.onFree();
    }
  }

  return {
    add({ plan, pieces, run, checks, then, said, checked }) {
      const work = o.work(), files = pieces.filter(x => x !== plan.all), t = run.crew?.size ? work.turns(plan) : undefined;
      const turns = t && [...checks ? [] : t.make.map(x => ({ ...x, checks: false })), ...then && !checked ? [] : t.check.map(x => ({ ...x, checks: true }))];
      const g: Going = {
        at: 0, did: 0, ...(turns?.length && { turns }),
        plan, pieces, run, ...(checks && { checks }), ...(then && { then }), ...(said && { said }), texts: new Map(), queue: files, running: new Map(), tried: new Map(), parked: new Set(), resumed: new Set(), all: !then && work.hasAll(plan),
        before: new Map([...pieces, plan.all].filter(x => x.done && !x.fail && !checks).map(x => [x, { ...x, outs: new Map(x.outs), doubts: [...x.doubts], edited: new Set(x.edited) }])),
      };
      if (!checks) plan.model = run.modelName;
      say(g); going.add(g); step(g); o.onFree();
    },
    halt(p) { for (const g of going) if (g.plan === p) end(g, 'cancelled'); o.onFree() },
    stop() { for (const g of going) end(g, 'cancelled') },
    close() { for (const g of going) end(g, 'cancelled') },
    wentOn() { for (const g of going) delete g.since },
    get ready() { return ready().length > 0 },
    get running() { return [...going].reduce((n, g) => n + g.running.size, 0) },
    get active() { return going.size > 0 },
    next() { const r = ready(), g = r[turn++ % r.length]!; void run(g, g.queue.shift()!) },
  };
}
