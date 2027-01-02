import { totalmem } from 'node:os';
import { setTimeout as later } from 'node:timers/promises';
import { LwError } from '../contract/common.ts';
import { atOnceFor } from '../contract/config.ts';
import type { Config } from '../contract/config.ts';
import type { ModelClient, ModelReply } from './api.ts';
import { known } from '../guide/catalog.ts';
import { checkModelUrl } from './config.ts';
import type { OwnOllama } from './own-ollama.ts';

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Json : undefined;
const asList = (v: unknown): Json[] => Array.isArray(v) ? v.map(x => asObject(x) ?? {}) : [];

const offline = () => new LwError('model_offline', 'The model app is not answering. Check that it is open.');
const slow = () => new LwError('model_timeout', 'The model took too long to answer.');
const broken = () => new LwError('model_error', 'The model app returned an error or a reply that could not be read.');
const keeps = () => new LwError('needs_confirmation', 'Ollama would save a readable copy of the text on this computer, and Halfdoor could not prevent that, so the model was not asked. What to do has to be chosen in the Halfdoor app.');
const cloud = (why: string) => new LwError('cloud_model_refused', why);

/**
 * Ollama's engine for these models keeps every text it has read in memory, for as long as the model is open, until the computer
 * itself runs short. Nothing it is told when it starts changes that. So once that is more than this, Halfdoor has its own copy let
 * go of the model, and the next question opens it again, which takes a few seconds.
 */
const KEPT_TEXT = 0.15;
interface Room { asking: number; /** The size just after it was opened. */ first?: number; full: boolean; waiting: (() => void)[] }
/** One for each model in each copy of Ollama, because jobs, the chat and the check of private details all use the same one. */
const rooms = new WeakMap<OwnOllama, Map<string, Room>>();

// Messages never include a reply body, which can echo file text.
/** `before` runs after the model app has answered and before any text is sent. It throws to stop that. */
/** `own` is for a model on this computer: Halfdoor's own Ollama, used for models whose text an ordinary one saves. */
export interface Own { ollama: OwnOllama; /** The person has seen the warning and said yes. */ allowed: () => boolean; /** Whether the ordinary one is all there is. */ told: (saves: boolean) => void }
/** A model in one copy of Ollama, or in another app. */
interface Opened {
  /** Where it is and its name. */ key: string; name: string;
  /** Bytes that this model and everything else now open beside it take, or nothing if that isn't known. */ needs(signal: AbortSignal): Promise<number | undefined>;
  /** Halfdoor's models that are open now and not this one, also those an earlier run of Halfdoor left. */ beside(signal: AbortSignal): Promise<Opened[]>;
  gone(signal?: AbortSignal): Promise<boolean>;
  /** Asks the app to close it. It finishes its answers first. */ close(signal?: AbortSignal): Promise<void>;
}
/** One model can be listed with or without this ending. */
const bare = (n: unknown): string => String(n).replace(/:latest$/, '');
/** The share of all memory that the open models may take together. */
const BOTH = 0.5;
/** An open model takes more than its file, for the text it works on: 1.14 and 1.17 times as much for two we measured on a Mac. */
const WORKING = 1.2;
const stopped = () => new LwError('cancelled', 'The request was cancelled.');
/** Counts as the model being away, so a job waits and tries again. It names nothing, because what else is open can be from hidden work. */
const full = () => new LwError('model_offline', 'The model could not be opened, because another one still takes up the memory.');
/** Waits for `what`, or until the caller gives up. */
async function unlessStopped<T>(what: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw stopped();
  let stop!: () => void;
  const ended = new Promise<never>((_, no) => { stop = () => no(stopped()); signal.addEventListener('abort', stop, { once: true }) });
  try { return await Promise.race([what, ended]) } finally { signal.removeEventListener('abort', stop) }
}
/**
 * Which models are open, shared by all clients of one Halfdoor. The model app can judge the room too kindly: Ollama has reported
 * less than half of what a model really took. So on a small computer only one of Halfdoor's is ever open. The others are closed
 * first, and are gone before the next is asked. With more memory they may stay, if everything open is small for this computer.
 * A model that is not Halfdoor's is counted and never closed.
 */
