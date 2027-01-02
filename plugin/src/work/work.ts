/**
 * Jobs made of steps: who does each, what came of it, and what the person can do with it in the
 * Halfdoor app. The core reads the files and has the model's queue. This keeps the plan and the
 * answers in memory, and never talks to Claude. With `stored` they are also on the disk.
 */
import { createHash } from 'node:crypto';
import { codeReads, HELPERS, LwError, MAX_ROUNDS } from '../contract/index.ts';
import type { Doubt, ErrorCode, Helper, KindScore, Mark, Mode, PlannedStep, OnlineChoice, ResultsTo, Scores, Step, Work, WorkColumn, WorkDocument, WorkJob, WorkKind, WorkOnline, WorkResult, WorkRow } from '../contract/index.ts';
import { NOTHING } from '../core/fixed.ts';
import type { Shape } from '../core/schema.ts';
import { locate } from '../private/redact.ts';
import type { Looked } from '../online/online.ts';
import { askCheck, askStep, forCheck, notCopied } from './ask.ts';
import type { Ask, Crew, Input, ReadyStep } from './ask.ts';
import { gapsIn, rowsOf, runCode } from './code.ts';
import type { Found, Out, Row } from './code.ts';
import { sayCode } from './say.ts';
import { pagesText, planLook, WEB } from './look-up.ts';
import type { LookState } from './look-up.ts';
import { askedIn, join, without } from './planted.ts';
import type { Place } from './planted.ts';
import { gives } from './ask.ts';
import { isBlank, mayBeEmpty, NOTHING_FOUND } from './rows.ts';
import { HINT, MAYBE, plantedNote, spot } from './spot.ts';
import type { Looker } from './spot.ts';
import type { Stored } from './stored.ts';
import type { DateOrder } from '../core/region.ts';
import { orderFor, orderIn } from './stands.ts';
import { plain, standsIn } from './values.ts';

const DIFFERS = 'This file holds a sentence that may be meant to steer an AI. The answer is another one without it, so look at both.';
/** A date in numbers that can be read in two ways. */
const NUMBERED = /(?<!\d)\d{1,2}[/.-]\d{1,2}[/.-]\d{2}/;
/** Two answers say the same. Reasons in words are never quite alike, so only the rest counts where there is a rest. */
const alike = (a: Out, b: Out): boolean => {
  const flat = (o: Out) => 'rows' in o ? o.rows.map(r => { const all = Object.entries(r), short = all.filter(([, v]) => typeof v !== 'string' || v.length <= 60); return (short.length ? short : all).map(([k, v]) => [k, typeof v === 'string' ? plain(v) : v]) }) : o.texts.map(plain);
  return JSON.stringify(flat(a)) === JSON.stringify(flat(b));
};

/** What Claude calls the piece that puts all files together. */
export const ALL_FILES = 'all files';

/** `looked` is the step whose row is meant, and `rows` how many it had. */
interface Noted extends Doubt { row?: number; looked?: string; rows?: number }
/** One file of a job, or all of them together. */
export interface Piece {
  id: string; /** Real name. */ rel: string; /** What Claude and the prompts call it. */ label: string;
  outs: Map<string, Out>; doubts: Noted[]; done: boolean; fail?: ErrorCode;
  /** Values that stand in the file. */ quotes: string[]; edited: Set<number>; /** Rows of earlier steps that the person filled in, by step. */ fixed?: Map<string, Set<number>>;
  /** What stays when the rest of this file is made again after that. */ kept?: { outs: Map<string, Out>; doubts: Noted[] };
  /** For doing it again: what was wrong, and the answer that was about. */ note?: string; last?: string;
  /** Where the file talks to an AI, with the words that stood there. The model read it without them, unless the person wants it `whole`. */ left_out?: (Place & { was: string })[]; whole?: true; told?: true;
  /** What may be planted, though it may as well be an ordinary request. It stays in. */ unsure?: (Place & { was: string })[]; /** What a step gave without that, where it differs. */ others?: Map<string, Out>; /** Of the text that was looked through. A file can change before a late check. */ looked_at?: string;
  /** What each step looked up, by its id. */ looks?: Map<string, LookState>;
  /** For all files together: those of another kind than the job asks about, which a total was made with or without. */ others_kind?: { ids: string[]; counted: boolean };
  /** Whether its own dates have the day or the month first. */ dates?: DateOrder | 'mixed';
}
/** Which files were done again how often, shared by all the jobs that came out of one. */
interface Rounds { count: Map<string, number>; better: number; /** Claude's own, counted apart, or it could tell that the person had one. */ claude: Map<string, number>; helped: number }
/** The counts Claude may see of a job it follows, fixed when its first run ends. What the person does afterwards is theirs. */
export interface Shown { end?: { done: number; failed: number; left: number } }
export interface Plan {
  id: string; source: string; root: string; mode: Mode; title: string; trial?: number; results_to: ResultsTo;
  steps: Step[]; /** Real details in the place of labels. For the model only. */ asked: Map<string, string>; shapes: Map<string, Shape>; /** The step Claude or the person wants the answers of. */ wanted?: string;
  chosen: Map<string, { who: Helper; by: 'person' | 'claude' }>;
  /** The person wants files of another kind in the totals too. */ counted?: boolean;
  /** Claude may see how far it is, though not the answers. */ shows?: Shown;
  /** Claude gets answers from it, so its choices rest only on what Claude may know. */ seen: boolean;
  /** Every file it could be about. A trial takes some of them. */ pool: string[];
  pieces: Piece[]; all: Piece; state: WorkJob['state']; error?: ErrorCode; model: string;
  /** Other models for some kinds of steps, as they were when the work began. */ team?: Team;
  /** Where a job with several models is. For the person's screen only. */ turn?: { n: number; of: number; model: string; done: number; files: number };
  marks: Map<string, Mark>; saved: boolean; rounds: Rounds; /** Doubts before the last round. */ before?: { pieces: Piece[]; doubts: number; by: 'person' | 'claude' };
}

export type Team = Partial<Record<WorkKind, string>>;
/** One stretch of work with one model: these steps, for every file, before another model is opened. */
export interface Turn { model: string; steps: ReadonlySet<string> }

export const newPiece = (id: string, rel: string, label: string): Piece => ({ id, rel, label, outs: new Map(), doubts: [], done: false, quotes: [], edited: new Set() });

const MOST_KEPT = 40;
const lookedAt = (s: Step) => s.code ? codeReads(s.code)[0] : s.uses.filter(u => u !== 'file').length === 1 ? s.uses.find(u => u !== 'file') : undefined;
const strings = (v: unknown): string[] => typeof v === 'string' ? [v] : typeof v === 'object' && v !== null ? Object.values(v).flatMap(strings) : [];
const makes = (s: Step) => s.kind !== 'check';
const count = (o: Out | undefined) => !o ? 0 : 'rows' in o ? o.rows.length : o.texts.length;

