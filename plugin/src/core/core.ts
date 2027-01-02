import { randomInt } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import {
  LwError, MAX_PAGE_CHARS, MAX_UNITS, Steps, UNTRUSTED_NOTE, PAUSED_NOTE, TURNS_NOTE, WITH_PERSON_NOTE, WITH_PERSON_PROGRESS_NOTE,
} from '../contract/index.ts';
import type { Actor, Config, ErrorCode, Event, Find, JobStatus, Mode, Origin, Progress, ResultItem, Scores, Step, ToolInput, ToolName, ToolOutput, WorkKind } from '../contract/index.ts';
import type { Caller, LocalCore, ModelClient, ReadySource, Sources } from './api.ts';
import type { Scans } from './sources.ts';
import { createAsks } from '../private/asks.ts';
import { copiesFolder, createCopies } from '../private/copies.ts';
import { createSaver } from '../files/saver.ts';
import { createDesk } from '../private/desk.ts';
import { createFolders } from '../private/folders.ts';
import { createLevels } from '../private/levels.ts';
import type { Levels } from '../private/levels.ts';
import { createChat } from '../private/chat.ts';
import { createPreview } from '../private/preview.ts';
import { readWishes, wishText } from '../private/wishes.ts';
import { createNumbers } from '../private/numbers.ts';
import { createSpecialist } from '../private/specialist-host.ts';
import { specialistFiles } from '../private/specialist-files.ts';
import { createSteer } from '../private/steer.ts';
import type { Steer } from '../private/steer.ts';
import type { ModelFiles } from '../private/specialist-host.ts';
import { safeName, STANDARD, strictest } from '../private/rules.ts';
import { loadConfig } from './config.ts';
import { ensureHome } from './home.ts';
import { openEventLog } from './log.ts';
import { best, startSearch, typedText } from './find.ts';
import type { Search } from './find.ts';
import { createModelClient, Seat } from './model.ts';
import type { Crew } from '../work/ask.ts';
import { createOwnOllama, savedByOllama } from './own-ollama.ts';
import type { OwnOllama } from './own-ollama.ts';
import { safeLine } from './patterns.ts';
import { goneFromForm } from '../private/form.ts';
import { atLeast, dropFollow, followOf, readAgreed, readLimits } from '../private/agreed.ts';
import type { Follow, Limits } from '../private/agreed.ts';
import { readChoices } from '../private/choices.ts';
import { unreadChars } from '../private/agreed.ts';
import { modelPlace, stillTheSame } from '../private/other-computer.ts';
import type { OtherDeps } from '../private/other-computer.ts';
import { dateOrder, lengthRule } from '../private/choices.ts';
import { buildReceipt, prText } from './receipts.ts';
import { stampCopy } from '../stamp/stamp.ts';
import { createRecords } from './records.ts';
import { loadRoles, prompts, fixedPart } from './roles.ts';
import type { Role } from './roles.ts';
import type { Secret } from '../private/redact.ts';
import { datesInWords } from './dates.ts';
import { listShape } from './schema.ts';
import type { Shape } from './schema.ts';
import { createScores } from '../scores/scores.ts';
import { createMail } from '../mail/mail.ts';
import { createKeptJobs } from '../tasks/kept.ts';
import { createView } from './view.ts';
import type { MailOptions } from '../mail/mail.ts';
import { COPIES_FOLDER, createSources } from './sources.ts';
import { UNCHOSEN } from '../setup.ts';
import { budget, split, splitPages, tokens } from './split.ts';
import { fits } from '../work/ask.ts';
import { ALL_FILES, createWork, newPiece } from '../work/work.ts';
import { askedIn } from '../work/planted.ts';
import { oneRow } from '../work/rows.ts';
import { HINT, MAYBE, plantedNote, spot } from '../work/spot.ts';
import type { Engine, Piece, Plan, Shown, Team } from '../work/work.ts';
import { createStored } from '../work/stored.ts';
import { sayCode } from '../work/say.ts';
import { createUnseen } from '../work/unseen.ts';
import { createActs } from '../act/act.ts';
import type { ActDeps } from '../act/act.ts';
import { createOnline, Paused } from '../online/online.ts';
import type { PageReader } from '../online/page.ts';
import type { SearchService } from '../online/search.ts';
import type { SearchDesk } from '../online/services.ts';
import { lookAt, spoken } from '../online/words.ts';
import { toCheck } from '../work/to-check.ts';

type Local = Extract<Actor, { kind: 'local' }>;
interface Unit { id: string; index: number; rel: string; /** Private folders only: what Claude may call the file. */ alias?: string; part?: { n: number; of: number; /** Of its text. */ range?: [number, number]; /** Of a scan, which is not read until its turn. */ pages?: [number, number] }; tries: number; hint?: string; /** Goes on where it stopped to ask the person. */ resumed?: true; /** Of a job with steps. */ piece?: Piece }
interface Failure { unit_id: string; /** What Claude may always see. */ file: string; /** The real name. Goes through safeName before it leaves. */ rel: string; error_code: ErrorCode }
interface Job {
  /** Started by the person, such as the practice. Claude never gets its results. */
  person?: true;
  id: string; source: string; mode: Mode; label: string; status: JobStatus; error?: ErrorCode;
  total: number; queue: Unit[]; running: Map<number, AbortController>; cancelled: number;
  /** Open folders only. The desk keeps what a private job released. */
  results: ResultItem[]; failures: Failure[]; failed: number; done: number; withheld: number;
  /** Open jobs of one instruction: what doing pieces of it again takes. In memory only. */
  again?: { run: Run; units: Unit[]; rounds: Map<string, number> };
  /** A private job with steps whose doubtful answers Claude hears about, as the person had chosen when it began. */
  doubts?: true;
  /** A private job that may look things up: its files are worked on where Claude can't see it, and then all at once it goes on. */
  hidden?: 'working' | 'made';
  /** Several models take turns on it. */ turns?: true;
  /** Such a job as it was when it ended. What the person does with it afterwards is theirs, so Claude's view and its own rounds rest on this. */
  then?: Plan;
  /** Missing for a job read back from the log after a restart. */
  run?: Run;
  wake: Set<() => void>;
}
interface Run {
  crew?: Crew; /** The checks on single files were done out of sight too. */ checked?: true;
  role: Role; instruction: string; shape?: Shape; /** The folder on disk when the job began. */ root: string; model: ModelClient; modelName: string; context: number; /** How the person asked for answers to be written, as it was when the job began. */ wishes: string;
  /** A job with steps, and the texts of a private job while it runs, for an answer made from all of them. */ plan?: Plan; texts?: { rel: string; text: string; known: Secret[]; scanned?: boolean }[]; length?: string; /** Every file is read and the plan has its outcome. */ settled?: true; /** For a job worked on out of sight first: what each file said then. The search for private details has to read that, and not what the file says now. */ made?: Map<Piece, { text: string; scanned?: boolean; known: Secret[] }>; /** The piece that puts all files together. It waits for the others. */ last?: Unit;
}
/** A job whose results stay with the person. This is all Claude gets to see of it, so nothing in it changes, unless the person had chosen to show progress when it began. */
interface Kept { id: string; source: string; mode: Mode; progress?: Shown; /** When it was made. */ at: number; /** What Claude called it. Missing when the person started it. */ label?: string }
interface Slot { n: number; state: 'idle' | 'working' | 'retrying'; since: string; role?: string; job?: string; unit?: { id: string; index: number; of: number } }

const ENDED: ReadonlySet<JobStatus> = new Set(['done', 'failed', 'cancelled']);
/** What Claude hears of a doubt in a private folder. Never why, because that can hold a real name. */
const DOUBTFUL = 'A check on the person\'s computer found something to look at here.';
/** Searching more than this for private details would take a local model hours. */
const MOST_TOGETHER = 4_000_000;
const OWN_JOBS = 900_000_000, STAY_MS = 24 * 60 * 60_000;
const server = { kind: 'server' } as const;
const claude = (c: Caller) => ({ kind: 'claude', id: safeLine(c.app || 'unknown', 64) }) as const;
const num = (id: string) => Number(id.slice(id.lastIndexOf('_') + 1));

export interface CoreOptions {
  home: string; version?: string; now?: () => Date;
  /** How long to wait for a model app that went away before failing its jobs. */
  offlineGraceMs?: number; offlineProbeMs?: number; /** Which models are open. */ seat?: Seat;
  /** For tests: a stand-in for Google and Microsoft. */
  mail?: Pick<MailOptions, 'hosts' | 'keeper' | 'openBrowser'>;
  /** For tests: where the small private-detail model is. */
  specialist?: ModelFiles;
  /** For tests: a stand-in for the small model that looks for text meant to steer an AI. */
  steer?: Steer;
  /** For tests: how another computer is recognized. */
  other?: OtherDeps;
  /** For tests: a stand-in for Halfdoor's own Ollama, and where an ordinary one saved texts. */
  own?: OwnOllama; savedAt?: () => string | undefined;
  /** How long start_job waits for the person to pick files, and for a big folder to be looked through. */
  pickWaitMs?: number;
  /** For tests: fixed scores. */
  scores?: Scores;
  /** For tests: a stand-in for the web. */
  online?: { search?: SearchService | SearchDesk; read?: PageReader };
  /** For tests: a browser without a window, and made-up sites. */
  acts?: Pick<ActDeps, 'browser' | 'resolve'>;
}