export class Seat {
  /** The models in the settings. An earlier run of Halfdoor may have left them open. */ ours: ReadonlySet<string> = new Set();
  /** The model that stays open when nothing is asked. */ main?: string;
  readonly #memory: number; readonly #closeMs: number; readonly #idleMs: number; readonly #open = new Map<string, Opened>();
  #last?: string; #asking = 0; #waiting = 0; #idle: (() => void)[] = []; #line: Promise<void> = Promise.resolve(); #stuck: Opened[] = []; #timer?: NodeJS.Timeout;
  constructor(o: { memory?: number; closeMs?: number; idleMs?: number } = {}) { this.#memory = o.memory ?? totalmem(); this.#closeMs = o.closeMs ?? 20_000; this.#idleMs = o.idleMs ?? 20_000 }

  /** Call it before a model is asked, and `done` once the answer is there. First come, first served, so a busy job never holds up another for good. */
  async take(me: Opened, signal: AbortSignal): Promise<{ done: () => void; /** Time may have passed since the caller looked. */ waited: boolean }> {
    let waited = this.#waiting > 0;
    const next = await this.#turn(signal);
    try {
      if (this.#last !== me.key) {
        const others = new Map([...this.#open, ...(await me.beside(signal)).map(o => [o.key, o] as const)]);
        others.delete(me.key);
        if (others.size && !await this.#fits(me, signal)) {
          waited = true;
          while (this.#asking) await unlessStopped(new Promise<void>(ok => { this.#idle.push(ok) }), signal);
          const left = await this.#close([...others.values()], signal);
          if (left.length && this.#small) { this.#stuck = left; throw full() }
        }
        this.#open.set(me.key, me); this.#last = me.key; this.#stuck = [];
      }
      if (signal.aborted) throw stopped();
      if (!this.#isMain(me)) { clearTimeout(this.#timer); this.#timer = undefined }
      this.#asking++;
      return { waited, done: () => { if (--this.#asking) return; for (const go of this.#idle.splice(0)) go(); this.#rest() } };
    } finally { next() }
  }
  /** Whether a model that had to go is still open. */
  async stuck(): Promise<boolean> {
    for (const o of this.#stuck) if (!await o.gone().catch(() => false)) return true;
    this.#stuck = [];
    return false;
  }
  /** Halfdoor stops. Nothing but the main model is left open. */
  async end(): Promise<void> {
    clearTimeout(this.#timer);
    const all = [...this.#open.values()].filter(o => !this.#isMain(o));
    this.#open.clear(); this.#last = undefined;
    await Promise.race([Promise.allSettled(all.map(o => o.close(AbortSignal.timeout(2000)))), later(2000, undefined, { ref: false })]);
  }

  async #turn(signal: AbortSignal): Promise<() => void> {
    const before = this.#line; let next!: () => void;
    this.#line = new Promise(ok => { next = ok }); this.#waiting++;
    const over = () => { this.#waiting--; next() };
    try { await unlessStopped(before, signal) } catch (e) { void before.then(over); throw e }
    return over;
  }
  /** A second model is not left open after its work, also while the main one goes on. */
  #rest(): void {
    const seconds = () => [...this.#open.values()].filter(o => !this.#isMain(o));
    if (this.#timer || !seconds().length) return;
    const mine = this.#timer = setTimeout(() => { void (async () => {
      const signal = AbortSignal.timeout(this.#closeMs), next = await this.#turn(signal);
      try {
        // It was asked again meanwhile.
        if (this.#timer !== mine) return;
        this.#timer = undefined;
        await this.#close(seconds(), signal);
        if (this.#last !== undefined && !this.#open.has(this.#last)) this.#last = undefined;
      } finally { next() }
    })().catch(() => { if (this.#timer === mine) this.#timer = undefined; /* the next question sets it again */ }) }, this.#idleMs);
    mine.unref();
  }
  /** Gives back those that are still open. */
  async #close(all: Opened[], signal: AbortSignal): Promise<Opened[]> {
    const until = Date.now() + this.#closeMs, left: Opened[] = [];
    for (const o of all) for (let k = 0; ; k++) {
      try {
        if (await o.gone(signal)) { this.#open.delete(o.key); break }
        // Again now and then, because another program may have used it meanwhile.
        if (k % 20 === 0) await o.close(signal);
      } catch (e) { if (signal.aborted) throw e }
      if (Date.now() > until) { left.push(o); break }
      await unlessStopped(later(k ? 250 : 20), signal);
    }
    return left;
  }
  #isMain(o?: Opened): boolean { return !!o && bare(o.name) === bare(this.main) }
  get #small(): boolean { return atOnceFor(this.#memory) === 1 }
  async #fits(me: Opened, signal: AbortSignal): Promise<boolean> { const n = this.#small ? undefined : await me.needs(signal); return n !== undefined && n <= BOTH * this.#memory }
}
export function createModelClient(config: Config, before?: () => Promise<void>, own?: Own, seat = new Seat()): ModelClient {
  const { name, timeout_seconds } = config.model;
  const url = checkModelUrl(config.model);
  const base = url.href.replace(/\/+$/, '');
  const origin = url.origin;
  /** What this computer has to hold. A model on another computer takes nothing here. */
  const near = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);

  async function request(target: string, body?: object, caller?: AbortSignal): Promise<{ status: number; json: unknown }> {
    const env = process.env;
    if ((env.NODE_USE_ENV_PROXY === '1' || process.execArgv.includes('--use-env-proxy'))
      && (env.HTTP_PROXY || env.http_proxy || env.HTTPS_PROXY || env.https_proxy)) {
      throw new LwError('model_error', 'A network proxy is switched on for this program, so nothing was sent. Turn off NODE_USE_ENV_PROXY.');
    }
    const timeout = AbortSignal.timeout(timeout_seconds * 1000);
    const failure = (e: unknown) => {
      if (caller?.aborted) return new LwError('cancelled', 'The request was cancelled.');
      const cause = (e as { cause?: { code?: string; message?: string } }).cause;
      if (timeout.aborted || cause?.code === 'UND_ERR_HEADERS_TIMEOUT' || cause?.code === 'UND_ERR_BODY_TIMEOUT') return slow();
      return cause?.message?.includes('redirect') ? broken() : offline();
    };
    let status: number;
    let text: string;
    try {
      const res = await fetch(target, {
        method: body ? 'POST' : 'GET',
        ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        redirect: 'error',
        signal: caller ? AbortSignal.any([caller, timeout]) : timeout,
      });
      status = res.status;
      text = await res.text();
    } catch (e) {
      throw failure(e);
    }
    let json: unknown;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status, json };
  }

  /** Throws unless the model is known not to run elsewhere. */
  async function checkLocal(origin: string, signal?: AbortSignal): Promise<{ ollama: boolean; installed: boolean; saves: boolean }> {
    if (/[:-]cloud$/i.test(name.trim())) throw cloud('This model runs on another company\'s computers. Choose a model that runs on this computer.');
    const version = await request(`${origin}/api/version`, undefined, signal);
    if ([401, 403, 408, 429].includes(version.status) || version.status >= 500) throw broken();
    const ollama = version.status === 200 && typeof asObject(version.json)?.version === 'string';
    if (!ollama) return { ollama, installed: true, saves: false };

    const unsure = () => cloud('Could not confirm that this model runs on this computer, so it was not used.');
    const show = await request(`${origin}/api/show`, { model: name }, signal);
    const info = asObject(show.json);
    if (show.status === 404 && /model .*not found/i.test(String(info?.error))) return { ollama, installed: false, saves: false };
    if (show.status !== 200 || !info || info.error) throw unsure();
    if (info.remote_host || info.remote_model) throw cloud('This model runs on another computer. Choose a model that runs on this computer.');
    // Only its engine for the other format saves what it read. A format it does not name counts as that one.
    return { ollama, installed: true, saves: asObject(info.details)?.format !== 'gguf' };
  }

  /** Where the text may go. Asked before every send. Never the ordinary Ollama without the person's yes, if that would save it. */
  async function place(signal?: AbortSignal): Promise<{ origin: string; base: string; ollama: boolean; installed: boolean }> {
    const usual = { origin, base, ...await checkLocal(origin, signal) };
    if (!own || !usual.saves) { own?.told(false); return usual }
    const mine = await own.ollama.origin();
    if (signal?.aborted) throw new LwError('cancelled', 'The request was cancelled.');
    if (mine) {
      const there = await checkLocal(mine, signal).catch((e: unknown) => { if (e instanceof LwError && e.code === 'cancelled') throw e; return undefined });
      if (there?.installed) { own.told(false); return { origin: mine, base: `${mine}/v1`, ...there } }
    }
    own.told(true);
    if (!own.allowed()) throw keeps();
    return usual;
  }

  async function contextTokens(origin: string, ollama: boolean): Promise<number> {
    const size = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined;
    const get = async (path: string) => {
      try {
        const r = await request(`${origin}${path}`);
        return r.status === 200 ? asObject(r.json) : undefined;
      } catch {
        return undefined;
      }
    };
    if (ollama) {
      const names = [name, `${name}:latest`];
      const loaded = asList((await get('/api/ps'))?.models).find(m => names.includes(String(m.name)) || names.includes(String(m.model)));
      const n = size(loaded?.context_length);
      if (n) return n;
    }
    const lm = asList((await get('/api/v0/models'))?.data).find(m => m.id === name);
    return size(lm?.loaded_context_length) ?? 4096;
  }

  /** Two copies of a model can be more than the memory holds. So before Halfdoor's own Ollama loads it, the ordinary one lets go of its copy. That finishes what it is answering, and loads it again when it is next asked. */
  async function makeRoom(mine: string, signal: AbortSignal): Promise<boolean> {
    const has = async (at: string) => asList(asObject((await request(`${at}/api/ps`, undefined, signal)).json)?.models).find(m => [name, `${name}:latest`].includes(String(m.name)));
    try {
      if (await has(mine)) return false;
      const other = await has(origin);
      if (other) await request(`${origin}/api/generate`, { model: other.name, keep_alive: 0 }, signal);
      return !!other;
    } catch (e) { if (signal.aborted) throw e; return true /* there is only less room */ }
  }

  /** What the Ollama at `at` lists: every model it has, or those that are open. */
  async function listed(at: string, path: '/api/tags' | '/api/ps', signal?: AbortSignal): Promise<Json[]> {
    const r = await request(at + path, undefined, signal), all = asObject(r.json)?.models;
    if (r.status !== 200 || !Array.isArray(all)) throw broken();
    return asList(all);
  }
  /** A model in the app at `at`. Apps other than Ollama close a model by themselves. */
  function opened(at: { origin: string; ollama: boolean }, name: string): Opened {
    const copies = [...new Set([at.origin, origin])], key = (where: string, n: string) => `${where} ${bare(n)}`, me = key(at.origin, name);
    const isOurs = (n: string) => !!known(n)?.make || [...seat.ours].some(x => bare(x) === n);
    return {
      key: me, name,
      async needs(signal) {
        if (!at.ollama) return undefined;
        try {
          let sum = 0;
          for (const where of copies) {
            const open = new Map((await listed(where, '/api/ps', signal)).map(m => [bare(m.name), m.size])), files = new Map((await listed(where, '/api/tags', signal)).map(m => [bare(m.name), m.size]));
            for (const n of new Set([...open.keys(), ...(where === at.origin ? [bare(name)] : [])])) {
              // The larger of what Ollama reports and the file, because what it reports can be far too low.
              const file = files.get(n), sizes = [open.get(n), typeof file === 'number' ? file * WORKING : undefined].filter(x => typeof x === 'number');
              if (!sizes.length) return undefined;
              sum += Math.max(...sizes);
            }
          }
          return sum;
        } catch { return undefined }
      },
      async beside(signal) {
        if (!at.ollama) return [];
        const all = await Promise.all(copies.map(async where => (await listed(where, '/api/ps', signal).catch(() => [])).map(m => [where, String(m.name)] as const)));
        return all.flat().filter(([where, n]) => isOurs(bare(n)) && key(where, n) !== me).map(([where, n]) => opened({ origin: where, ollama: true }, n));
      },
      async gone(signal) {
        if (!at.ollama) return true;
        try { return !(await listed(at.origin, '/api/ps', signal)).some(m => bare(m.name) === bare(name)) }
        catch (e) { if (!signal?.aborted && e instanceof LwError && e.code === 'model_offline') return true; /* Ollama went away, and the model with it. */ throw e }
      },
      async close(signal) { if (at.ollama) await request(`${at.origin}/api/generate`, { model: name, keep_alive: 0 }, signal) },
    };
  }

  /** Waits while the model is being closed. Gives back what to do once the answer is there. */
  async function enter(ollama: OwnOllama, mine: string, signal: AbortSignal): Promise<{ leave: () => Promise<void>; waited: boolean }> {
    const all = rooms.get(ollama) ?? new Map<string, Room>(), room: Room = all.get(name) ?? { asking: 0, full: false, waiting: [] };
    rooms.set(ollama, all.set(name, room));
    const waited = room.full;
    while (room.full) await unlessStopped(new Promise<void>(ok => { room.waiting.push(ok) }), signal);
    if (signal.aborted) throw stopped();
    room.asking++;
    return { waited, leave: async () => {
      try {
        const size = asList(asObject((await request(`${mine}/api/ps`)).json)?.models).find(m => [name, `${name}:latest`].includes(String(m.name)))?.size;
        if (typeof size === 'number') {
          room.first = Math.min(room.first ?? size, size);
          room.full ||= size > room.first + KEPT_TEXT * totalmem();
        }
      } catch { /* It went away, and its memory with it. */ }
      if (--room.asking || !room.full) return;
      try { await request(`${mine}/api/generate`, { model: name, keep_alive: 0 }) } catch { /* the same */ }
      delete room.first; room.full = false;
      for (const go of room.waiting.splice(0)) go();
    } };
  }

  return {
    async chat({ system, before: turns = [], user, schema, max_tokens, signal }): Promise<ModelReply> {
      // Checked before every send: a model name can be pointed somewhere else at any time.
      const look = async () => { const at = await place(signal); if (!at.installed) throw broken(); await before?.(); return at };
      let res: Awaited<ReturnType<typeof request>> | undefined;
      for (let at = await look(); !res;) {
        const turn = near ? await seat.take(opened(at, name), signal) : { done() {}, waited: false };
        let room: Awaited<ReturnType<typeof enter>> | undefined;
        try {
          room = own && at.origin !== origin ? await enter(own.ollama, at.origin, signal) : undefined;
          const freed = !!room && await makeRoom(at.origin, signal);
          // Waiting can take minutes, so everything is checked again after it, right before the text goes.
          if (turn.waited || room?.waited || freed) { const was = at.origin; at = await look(); if (at.origin !== was) continue }
          res = await request(`${at.base}/chat/completions`, {
            model: name,
            messages: [{ role: 'system', content: system }, ...turns, { role: 'user', content: user }],
            temperature: 0,
            stream: false,
            max_tokens,
            ...(schema && { response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } } }),
            reasoning_effort: 'none',
          }, signal);
        } finally { void room?.leave(); turn.done() }
      }
      const choice = asList(asObject(res.json)?.choices)[0];
      const content = asObject(choice?.message)?.content;
      if (res.status !== 200 || typeof content !== 'string') throw broken();
      return { text: content.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, ''), cut_off: choice!.finish_reason === 'length' };
    },

    async probe() {
      const res = await request(`${base}/models`);
      if (res.status !== 200 || !asObject(res.json)) throw broken();
      const at = await place();
      // Else a job would wait for this model, find it there again, and never end.
      await before?.();
      return { context_tokens: config.model.context_tokens ?? await contextTokens(at.origin, at.ollama), installed: at.installed };
    },
  };
}