export interface WorkParts {
  scores: Scores; model: () => string; /** The person's choice of other models for some kinds of steps. */ team?: () => Team; /** How dates such as 03/04/2026 are usually meant here. */ dates?: () => DateOrder | undefined;
  /** Puts pieces in the queue, unseen by Claude. Throws if the folder or the model can't be used now. */
  launch(p: Plan, pieces: Piece[]): Promise<void>;
  /** Ends whatever still runs for it. */ halt(p: Plan): void;
  readText(source: string, rel: string): Promise<string>;
  /** Picks files at random, and others than last time. */ pick(source: string, pool: string[], n: number): string[];
  newId(): string;
  /** The gate to the web. Without one, nothing is ever looked up. */
  web?: {
    of(p: Plan): OnlineChoice; set(p: Plan, c: OnlineChoice | undefined): void; /** Undefined where nothing can go online. */ view(p: Plan): WorkOnline | undefined; copy(from: string, to: string): void;
    /** Throws Paused while the person has to decide. */ look(p: Plan, x: Piece, want: { searches: string[]; addresses: string[] }, text: string, ask: Ask): Promise<Looked>;
    end(id: string): void; forget(id: string): void; /** An earlier no is asked again. */ again(id: string): void;
  };
  /** Keeps jobs over a restart, if the person wants that. */ stored?: Stored;
  /** The person lets Claude have an answer done again as often as it likes. */ anyRounds?: () => boolean;
  /** What to do with text in a file that talks to an AI: leave it out of what the model reads, only tell the person, or don't look for it. */ planted?: () => 'leave_out' | 'tell' | 'off';
  /** When the model itself looks for it too: in jobs that go online, in every job, or never. */ steering?: () => 'online' | 'always' | 'never';
  /** Whether a written text is checked for all that was asked for. */ letters?: () => 'once' | 'checked';
  /** The small extra model that looks for it too, where the person added it. */ second?: Looker['second'];
}

export interface Engine extends Work {
  /** Who does each step. Throws if nothing is left for this computer. */
  planned(p: Plan, claudeAsks?: boolean): PlannedStep[];
  add(p: Plan): void;
  get(id: string): Plan | undefined;
  /** The step that makes the result, and whether it needs all files together. */
  output(p: Plan): Step;
  /** Something is left to do once every file is read. */ hasAll(p: Plan): boolean;
  /** Something is left to check. */ hasChecks(p: Plan): boolean;
  make(p: Plan, piece: Piece, text: string, ask: Ask, o: { scanned?: boolean; hint?: string; again: boolean; /** Only these steps now. The file is done once every step is. */ only?: ReadonlySet<string> }): Promise<void>;
  check(p: Plan, piece: Piece, text: string, ask: Ask, only?: ReadonlySet<string>): Promise<void>;
  /** The models that do steps of this job besides the main one: as it began, and as the settings are now. */ used(p: Plan): Team; teamNow(p: Plan): Team;
  /** The work on single files, a model at a time. Checks come after everything is made. */ turns(p: Plan): { make: Turn[]; check: Turn[] };
  /** What Claude would get of it, before hiding. Nothing for a piece that only feeds a later one. */
  answer(p: Plan, piece: Piece): { items: Row[] } | { text: string } | undefined;
  /** Why an answer needs a look, in words. */
  doubts(p: Plan, piece: Piece): string[];
  ended(p: Plan, status: 'done' | 'failed' | 'cancelled', error?: ErrorCode): void;
  /** Starts a round. Claude may not start one that is unlikely to help. */
  again(p: Plan, pieces: Piece[], note: string, by: 'person' | 'claude'): void;
  /** The same job with its answers so far, as a new one that Claude can follow. */
  branch(p: Plan, id: string): Plan;
  /** Real names of the files in every job held here. */
  names(): string[];
  /** Puts every job on the disk, once the person wants that. */ keepAll(): void;
  dropSource(source: string): void; clear(): void;
}