export async function createCore(o: CoreOptions): Promise<LocalCore> {
  const { home, now = () => new Date(), offlineGraceMs = 60_000, offlineProbeMs = 2_000, pickWaitMs = 40_000 } = o;
  ensureHome(home);
  const jobsDir = join(home, 'jobs'), receiptsDir = join(home, 'receipts');
  for (const d of [jobsDir, receiptsDir]) mkdirSync(d, { recursive: true, mode: 0o700 });

  const scans: Scans = new Map(), numbers = createNumbers(home);
  let limits!: Limits;
  let cfg!: Config, sources!: Sources, model!: ModelClient, client!: (name: string, /** Only to see how good it is, so the person has nothing to choose about saved text yet. */ trying?: boolean) => ModelClient, levels: Levels | undefined, stamp = '';
  const own = o.own ?? createOwnOllama({ atOnce: () => cfg.model.max_parallel }), savedAt = o.savedAt ?? savedByOllama;
  let engine: Engine | undefined;
  const stored = createStored({ home, on: () => limits.keep_results === 'disk' });
  /** The model app here would save what it reads, and Halfdoor's own copy of it can't be used. */
  let saves = false;
  const savers = new Set<string>(), seat = o.seat ?? new Seat();
  const mustChoose = () => saves && !readAgreed(home).saved;
  /** Reads settings again when they changed, so a stricter setting takes effect at once. */
  const reload = () => {
    const s = ['config.json', 'confirmed.json', 'agreed.json'].map(f => { try { const x = statSync(join(home, f)); return `${x.mtimeMs}:${x.size}:${x.ino}` } catch { return '-' } }).join();
    if (s === stamp) return;
    const next = loadConfig(home);
    if (cfg?.model.base_url !== next.model.base_url || cfg.model.name !== next.model.name || JSON.stringify(cfg.model.team) !== JSON.stringify(next.model.team)) { saves = false; savers.clear() }
    const had = (limits as Limits | undefined)?.keep_results;
    limits = readLimits(home);
    if (limits.keep_results === 'memory') stored.clear(); else if (had === 'memory') engine?.keepAll();
    cfg = next; sources = createSources(next, home, scans, mail);
    // An open folder can use a computer that only the settings file names, as it always could. A private one is refused then.
    const place = modelPlace(home, next);
    client = (name, trying) => createModelClient(name === next.model.name ? next : { ...next, model: { ...(({ context_tokens: _, ...m }) => m)(next.model), name } }, place === 'agreed' ? () => stillTheSame(home, next.model.base_url, o.other) : undefined,
      place === 'here' ? { ollama: own, allowed: () => readAgreed(home).saved === true, told: x => { if (trying) return; if (x) savers.add(name); else savers.delete(name); saves = savers.size > 0 } } : undefined, seat);
    seat.main = next.model.name; seat.ours = new Set([next.model.name, ...Object.values(next.model.team ?? {})]);
    model = client(next.model.name); stamp = s;
    levels?.folders(); // Notes any setting that became stricter.
  };
  /** For where a settings file that can't be read must not get in the way. The last good settings stay in force. */
  const again = () => { try { reload() } catch { /* said where it matters */ } };
  const mail = createMail({ home, now, apps: () => cfg.mail_apps, emit: e => { log.append(e) }, onRemoved: id => { removed(id); reload() }, ...o.mail });
  reload();

  const log = openEventLog(join(home, 'events.jsonl'), now);
  const jobs = new Map<string, Job>(), kept = new Map<string, Kept>();
  let stopped = false, paused = false, lastReceipt = 0, lastCopy = 0, charsToClaude = 0;
  const gate = levels = createLevels({ home, emit: e => { log.append(e) }, now, onChange: id => desk.levelChanged(id) });
  const specialist = createSpecialist(o.specialist ?? (() => specialistFiles(home)));
  const steer = o.steer ?? createSteer({ home, on: () => limits.steer_check === 'on' });
  const desk = createDesk({
    levels: gate, specialist, numbers, emit: e => { log.append(e) }, now, expiresMinutes: () => cfg.approval.expires_minutes, maxChars: () => unreadChars(home, cfg), limits: () => readLimits(home),
    onWaiting: () => core.onWaiting?.(), onChange: id => { const j = jobs.get(id); if (j) { settle(j); j.wake.forEach(f => f()) } },
  });
  /** On this computer, or on the one other computer the person agreed to. */
  const modelIsHere = () => modelPlace(home, cfg) !== 'elsewhere';
  const mailStays = (mail: unknown) => { if (mail && modelPlace(home, cfg) !== 'here') throw new LwError('private_mode_unavailable', 'Mail is only read by a model on this computer, and another computer is doing the reading now. Nothing was sent to it. The person can change that in the Halfdoor app, in Settings.') };
  const preview = createPreview({
    planted: () => limits.planted, steering: () => limits.steering === 'always',
    home, desk, stopped: () => stopped || closed,
    use(id) {
      reload();
      if (sources.get(id).mode !== 'private') throw new LwError('bad_input', 'This folder is open, so Claude gets full results from it.');
      if (!modelIsHere()) throw new LwError('private_mode_unavailable', 'Private folders only use a model on this computer, or on another one the person agreed to in the Halfdoor app. The settings point elsewhere. Nothing was read.');
      mailStays(sources.get(id).kind === 'mail');
      return { sources, model, modelName: cfg.model.name };
    },
  });
  const chat = createChat({
    home, desk, specialist, stopped: () => stopped || closed, folderName: s => basename(s.path), onFree: () => pump(),
    use(folder) {
      reload();
      if (cfg.model.name === UNCHOSEN) throw new LwError('model_offline', 'No model is chosen yet. Finish setting up Halfdoor first.');
      if (!modelIsHere()) throw new LwError('private_mode_unavailable', 'The settings point to a model on another computer, so this chat is off. Nothing was sent to it.');
      mailStays(sources.all().some(s => s.id === folder && s.kind === 'mail'));
      return { sources, model };
    },
  });
  const acts = createActs({
    home, now, onWaiting: () => core.onWaiting?.(), paused: () => paused, planted: () => limits.planted, steering: () => limits.steering !== 'never', ...o.acts,
    async model() {
      reload();
      if (stopped || closed) throw new LwError('floor_stopped', 'Everything is stopped. Press Start again first.');
      if (cfg.model.name === UNCHOSEN) throw new LwError('model_offline', 'No model is chosen yet. Finish setting up Halfdoor first.');
      if (!modelIsHere()) throw new LwError('private_mode_unavailable', 'The settings point to a model on another computer, so this is off. Nothing was sent to it.');
      return { model, context: (await model.probe()).context_tokens };
    },
    own() {
      const at = new URL(cfg.model.base_url), port = Number(at.port) || (at.protocol === 'https:' ? 443 : 80), mine = own.port?.(), host = at.hostname.replace(/^\[|\]$/g, '');
      return [{ port }, { port, address: host }, { port: 11434 }, ...(mine ? [{ port: mine }] : [])];
    },
    async check(words, task, signal, source) {
      const found = await desk.find({ source_text: task, answer: { text: words }, model, context: (await model.probe()).context_tokens, signal });
      const { warnings, private: hidden } = lookAt('search', words, task, source ? gate.privacy(source) : { ...STANDARD, words: gate.everywhere() }, found);
      return { private: hidden, warnings: warnings.filter(w => w === 'private_detail' || w === 'long_code' || w === 'not_checked') };
    },
  });
  const scores = Object.assign(createScores({
    home, now, stopped: () => stopped || closed,
    use(name) { reload(); return cfg.model.name === UNCHOSEN || (name !== undefined && name !== cfg.model.name && modelPlace(home, cfg) !== 'here') ? undefined : { model: name === undefined || name === cfg.model.name ? model : client(name, !Object.values(teamNow()).includes(name)), name: name ?? cfg.model.name, origin: new URL(cfg.model.base_url).origin } },
    needed: () => unseen.active || acts.busy() || preview.running || chat.running || [...jobs.values()].some(j => !ENDED.has(j.status) && (j.queue.length > 0 || j.running.size > 0)),
  }), o.scores);
  /** Files already used in a trial of each folder, so that the next one takes others. */
  const tried = new Map<string, Set<string>>();
  function pickFiles(source: string, pool: string[], n: number): string[] {
    const seen = tried.get(source) ?? new Set<string>(), out: string[] = [];
    if (pool.filter(f => !seen.has(f)).length < n) for (const f of pool) seen.delete(f);
    const left = pool.filter(f => !seen.has(f));
    while (out.length < n && left.length) out.push(...left.splice(randomInt(left.length), 1));
    for (const f of out) seen.add(f);
    tried.set(source, seen);
    return pool.filter(f => out.includes(f));
  }
  /** Jobs the person starts for themselves. Claude gets no number that would show there was one. */
  let ownJobs = Math.max(OWN_JOBS, ...stored.load().map(p => num(p.id)));
  /** Ending the process loses answers that are only in memory. A fixed time, because anything else would tell whether the person saved them. */
  let keepUntil = 0;
  const stay = () => { keepUntil = Date.now() + STAY_MS };
  /** The folder of a job with steps, if it may still be read under the job's rules. */
  function folderOf(p: Plan) {
    reload();
    const s = sources.get(p.source);
    if (stopped) throw new LwError('floor_stopped', 'Everything is stopped. Press Start again first.');
    if (s.root !== p.root || s.mode !== p.mode) throw new LwError('path_blocked', 'This folder has moved or its settings changed since the job was made. Start a new job.');
    if (!s.ready || goneFromForm(home).includes(s.id)) throw new LwError(s.not_ready_reason ?? 'needs_confirmation', 'This folder is not available now. Look at it in Settings first.');
    return s;
  }
  const unseen = createUnseen({
    work: () => work, onFree: () => pump(), choosing: () => !!mustChoose(), onChoosing: () => core.onWaiting?.(), graceMs: offlineGraceMs, retryMs: offlineProbeMs,
    async read(p, root, rel, signal) {
      const from = sources, s = from.get(p.source);
      if (s.root !== root || s.mode !== p.mode) throw new LwError('path_blocked', 'That folder has moved.');
      return from.readAll(p.source, rel, { signal });
    },
  });
  /** Gmail stays out: the text for Google's review says that its messages are only read on this computer. */
  const gmail = (id: string) => cfg.sources.some(s => s.id === id && s.mail?.provider === 'google');
  const web = createOnline({ home, now, rootOf: id => { try { reload(); const s = sources.get(id); return s.ready && !gmail(id) ? s.root : undefined } catch { return undefined } }, onWaiting: () => core.onWaiting?.(), ...o.online });
  const webJob = (p: Plan) => ({ id: p.id, source: p.source, root: p.root, title: p.title });
  const work = createWork({
    web: {
      of: p => web.of(webJob(p)), set: (p, c) => web.setJob(webJob(p), c), view: p => gmail(p.source) ? undefined : web.view(webJob(p)), copy: web.copy, again: web.again, end: web.end, forget: web.forget,
      look: (p, x, want, text, ask) => web.look(webJob(p), {
        file: x.rel, ...want, signal: ask.signal,
        // The same search for private details as for an answer that goes to Claude. Nobody is asked at the loosest level, so the model isn't either.
        async check(kind, words, quick) {
          const said = spoken(kind, words), found = quick ? { secrets: [], complete: true } : await desk.find({ source_text: text, answer: { text: said }, model: ask.model, context: ask.context, signal: ask.signal });
          return lookAt(kind, words, text, gate.privacy(p.source), { ...found, secrets: [...found.secrets, ...sources.known(p.source, x.rel)] });
        },
      }),
    },
    stored, anyRounds: () => limits.rounds === 'any', planted: () => limits.planted, steering: () => limits.steering, letters: () => limits.letters, second: steer,
    scores, model: () => cfg.model.name, team: () => teamNow(), dates: () => dateOrder(home), pick: pickFiles, newId: () => `job_${++ownJobs}`,
    halt(p) { unseen.halt(p); const j = jobs.get(p.id); if (j) end(j, 'cancelled', { kind: 'person' }) },
    async readText(source, rel) {
      reload();
      if (!sources.get(source).ready) throw new LwError('path_blocked', 'This folder is not available now.');
      return (await sources.readAll(source, rel)).text;
    },
    async launch(plan, pieces) {
      const before = plan.team;
      plan.team = work.teamNow(plan);
      try { await launch(plan, pieces) } catch (e) { if (before) plan.team = before; else delete plan.team; throw e }
    },
  });
  async function launch(plan: Plan, pieces: Piece[]) {
      const s = folderOf(plan), name = cfg.model.name, use = model;
      if (name === UNCHOSEN) throw new LwError('model_offline', 'No model is chosen yet. Finish setting up Halfdoor first.');
      if (s.mode === 'private' && !modelIsHere()) throw new LwError('private_mode_unavailable', 'Private folders only use a model on this computer, or on another one the person agreed to. The settings point elsewhere. Nothing was read.');
      mailStays(s.kind === 'mail');
      if (pieces.length > MAX_UNITS) throw new LwError('too_large', `A job can have at most ${MAX_UNITS} files.`);
      const wishes = s.mode === 'private' ? wishText(readWishes(home)) : '', length = lengthRule(home), context = (await use.probe()).context_tokens;
      const crew = await crewOf(plan);
      checkRoom(plan, context, wishes, crew);
      // Again, because asking the model took time.
      folderOf(plan);
      stay();
      unseen.add({ plan, pieces, run: { root: plan.root, model: use, modelName: name, context, wishes, length, crew } });
  }
  engine = work;
  /** Other models for single kinds of steps. Only on this computer: the person agreed to one model on another one. */
  const teamNow = (): Team => {
    if (!cfg.model.team || modelPlace(home, cfg) !== 'here') return {};
    return Object.fromEntries(Object.entries(cfg.model.team).filter(([, name]) => name !== cfg.model.name));
  };
  /** The team of a plan, each asked first whether it is there. Halfdoor never puts another model in a missing one's place by itself. */
  async function crewOf(p: Plan): Promise<Crew> {
    const made = new Map<string, { name: string; model: ModelClient; context: number }>(), crew = new Map<WorkKind, { name: string; model: ModelClient; context: number }>();
    for (const [kind, name] of Object.entries(work.used(p)) as [WorkKind, string][]) {
      let one = made.get(name);
      if (!one) {
        const use = client(name), { context_tokens, installed } = await use.probe().catch((e: unknown) => { if (mustChoose()) core.onWaiting?.(); throw e });
        if (installed === false) throw new LwError('model_offline', `The model chosen for some steps, ${name}, is not on this computer any more. The person can choose another one, or go back to one model, in the Halfdoor app under Settings, The model that reads your files.`);
        made.set(name, one = { name, model: use, context: context_tokens });
      }
      crew.set(kind, one);
    }
    return crew;
  }
  function checkRoom(p: Plan, context: number, wishes: string, crew?: Crew) {
    for (const s of work.planned(p)) if (s.who === 'local' && !fits({ ...s, asked: p.asked.get(s.id)!, ...(p.shapes.has(s.id) && { shape: p.shapes.get(s.id)! }) }, { context: crew?.get(s.kind)?.context ?? context, wishes })) throw new LwError('too_large', `The instruction of step "${s.id}" is too long for this model.`);
  }
  const asks = createAsks({ sources: () => sources, onAsk: () => core.onWaiting?.() });
  /** Searches Claude may see the outcome of. A long one goes on between calls, so asking again picks it up. */
  const searches = new Map<string, { search: Search; until: number }>();
  const SEARCH_KEEP_MS = 10 * 60_000, MOST_OPEN_SEARCHES = 3;
  const forget = (k: string) => { searches.get(k)?.search.stop(); searches.delete(k) };
  const sweepSearches = () => { for (const [k, s] of searches) if (Date.now() >= s.until) forget(k) };
  async function searchFor(s: ReadySource, find: Find, nameOf: (rel: string) => string, signal?: AbortSignal, textOnly?: ReadonlySet<string>) {
    sweepSearches();
    const k = JSON.stringify([s.id, s.root, s.mode, find, [...textOnly ?? []]]), until = Date.now() + SEARCH_KEEP_MS;
    let held = searches.get(k);
    if (!held) {
      if (searches.size >= MOST_OPEN_SEARCHES) throw new LwError('still_searching', 'Several searches are already running. Finish those first.');
      const read = async (rel: string) => { const now = sources.get(s.id); if (now.root !== s.root || now.mode !== s.mode) throw new LwError('path_blocked', 'That folder has changed.'); return typedText(sources, s.id, rel) };
      searches.set(k, held = { search: startSearch({ find, files: async () => (await sources.list(s.id)).files, read, nameOf, ...(textOnly && { textOnly }) }), until });
    }
    held.until = until;
    const { search } = held;
    let timer: NodeJS.Timeout | undefined, end: (() => void) | undefined;
    try {
      await Promise.race([search.finished, new Promise<void>(ok => { end = () => ok(); timer = setTimeout(ok, pickWaitMs); signal?.addEventListener('abort', end) })]);
    } catch (e) { forget(k); throw e }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', end!) }
    if (searches.get(k) !== held) throw new LwError('cancelled', 'This search was called off.');
    if (!search.done) throw new LwError('still_searching', `Still looking through the files: ${search.searched} of ${search.of || 'an unknown number'} done. Call start_job again with the same source and find to carry on.`);
    forget(k);
    return search;
  }
  /** Nothing about a source that is gone stays in memory. Its id may be used again. */
  function removed(source: string) {
    for (const j of jobs.values()) if (j.source === source) { end(j, 'cancelled', { kind: 'person' }); delete j.again; delete j.then }
    work.dropSource(source); acts.dropSource(source); web.forgetSource(source); tried.delete(source); asks.drop(source); for (const k of searches.keys()) if (JSON.parse(k)[0] === source) forget(k);
    desk.forgetNames(source); copies.clear(source); preview.forget(); chat.clear();
  }
  const folders = createFolders({
    home, levels: gate, emit: e => { log.append(e) },
    onChange(gone) {
      if (gone !== undefined) { dropFollow(home, gone); removed(gone) }
      reload();
      // The person is here now, in case the system asks them whether we may look inside.
      for (const s of sources.all()) if (s.ready && s.kind === 'folder' && !sources.peek(s)) void sources.list(s.id, 0).catch(() => {});
    },
  });
  recover();
  if (stopped) desk.stop();
  const copies = createCopies({
    names: id => desk.names(id), config: () => { reload(); return cfg }, emit: e => { log.append(e) }, now, lastId: lastCopy,
    onWaiting: () => core.onWaiting?.(),
    folder(id) { const s = sources.all().find(x => x.id === id); return s ? copiesFolder(s) : COPIES_FOLDER },
    root: id => {
      reload();
      const s = sources.get(id);
      if (stopped) throw new LwError('floor_stopped', 'Everything is stopped. Only the person can allow work again.');
      if (!s.ready) throw new LwError(s.not_ready_reason ?? 'path_blocked', 'That private folder is not available any more.');
      if (s.kind === 'mail') throw new LwError('bad_input', 'A mailbox has no folder to save a draft in, and Halfdoor cannot change a mailbox. Write the draft for a private folder, or leave the real details for the person to fill in.');
      if (s.mode !== 'private') throw new LwError('bad_input', 'That folder is open now, so Claude can read what is saved in it.');
      return s.root;
    },
  });
  const saver = createSaver({
    source(id) { reload(); if (stopped) throw new LwError('floor_stopped', 'Everything is stopped. Press Start again first.'); return sources.get(id) },
    config: () => { reload(); return cfg }, replaces: () => limits.same_name === 'replace',
  });
  gate.folders();
  log.append({ type: 'server.started', actor: server, version: o.version ?? '0.0.1' });

  let online: boolean | undefined, offlineSince = 0, probeTimer: NodeJS.Timeout | undefined, closed = false, turn = 0, unseenTurn = false;
  const slots: Slot[] = [];

  /** Rebuilds what the log knows. A job cut short by a restart is failed, never quietly dropped. */
  function recover() {
    for (const e of log.read(0, Infinity).events) {
      if (e.type === 'job.queued') jobs.set(e.job_id, {
        id: e.job_id, source: e.source_id, mode: e.mode, label: e.label, status: 'queued', total: e.units,
        queue: [], running: new Map(), cancelled: 0, results: [], failures: [], failed: 0, done: 0, withheld: 0, wake: new Set(),
      });
      else if (e.type === 'job.with_person') kept.set(e.job_id, { id: e.job_id, source: e.source_id, mode: e.mode, at: Date.parse(e.ts), ...(e.actor.kind === 'claude' && { label: e.label }) });
      else if (e.type === 'unit.done') jobs.get(e.job_id)!.done++;
      else if (e.type === 'unit.failed') jobs.get(e.job_id)!.failed++;
      else if (e.type === 'gate.rejected' || e.type === 'gate.expired') jobs.get(e.job_id)!.withheld++;
      else if (e.type === 'job.done' || e.type === 'job.failed' || e.type === 'job.cancelled') {
        const j = jobs.get(e.job_id)!;
        j.status = e.type === 'job.done' ? 'done' : e.type === 'job.failed' ? 'failed' : 'cancelled';
        j.cancelled = e.totals.cancelled;
        if (e.type === 'job.failed') j.error = e.error_code;
      } else if (e.type === 'receipt.created') lastReceipt = Math.max(lastReceipt, num(e.receipt_id));
      else if (e.type === 'copy.waiting') lastCopy = Math.max(lastCopy, num(e.copy_id));
      else if (e.type === 'claude.received') charsToClaude += e.chars;
      else if (e.type === 'floor.stopped') { stopped = true; paused = false }
      else if (e.type === 'floor.resumed') stopped = paused = false;
      else if (e.type === 'floor.paused') paused = true;
      else if (e.type === 'floor.went_on') paused = false;
    }
    for (const j of jobs.values()) if (!ENDED.has(j.status)) end(j, 'failed', server, 'server_restarted');
  }

  function progress(j: Job): Progress {
    const running = j.running.size;
    return {
      units: j.total, running, done: j.done, failed: j.failed, cancelled: j.cancelled, waiting_approval: desk.counts(j.id).waiting, withheld: j.withheld,
      queued: j.total - running - j.done - j.failed - j.cancelled,
    };
  }

  function end(j: Job, status: 'done' | 'failed' | 'cancelled', actor: Exclude<Actor, Local>, error?: ErrorCode) {
    if (ENDED.has(j.status)) return;
    if (j.hidden === 'working') { delete j.hidden; unseen.halt(j.run!.plan!) }
    j.status = status; j.queue = [];
    if (j.mode === 'private' && j.run) { desk.drop(j.id); j.withheld = desk.counts(j.id).withheld }
    const live = [...j.running.values()];
    j.running.clear();
    j.cancelled = j.total - j.done - j.failed;
    const base = { job_id: j.id, mode: j.mode, totals: { done: j.done, failed: j.failed, cancelled: j.cancelled } };
    if (status === 'done') log.append({ type: 'job.done', ...base, actor: server });
    else if (status === 'cancelled') log.append({ type: 'job.cancelled', ...base, actor });
    else { j.error = error ?? 'internal'; log.append({ type: 'job.failed', ...base, actor: server, error_code: j.error }) }
    live.forEach(a => a.abort());
    if (j.run?.plan && !j.run.settled) {
      work.ended(j.run.plan, status, j.error);
      // A job that stops early has a first run too, and what the person does after it is theirs.
      if (j.doubts) j.then = work.branch(j.run.plan, j.id);
    }
    delete j.run;
    j.wake.forEach(f => f());
  }

  /** Files real names only in open folders. */
  const shown = (j: Job, u: Unit) => j.mode === 'open' ? u.rel : u.alias!;

  /** Ends a job once every unit is finished and, in a private folder, every answer is released, rejected or expired. */
  function settle(j: Job) {
    if (j.mode === 'private' && j.run) j.withheld = desk.counts(j.id).withheld;
    if (closed || ENDED.has(j.status)) return;
    const plan = j.run?.plan, last = plan && !j.queue.length && !j.running.size && j.done + j.failed === j.total - 1 && j.total > 1 ? j.run!.last : undefined;
    if (last) { delete j.run!.last; j.queue.push(last); return }
    if (j.done + j.failed !== j.total) return;
    if (plan && !j.run!.settled) {
      const { model, modelName, context, wishes, root, crew } = j.run!;
      j.run!.settled = true; delete j.run!.texts;
      // Claude wrote the checks of a private job. Unless the person lets it know what they find, they run after everything it could notice, so they can't change any of that.
      if (j.mode === 'private' && !j.doubts && j.done && work.hasChecks(plan)) unseen.add({ plan, pieces: plan.pieces.filter(x => !x.fail), checks: true, run: { model, modelName, context, wishes, root, ...(crew && { crew }) } });
      else work.ended(plan, j.done ? 'done' : 'failed', j.done ? undefined : plan.pieces.find(x => x.fail)?.fail);
      if (j.doubts) j.then = work.branch(plan, j.id);
    }
    if (j.mode === 'private') {
      desk.unitsDone(j.id);
      if (desk.counts(j.id).waiting) { j.status = 'waiting_approval'; return }
    }
    if (j.done) end(j, 'done', server); else end(j, 'failed', server, j.failures.at(-1)?.error_code ?? 'internal');
  }

  function setOnline(name: string, code?: ErrorCode) {
    if (!code) {
      if (online !== true) log.append({ type: 'model.online', actor: server, model: name, max_parallel: cfg.model.max_parallel });
      online = true; offlineSince = 0;
    } else {
      if (online !== false) log.append({ type: 'model.offline', actor: server, model: name, error_code: code });
      online = false; offlineSince ||= Date.now();
    }
  }

  let asked = -Infinity;
  /** Asks the model app whether it is there while nothing runs, so a status read before the first job is right. */
  async function askModel(): Promise<void> {
    if (closed || Date.now() - asked < 10_000 || [...jobs.values()].some(j => !ENDED.has(j.status) && j.status !== 'waiting_approval')) return;
    asked = Date.now();
    const name = cfg.model.name;
    const answer = model.probe().then(() => undefined, (e: unknown) => e instanceof LwError ? e.code : 'internal' as const);
    const code = await Promise.race([answer, new Promise<'slow'>(done => { setTimeout(done, 1500, 'slow').unref() })]);
    if (!closed && name === cfg.model.name && (!code || code === 'model_offline')) setOnline(name, code);
  }

  function watchModel() {
    if (probeTimer || closed) return;
    probeTimer = setTimeout(async () => {
      probeTimer = undefined;
      const waiting = [...jobs.values()].filter(j => j.run && !ENDED.has(j.status) && j.status !== 'waiting_approval');
      if (!waiting.length || closed) return;
      // A model that could not be opened counts as away too, or its job would try for ever.
      try { await waiting[0]!.run!.model.probe(); if (await seat.stuck()) throw new Error('no room'); setOnline(waiting[0]!.run!.modelName); pump() }
      catch {
        // A choice can take the person as long as it takes.
        if (paused || mustChoose()) offlineSince = Date.now();
        if (Date.now() - offlineSince >= offlineGraceMs) waiting.forEach(j => end(j, 'failed', server, 'model_offline'));
        else watchModel();
      }
    }, offlineProbeMs);
  }

  /** Hands queued units to free workers, taking jobs in turn so a long job does not block a short one. */
  function pump() {
    if (closed || stopped || paused) return;
    while (slots.length < cfg.model.max_parallel) slots.push({ n: slots.length + 1, state: 'idle', since: now().toISOString() });
    // The person is waiting for the chat, so one place at the model is kept free for it.
    const places = cfg.model.max_parallel - (chat.running ? 1 : 0);
    for (let first = unseenTurn; ; first = !first) {
      if (slots.filter(s => s.state !== 'idle').length + unseen.running >= places) return;
      const slot = slots.slice(0, cfg.model.max_parallel).find(s => s.state === 'idle'), ready = online === false ? [] : [...jobs.values()].filter(j => j.queue.length && !ENDED.has(j.status));
      // Work Claude can't see takes turns with the rest, and never changes the order of the rest.
      if (unseen.ready && (first || !slot || !ready.length)) { unseenTurn = false; unseen.next(); continue }
      if (!slot || !ready.length) return;
      unseenTurn = true;
      const j = ready[turn++ % ready.length]!;
      void workOn(slot, j, j.queue.shift()!);
    }
  }

  /** Everything a job with steps does for one file, or for all of them. Gives what Claude would get of it, if anything. */
  async function doSteps(j: Job, run: Run, u: Unit, text: string, scanned: boolean | undefined, signal: AbortSignal) {
    const plan = run.plan!, x = u.piece!, ask = { model: run.model, context: run.context, signal, wishes: run.wishes, ...(run.crew && { crew: run.crew }), ...(run.length && { length: run.length }) };
    if (x === plan.all && !plan.pieces.some(y => y.done && !y.fail)) throw new LwError('nothing_to_do', 'No file gave an answer.');
    if (!j.hidden || x === plan.all) await work.make(plan, x, text, ask, { ...(scanned && { scanned }), ...(u.hint && { hint: u.hint }), again: u.tries > 0 || !!u.resumed });
    else if (x.fail) { u.tries = 1; throw new LwError(x.fail, 'This file could not be done.') }
    delete u.resumed;
    if ((j.mode === 'open' || j.doubts) && (x === plan.all || !run.checked)) await work.check(plan, x, text, ask);
    const answer = work.answer(plan, x), doubts = j.mode === 'open' ? work.doubts(plan, x).slice(0, 20).map(d => d.slice(0, 500)) : [];
    return { answer, doubts, chars: answer ? JSON.stringify('items' in answer ? answer.items : answer.text).length : 0 };
  }
  async function askOnce(run: Run, u: Unit, text: string, signal: AbortSignal) {
    const single = !u.part && run.shape && oneRow(undefined, run.instruction) ? run.shape.single : undefined;
    const room = budget(run.context, fixedPart(run.role, run.instruction, run.shape?.one, run.wishes));
    if (tokens(text) > room.text) throw new LwError('too_large', 'The file is too long for this model.');
    // The same questions for every file, so the time and the number of them say nothing about what is in it.
    const seen = limits.planted === 'off' ? undefined : await spot(text, { model: run.model, context: run.context, signal, steering: limits.steering === 'always', second: steer }, askedIn(run.shape ? [run.shape.one] : []));
    const p = prompts(run.role, run.instruction, seen && limits.planted === 'leave_out' ? seen.text : text, run.shape?.one, run.wishes, !!single);
    const reply = await run.model.chat({
      system: p.system, before: p.before, user: u.hint ? `${p.user}\n\n${u.hint}` : p.user,
      ...(run.shape && { schema: (single ?? run.shape).schema }), max_tokens: room.answer, signal,
    });
    const check = () => {
      if (reply.cut_off) throw new LwError('too_large', 'The answer was too long.');
      const items = (single ?? run.shape)?.parse(reply.text);
      if (run.shape ? !items : !reply.text.trim()) throw new LwError('bad_format', 'The answer did not match the format.');
      return items ? { items } : { text: datesInWords(reply.text.trim(), run.instruction) };
    };
    return { check, chars: reply.text.length, planted: seen?.places.length ? { places: seen.places, read: limits.planted !== 'leave_out' } : seen?.maybe.length ? { places: seen.maybe, read: true, maybe: true } : seen?.hint ? { places: [], read: true, hint: true } : undefined };
  }

  async function workOn(slot: Slot, j: Job, u: Unit) {
    const run = j.run!, abort = new AbortController(), unit = { id: u.id, index: u.index, of: j.total };
    const actor: Local = { kind: 'local', id: `worker-${slot.n}`, role: run.role.id, model: run.modelName };
    const base = { job_id: j.id, mode: j.mode, actor, unit };
    j.running.set(slot.n, abort);
    Object.assign(slot, { state: u.tries ? 'retrying' : 'working', since: now().toISOString(), role: run.role.id, job: j.id, unit });
    const live = () => !abort.signal.aborted && !ENDED.has(j.status) && !closed;
    const started = performance.now(), ms = () => Math.round(performance.now() - started);
    try {
      if (j.status === 'queued') { j.status = 'running'; log.append({ type: 'job.started', job_id: j.id, mode: j.mode, actor: server }) }
      // The settings as they are now: a folder that was removed, or got its own stricter settings, is not read under the old ones.
      const from = sources;
      if (from.get(j.source).root !== run.root) throw new LwError('path_blocked', 'That folder has moved.');
      const plan = run.plan, all = !!plan && u.piece === plan.all;
      const made = u.piece && run.made?.get(u.piece), { text: whole, scanned } = made ? (await from.readAll(j.source, u.rel, { signal: abort.signal }), made) : all ? { text: '', scanned: undefined } : await from.readAll(j.source, u.rel, { pages: u.part?.pages, signal: abort.signal });
      const known = all ? [] : [...made?.known ?? [], ...from.known(j.source, u.rel)], sender = all ? undefined : from.sender(j.source, u.rel);
      const text = u.part?.range ? whole.slice(...u.part.range) : whole;
      // An answer from all the files is held against all of them, also the ones an earlier round read.
      if (all && j.mode === 'private') {
        const have = run.texts ??= [];
        for (const x of plan.pieces) if (x.done && !x.fail && !have.some(h => h.rel === x.rel)) {
          const r = await from.readAll(j.source, x.rel, { signal: abort.signal });
          have.push({ rel: x.rel, text: r.text, known: from.known(j.source, x.rel), ...(r.scanned && { scanned: true }) });
        }
        if (have.reduce((n, h) => n + h.text.length, 0) > MOST_TOGETHER) throw new LwError('too_large', 'There is too much text to look for private details in all of it at once.');
      }
      if (!live()) return;
      log.append({ type: 'unit.started', ...base, metrics: { chars_in: text.length } });
      const once = plan ? undefined : await askOnce(run, u, text, abort.signal), steps = plan && await doSteps(j, run, u, text, scanned, abort.signal);
      if (!live()) return;
      setOnline(run.modelName);
      const answer = once ? once.check() : steps!.answer, chars_out = once?.chars ?? steps!.chars;
      if (plan && j.mode === 'private' && !all) (run.texts ??= []).push({ rel: u.rel, text, known, ...(scanned && { scanned }) });
      const result: ResultItem | undefined = answer && {
        item_id: `item_${u.index}`, unit_id: u.id, file: shown(j, u), origin: 'local' satisfies Origin,
        ...(u.part && { part: `${u.part.n} of ${u.part.of}` }), ...answer, ...(steps?.doubts.length && { doubts: steps.doubts }), ...(j.mode === 'open' && once?.planted && { doubts: ['hint' in once.planted ? HINT : 'maybe' in once.planted ? MAYBE : plantedNote(!once.planted.read)] }),
      };
      if (j.mode === 'open' && result) appendFileSync(join(jobsDir, `${j.id}.jsonl`), JSON.stringify(result) + '\n', { mode: 0o600 });
      let decide: (() => void) | undefined;
      if (j.mode === 'private' && result) {
        const read = all ? run.texts ?? [] : [{ text, known, scanned }];
        decide = await desk.review({
          job_id: j.id, unit_id: u.id, item_id: result.item_id, file: u.rel, alias: result.file, ...(result.part && { part: result.part }),
          source_text: read.map(r => r.text).join('\n\n'), known: read.flatMap(r => r.known), ...(sender && { sender }), ...(read.some(r => r.scanned) && { scanned: true }), ...(once?.planted && { planted: { places: once.planted.places, read: once.planted.read, ...('hint' in once.planted && { hint: true }) } }), answer: answer!, model: run.model, context: run.context, signal: abort.signal,
        });
        if (!live()) return;
      }
      log.append({ type: 'unit.done', ...base, metrics: { chars_in: text.length, ...(j.mode === 'open' && { chars_out, ms: ms() }) } });
      if (j.mode === 'open' && result) j.results.push(result);
      if (all && j.mode === 'open') lateDoubts(j, plan!);
      j.running.delete(slot.n);
      // Before the count, so a failure to decide counts the unit as failed and not as done.
      decide?.();
      j.done++;
    } catch (e) {
      if (!live()) return;
      const code: ErrorCode = e instanceof LwError ? e.code : 'internal';
      if (!(e instanceof LwError) && !(e instanceof Paused)) console.error('unit failed:', (e as Error).name);
      j.running.delete(slot.n);
      if (e instanceof Paused) {
        // The file leaves its place at the model until the person has decided. Private files wait in the unseen queue instead, so nothing tells Claude.
        if (j.mode === 'open') log.append({ type: 'unit.retried', ...base, error_code: 'needs_confirmation' });
        void e.until.then(() => { if (closed || ENDED.has(j.status)) return; u.resumed = true; j.queue.unshift(u); pump() });
        return;
      }
      // Why a private file failed could itself be made to carry a private fact, so only the person sees it.
      const told: ErrorCode = j.mode === 'private' && code !== 'model_offline' ? 'withheld' : code;
      if (code === 'model_offline' || (code === 'needs_confirmation' && mustChoose())) {
        if (code !== 'model_offline') core.onWaiting?.();
        log.append({ type: 'unit.retried', ...base, error_code: told });
        j.queue.unshift(u); setOnline(run.modelName, code); watchModel();
      } else if (u.tries === 0 && (code === 'bad_format' || code === 'model_error' || code === 'model_timeout')) {
        u.tries++;
        if (code === 'bad_format') u.hint = 'Your last answer did not match the required format. Follow the format exactly.';
        log.append({ type: 'unit.retried', ...base, error_code: told });
        j.queue.unshift(u);
      } else {
        log.append({ type: 'unit.failed', ...base, error_code: told, metrics: j.mode === 'open' ? { ms: ms() } : {} });
        if (u.piece) { u.piece.fail = code; u.piece.done = true }
        j.failed++; j.failures.push({ unit_id: u.id, file: shown(j, u), rel: u.rel, error_code: told });
        if (j.mode === 'private') desk.failed(j.id, u.rel, code);
      }
    } finally {
      slot.state = 'idle'; slot.since = now().toISOString();
      delete slot.role; delete slot.job; delete slot.unit;
      if (!closed) {
        settle(j);
        j.wake.forEach(f => f());
        pump();
      }
    }
  }

  const getJob = (id: string): Job => {
    const j = jobs.get(id);
    if (!j) throw new LwError('unknown_job', `There is no job called ${id}.`);
    return j;
  };
  const called = (c: Caller, tool: ToolName, job_id?: string) => c.person ? undefined :
    log.append({ type: 'claude.called', actor: claude(c), tool, ...(job_id && (jobs.has(job_id) || kept.has(job_id)) && { job_id }) });
  const nothing: Progress = { units: 0, queued: 0, running: 0, done: 0, failed: 0, cancelled: 0, waiting_approval: 0, withheld: 0 };

  /** Open results survive a restart. A folder that is no longer open and confirmed stops handing them out. */
  function resultsOf(j: Job): ResultItem[] {
    const s = sources.all().find(x => x.id === j.source);
    if (j.mode === 'private') {
      if (!s?.ready) throw new LwError(s?.not_ready_reason ?? 'unknown_source', 'This folder is not available any more, so its results are held.');
      if (!desk.has(j.id)) throw new LwError('server_restarted', 'Results from private folders are kept in memory only. They are gone because Halfdoor restarted or the person deleted old records. Run the job again if you still need them.');
      const p = told(j) ? j.then ?? work.get(j.id) : undefined;
      return p ? desk.results(j.id).map(r => { const x = [...p.pieces, p.all].find(y => y.id === r.unit_id); return x && work.doubts(p, x).length ? { ...r, doubts: [DOUBTFUL] } : r }) : desk.results(j.id);
    }
    if (!s || s.mode === 'private') throw new LwError('private_mode_unavailable', 'This folder is private now, so its results are held.');
    if (!s.ready) throw new LwError(s.not_ready_reason ?? 'needs_confirmation', 'This folder needs the person\'s confirmation before results can be sent.');
    const f = join(jobsDir, `${j.id}.jsonl`);
    if (!j.results.length && j.done && !existsSync(f)) throw new LwError('unknown_job', 'The results of this job were deleted from this computer. Run the job again if you still need them.');
    if (!j.results.length && j.done) j.results = readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as ResultItem);
    return j.results;
  }

  /** What the person chose for this folder's full jobs, now. */
  const follows = (source: string): Follow => { const s = sources.all().find(x => x.id === source); return s?.mode === 'private' ? followOf(home, s.id, s.root) : 'nothing' };
  /** Answers from every file reach Claude only while the person allows it. After that each new one waits for them. */
  const heldFor = (source: string) => () => !atLeast(follows(source), 'answers');
  /** Whether Claude hears about doubts in this private job: only if that was allowed when it began and still is. */
  const told = (j: Job) => !!j.doubts && follows(j.source) === 'doubts';

  /** What Claude may see of a private folder. After Stop everything, no real name leaves either. */
  const visible = (id: string) => stopped ? strictest(STANDARD, gate.privacy(id)) : gate.privacy(id);

  function failedUnits(j: Job) {
    const p = j.mode === 'private' && j.failures.length ? visible(j.source) : undefined;
    return j.failures.slice(0, 100).map(({ unit_id, file, rel, error_code }) => ({ unit_id, file: p?.file_names === 'shown' ? safeName(p, rel) : file, error_code }));
  }

  /** A check over all the files can find something wrong with an answer that was ready long before. */
  function lateDoubts(j: Job, p: Plan) {
    let changed = false;
    j.results = j.results.map(r => {
      const x = [...p.pieces, p.all].find(y => y.id === r.unit_id), found = x && work.doubts(p, x).slice(0, 20).map(d => d.slice(0, 500));
      if (!found?.length || found.length === r.doubts?.length) return r;
      changed = true;
      return { ...r, doubts: found };
    });
    if (changed) writeFileSync(join(jobsDir, `${j.id}.jsonl`), j.results.map(r => JSON.stringify(r) + '\n').join(''), { mode: 0o600 });
  }

  const nextId = () => `job_${Math.max(0, ...[...jobs.keys(), ...kept.keys()].map(num)) + 1}`;
  /** Puts a job in the queue and writes it down. */
  function enqueue(c: Caller, j: Job, units: Unit[], skipped: number) {
    jobs.set(j.id, j);
    called(c, 'start_job', j.id);
    log.append({ type: 'job.queued', job_id: j.id, mode: j.mode, actor: c.person ? { kind: 'person' } : claude(c), source_id: j.source, role: j.run!.role.id, label: j.label, units: units.length, skipped, ...(j.mode === 'private' && { approval_level: gate.of(j.source) }) });
    for (const u of units) log.append({ type: 'unit.queued', job_id: j.id, mode: j.mode, actor: server, unit: { id: u.id, index: u.index, of: units.length } });
    const { plan, ...run } = j.run!, files = units.flatMap(u => u.piece && u.piece !== plan?.all ? [u.piece] : []);
    // Also when looking things up is off, or Claude could tell that from the order of events.
    // With several models each does its steps for every file first, or a small computer would open and close them for each one.
    const turns = !!plan && !!run.crew?.size;
    if (files.length && (turns || (j.mode === 'private' && plan?.steps.some(x => x.look_up)))) {
      const queue = j.queue, checked = turns && (j.mode === 'open' || !!j.doubts);
      if (checked) j.run!.checked = true;
      if (turns) j.turns = true;
      j.queue = []; j.hidden = 'working';
      const made: NonNullable<Run['made']> = j.run!.made = new Map();
      unseen.add({ plan: plan!, pieces: files, run, ...(checked && { checked: true as const }), said: (x, from) => { made.set(x, { ...from, known: sources.known(j.source, x.rel) }) }, then(error) {
        if (ENDED.has(j.status)) return;
        j.hidden = 'made';
        if (error) end(j, 'failed', server, error); else { j.queue = queue; pump() }
      } });
    }
    pump();
  }
  const newJob = (c: Caller, id: string, s: ReadySource, label: string, units: Unit[], run: Run, doubts = false): Job => ({
    id, source: s.id, mode: s.mode, label, status: 'queued', total: units.length, queue: units.filter(u => u !== run.last), running: new Map(),
    cancelled: 0, results: [], failures: [], failed: 0, done: 0, withheld: 0, wake: new Set(), ...(c.person && { person: true }), ...(doubts && { doubts }), run,
  });
  /** One more round for pieces of an open job, or of a private one where the person lets Claude hear about doubts. Claude has read these files' answers already. */
  async function redo(c: Caller, i: ToolInput<'start_job'>): Promise<ToolOutput<'start_job'>> {
    const { job_id, note, units: ids } = i.redo!;
    if (i.instruction || i.steps || i.result || i.trial || i.find || i.output_schema || i.results_to) throw new LwError('bad_input', 'With redo, give only its source and a label.');
    if (kept.has(job_id)) throw new LwError('bad_input', 'Only the person can have pieces of this job done again, in the Halfdoor app.');
    const old = getJob(job_id), s = sources.get(i.source);
    if (old.source !== s.id) throw new LwError('bad_input', 'That job was about another source.');
    if (old.mode !== s.mode || (s.mode === 'private' && !told(old))) throw new LwError('private_mode_unavailable', 'In a private folder only the person can have pieces of a job done again. Start a new job instead.');
    if (!ENDED.has(old.status)) throw new LwError('bad_input', 'This job is still running. Wait until it has finished.');
    const was = old.then ?? work.get(job_id), plain = old.again;
    if (!was && !plain) throw new LwError('server_restarted', 'Halfdoor has no memory of how this job was done, because it restarted or the job is old. Start a new job with find to pick the files.');
    let id = nextId();
    const wanted = [...new Set(ids)], label = safeLine(i.label, 120), missing = () => new LwError('bad_input', 'That job has no such units. Take unit_id from its results.');
    const context = (await model.probe().catch((e: unknown) => { if (mustChoose()) core.onWaiting?.(); throw e })).context_tokens, now = sources.get(s.id);
    if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');
    if (now.root !== s.root || now.mode !== s.mode || (s.mode === 'private' && !told(old))) throw new LwError('path_blocked', 'This folder changed. Start a new job.');
    if (was) {
      if (was.root !== s.root) throw new LwError('path_blocked', 'This folder has moved since that job. Start a new job.');
      const plan = work.branch(was, id), pieces = wanted.map(u => { const x = [...plan.pieces, plan.all].find(y => y.id === u); if (!x) throw missing(); return x });
      const files = pieces.filter(x => x !== plan.all), all = pieces.includes(plan.all) || needsAll(plan);
      const units = [...files, ...all ? [plan.all] : []].map((x, k): Unit => ({ id: x.id, index: k + 1, rel: x.rel, tries: 0, ...(s.mode === 'private' && { alias: x.label }), piece: x }));
      const secret = s.mode === 'private', book = numbers.of(s.id), wishes = secret ? readWishes(home) : [], filled = secret ? book.fill(note) : { text: note, used: [] };
      plan.team = work.teamNow(plan);
      const crew = await crewOf(plan);
      id = plan.id = nextId();
      if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');
      checkRoom(plan, context, wishText(wishes), crew);
      work.again(plan, pieces, filled.text, 'claude');
      if (secret) {
        stay();
        desk.open({ job_id: id, label, instruction: `Done again, because: ${note}`, source: s.id, named: [...plan.steps.flatMap(x => book.fill(x.instruction ?? '').used), ...filled.used].map(u => u.secret), stands_for: filled.used.map(({ label: l, value }) => ({ label: l, value })), wishes, held: heldFor(s.id) });
      }
      plan.title = label; plan.model = cfg.model.name; work.add(plan);
      enqueue(c, newJob(c, id, s, label, units, { role: loadRoles(home).get('reader')!, instruction: '', root: s.root, model, modelName: cfg.model.name, context, wishes: wishText(wishes), length: lengthRule(home), plan, crew, ...(all && { last: units.at(-1)! }) }, secret), units, 0);
      return { job_id: id, units: units.length, skipped: 0, mode: s.mode, plan: shownPlan(plan) };
    }
    const { run, units: had, rounds } = plain!, again = wanted.map(u => { const x = had.find(y => y.id === u); if (!x) throw missing(); return x });
    if (run.root !== s.root) throw new LwError('path_blocked', 'This folder has moved since that job. Start a new job.');
    if (again.some(u => rounds.get(u.id))) throw new LwError('bad_input', 'This was already done again once, and another round is not likely to help. Change the instruction and start a new job.');
    const units = again.map((u, k): Unit => { const { hint: _, ...rest } = u; return { ...rest, index: k + 1, tries: 0 } });
    for (const u of again) rounds.set(u.id, 1);
    const j = newJob(c, id, s, label, units, { ...run, model, modelName: cfg.model.name, context, instruction: `${run.instruction}\n\nSomeone looked at your last answer and says:\n${note}` });
    j.again = { run, units, rounds };
    enqueue(c, j, units, 0);
    return { job_id: id, units: units.length, skipped: 0, mode: s.mode };
  }
  /** Whether a job that Claude can follow has a piece for all the files together. */
  const needsAll = (p: Plan) => work.output(p).over === 'all_together' || (p.mode === 'open' && work.hasAll(p));
  const shownPlan = (p: Plan) => work.planned(p, true).map(s => ({ step: s.id, helper: s.who, suggested: s.suggested }));

  function page(all: ResultItem[], after: number) {
    const out: ResultItem[] = [];
    let chars = 2;
    for (const r of all.slice(after)) {
      const n = JSON.stringify(r).length + 1;
      if (out.length && chars + n > MAX_PAGE_CHARS) break;
      out.push(r); chars += n;
    }
    return { out, chars, more: after + out.length < all.length };
  }

  /** Names in one list_sources answer. A long list costs Claude a lot to read. */
  const LOOK_MS = 3_000, MOST_NAMES = 200, MOST_NAME_CHARS = 20_000;
  let lastNames = '';
  /** Names from private folders are text Claude received, so they go in the same record. Asking again for the same list adds nothing. */
  function recordNames(list: { source: string; folder_name?: string; names?: string[] }[]) {
    const results = list.filter(x => x.folder_name !== undefined || x.names?.length), text = JSON.stringify(results);
    if (!results.length || text === lastNames) return;
    appendFileSync(join(home, 'received.jsonl'), JSON.stringify({ ts: now().toISOString(), tool: 'list_sources', mode: 'private', chars: text.length, results }) + '\n', { mode: 0o600 });
    lastNames = text;
  }

  // Made before the first job, so an automatic deletion never meets one that is starting.
  const records = createRecords({
    home, log, now, onOld: before => { web.prune(before); acts.prune(before) },
    onDeleted({ jobs: gone, names }) {
      if (names) lastNames = '';
      // What is still in memory goes too, or Claude could fetch it again.
      for (const id of gone) { const j = jobs.get(id); if (j) { j.results = []; delete j.then } desk.forget(id); const p = work.get(id); if (p && !p.seen && p.state !== 'running') work.discard(id) }
    },
  });

  /** How far a job is that stays with the person, where they let Claude follow it. */
  function followed(own: Kept): Progress | undefined {
    if (!own.progress || !atLeast(follows(own.source), 'progress')) return undefined;
    const { end } = own.progress, now = end ? undefined : work.get(own.id),
      // A count that stands still would say that a file waits for the person's yes to a search, so then it comes at the end.
      made = now?.steps.some(x => x.look_up) ? [] : now?.pieces, done = end?.done ?? made?.filter(x => x.done && !x.fail).length ?? 0, failed = end?.failed ?? made?.filter(x => x.fail).length ?? 0, left = end?.left ?? (now ? now.pieces.length - done - failed : 0);
    return { ...nothing, units: done + failed + left, done, failed, [end ? 'cancelled' : 'queued']: left };
  }
  /** Only what the person has not started is called off, or the first run of what Claude started itself and may follow. */
  function callOff(own: Kept) {
    const p = work.get(own.id);
    if (p?.state === 'to_start' || (p?.state === 'running' && own.progress && !own.progress.end && atLeast(follows(own.source), 'progress'))) work.stop(p.id);
  }
  type By = { from?: 'view' };
  const byPerson = (by: By = {}) => ({ kind: 'person' as const, ...by });
  async function stopAll(by?: By) {
    preview.forget(); chat.stop(); scores.stop(); acts.stopAll(); paused = false;
    if (!stopped) { stopped = true; copies.clear(); desk.stop(); asks.drop(); [...searches.keys()].forEach(forget); stopLooking(); log.append({ type: 'floor.stopped', actor: byPerson(by) }) }
    for (const j of jobs.values()) end(j, 'cancelled', byPerson(by));
    unseen.stop();
  }
  function allow(by?: By) {
    if (paused) goOn(by);
    if (stopped) { stopped = false; desk.resume(); log.append({ type: 'floor.resumed', actor: byPerson(by) }) }
  }
  function pause(by?: By) { if (!paused && !stopped) { paused = true; log.append({ type: 'floor.paused', actor: byPerson(by) }) } }
  function goOn(by?: By) {
    if (!paused) return;
    paused = false; log.append({ type: 'floor.went_on', actor: byPerson(by) });
    // The time spent waiting for the person doesn't count against the model app.
    if (offlineSince) offlineSince = Date.now();
    unseen.wentOn(); pump();
  }
  const DAY_MS = 86_400_000, fromView = { from: 'view' } as const;
  const view = createView({
    core: { floorStatus: () => core.floorStatus() }, kept: () => core.kept?.list() ?? [], work, mayStart: () => readLimits(home).in_chat === 'start',
    withYou: () => [...kept.values()].filter(k => now().getTime() - k.at < DAY_MS).slice(-20).reverse().map(k => { const progress = followed(k); return { id: k.id, ...(k.label !== undefined && { label: k.label }), ...(progress && { progress }) } }),
    pause: () => pause(fromView), goOn: () => goOn(fromView), stopAll: () => stopAll(fromView), resume: () => allow(fromView),
    cancel(id) { const j = jobs.get(id); if (j && !kept.has(id)) end(j, 'cancelled', byPerson(fromView)) },
    callOff(id) { const own = kept.get(id); if (own) callOff(own) },
  });

  /** What could be sent now, without the checks in resultsOf. */
  const ready = (j: Job) => j.mode === 'open' ? j.results : desk.stopped ? [] : desk.results(j.id);

  /** A cut-short look is forgotten, or its list would pass for the whole folder. */
  const stopLooking = () => { for (const s of scans.values()) s.cancelled = true; scans.clear() };

  const core: LocalCore = {
    work, online: web, acts, saver, kept: createKeptJobs({ home, names: () => work.names() }), desk, levels: gate, preview, chat, scores, steer, copies, records, asks, folders, mail,
    get holding() { return numbers.inUse || copies.size > 0 || mail.holding() },
    about(id) { const s = sources.all().find(x => x.id === id), size = s && sources.peek(s); return { broad: s?.broad ?? false, left_out: s?.left_out ?? [], ...(size && { size }) } },
    settings: () => (again(), { model: cfg.model.name, bypass_minutes: cfg.approval.bypass_minutes, max_release_chars: unreadChars(home, cfg), ...(online === false && !mustChoose() && { model_off: true }), ...(saves && { model_saves: mustChoose() ? 'ask' as const : 'agreed' as const }), ...(!readChoices(home).saved_seen && savedAt() && { saved_at: savedAt()! }) }),
    async askModelAgain() { own.again(); asked = -Infinity; await askModel() },

    async listSources(c) {
      reload(); called(c, 'list_sources');
      let room = MOST_NAME_CHARS;
      const listed = await Promise.all(sources.all().map(async s => ({ s, ...await sources.list(s.id, LOOK_MS).then(l => ({ l, e: undefined }), (e: unknown) => ({ l: undefined, e })) })));
      const undecided = goneFromForm(home);
      const out = {
        sources: listed.map(({ s, l, e }) => {
          const wait = undecided.includes(s.id), ready = s.ready && !!l && !wait, why = s.not_ready_reason ?? (wait ? 'needs_confirmation' as const : undefined) ?? (s.kind === 'mail' && e instanceof LwError ? e.code : 'unreadable_file' as const);
          const p = s.mode === 'private' ? visible(s.id) : undefined;
          const names = ready && (!p || p.file_names === 'shown') ? [] as string[] : undefined;
          for (const f of names ? l!.files.slice(0, MOST_NAMES) : []) {
            const n = p ? safeName(p, f.rel) : f.rel;
            if ((room -= n.length) < 0) break;
            names!.push(n);
          }
          return {
            source: s.id, kind: s.kind, mode: s.mode, ...(s.mode === 'private' && { approval_level: gate.of(s.id) }),
            ready, ...(!ready && { not_ready_reason: why }), files: l?.files.length ?? 0, file_types: l?.types ?? {}, ...((l?.counting || l?.cut) && { still_counting: true }), ...(s.broad && (s.mode !== 'private' || limits.picking === 'person') && { person_picks_files: true }),
            ...(p && { file_names: p.file_names, hidden_details: p.hide }),
            ...(p?.folder_name === 'shown' && { folder_name: safeName(p, basename(s.path)) }), ...(names && { names }),
          };
        }),
      };
      // Written before sending: if this fails, nothing goes to Claude.
      recordNames(out.sources.filter(s => s.mode === 'private').map(s => ({ source: s.source, ...(s.folder_name !== undefined && { folder_name: s.folder_name }), ...(s.names && { names: s.names }) })));
      return out;
    },

    async startJob(c, i, signal) {
      let logged = false;
      try {
        reload();
        if (!i.redo && !i.instruction === !i.steps) throw new LwError('bad_input', 'Give either an instruction or steps.');
        if (i.steps && i.output_schema) throw new LwError('bad_input', 'With steps, each step has its own output_schema.');
        if (i.result && !i.steps) throw new LwError('bad_input', 'result names a step, so it needs steps.');
        if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');
        if (cfg.model.name === UNCHOSEN) throw new LwError('model_offline', 'No local model is chosen yet. Call setup_status to see what is left to set up, and offer to do it together.');
        const s = sources.get(i.source);
        if (s.mode === 'private' && !modelIsHere()) {
          throw new LwError('private_mode_unavailable', 'Private folders only use a model on this computer, or on another one the person agreed to in the Halfdoor app. The settings point elsewhere. Nothing was read.');
        }
        mailStays(s.kind === 'mail');
        if (goneFromForm(home).includes(s.id)) {
          core.onWaiting?.();
          throw new LwError('needs_confirmation', 'This folder was chosen in the Claude app\'s form for Halfdoor, which is empty now. The person has to say in the Halfdoor app whether to keep it. Nothing has started.');
        }
        if (!s.ready) throw new LwError(s.not_ready_reason ?? 'needs_confirmation', s.not_ready_reason === 'sign_in_needed' ? 'This mailbox is not signed in. The person can sign in in the Halfdoor app, which open_page can open for them.'
          : 'The person needs to confirm this folder first. They do that in the Halfdoor app, which open_page can open for them.');
        if (i.redo) { const r = await redo(c, i); logged = true; return r }
        // An answer that stays with the person is always made in steps, even if there is only one.
        let steps: Step[] | undefined;
        if (i.steps || i.results_to === 'person') {
          const read = Steps.safeParse(i.steps ?? [{ id: 'answer', title: i.label, kind: 'copy', instruction: i.instruction, ...(i.output_schema && { output_schema: i.output_schema }) }]);
          if (!read.success) throw new LwError('bad_input', read.error.issues[0]?.message ?? 'The steps are not valid.');
          steps = read.data;
          if (i.result && !steps.some(x => x.id === i.result && x.kind !== 'check')) throw new LwError('bad_input', 'result has to name a step that makes something, not a check.');
        }
        /** What the person lets Claude have of a job with steps over all files of a private folder, or of one that looks things up: whether that happened is for them to know. */
        const held = !!steps && s.mode === 'private' && (!i.trial || steps.some(x => x.look_up)), full = held && !i.trial, follow = s.mode === 'private' ? followOf(home, s.id, s.root) : 'nothing';
        const to = i.results_to ?? (held && !atLeast(follow, 'answers') ? 'person' : 'claude');
        if (held && to === 'claude' && !atLeast(follow, 'answers')) throw new LwError('bad_input', full ? 'A job with steps over all files of a private folder keeps its results with the person. Leave results_to out, or try it on a few files with trial.' : 'In a private folder, a job with a look_up step keeps its results with the person, also in a trial. Leave results_to out.');
        /** What the person is shown. */
        const instruction = steps && i.steps ? steps.map((x, k) => `${k + 1}. ${x.instruction ?? `${x.kind === 'check' ? 'Check' : 'Work out'} with Halfdoor's own code. ${sayCode(x.code!)}`}`).join('\n') : i.instruction!;
        const base = loadRoles(home).get(i.role);
        if (!base) throw new LwError('unknown_role', `There is no role called ${i.role}. Roles: ${[...loadRoles(home).keys()].join(', ')}.`);
        const shape = steps || !i.output_schema ? undefined : listShape(i.output_schema, instruction);
        // A list has its own form. Only an answer in words has a length to choose.
        const role = shape ? base : { ...base, prompt: base.prompt + lengthRule(home) };
        const use = { model, name: cfg.model.name }, hush = s.mode === 'private' ? visible(s.id) : undefined;
        // Real details go back in for the local model. What it answers is hidden again.
        const asked = s.mode === 'private' ? numbers.of(s.id).fill(instruction) : { text: instruction, used: [] };
        const stands_for = asked.used.map(({ label, value }) => ({ label, value }));
        // What is inside a private file is for the person to share, even as a count.
        // A message has no file type to go by.
        if (s.kind === 'mail' && i.find?.file_types) { const { file_types: _, ...find } = i.find; i = { ...i, find } }
        // Mail keeps its own promise: the person always picks the messages.
        let pick = !!hush && (limits.picking === 'person' || s.kind === 'mail') && (s.broad || (!!i.find && (hush.file_names === 'hidden' || i.find.look_in === 'text_and_names'))), files: string[] = [], skipped = 0;
        let search: ToolOutput<'start_job'>['search'];
        if (!pick) {
          // Matched against what Claude may see of a name, so a match can't confirm a hidden word.
          // Where the person lets Claude pick, a label from an earlier result works as a search word for the text, and never for names.
          const fills = !!hush && limits.picking === 'claude' && s.kind !== 'mail' && i.find?.look_in === 'text_and_names', real = new Set<string>();
          const look = i.find && fills ? { ...i.find, words: i.find.words.map(w => { const f = numbers.of(s.id).fill(w); if (f.used.length) real.add(f.text); return f.text }) } : i.find;
          const found = look && await searchFor(s, look, rel => hush ? safeName(hush, rel) : rel, signal, real);
          const all = found ? undefined : await sources.list(s.id, pickWaitMs);
          if (all?.counting) throw new LwError('too_large', 'This folder is big and is still being looked through. Try again in a minute.');
          files = found ? best(found.hits.values(), i.find!.max_files).map(h => h.rel) : all!.files.map(f => f.rel);
          if (found) search = { matched: found.hits.size, not_searched: found.unread + found.away };
          if (!files.length) throw new LwError('nothing_to_do', !search ? 'This folder has no files the workers can read.'
            : `No files match.${search.not_searched ? ` ${search.not_searched} could not be looked into, such as scans or files kept only in the cloud.` : ''}`);
          if (all) skipped = all.skipped;
          if (files.length > MAX_UNITS) {
            if (!hush && !i.trial) throw new LwError('too_large', `This job needs more than ${MAX_UNITS} pieces. Use find to pick files, or a smaller folder.`);
            pick = !i.trial;
          }
        }
        let context: number;
        try { context = (await use.model.probe()).context_tokens; setOnline(use.name) }
        catch (e) { if (e instanceof LwError && e.code === 'model_offline') setOnline(use.name, e.code); if (mustChoose()) core.onWaiting?.(); throw e }
        // Private folders only. In an open one nobody would notice an answer that repeats them.
        const wishes = s.mode === 'private' ? readWishes(home) : [], room = budget(context, fixedPart(role, asked.text, shape?.one, wishText(wishes)));
        if (!steps && room.text < 256) throw new LwError('too_large', 'The instruction is too long for this model.');

        if (pick) {
          // A label from an earlier result works as a search word here. The person sees what it stands for, and Claude gets no count.
          const filled = i.find?.words.map(w => numbers.of(s.id).fill(w)) ?? [], also = filled.flatMap(f => f.used.map(({ label, value }) => ({ label, value })));
          const find = i.find && { ...i.find, words: filled.map(f => f.text) };
          const shown = [...new Map([...stands_for, ...also].map(x => [x.label, x])).values()];
          const chosen = await asks.choose({ source: s.id, path: s.root, label: safeLine(i.label, 120), instruction, stands_for: shown, ...(find && { find }) }, pickWaitMs, signal);
          if (signal?.aborted) throw new LwError('cancelled', 'The request was cancelled.');
          if (!chosen) throw new LwError('needs_confirmation', 'The person has to pick the files for this job in the Halfdoor app, which should be open on their screen. Nothing has started. Tell them, and when they say they have picked, call start_job again with the same source and find.');
          files = chosen; skipped = 0;
          reload();
          const again = sources.get(s.id);
          if (!again.ready || again.root !== s.root || again.mode !== s.mode) throw new LwError('path_blocked', 'This folder changed while the files were being picked. Start again.');
        }
        if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');
        const pool = files, label = safeLine(i.label, 120), seen = to === 'claude';
        if (i.trial) files = pickFiles(s.id, pool, i.trial);
        const units: Unit[] = [], book = numbers.of(s.id);
        if (steps) {
          await scores.refresh(Object.values(teamNow()));
          let id = nextId();
          const plan: Plan = {
            id, source: s.id, root: s.root, mode: s.mode, title: label, ...(i.trial && { trial: files.length }), results_to: to, steps, ...(i.result && { wanted: i.result }), seen, pool, state: 'to_start', model: use.name,
            asked: new Map(steps.flatMap(x => x.instruction ? [[x.id, s.mode === 'private' ? book.fill(x.instruction).text : x.instruction]] : [])),
            shapes: new Map(steps.flatMap(x => x.output_schema ? [[x.id, listShape(x.output_schema, x.instruction)]] : [])),
            chosen: new Map(), marks: new Map(), saved: false, rounds: { count: new Map(), better: 0, claude: new Map(), helped: 0 },
            pieces: files.map((rel, k) => newPiece(`u${k + 1}`, rel, seen && s.mode === 'private' ? book.file(rel) : rel)), all: newPiece(`u${files.length + 1}`, ALL_FILES, ALL_FILES),
          };
          const crew = await crewOf(plan), still = sources.get(s.id);
          // Another job may have begun meanwhile.
          id = plan.id = nextId();
          if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');
          if (!still.ready || still.root !== s.root || still.mode !== s.mode) throw new LwError('path_blocked', 'This folder changed. Start again.');
          work.output(plan); checkRoom(plan, context, wishText(wishes), crew);
          if (s.mode === 'private') stay();
          const common = { job_id: id, skipped, mode: s.mode, ...(search && { search }), plan: shownPlan(plan) };
          if (!seen) {
            const shows: Shown | undefined = s.mode === 'private' && atLeast(follow, 'progress') ? {} : undefined;
            kept.set(id, { id, source: s.id, mode: s.mode, at: now().getTime(), ...(!c.person && { label }), ...(shows && { progress: shows }) });
            if (shows) plan.shows = shows;
            called(c, 'start_job', id); logged = true;
            log.append({ type: 'job.with_person', job_id: id, mode: s.mode, actor: c.person ? { kind: 'person' } : claude(c), source_id: s.id, label });
            work.add(plan); stay();
            // Nobody but the person starts on all files of a private folder, unless they let Claude follow such jobs.
            if (full && !shows) core.onWaiting?.();
            else { plan.team = work.teamNow(plan); plan.state = 'running'; unseen.add({ plan, pieces: plan.pieces, run: { root: s.root, model: use.model, modelName: use.name, context, wishes: wishText(wishes), length: lengthRule(home), crew } }) }
            return { ...common, units: files.length, say: shows ? WITH_PERSON_PROGRESS_NOTE : WITH_PERSON_NOTE };
          }
          for (const x of [...plan.pieces, ...needsAll(plan) ? [plan.all] : []]) units.push({ id: x.id, index: units.length + 1, rel: x.rel, tries: 0, ...(s.mode === 'private' && { alias: x.label }), piece: x });
          plan.team = work.teamNow(plan); plan.state = 'running'; work.add(plan);
          if (s.mode === 'private') desk.open({ job_id: id, label, instruction, source: s.id, named: asked.used.map(u => u.secret), stands_for, wishes, ...(held && { held: heldFor(s.id) }) });
          logged = true;
          enqueue(c, newJob(c, id, s, label, units, { role, instruction: '', root: s.root, model: use.model, modelName: use.name, context, wishes: wishText(wishes), length: lengthRule(home), plan, crew, ...(needsAll(plan) && { last: units.at(-1)! }) }, full && follow === 'doubts'), units, skipped);
          return { ...common, units: units.length, ...(paused && { say: PAUSED_NOTE }) };
        }
        const add = (rel: string, part?: Unit['part']) => {
          if (units.length >= MAX_UNITS) throw new LwError('too_large', `This job needs more than ${MAX_UNITS} pieces. Use fewer files or a smaller folder.`);
          units.push({ id: `u${units.length + 1}`, index: units.length + 1, rel, tries: 0, ...(s.mode === 'private' && { alias: book.file(rel) }), ...(part && { part }) });
        };
        for (const f of files) {
          if (i.split === 'per_file') { add(f); continue }
          // An unreadable file still becomes a unit, so its failure is counted and shown.
          const { text, pages } = await sources.readAll(s.id, f, { outline: true }).catch(() => ({ text: '', pages: undefined }));
          const parts = pages ? splitPages(pages, room.text).map(p => ({ pages: p })) : split(text, room.text).map(range => ({ range }));
          if (parts.length < 2) add(f); else parts.forEach((p, k) => add(f, { n: k + 1, of: parts.length, ...p }));
        }
        if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');

        const id = nextId(), run: Run = { role, instruction: asked.text, ...(shape && { shape }), root: s.root, model: use.model, modelName: use.name, context, wishes: wishText(wishes) };
        const j = newJob(c, id, s, label, units, run);
        if (s.mode === 'open' && !c.person) j.again = { run, units, rounds: new Map() };
        if (s.mode === 'private') desk.open({ job_id: id, label, instruction, source: s.id, named: asked.used.map(u => u.secret), stands_for, wishes });
        logged = true;
        enqueue(c, j, units, skipped);
        return { job_id: id, units: units.length, skipped, mode: s.mode, ...(search && { search }), ...(paused && { say: PAUSED_NOTE }) };
      } catch (e) { if (!logged) called(c, 'start_job'); throw e }
    },

    async checkJob(c, i, signal) {
      reload(); called(c, 'check_job', i.job_id);
      const own = kept.get(i.job_id);
      if (own) {
        const shown = followed(own);
        return { job_id: own.id, status: 'with_person', mode: own.mode, progress: shown ?? nothing, note: UNTRUSTED_NOTE, say: shown ? WITH_PERSON_PROGRESS_NOTE : WITH_PERSON_NOTE, results: [], next_after: 0, more: false, failed_units: [] };
      }
      const j = getJob(i.job_id);
      if (j.person && !c.person) throw new LwError('unknown_job', 'The person started this job for themselves, so its results are not for you.');
      const few = i.view === 'to_check';
      if (few && (j.mode === 'private' || sources.all().find(s => s.id === j.source)?.mode === 'private') && !told(j)) throw new LwError('private_mode_unavailable', 'Which answers look doubtful is only for the person to see in a private folder.');
      if (few && !ENDED.has(j.status)) throw new LwError('bad_input', 'This job is still running. Look for doubtful answers when it has finished.');
      const until = Date.now() + i.wait_seconds * 1000;
      while (!ENDED.has(j.status) && !signal?.aborted && !page(ready(j), i.after).more) {
        const left = until - Date.now();
        if (left <= 0) break;
        await new Promise<void>(done => {
          const f = () => { clearTimeout(t); j.wake.delete(f); signal?.removeEventListener('abort', f); done() };
          const t = setTimeout(f, left);
          j.wake.add(f); signal?.addEventListener('abort', f);
        });
      }
      reload();
      const { out, chars, more } = j.done && (j.mode === 'open' || j.done > j.withheld + desk.counts(j.id).waiting) ? page(few ? toCheck(j.id, resultsOf(j)) : resultsOf(j), i.after) : { out: [], chars: 0, more: false };
      if (out.length && !signal?.aborted) {
        // Written before sending: if this fails, nothing goes to Claude.
        appendFileSync(join(home, 'received.jsonl'), JSON.stringify({ ts: now().toISOString(), job_id: j.id, tool: 'check_job', mode: j.mode, chars, results: out }) + '\n', { mode: 0o600 });
        log.append({ type: 'claude.received', actor: claude(c), tool: 'check_job', job_id: j.id, mode: j.mode, items: out.length, chars });
        charsToClaude += chars;
      }
      return {
        job_id: j.id, status: j.status, mode: j.mode, progress: progress(j), ...(j.error && { error_code: j.error }), ...(!ENDED.has(j.status) && (paused ? { say: PAUSED_NOTE } : j.turns && j.hidden === 'working' && { say: TURNS_NOTE })),
        note: UNTRUSTED_NOTE, results: out, next_after: i.after + out.length, more, failed_units: failedUnits(j),
      };
    },

    async listScores() {
      reload();
      const { name } = cfg.model;
      if (name === UNCHOSEN) return { model: name, scores: [] };
      const team = teamNow();
      await scores.refresh(Object.values(team));
      return { model: name, scores: scores.forClaude(name).map(s => { const other = team[s.kind]; return other ? { ...scores.forClaude(other).find(x => x.kind === s.kind)!, model: other } : s }) };
    },

    async cancelJob(c, i) {
      called(c, 'cancel_job', i.job_id);
      const own = kept.get(i.job_id);
      if (own) {
        // The answer is the same either way.
        callOff(own);
        return { job_id: own.id, status: 'with_person', progress: nothing };
      }
      const j = getJob(i.job_id);
      end(j, 'cancelled', claude(c));
      return { job_id: j.id, status: j.status, progress: progress(j) };
    },

    async floorStatus() {
      reload();
      await askModel();
      const active = [...jobs.values()].filter(j => !ENDED.has(j.status)), max = cfg.model.max_parallel;
      return {
        server_time: now().toISOString(), last_seq: log.lastSeq, stopped, paused,
        model: { name: cfg.model.name, online: online === true, max_parallel: max },
        running: active.reduce((n, j) => n + j.running.size, 0), queued: active.reduce((n, j) => n + progress(j).queued, 0),
        chars_to_claude: charsToClaude,
        workers: Array.from({ length: Math.max(max, slots.filter(s => s.state !== 'idle').length) }, (_, k) => {
          const s = slots[k];
          return {
            id: `worker-${k + 1}`, state: s && s.state !== 'idle' ? s.state : online === false ? 'offline' as const : 'idle' as const,
            since: s?.since ?? now().toISOString(), ...(s?.role && { role: s.role }), ...(s?.job && { job_id: s.job }), ...(s?.unit && { unit: s.unit }),
          };
        }),
        jobs: [...jobs.values()].slice(-50).map(j => ({ job_id: j.id, source: j.source, mode: j.mode, label: j.label, status: j.status, progress: progress(j) })),
        sources: gate.folders().map((f, k) => {
          const s = sources.all()[k]!;
          return { source: s.id, mode: s.mode, ...(s.mode === 'private' && { approval_level: f.level, privacy: { folder_name: f.privacy.folder_name, file_names: f.privacy.file_names, hide: f.privacy.hide }, ...(f.bypass_ends_at && { bypass_ends_at: f.bypass_ends_at }) }) };
        }),
      };
    },

    async floorEvents(i) { return log.read(i.after, i.limit) },

    async sayStep(c, i) {
      log.append({ type: 'claude.step', actor: claude(c), text: safeLine(i.text, 240), ...(i.job_id && (jobs.has(i.job_id) || kept.has(i.job_id)) && { job_id: i.job_id }) });
      return { ok: true };
    },

    async getReceipt(c, i) {
      if (kept.has(i.job_id)) throw new LwError('bad_input', 'This job is with the person, in the Halfdoor app, so there is no receipt for it.');
      const j = getJob(i.job_id);
      if (!ENDED.has(j.status)) throw new LwError('bad_input', 'This job is still running. Ask for the receipt when it has finished.');
      called(c, 'get_receipt', i.job_id);
      const events: Event[] = log.read(0, Infinity).events;
      const ran = events.find(e => e.type === 'unit.started' && e.job_id === j.id);
      const name = ran?.type === 'unit.started' && ran.actor.kind === 'local' ? ran.actor.model : 'none used';
      const receipt = buildReceipt(events, `rcpt_${++lastReceipt}`, i, name);
      writeFileSync(join(receiptsDir, `${receipt.receipt_id}.json`), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      log.append({ type: 'receipt.created', actor: server, job_id: j.id, receipt_id: receipt.receipt_id });
      return { receipt, pr_text: prText(receipt) };
    },

    async stampCopy(c, i) {
      if (stopped) throw new LwError('floor_stopped', 'Everything is stopped. Only the person can allow work again.');
      reload();
      called(c, 'stamp_copy');
      const made = await stampCopy({ config: cfg, receiptExists: id => existsSync(join(receiptsDir, `${id}.json`)), ...i });
      log.append({ type: 'file.stamped', actor: server, receipt_id: i.receipt_id, setting: made.setting, format: extname(made.file).slice(1).toLowerCase() });
      return made;
    },

    async fillNames(c, i) {
      reload(); called(c, 'fill_names');
      if (stopped) throw new LwError('floor_stopped', 'The person pressed Stop everything. Only they can start work again.');
      if (sources.get(i.source).mode === 'open') throw new LwError('bad_input', 'That folder is open, so nothing in it was hidden and there is nothing to fill in.');
      return copies.add(i);
    },

    cancelForPerson(id) { if (kept.has(id)) return; end(getJob(id), 'cancelled', { kind: 'person' }) },

    stopEverything: () => stopAll(),
    async resume() { allow() },
    get paused() { return paused },
    pause: () => pause(), goOn: () => goOn(), view,
    busy: () => Date.now() < keepUntil || acts.busy() || unseen.active || preview.running || chat.running || scores.running || [...jobs.values()].some(j => !ENDED.has(j.status)) || asks.waiting().length > 0 || (sweepSearches(), searches.size > 0),
    async close() {
      if (closed) return;
      for (const j of jobs.values()) end(j, 'failed', server, 'server_restarted');
      closed = true; await acts.close(); scores.close(); unseen.close(); stored.flush(); work.clear(); preview.forget(); chat.clear(); clearTimeout(probeTimer); asks.drop(); [...searches.keys()].forEach(forget); stopLooking(); desk.close(); specialist.close(); steer.close(); await seat.end(); own.close(); gate.close(); records.close(); mail.close(); log.close();
    },
  };
  return core;
}
