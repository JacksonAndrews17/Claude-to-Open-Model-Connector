import { totalmem } from 'node:os';
import { LwError } from '../contract/common.ts';
import type { Config } from '../contract/config.ts';
import type { ModelClient, ModelReply } from './api.ts';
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
/**
 * Which model was asked last, shared by all clients of one Halfdoor. A small computer has room for one at a time, and the model app
 * may judge that too kindly, so the last one is closed before another is asked, unless both are small for this computer.
 */
export interface Seat { last?: { name: string; leave(next: number | undefined): Promise<void> } }
/** The share of all memory that two open models may take together. */
const BOTH = 0.5;
export function createModelClient(config: Config, before?: () => Promise<void>, own?: Own, seat: Seat = {}): ModelClient {
  const { name, timeout_seconds } = config.model;
  const url = checkModelUrl(config.model);
  const base = url.href.replace(/\/+$/, '');
  const origin = url.origin;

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
  async function makeRoom(mine: string, signal: AbortSignal): Promise<void> {
    const has = async (at: string) => asList(asObject((await request(`${at}/api/ps`, undefined, signal)).json)?.models).find(m => [name, `${name}:latest`].includes(String(m.name)));
    try {
      if (await has(mine)) return;
      const other = await has(origin);
      if (other) await request(`${origin}/api/generate`, { model: other.name, keep_alive: 0 }, signal);
    } catch (e) { if (signal.aborted) throw e /* else there is only less room */ }
  }

  /** Closes this model for another one of `next` bytes. Ollama finishes its answers first. Other apps close a model by themselves. */
  async function leave(at: string, next: number | undefined): Promise<void> {
    try {
      const mine = asList(asObject((await request(`${at}/api/ps`)).json)?.models).find(m => [name, `${name}:latest`].includes(String(m.name)));
      if (!mine || (next !== undefined && typeof mine.size === 'number' && mine.size + next <= BOTH * totalmem())) return;
      await request(`${at}/api/generate`, { model: mine.name, keep_alive: 0 });
    } catch { /* there is only less room */ }
  }
  async function takeSeat(at: { origin: string; ollama: boolean }): Promise<void> {
    const was = seat.last;
    seat.last = { name, leave: next => at.ollama ? leave(at.origin, next) : Promise.resolve() };
    if (!was || was.name === name) return;
    const size = at.ollama ? await request(`${at.origin}/api/tags`).then(r => asList(asObject(r.json)?.models).find(m => [name, `${name}:latest`].includes(String(m.name)))?.size, () => undefined) : undefined;
    await was.leave(typeof size === 'number' ? size : undefined);
  }

  /** Waits while the model is being closed. Gives back what to do once the answer is there. */
  async function enter(ollama: OwnOllama, mine: string, signal: AbortSignal): Promise<() => Promise<void>> {
    const all = rooms.get(ollama) ?? new Map<string, Room>(), room: Room = all.get(name) ?? { asking: 0, full: false, waiting: [] };
    rooms.set(ollama, all.set(name, room));
    while (room.full) await new Promise<void>((ok, no) => {
      room.waiting.push(ok);
      signal.addEventListener('abort', () => no(new LwError('cancelled', 'The request was cancelled.')), { once: true });
    });
    if (signal.aborted) throw new LwError('cancelled', 'The request was cancelled.');
    room.asking++;
    return async () => {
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
    };
  }

  return {
    async chat({ system, before: turns = [], user, schema, max_tokens, signal }): Promise<ModelReply> {
      // Checked before every send: a model name can be pointed somewhere else at any time.
      const at = await place(signal);
      if (!at.installed) throw broken();
      await before?.();
      await takeSeat(at);
      const free = own && at.origin !== origin ? await enter(own.ollama, at.origin, signal) : undefined;
      let res: Awaited<ReturnType<typeof request>>;
      try {
        if (free) await makeRoom(at.origin, signal);
        res = await request(`${at.base}/chat/completions`, {
          model: name,
          messages: [{ role: 'system', content: system }, ...turns, { role: 'user', content: user }],
          temperature: 0,
          stream: false,
          max_tokens,
          ...(schema && { response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } } }),
          reasoning_effort: 'none',
        }, signal);
      } finally { void free?.() }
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