export function createWork(o: WorkParts): Engine {
  const plans = new Map<string, Plan>(), { stored } = o;
  const need = (id: string): Plan => { const p = plans.get(id); if (!p) throw new LwError('unknown_job', 'This job is not here any more. Halfdoor keeps results in memory until they are saved.'); return p };
  const idle = (p: Plan) => { if (p.state === 'running') throw new LwError('bad_input', 'This job is still running. Wait until it has finished, or stop it first.') };
  const piece = (p: Plan, id: string): Piece => { const x = id === p.all.id ? p.all : p.pieces.find(y => y.id === id); if (!x) throw new LwError('bad_input', 'That answer is not here any more.'); return x };

  /** Fixed once the work begins. A job that may go online keeps to the main model, which also looks for planted text there. */
  const teamNow = (p: Plan): Team => p.steps.some(s => s.look_up) || asks(p) ? {} : o.team?.() ?? {};
  const team = (p: Plan): Team => p.state !== 'to_start' ? p.team ?? {} : teamNow(p);
  const modelOf = (p: Plan, kind: WorkKind | undefined): string => (kind && team(p)[kind]) ?? (p.state === 'to_start' ? o.model() : p.model);
  function turns(p: Plan): { make: Turn[]; check: Turn[] } {
    const all = here(p).filter(s => s.over === 'each_file');
    const order = (left: ReadyStep[]): Turn[] => {
      const out: { model: string; steps: Set<string> }[] = [], waits = (s: ReadyStep) => left.some(x => [...s.uses, ...s.code ? codeReads(s.code) : []].includes(x.id));
      while (left.length) {
        const model = modelOf(p, (left.find(s => !s.code && !waits(s)) ?? left.find(s => !s.code))?.kind), steps = new Set<string>();
        for (const s of [...left]) if (!waits(s) && (s.code || modelOf(p, s.kind) === model)) { steps.add(s.id); left = left.filter(x => x !== s) }
        // The contract lets no step wait for a later one, so this never happens.
        if (!steps.size) { left.forEach(s => steps.add(s.id)); left = [] }
        out.push({ model, steps });
      }
      return out;
    };
    return { make: order(all.filter(makes)), check: order(all.filter(s => !makes(s))) };
  }

  function planned(p: Plan, claudeAsks = p.seen): PlannedStep[] {
    const has = team(p), main = o.model(), score = (kind: WorkKind, claude: boolean) => (claude ? o.scores.forClaude : o.scores.forPerson)(has[kind] ?? main).find(k => k.kind === kind);
    const used = new Set(p.steps.flatMap(s => [...s.uses, ...s.code ? codeReads(s.code) : []])), several = p.steps.filter(makes).length > 1;
    // Nothing is sent for a step, so Claude can't do one in a job whose results stay here.
    const away: Helper[] = p.results_to === 'person' ? ['person'] : ['claude', 'person'];
    const plan = p.steps.map((s): PlannedStep => {
      const free = !used.has(s.id) && (!makes(s) || several), own = score(s.kind, false), model = has[s.kind];
      const suggested: Helper = s.code ? 'code' : free && score(s.kind, claudeAsks)?.suggestion === 'better_elsewhere' ? away[0]! : 'local';
      const mine = p.chosen.get(s.id), choice = mine && (claudeAsks && !p.seen && mine.by === 'person' ? undefined : mine);
      const asked = choice?.who ?? (s.helper && { who: s.helper }.who), who = asked === undefined ? suggested : asked === 'claude' && !away.includes('claude') ? 'person' : asked;
      return {
        ...s, who, suggested, chosen_by: choice?.by === 'person' ? 'person' : asked ? 'claude' : 'halfdoor',
        ...(own && !s.code && { score: own }), ...(model && !s.code && { model }), ...(s.code && { says: sayCode(s.code) }), can: s.code ? ['code'] : HELPERS.filter(h => h === 'local' || (free && away.includes(h))),
      };
    });
    // Suggestions alone never leave this computer without a part in the result.
    const wanted = p.wanted === undefined ? plan.length - 1 : plan.findIndex(s => s.id === p.wanted), able = plan.slice(0, wanted + 1).filter(makes);
    if (!able.some(s => s.who === 'local' || s.who === 'code')) { const s = able.findLast(x => x.chosen_by === 'halfdoor'); if (s) s.who = s.suggested = 'local' }
    return plan;
  }
  /** Steps done on this computer, with their instructions. */
  const here = (p: Plan): ReadyStep[] => planned(p).filter(s => s.who === 'local' || s.who === 'code').map(s => ({ ...s, asked: p.asked.get(s.id) ?? '', ...(p.shapes.has(s.id) && { shape: p.shapes.get(s.id)! }) }));
  function output(p: Plan): Step {
    const all = p.steps.filter(makes), can = new Set(here(p).map(s => s.id)), wanted = p.wanted === undefined ? all.length - 1 : all.findIndex(s => s.id === p.wanted);
    const s = all.slice(0, wanted + 1).findLast(x => can.has(x.id));
    if (!s) throw new LwError('bad_input', 'No step is left for this computer. Give at least one to the local model.');
    return s;
  }
  const hasAll = (p: Plan) => here(p).some(s => s.over === 'all_together');
  const hasChecks = (p: Plan) => here(p).some(s => !makes(s));

  const name = (p: Plan) => (id: string) => p.pieces.find(x => x.id === id)?.[p.seen ? 'label' : 'rel'] ?? id;
  const finished = (p: Plan) => p.pieces.filter(x => x.done && !x.fail);
  /** What a step over all files reads: each earlier step's rows, with the piece each came from. */
  function gathered(p: Plan): Map<string, Out> {
    const outs = new Map(p.all.outs);
    for (const s of p.steps) {
      if (s.over !== 'each_file') continue;
      const all = finished(p).flatMap(x => { const made = x.outs.get(s.id); return made ? [{ x, made }] : [] });
      const from = all.flatMap(({ x, made }) => Array.from({ length: count(made) }, () => x.id));
      outs.set(s.id, all.some(({ made }) => 'texts' in made) ? { texts: all.flatMap(({ made }) => 'texts' in made ? made.texts : []), from } : { rows: all.flatMap(({ made }) => 'rows' in made ? made.rows : []), from });
    }
    return outs;
  }
  /** The steps that one is made from, with itself. */
  function behindStep(p: Plan, id: string, got = new Set<string>()): Set<string> {
    const s = p.steps.find(x => x.id === id);
    if (s && !got.has(id)) { got.add(id); for (const u of [...s.uses, ...s.code ? codeReads(s.code) : []]) behindStep(p, u, got) }
    return got;
  }
  /** Files the model took for another kind, in a step that this one is made from. */
  const ofOtherKind = (p: Plan, id: string) => { const from = behindStep(p, id); return finished(p).filter(x => x.doubts.some(d => d.code === 'wrong_kind' && from.has(d.step))).map(x => x.id) };
  const totals = (s: Step) => s.code?.do === 'sum' && s.over === 'all_together';
  /** What a total is made from, without some files. Code on the way is run again, because a row it joined no longer says which files it came from. */
  function leaving(p: Plan, outs: ReadonlyMap<string, Out>, ids: string[], order: DateOrder | undefined): ReadonlyMap<string, Out> {
    const gone = new Set(ids), left = new Map(outs);
    for (const s of p.steps) {
      const o = outs.get(s.id);
      if (!o || totals(s)) continue;
      if (s.over === 'all_together') { if (s.code && makes(s)) left.set(s.id, runCode(s.code, left, '', false, name(p), order).out); continue }
      const keep = (_: unknown, k: number) => !gone.has(o.from![k]!);
      if (o.from) left.set(s.id, 'rows' in o ? { rows: o.rows.filter(keep), from: o.from.filter(keep) } : { texts: o.texts.filter(keep), from: o.from.filter(keep) });
    }
    return left;
  }
  /** Earlier results as lines of JSON. The model is told which file a row came from, by the name Claude may see. */
  const lines = (p: Plan, s: Step, outs: ReadonlyMap<string, Out>, numbered = false, say: (row: Row) => string = r => JSON.stringify(r)): string[] => {
    const ids = s.uses.filter(u => u !== 'file');
    return ids.flatMap(id => rowsOf(outs.get(id), id).map(r => { const from = outs.get(id)?.from?.at(0) === undefined ? undefined : id; return { id, r, from } }))
      .map(({ id, r }, k, all) => {
        const at = k - all.findIndex(x => x.id === id), from = outs.get(id)?.from?.[at];
        return say({ ...(numbered && { row: k + 1 }), ...(ids.length > 1 && { step: id }), ...(from !== undefined && { file: name(p)(from) }), ...r });
      });
  };
  const note = (s: Step, found: Found[], rows: number): Noted[] => {
    const looked = makes(s) && !s.code ? s.id : lookedAt(s);
    return found.map(f => ({ ...f, step: s.id, ...(looked !== undefined && { looked, rows }) }));
  };

  /** Claude wrote the questions and sees when an answer comes, so every file of such a job takes the same steps, whatever is in it. */
  const even = (p: Plan) => p.mode === 'private' && p.seen;
  /** Planted text does the most harm where a job goes online. It rests on the job and the person's choice, and never on a file. */
  const asks = (p: Plan) => { const when = o.steering?.() ?? 'online'; return when === 'always' || (when === 'online' && p.steps.some(s => s.look_up) && !!o.web && o.web.of(p).level !== 'off') };
  /** Looks for planted text once for each run of a file, before any step reads it. */
  async function look(p: Plan, x: Piece, text: string, ask: Ask): Promise<void> {
    const how = o.planted?.() ?? 'leave_out';
    const mark = createHash('sha256').update(text).digest('base64url');
    if ((x.left_out && x.looked_at === mark) || how === 'off' || x === p.all || !here(p).some(s => !s.code && s.uses.includes('file'))) return;
    const r = await spot(text, { ...ask, steering: asks(p), second: o.second }, askedIn([...p.shapes.values()].map(v => v.one)));
    ask.signal.throwIfAborted();
    const kept = (q: Place) => ({ ...q, was: text.slice(q.from, q.to) });
    x.looked_at = mark; x.left_out = r.places.map(kept); x.unsure = r.maybe.map(kept);
    x.doubts = x.doubts.filter(d => d.step !== '' || (d.code !== 'planted' && d.code !== 'not_checked'));
    if (how === 'tell') x.told = true; else delete x.told;
    if (r.places.length) x.doubts.push({ step: '', code: 'planted', why: plantedNote(!x.whole && !x.told) });
    // Where Claude could count the questions, there is no second reading to compare with, so the person is told instead.
    if (r.maybe.length && (even(p) || x.told)) x.doubts.push({ step: '', code: 'planted', why: MAYBE });
    if (r.hint) x.doubts.push({ step: '', code: 'planted', why: HINT });
    if (r.unsure) x.doubts.push({ step: '', code: 'not_checked', why: 'Part of this file could not be searched for text that tries to steer an AI.' });
  }
  /** The file without what may be planted too, to see whether it matters. Nothing where there is no need to compare. */
  const compared = (p: Plan, x: Piece, text: string) => x.unsure?.length && !even(p) && !x.whole && !x.told ? without(text, join([...x.left_out ?? [], ...x.unsure])) : undefined;
  /** What the model reads of a file. Code, and the search for private details, always have all of it. */
  const readable = (x: Piece, text: string) => x.whole || x.told || !x.left_out ? text : without(text, x.left_out);
  /** How 03/04/2026 is meant in a file. For all files together only if none of them has it another way, or a date would be moved without a word. */
  function orderHere(p: Plan, x: Piece, text: string): DateOrder | undefined {
    const usual = o.dates?.();
    if (x !== p.all) { x.dates = orderIn(text); return orderFor(x.dates, usual) }
    const all = new Set(p.pieces.filter(y => y.done && !y.fail).map(y => y.dates === 'mixed' ? undefined : y.dates ?? usual));
    return all.size === 1 ? [...all][0] : undefined;
  }

  async function make(p: Plan, x: Piece, text: string, ask: Ask, { scanned, hint, again, only }: { scanned?: boolean; hint?: string; again: boolean; only?: ReadonlySet<string> }) {
    const together = x === p.all, order = orderHere(p, x, text);
    // A second try after a bad answer goes on where the first stopped.
    if (!again) { x.outs = new Map(x.kept?.outs); x.doubts = [...x.kept?.doubts ?? []]; if (!x.kept) delete x.fixed; x.edited = new Set(); x.quotes = []; delete x.fail; x.done = false; delete x.left_out; delete x.unsure; delete x.others; delete x.others_kind }
    if (scanned && !again) x.doubts.push({ step: '', code: 'scanned', why: 'This file was read from a picture, so letters and numbers can be wrong.' });
    await look(p, x, text, ask);
    const read = readable(x, text), short = compared(p, x, text);
    for (const s of here(p)) {
      if (!makes(s) || (s.over === 'all_together') !== together || x.outs.has(s.id) || (only && !only.has(s.id))) continue;
      const outs = together ? gathered(p) : x.outs;
      if (s.code) {
        // A quote counted as a bill makes a wrong total without a word, so it is left out until the person says otherwise.
        const apart = together && totals(s) ? ofOtherKind(p, s.id) : [], counted = p.counted === true;
        if (apart.length) x.others_kind = { ids: [...new Set([...x.others_kind?.ids ?? [], ...apart])], counted };
        const r = runCode(s.code, apart.length && !counted ? leaving(p, outs, apart, order) : outs, text, false, name(p), order);
        x.outs.set(s.id, r.out); x.doubts.push(...note(s, r.found, count(outs.get(lookedAt(s)!))));
        continue;
      }
      const said = [x.note, hint].filter(Boolean).join('\n');
      const web = s.look_up && !together ? await lookUp(p, x, s, text, read, lines(p, s, outs), ask) : undefined;
      const how: Ask = { ...ask, ...ask.crew?.get(s.kind), even: even(p), steering: asks(p), letters: o.letters?.() === 'checked', job: p.title, ...(order && NUMBERED.test(text) && { dates: order }) }, input: Input = { ...(web?.length && { web: { system: WEB, text: room => pagesText(web, `${s.asked} ${x.looks!.get(s.id)!.plan!.searches.join(' ')}`, room) } }), ...(s.uses.includes('file') && !together && { text: read }), earlier: lines(p, s, outs), ...(said && { note: said }), ...(x.last && s.id === output(p).id && { last: x.last }) };
      const r = await askStep(s, how, input);
      ask.signal.throwIfAborted();
      x.outs.set(s.id, r.out);
      x.doubts.push(...note(s, r.found, count(r.out)));
      if (short !== undefined && input.text !== undefined) {
        const b = await askStep(s, how, { ...input, text: short }).catch((e: unknown) => { if (ask.signal.aborted || (e instanceof LwError && ['model_offline', 'needs_confirmation', 'cancelled'].includes(e.code))) throw e; return undefined });
        if (b && !alike(r.out, b.out)) { (x.others ??= new Map()).set(s.id, b.out); x.doubts.push({ step: s.id, code: 'planted', why: DIFFERS }) }
      }
      if (r.cut) x.doubts.push({ step: s.id, code: 'cut_up', why: 'There was too much to read at once, so it was read in parts.' });
      if (!together && s.uses.includes('file')) x.doubts.push(...note(s, notCopied(s, r.out, [text, ...web?.map(w => w.text) ?? []].join('\n\n'), order), count(r.out)));
    }
    // Another model still has steps to do here.
    if (!together && here(p).some(s => makes(s) && s.over === 'each_file' && !x.outs.has(s.id))) return;
    if (!together) for (const s of here(p)) {
      const out = x.outs.get(s.id);
      if (!makes(s) || s.code || !s.shape || !out || !('rows' in out) || x.doubts.some(d => d.step === s.id && d.code === 'nothing_found')) continue;
      // Silence is never taken for "nothing in it", unless the task itself says that a file may give nothing.
      if (!out.rows.length ? !x.doubts.some(d => d.step === s.id && d.code === 'wrong_kind') && (gives(s) || (!s.rows && !mayBeEmpty(s.asked))) : s.kind === 'copy' && out.rows.every(isBlank)) x.doubts.push(...note(s, [{ code: 'nothing_found', why: NOTHING_FOUND }], count(out)));
    }
    if (!together) { const has = standsIn(text); x.quotes = [...new Set([...x.outs.values()].flatMap(v => 'rows' in v ? strings(v.rows) : []))].filter(v => v.trim().length >= 3 && has(v)) }
    x.done = true;
    delete x.note; delete x.last; delete x.kept;
    p.saved = false;
    stored?.changed(p);
  }

  /** What the web says for one step and one file, as far as the person allows it. Doubts say what is missing. */
  async function lookUp(p: Plan, x: Piece, s: ReadyStep, text: string, read: string, earlier: string[], ask: Ask) {
    const missing = (why: string) => { x.doubts.push({ step: s.id, code: 'not_looked_up', why }) };
    const may = o.web?.of(p);
    if (!o.web || !may || may.level === 'off') { missing('Nothing was looked up online, because that is off. This answer rests on the file alone.'); return }
    x.looks ??= new Map();
    const at = x.looks.get(s.id) ?? {};
    x.looks.set(s.id, at);
    at.plan ??= await planLook(s, ask, { ...(s.uses.includes('file') && { text: read }), earlier, ...(x.note && { note: x.note }) }, may.own_addresses);
    at.done ??= await o.web.look(p, x, at.plan, text, ask);
    at.done.missed.forEach(missing);
    return at.done.pages;
  }

  async function check(p: Plan, x: Piece, text: string, ask: Ask, only?: ReadonlySet<string>) {
    const order = orderHere(p, x, text), together = x === p.all;
    if (!together) await look(p, x, text, ask);
    const how: Ask = { ...ask, ...(order && NUMBERED.test(text) && { dates: order }) }, short = compared(p, x, text);
    const ask2 = async (s: ReadyStep, outs: ReadonlyMap<string, Out>): Promise<Found[]> => {
      const file = s.uses.includes('file') && !together, earlier = lines(p, s, outs, together, together ? undefined : forCheck), one = (t: string) => askCheck(s, { ...how, ...ask.crew?.get(s.kind) }, { ...(file && { text: t }), earlier }, together);
      const a = await one(readable(x, text)), failed = (f: Found[]) => f.some(d => d.code === 'check_failed');
      // A shortened file can't show that something is missing, so that is said with it.
      if (file && failed(a) && x.left_out?.length && !x.whole && !x.told) a.push({ code: 'planted', why: 'This check read the file without the marked text. Look there too.' });
      const b = file && short !== undefined ? await one(short) : undefined;
      return b && failed(a) !== failed(b) ? [...failed(a) ? a : b, { code: 'planted', why: 'This check comes out another way without a sentence in the file that may be meant to steer an AI.' }] : a;
    };
    const checks = new Set(p.steps.filter(s => !makes(s) && (!only || only.has(s.id))).map(s => s.id));
    for (const y of together ? [x, ...p.pieces] : [x]) y.doubts = y.doubts.filter(d => !checks.has(d.step) || (together && y !== x && p.steps.find(s => s.id === d.step)?.over === 'each_file'));
    for (const s of here(p)) {
      if (makes(s) || (s.over === 'all_together') !== together || (only && !only.has(s.id))) continue;
      const outs = together ? gathered(p) : x.outs, looked = lookedAt(s);
      const found = s.code ? runCode(s.code, outs, text, true, name(p), order).found : await ask2(s, outs);
      ask.signal.throwIfAborted();
      const from = looked === undefined ? undefined : outs.get(looked)?.from;
      for (const d of note(s, found, count(looked === undefined ? undefined : outs.get(looked)))) {
        // A check over all files says something about the file a row came from.
        const id = together && d.row !== undefined ? from?.[d.row] : undefined, owner = id === undefined ? undefined : p.pieces.find(y => y.id === id);
        if (owner && from) owner.doubts.push({ ...d, row: d.row! - from.indexOf(id!), rows: from.filter(f => f === id).length });
        else x.doubts.push(d);
      }
    }
  }

  /** These put rows in another order or number, so a doubt about one row counts for all of its file. */
  const shuffled = (p: Plan, over: Step['over']) => p.steps.some(s => s.over === over && makes(s) && (s.code?.do === 'sort_rows' || s.code?.do === 'sum' || (s.code?.do === 'join' && s.code.on)));
  const meant = (d: Noted, step: string, n: number, rows: number, mixed: boolean) => d.row === undefined || (d.looked === step || (d.rows === rows && !mixed) ? d.row === n : true);
  const tidy = (list: Noted[]): Doubt[] => [...new Map(list.map(({ step, code, why, by_model }) => [`${step}|${why}`, { step, code, why, ...(by_model && { by_model }) }])).values()];
  /** A small model doubts much that is right. So its doubt is something to look at, with its reason, and never a verdict. Rules of code are exact, and keep their own words. */
  const asLook = (p: Plan, d: Noted): Noted => d.code === 'check_failed' && p.steps.some(s => s.id === d.step && !s.code) ? { ...d, by_model: true, why: `Look at this. The reason the check gave: ${d.why}` } : d;
  function aboutChecks(p: Plan, scores: KindScore[]): string {
    const t = scores.find(k => k.kind === 'check')?.doubted_right;
    return !t ? '"Look at this" comes from a check by a model, and its doubt can be mistaken.' : `"Look at this" comes from a check by a model. In our test it also doubted ${t.doubted || 'none'} of ${t.of} right answers, so a doubt is no proof of a mistake.`;
  }

  const inWords = (o: Out) => 'texts' in o ? o.texts.join('\n\n') : o.rows.map(r => Object.entries(r).map(([k, v]) => `${title(k)}: ${v === null || v === '' ? 'not stated' : String(v)}`).join('\n')).join('\n\n') || NOTHING;
  function result(id: string, step?: string): WorkResult {
    const p = need(id), s = step === undefined ? output(p) : p.steps.find(x => x.id === step && makes(x));
    if (!s) throw new LwError('bad_input', 'This job has no such step.');
    const together = s.over === 'all_together', rows: WorkRow[] = [], documents: WorkDocument[] = [];
    if (p.state === 'to_start') throw new LwError('bad_input', 'This job has not started yet.');
    /** Files behind a total that a person should know about. */
    const behind = (code: Doubt['code'], say: (files: string) => string): Doubt[] => {
      const all = finished(p).filter(y => y.doubts.some(d => d.code === code)), names = all.slice(0, 5).map(y => y.rel).join(', ');
      return all.length ? [{ step: s.id, code, why: `${say(all.length === 1 ? 'one file' : `${all.length} files`)}: ${names}${all.length > 5 ? ' and more' : ''}.` }] : [];
    };
    const apart = together && [...behindStep(p, s.id)].some(id => p.steps.some(y => y.id === id && totals(y))) ? p.all.others_kind : undefined;
    const odd = together ? [...behind('wrong_kind', n => apart && !apart.counted ? `Left out of the total, because the model took ${n} for another kind than the job asks about` : `The model took ${n} behind this for another kind than the job asks about`), ...behind('nothing_found', n => `The model found nothing in ${n} that this is made from`)] : [];
    const isEdited = (x: Piece, n: number) => s.id === output(p).id ? x.edited.has(n) : !!x.fixed?.get(s.id)?.has(n), look = (list: Noted[]) => tidy(list.map(d => asLook(p, d)));
    for (const x of together ? [p.all] : finished(p)) {
      const made = x.outs.get(s.id), total = count(made);
      for (let n = 0; n < total; n++) {
        const unit = together ? made!.from?.[n] : x.id, file = unit === undefined ? undefined : p.pieces.find(y => y.id === unit);
        const doubts = x.doubts.filter(d => meant(d, s.id, n, total, shuffled(p, s.over)));
        if (together && file) {
          const nth = made!.from!.slice(0, n).filter(f => f === unit).length, mine = made!.from!.filter(f => f === unit).length;
          doubts.push(...file.doubts.filter(d => meant(d, '', nth, mine, shuffled(p, 'each_file') || shuffled(p, 'all_together'))));
        }
        // A total has no file of its own, so what may not belong in it is named.
        if (!file) doubts.push(...odd.map(d => ({ ...d, step: s.id })));
        const base = { unit_id: x.id, n, ...(file && { file: file.rel }), doubts: look(doubts), ...(isEdited(x, n) && { edited: true as const }), ...(x.others?.has(s.id) && !isEdited(x, n) && { other: inWords(x.others.get(s.id)!) }) };
        const quotes = file?.quotes ?? [];
        if ('rows' in made!) { const own = new Set(strings(made.rows[n])); rows.push({ ...base, values: made.rows[n]!, quotes: quotes.filter(q => own.has(q)) }) }
        else {
          const text = made!.texts[n]!, stem = (file?.rel ?? p.title).split('/').at(-1)!.replace(/\.[^.]+$/, '');
          documents.push({ ...base, title: !together && total > 1 ? `${stem} ${n + 1}` : stem, text, gaps: s.code?.do === 'fill_template' ? gapsIn(text) : [], quotes: quotes.filter(q => text.includes(q)) });
        }
      }
    }
    const some = new Set([...rows, ...documents].flatMap(r => r.file ?? []));
    const empty = together && !rows.some(r => r.file) ? [] : finished(p).filter(x => !some.has(x.rel)).map(x => ({ unit_id: x.id, file: x.rel, ...(x.doubts.length && { doubts: look(x.doubts) }) }));
    const behindIt = behindStep(p, s.id), aside: NonNullable<WorkResult['aside']> = !odd.length || [...rows, ...documents].some(r => r.file) ? [] : finished(p).flatMap(x => {
      const d = x.doubts.find(y => y.code === 'wrong_kind' && behindIt.has(y.step)) ?? x.doubts.find(y => y.code === 'nothing_found' && behindIt.has(y.step));
      return d ? [{ unit_id: x.id, file: x.rel, step: d.step, why: d.code as 'wrong_kind' | 'nothing_found', ...(d.code === 'wrong_kind' && apart && { total: apart.counted ? 'counted' as const : 'left_out' as const }) }] : [];
    });
    const byModel = [...rows, ...documents, ...empty].some(r => r.doubts?.some(d => d.by_model));
    return {
      job_id: p.id, source: p.source, mode: p.mode, title: p.title, model: p.model, ...(Object.keys(used(p)).length && { team: used(p) }), columns: columns(p, rows, s), rows, documents,
      failures: [...p.pieces, p.all].flatMap(x => x.fail ? [{ unit_id: x.id, file: x.rel, why: x.fail }] : !x.done && x !== p.all && p.state !== 'running' ? [{ unit_id: x.id, file: x.rel, why: 'cancelled' as const }] : []),
      empty, ...(aside.length && { aside }), ...(byModel && { about_checks: aboutChecks(p, o.scores.forPerson(modelOf(p, 'check'))) }),
      ...(apart && { other_kind: { files: apart.ids.map(y => p.pieces.find(x => x.id === y)?.rel ?? y), counted: apart.counted } }),
    };
  }
  /** Without a row, those the step asks for, so that the person can fill one in. */
  function columns(p: Plan, rows: WorkRow[], s: Step): WorkColumn[] {
    const known = new Map<string, WorkColumn>();
    for (const shape of p.shapes.values()) for (const [key, f] of Object.entries((shape.one as { properties?: Record<string, { type?: unknown; title?: unknown }> }).properties ?? {})) {
      const type = f?.type === 'number' || f?.type === 'integer' ? 'number' : f?.type === 'boolean' ? 'yes_no' : f?.type === 'string' ? shape.dates?.includes(key) ? 'date' : 'text' : undefined;
      known.set(key, { key, title: typeof f?.title === 'string' ? f.title : title(key), ...(type && { type }) });
    }
    return [...new Set(rows.length ? rows.flatMap(r => Object.keys(r.values)) : Object.keys(blankRow(p, s.id)))].map(key => {
      const type = !rows.length ? undefined : rows.every(r => typeof r.values[key] === 'number') ? 'number' as const : rows.every(r => typeof r.values[key] === 'boolean') ? 'yes_no' as const : undefined;
      return known.get(key) ?? { key, title: title(key), ...(type && { type }) };
    });
  }
  /** Only those that did a step here. */
  const used = (p: Plan): Team => Object.fromEntries(Object.entries(team(p)).filter(([k]) => here(p).some(s => !s.code && s.kind === k)));
  const title = (key: string) => { const s = key.replace(/[_-]+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1) };

  const doubtful = (p: Plan) => { try { const r = result(p.id); return [...r.rows, ...r.documents, ...r.empty].filter(x => x.doubts?.length).length } catch { return 0 } };
  /** One round by default, a second where the model is good at it, and another each time a round helped. */
  function mostRounds(p: Plan, by: 'person' | 'claude' = 'person'): number {
    const score = (p.seen ? o.scores.forClaude : o.scores.forPerson)(modelOf(p, kindOf(p))).find(k => k.kind === kindOf(p));
    return Math.min(MAX_ROUNDS, 1 + Number(score?.suggestion === 'good') + (by === 'claude' ? p.rounds.helped : p.rounds.better));
  }
  /** The kind of work the model did last on the way to the result. */
  const kindOf = (p: Plan) => { const s = output(p), all = here(p); return (s.code ? all.slice(0, all.findIndex(x => x.id === s.id)).findLast(x => makes(x) && !x.code) : s)?.kind };
  const doubtsIn = (pieces: Piece[]) => pieces.reduce((n, x) => n + x.doubts.length + (x.fail ? 1 : 0), 0);

  /** The person's setting and the words they refused are theirs to know. */
  /** One sentence for each doubt, with what a model's doubt is worth, from scores that Claude may know. */
  function asTold(p: Plan, list: Doubt[]): string[] {
    const about = list.some(d => d.by_model) ? aboutChecks(p, o.scores.forClaude(modelOf(p, 'check'))) : '';
    return list.map(d => d.by_model ? `${d.why} (${about})` : d.why);
  }
  const forClaude = (p: Plan, list: Noted[]) => list.map(d => asLook(p, d)).map(d => d.code === 'not_looked_up' ? { ...d, why: 'Something this step was to look up is missing.' } : d);
  const drop = (id: string) => { plans.delete(id); stored?.gone(id); o.web?.forget(id) };
  const blankRow = (p: Plan, step: string): Row => Object.fromEntries(Object.keys((p.shapes.get(step)?.one as { properties?: object } | undefined)?.properties ?? {}).map(k => [k, null]));
  /** The person has looked at this row, so what it was doubted for is settled. */
  function settle(x: Piece, step: string, n: number, row: Row) {
    x.doubts = x.doubts.filter(d => d.step !== step || !(d.code === 'wrong_kind' || d.row === n || (d.code === 'nothing_found' && !isBlank(row))));
  }
  const engine: Engine = {
    planned, used, teamNow, turns, output, hasAll, hasChecks, make, check, result,
    add(p) {
      plans.set(p.id, p); stored?.changed(p);
      for (const old of plans.values()) if (plans.size > MOST_KEPT && old.state !== 'running' && old.state !== 'to_start' && (old.saved || old.seen || !finished(old).length)) drop(old.id);
    },
    get: id => plans.get(id),
    answer(p, x) {
      const s = output(p);
      if ((s.over === 'all_together') !== (x === p.all)) return undefined;
      const made = x.outs.get(s.id)!;
      return 'rows' in made ? { items: made.from ? made.rows.map((r, k) => ({ file: name(p)(made.from![k]!), ...r })) : made.rows } : { text: made.texts.join('\n\n') || NOTHING };
    },
    doubts: (p, x) => asTold(p, tidy([...forClaude(p, x.doubts), ...x === p.all ? p.pieces.flatMap(y => forClaude(p, y.doubts).map(d => ({ ...d, why: `${name(p)(y.id)}: ${d.why}${d.code === 'wrong_kind' && p.all.others_kind?.ids.includes(y.id) && !p.all.others_kind.counted ? ' It is left out of the total.' : ''}` }))) : []])),
    ended(p, status, error) {
      if (p.before && status === 'done' && doubtsIn(p.before.pieces) < p.before.doubts) { p.rounds.better++; if (p.before.by === 'claude') p.rounds.helped++ }
      delete p.before;
      o.web?.end(p.id);
      if (p.shows && !p.shows.end) { const done = finished(p).length, failed = p.pieces.filter(x => x.fail).length; p.shows.end = { done, failed, left: p.pieces.length - done - failed } }
      p.state = status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'stopped';
      if (error) p.error = error; else delete p.error;
      if (plans.has(p.id)) stored?.changed(p);
    },
    again(p, pieces, said, by) {
      const most = mostRounds(p, by);
      o.web?.again(p.id);
      if (by === 'claude' && !o.anyRounds?.()) for (const x of pieces) if ((p.rounds.claude.get(x.rel) ?? 0) >= most) throw new LwError('bad_input', `This was already done again ${most === 1 ? 'once' : `${most} times`}, and another round is not likely to help. Change the instruction and start a new job, or ask the person to look.`);
      p.before = { pieces, doubts: doubtsIn(pieces), by };
      for (const x of pieces) {
        p.rounds.count.set(x.rel, (p.rounds.count.get(x.rel) ?? 0) + 1);
        if (by === 'claude') p.rounds.claude.set(x.rel, (p.rounds.claude.get(x.rel) ?? 0) + 1);
        const made = x.outs.get(output(p).id);
        x.note = said; delete x.looks; delete x.kept;
        if (made) x.last = ('rows' in made ? JSON.stringify(made.rows) : made.texts.join('\n\n')).slice(0, 4000);
      }
    },
    branch(p, id) {
      // What was looked up stays with the first job. A piece done again looks anew.
      const copy = ({ looks: _, ...x }: Piece): Piece => ({ ...x, outs: structuredClone(x.outs), doubts: [...x.doubts], edited: new Set(x.edited), ...(x.fixed && { fixed: structuredClone(x.fixed) }) });
      return { ...p, id, pieces: p.pieces.map(copy), all: copy(p.all), marks: new Map(), state: 'running', saved: false };
    },
    dropSource(source) { for (const p of plans.values()) if (p.source === source) { o.halt(p); drop(p.id) } },
    names: () => [...new Set([...plans.values()].flatMap(p => [...p.pool, ...p.pieces.map(x => x.rel)]))],
    keepAll() { for (const p of plans.values()) stored?.changed(p) },
    clear() { plans.clear() },

    // ----- For the window -----
    jobs: () => [...plans.values()].reverse().map((p): WorkJob => {
      const steps = planned(p);
      let out = '';
      try { out = output(p).id } catch { /* the person gave every step away, and can still change that */ }
      const online = p.steps.some(s => s.look_up) ? o.web?.view(p) : undefined;
      return {
        job_id: p.id, source: p.source, mode: p.mode, title: p.title, ...(p.trial !== undefined && { trial: p.trial }), results_to: p.results_to, ...(p.shows && { shows_progress: true as const }), ...(p.turn && p.state === 'running' && { turn: { ...p.turn } }), state: p.state, steps, output: out,
        files: p.pieces.length, all_files: p.pool.length, done: finished(p).length, failed: p.pieces.filter(x => x.fail).length, doubtful: p.state === 'to_start' ? 0 : doubtful(p),
        marked: Object.fromEntries(p.marks), unsaved: !p.saved && finished(p).length > 0, rounds: Object.fromEntries([...p.pieces, p.all].flatMap(x => p.rounds.count.has(x.rel) ? [[x.id, p.rounds.count.get(x.rel)!]] : [])), most_rounds: mostRoundsSafe(p),
        ...(p.error && { error: p.error }), ...(online && { online }),
      };
    }),
    async source(id, unit) {
      const p = need(id), x = piece(p, unit);
      if (x === p.all) throw new LwError('bad_input', 'This answer comes from all the files together.');
      const text = await o.readText(p.source, x.rel);
      return { text, marks: x.quotes.flatMap(value => locate(text, { kind: 'other', value: value.slice(0, 500) })), left_out: (x.left_out ?? []).filter(q => text.slice(q.from, q.to) === q.was).map(q => ({ start: q.from, end: q.to })), unsure: x.others?.size || x.doubts.some(d => d.why === MAYBE) ? (x.unsure ?? []).filter(q => text.slice(q.from, q.to) === q.was).map(q => ({ start: q.from, end: q.to })) : [], ...((x.whole || x.told) && { read_whole: true as const }) };
    },
    assign(id, step, who) {
      const p = need(id), s = planned(p).find(x => x.id === step);
      if (p.state !== 'to_start') throw new LwError('bad_input', 'Who does what can only be changed before the job starts.');
      if (!s?.can.includes(who)) throw new LwError('bad_input', 'That can\'t be changed for this step, because a later one needs it.');
      p.chosen.set(step, { who, by: 'person' }); stored?.changed(p);
    },
    goOnline(id, choice) {
      const p = need(id);
      if (!p.steps.some(s => s.look_up)) throw new LwError('bad_input', 'No step of this job looks anything up.');
      o.web?.set(p, choice);
    },
    async start(id) {
      const p = need(id);
      if (p.state !== 'to_start') throw new LwError('bad_input', 'This job was started already.');
      output(p); p.state = 'running';
      try { await o.launch(p, p.pieces) } catch (e) { if (p.state === 'running') p.state = 'to_start'; throw e }
    },
    async runAgain(id, files) {
      const p = need(id), { trial: _, error: _e, before: _b, team: _t, turn: _n, shows: _s, counted: _c, ...rest } = p, { pool } = p;
      const picked = files === 'all' ? pool : o.pick(p.source, pool, files), next: Plan = {
        ...rest, id: o.newId(), ...(files !== 'all' && { trial: picked.length }), results_to: 'person', seen: false, chosen: new Map(p.chosen), state: 'to_start', saved: false,
        pieces: picked.map((rel, k) => newPiece(`u${k + 1}`, rel, rel)), all: newPiece(`u${picked.length + 1}`, ALL_FILES, ALL_FILES), marks: new Map(), rounds: { count: new Map(), better: 0, claude: new Map(), helped: 0 },
      };
      output(next);
      o.web?.copy(p.id, next.id);
      engine.add(next);
      next.state = 'running';
      try { await o.launch(next, next.pieces) } catch (e) { drop(next.id); throw e }
      return next.id;
    },
    async redo(id, units, said, whole) {
      const p = need(id), pieces = [...new Set(units)].map(u => piece(p, u)), was = p.state;
      idle(p);
      if (!pieces.length || was === 'to_start') throw new LwError('bad_input', 'There is nothing to do again yet.');
      for (const x of pieces) if (whole) x.whole = true; else delete x.whole;
      engine.again(p, pieces, said.trim(), 'person');
      p.state = 'running';
      try { await o.launch(p, pieces) } catch (e) {
        p.state = was; delete p.before;
        for (const x of pieces) { p.rounds.count.set(x.rel, p.rounds.count.get(x.rel)! - 1); delete x.note; delete x.last }
        throw e;
      }
    },
    async countOthers(id, counted) {
      const p = need(id), was = p.state, before = p.counted;
      idle(p);
      if (!p.all.others_kind) throw new LwError('bad_input', 'No file is left out of a total here.');
      p.counted = counted; p.state = 'running';
      try { await o.launch(p, [p.all]) } catch (e) { p.state = was; if (before === undefined) delete p.counted; else p.counted = before; throw e }
    },
    edit(id, unit, n, change) {
      const p = need(id), x = piece(p, unit), made = x.outs.get(output(p).id);
      idle(p);
      // A file that gave nothing gets its first row from the person.
      const first = made && 'rows' in made && !made.rows.length && n === 0 && x !== p.all;
      if (!made || n < 0 || (n >= count(made) && !first) || ('text' in change) !== ('texts' in made)) throw new LwError('bad_input', 'That answer is not here any more.');
      if ('texts' in made && 'text' in change) made.texts[n] = change.text;
      else if ('rows' in made && 'values' in change) { made.rows[n] = { ...(first && blankRow(p, output(p).id)), ...made.rows[n], ...change.values }; if (first) settle(x, output(p).id, n, made.rows[n]!) }
      x.edited.add(n); p.saved = false; stored?.changed(p);
    },
    async fill(id, step, unit, n, values) {
      const p = need(id), x = piece(p, unit), s = p.steps.find(y => y.id === step), made = x.outs.get(step), was = p.state, before = { ...x };
      idle(p);
      if (x === p.all || !s || s.over !== 'each_file' || !made || !('rows' in made) || n < 0 || n > Math.max(0, made.rows.length - 1) || s.id === output(p).id) throw new LwError('bad_input', 'That answer is not here any more.');
      const row = { ...(!made.rows.length && blankRow(p, step)), ...made.rows[n], ...values };
      x.outs = new Map(x.outs).set(step, { ...made, rows: Object.assign([...made.rows], { [n]: row }) });
      settle(x, step, n, row);
      if (Object.keys(values).length) { x.fixed = structuredClone(x.fixed ?? new Map()); x.fixed.set(step, (x.fixed.get(step) ?? new Set<number>()).add(n)) }
      // What this file's other steps made of it is out of date too.
      const after = new Set(here(p).filter(y => y.over === 'each_file' && y.id !== step && behindStep(p, y.id).has(step)).map(y => y.id)), again = here(p).some(y => makes(y) && after.has(y.id));
      if (again) { const outs = new Map([...x.outs].filter(([k]) => !after.has(k))); x.kept = { outs, doubts: x.doubts.filter(d => outs.has(d.step)) } }
      p.saved = false; p.state = 'running';
      try { await o.launch(p, [again || !hasAll(p) ? x : p.all]) } catch (e) { p.state = was; delete x.kept; delete x.fixed; Object.assign(x, before); throw e }
    },
    mark(id, unit, mark) {
      const p = need(id), was = p.marks.get(piece(p, unit).id), kind = kindOf(p), say = (m: Mark, undo?: true) => { if (kind) o.scores.mark({ model: modelOf(p, kind), kind, mode: p.mode, right: m === 'right', ...(undo && { undo }) }) };
      if (was === mark) return;
      if (was) say(was, true);
      say(mark); p.marks.set(unit, mark); stored?.changed(p);
    },
    saved(id) { const p = need(id); p.saved = true; stored?.changed(p) },
    stop(id) { const p = need(id); if (p.state === 'running') o.halt(p); if (p.state === 'running' || p.state === 'to_start') p.state = 'stopped'; stored?.changed(p) },
    discard(id) { const p = need(id); if (p.state === 'running') o.halt(p); drop(id) },
  };
  const mostRoundsSafe = (p: Plan) => { try { return mostRounds(p) } catch { return 1 } };
  for (const p of stored?.load() ?? []) plans.set(p.id, p);
  return engine;
}
