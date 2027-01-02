/**
 * Jobs made of steps: what a step is, who can do it, how well a model is likely to do it, and what
 * the parts of Halfdoor that plan, run, save and keep such jobs agree on.
 *
 * The zod shapes cross a border: from Claude, from the page, or to a file. The plain interfaces
 * below them stay inside the background process. Anything marked "person only" never goes into an
 * answer to Claude, an event or an error.
 */
import { z } from 'zod';
import type { OnlineChoice, WorkOnline } from './online.ts';
import { Count, ErrorCode, JobId, Mode, SourceId, UnitId } from './common.ts';

/** copy: find details and write them down as they stand. sort: put in one of a few groups. judge: answer a question that takes weighing. write: new text. check: say whether an earlier step is right. */
export const WORK_KINDS = ['copy', 'sort', 'judge', 'write', 'check'] as const;
export const WorkKind = z.enum(WORK_KINDS);
export type WorkKind = z.infer<typeof WorkKind>;

/** Who does a step, most local first. `code` is Halfdoor's own fixed code. */
export const HELPERS = ['local', 'code', 'claude', 'person'] as const;
export const Helper = z.enum(HELPERS);
export type Helper = z.infer<typeof Helper>;

/** `file` is the file itself, so no step can be called that. */
export const StepId = z.string().regex(/^(?!file$)[a-z][a-z0-9_]{0,31}$/);
export const MAX_STEPS = 12;
/** Most files in one trial. */
export const MAX_TRIAL = 5;
/** Most times one piece can be done again. How many are worth it depends on the score. */
export const MAX_ROUNDS = 3;

const Field = z.string().min(1).max(80).describe('A field of that step\'s rows.');
const Into = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/).describe('Name for the new field.');
/** Something in an earlier step's row, or a fixed value. */
export const Value = z.union([
  z.strictObject({ step: StepId, field: Field }),
  z.strictObject({ value: z.union([z.number(), z.string().max(200)]) }),
]);
export type Value = z.infer<typeof Value>;

/** One thing that holds, doesn't hold, or can't be told because it is not stated. */
const Condition = z.strictObject({
  value: z.strictObject({ step: StepId, field: Field }),
  is: z.enum(['yes', 'no', 'stated', 'not_stated', '=', '!=', '<', '<=', '>', '>=']),
  to: Value.optional().describe('Needed for =, !=, <, <=, > and >=, and only for those.'),
  within: z.number().nonnegative().default(0),
});
export type Condition = z.infer<typeof Condition>;

/**
 * What Halfdoor's own code can do. A closed list with settings, never code or a formula.
 * `of` names the earlier step whose rows it works on. A value it can't read as a number or a date is a doubt, never a guess.
 */
export const CodeStep = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('sum'), of: StepId, field: Field.optional().describe('Left out, it counts the rows.'), by: Field.optional().describe('One total for each value of this field.'), into: Into.default('total') }),
  z.strictObject({
    do: z.literal('compare'), left: Value, is: z.enum(['=', '!=', '<', '<=', '>', '>=']), right: Value,
    within: z.number().nonnegative().default(0).describe('How far apart two numbers may be and still count as equal.'), into: Into.default('matches'),
  }),
  z.strictObject({ do: z.literal('date_difference'), from: Value, to: Value, unit: z.enum(['days', 'months', 'years']).default('days'), into: Into.default('days') }),
  z.strictObject({
    do: z.literal('shift_date'), from: Value.describe('The date to start from.'), by: Value.describe('A whole number. Text from a file such as "three (3) months" works too, and its own unit then counts.'),
    unit: z.enum(['days', 'weeks', 'months', 'years']).default('days'), direction: z.enum(['later', 'earlier']).default('later'),
    month_end: z.enum(['last_day', 'next_day']).default('last_day').describe('31 January and one month: last_day gives the last day of February, next_day gives 1 March.'), into: Into.default('date'),
  }).describe('Works out a date, such as the last day to give notice. Counts calendar days.'),
  z.strictObject({
    do: z.literal('conditions'), need: z.enum(['all', 'any', 'none']), of: z.array(Condition).min(1).max(12), into: Into.default('holds'),
  }).describe('Yes or no from several conditions. When something that matters is not stated, the answer stays empty and says so.'),
  z.strictObject({
    do: z.literal('changes'), of: StepId, match: z.array(Field).max(5).default([]).describe('Fields that say which rows are about the same thing, such as a contract number.'),
    fields: z.array(Field).max(20).default([]).describe('What to compare. Left out, it only says whether the row is known.'),
    against: z.union([
      z.literal('earlier').describe('The row before it about the same thing, from any file. Needs all_together.'),
      z.strictObject({ step: StepId }),
      z.strictObject({ rows: z.array(z.record(z.string().min(1).max(80), z.union([z.string().max(200), z.number(), z.boolean()]))).min(1).max(500) }).describe('A list or values the person gave you, with the same field names.'),
    ]),
    order_by: Field.optional().describe('For earlier: the date or number that puts rows in order. Left out, the order of the files counts.'),
    all_expected: z.boolean().default(false).describe('Every entry it is compared with should turn up. One that doesn\'t becomes a row that says missing.'),
    into: Into.default('change'),
  }).describe('Says same, different, missing or new for each row, and what changed in a second field that ends in _note.'),
  z.strictObject({ do: z.literal('duplicates'), of: StepId, fields: z.array(Field).min(1).max(10).describe('Rows that agree in all of these are duplicates.'), into: Into.default('duplicate') }),
  z.strictObject({ do: z.literal('in_file'), of: StepId, fields: z.array(Field).min(1).max(20).describe('Each of these has to stand in the file, word for word. Dates, times and amounts count however they are written, and one the file leaves unclear is marked.'), into: Into.default('in_file') }),
  z.strictObject({ do: z.literal('sort_rows'), of: StepId, by: Field, order: z.enum(['up', 'down']).default('up') }),
  z.strictObject({ do: z.literal('join'), left: StepId, right: StepId, on: Field.describe('A field both steps have. Within one file, leave it out to put single rows side by side.').optional() }),
  z.strictObject({ do: z.literal('fill_template'), of: StepId, template: z.string().min(1).max(20_000).describe('Text with gaps such as {{name}}, filled from the fields of each row. A gap that can\'t be filled stays visible.') }),
]);
export type CodeStep = z.infer<typeof CodeStep>;

/** Every earlier step a code step reads. */
export const codeReads = (c: CodeStep): string[] => {
  const of = (...v: Value[]) => v.flatMap(x => 'step' in x ? [x.step] : []);
  switch (c.do) {
    case 'compare': return of(c.left, c.right);
    case 'date_difference': return of(c.from, c.to);
    case 'shift_date': return of(c.from, c.by);
    case 'conditions': return c.of.flatMap(x => of(x.value, ...x.to ? [x.to] : []));
    case 'changes': return [c.of, ...typeof c.against === 'object' && 'step' in c.against ? [c.against.step] : []];
    case 'join': return [c.left, c.right];
    default: return [c.of];
  }
};

/** What is wrong with the settings of a code step, beyond their form. */
function codeProblem(c: CodeStep, over: 'each_file' | 'all_together'): string | undefined {
  const two = /"((\d{1,2})[./-](\d{1,2})[./-]\d{4})"/.exec(JSON.stringify(c));
  if (two && Number(two[2]) <= 12 && Number(two[3]) <= 12 && two[2] !== two[3]) return `"${two[1]}" could be two dates. Write it as 2026-04-03.`;
  if (c.do === 'shift_date' && !codeReads(c).length) return 'it works out a date from two fixed values.';
  if (c.do === 'conditions') for (const x of c.of) {
    const asks = ['yes', 'no', 'stated', 'not_stated'].includes(x.is);
    if (asks === (x.to !== undefined)) return asks ? `"${x.is}" looks at one value, so leave \`to\` out.` : `"${x.is}" needs \`to\`, the value to compare with.`;
  }
  if (c.do !== 'changes') return undefined;
  if (!c.match.length && !c.fields.length) return 'say what to compare in `match` or `fields`.';
  if (c.against === 'earlier') {
    if (over !== 'all_together') return 'a file sees only itself, so comparing with earlier files needs `over: "all_together"`.';
    if (!c.fields.length) return 'name the `fields` that may have changed.';
    return c.all_expected ? 'all_expected is for a list or another step.' : undefined;
  }
  if (c.order_by) return 'order_by is only for `against: "earlier"`.';
  if (c.all_expected && !c.match.length) return 'all_expected needs `match`.';
  if ('step' in c.against) return c.against.step === c.of ? 'it compares a step with itself.' : undefined;
  const { rows } = c.against, gap = [...c.match, ...c.fields].find(f => !rows.some(r => f in r)) ?? c.match.find(f => rows.some(r => !(f in r)));
  if (gap) return `the rows in \`against\` have no "${gap}".`;
  return !c.match.length && rows.length > 1 ? 'with more than one row in `against`, `match` has to say which belongs to what.' : undefined;
}

/** One step. It names the kind of work and never a model. */
export const Step = z.strictObject({
  id: StepId,
  title: z.string().trim().min(1).max(120).describe('What this step does, in plain words. Shown to the person.'),
  kind: WorkKind.describe('copy: find details and write them down. sort: put in a group. judge: answer a question that takes weighing. write: new text. check: say whether earlier steps are right.'),
  helper: Helper.optional().describe('Who you suggest. Leave it out and Halfdoor suggests the most local one likely to do it well. code needs `code`. Steps for claude or person come last, and no other step can use them. Something to do on websites with the results, such as filling in a form, is a last step for person with an instruction: in Halfdoor they can let their model do it. You are not told.'),
  over: z.enum(['each_file', 'all_together']).default('each_file').describe('all_together runs once, after every file, on the earlier results.'),
  uses: z.array(z.union([z.literal('file'), StepId])).min(1).max(MAX_STEPS).default(['file']).describe('What the step gets to read: the file, earlier steps, or both.'),
  instruction: z.string().trim().min(1).max(8_000).optional().describe('For a model. It sees only what `uses` names and this text.'),
  output_schema: z.record(z.string(), z.unknown()).optional().describe('JSON Schema with type "object" for one row, as in start_job. Not for a check, which has its own form.'),
  rows: z.enum(['one', 'any']).optional().describe('one: each file gives one row, blank where the file does not say. Set it whenever every file should be in the result, because a small model that may answer with nothing does so for files that do hold something. any: none, one or many, such as every payment in a statement. Left out, Halfdoor goes by the words of the instruction.'),
  code: CodeStep.optional().describe('Instead of an instruction, for work that Halfdoor\'s own code does exactly.'),
  look_up: z.literal(true).optional().describe('Set it when the step needs something that is not in the files, such as a current rate or what a term means. It only suggests: nothing goes online unless the person turned that on in Halfdoor. Only for a step with an instruction for each file.'),
});
export type Step = z.infer<typeof Step>;

/** A label such as [name 3]. Code steps and kept jobs refuse them. */
export const HAS_LABEL = /\[(?:name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden)(?: \d+)?\]/i;

/** The first thing that is wrong with a list of steps, in a sentence Claude can act on. */
export function stepsProblem(steps: readonly Step[]): string | undefined {
  const before = new Map<string, Step>(), web = new Set<string>();
  let together = false;
  for (const s of steps) {
    const say = (m: string) => `Step "${s.id}": ${m}`;
    if (before.has(s.id)) return say('another step has the same id.');
    if (s.code && (s.instruction || s.output_schema)) return say('give either code or an instruction, not both.');
    if (s.helper === 'code' && !s.code) return say('the helper is code, so it needs `code`.');
    if (s.code && s.helper && s.helper !== 'code') return say('it has `code`, so its helper can only be code.');
    if (!s.code && !s.instruction) return say('it needs an instruction or `code`.');
    if (s.kind === 'check' && s.output_schema) return say('a check has its own form, so leave output_schema out.');
    if (s.rows && (!s.output_schema || s.over === 'all_together')) return say('`rows` is for a step with an output_schema that runs for each file.');
    if (s.code && HAS_LABEL.test(JSON.stringify(s.code))) return say('labels such as [amount 2] can\'t be used in code.');
    if (together && s.over === 'each_file') return say('steps for each file come before steps over all of them together.');
    together ||= s.over === 'all_together';
    if (together && s.uses.includes('file') && !s.code) return say('a step over all files together reads earlier steps, not files. Set `uses`.');
    if (together && s.code?.do === 'in_file') return say('in_file looks in one file, so it has to run for each file.');
    const wrong = s.code && codeProblem(s.code, s.over);
    if (wrong) return say(wrong);
    if (s.code?.do === 'compare' && s.kind !== 'check' && !codeReads(s.code).length) return say('it compares two fixed values.');
    for (const id of new Set([...s.uses, ...s.code ? codeReads(s.code) : []])) {
      if (id === 'file') continue;
      const from = before.get(id);
      if (!from) return say(`it uses "${id}", which is not an earlier step.`);
      if (from.kind === 'check') return say(`it uses "${id}", and nothing can use a check.`);
      if (from.helper === 'claude' || from.helper === 'person') return say(`it uses "${id}", which is not done on this computer.`);
    }
    if (s.look_up && (s.code || s.kind === 'check' || together)) return say('look_up is for a step with an instruction that runs for each file, and not for a check.');
    if (s.look_up && s.helper && s.helper !== 'local') return say('look_up is for the local model. Leave helper out.');
    // What a page says must never decide what is looked up next.
    const from = [...s.uses, ...s.code ? codeReads(s.code) : []].some(id => web.has(id));
    if (s.look_up && from) return say('it uses what an earlier step looked up, so it can\'t look anything up itself. Look everything up in one step.');
    if (s.look_up || from) web.add(s.id);
    before.set(s.id, s);
  }
  if (!steps.some(s => s.kind !== 'check')) return 'The job has only checks. It needs a step that makes something.';
  return undefined;
}
export const Steps = z.array(Step).min(1).max(MAX_STEPS).superRefine((steps, ctx) => {
  const message = stepsProblem(steps);
  if (message) ctx.addIssue({ code: 'custom', message });
});

/** How likely a model is to do one kind of work well. A suggestion, not proof, and never a lock. */
export const KindScore = z.strictObject({
  kind: WorkKind,
  right: z.number().min(0).max(1), low: z.number().min(0).max(1), high: z.number().min(0).max(1),
  /** Weakest first. They measure different things, so they are never added together. */
  basis: z.enum(['guess', 'short_check', 'tested_by_us', 'own_files']).describe('guess: only from the model\'s size. short_check: small made-up tasks on this computer. tested_by_us: measured before release. own_files: answers the person marked.'),
  tasks: Count.describe('How many answers it rests on. 0 for a guess.'),
  when: z.iso.date().optional(),
  note: z.string().max(300).optional().describe('What the share alone does not show. Take it into account.'),
  suggestion: z.enum(['good', 'check_more', 'better_elsewhere', 'not_tried']),
  doubted_right: z.strictObject({ doubted: Count, of: Count }).optional().describe('For check only: how many right answers the model did not accept in our own test. Missing if that was never measured. Many means that a doubt says little.'),
});
export type KindScore = z.infer<typeof KindScore>;

/** `claude`: answers go to Claude, through the approval desk for a private folder. `person`: they stay in Halfdoor's window. */
export const ResultsTo = z.enum(['claude', 'person']);
export type ResultsTo = z.infer<typeof ResultsTo>;

/** Pieces of a finished job to do once more, with a note on what was wrong. */
export const Redo = z.strictObject({
  job_id: JobId, units: z.array(UnitId).min(1).max(100),
  note: z.string().trim().min(1).max(2_000).describe('What was wrong and what to do instead.'),
});
export type Redo = z.infer<typeof Redo>;

export const SAVE_FORMATS = { table: ['xlsx', 'csv'], document_each: ['docx', 'md', 'txt'], one_document: ['docx', 'md', 'txt'] } as const;
/** What to make of a result. A letter with its gaps filled in is a `document_each` of a fill_template step. */
export const SaveAs = z.discriminatedUnion('as', [
  z.strictObject({ as: z.literal('table'), format: z.enum(SAVE_FORMATS.table) }),
  z.strictObject({ as: z.literal('document_each'), format: z.enum(SAVE_FORMATS.document_each) }),
  z.strictObject({ as: z.literal('one_document'), format: z.enum(SAVE_FORMATS.one_document) }),
]);
export type SaveAs = z.infer<typeof SaveAs>;

export const KeptJobId = z.string().regex(/^kept_\d+$/);
/** What can be kept and used again. Holds no folder, no file names, no labels and no answers. */
export const KeptJob = z.strictObject({
  id: KeptJobId, title: z.string().trim().min(1).max(120), for_what: z.string().trim().max(500),
  steps: Steps,
  output: z.strictObject({ /** The step whose answers are the result. */ step: StepId, save: SaveAs.optional() }),
}).refine(k => !HAS_LABEL.test(JSON.stringify(k)), 'labels such as [name 3] can\'t be kept')
  .refine(k => k.steps.some(s => s.id === k.output.step && s.kind !== 'check'), { path: ['output'], message: 'names no step that makes something' });
export type KeptJob = z.infer<typeof KeptJob>;

// ---------- Inside the background process ----------

/** One reason to look at an answer. `why` is a plain sentence. Person only for a private folder. */
export interface Doubt { step: string; code: 'check_failed' | 'not_checked' | 'not_in_file' | 'unreadable_value' | 'gap' | 'scanned' | 'cut_up' | 'not_looked_up' | 'planted' | 'wrong_kind' | 'nothing_found' | 'left_out'; why: string; /** The model's own check. It can doubt what is right, so this is never shown as a mistake. */ by_model?: true }
export interface WorkColumn { key: string; title: string; /** From the step's schema, where that says. */ type?: 'text' | 'number' | 'date' | 'yes_no' }
interface Made {
  /** What came out without a sentence that may be meant to steer an AI. Only where that differs. */ other?: string;
  /** The file's piece of the job. One file can give several answers, such as a letter for each row in it. */ unit_id: string; /** Which of them, from 0. */ n: number;
  /** Real name. Missing when it comes from all files together. */ file?: string;
  /** Words that stand in the file, to mark there. */ quotes: string[];
  doubts: Doubt[]; /** The person changed it. */ edited?: true;
}
export interface WorkRow extends Made { values: Record<string, unknown> }
/** `gaps` are those a template could not fill. They stand in the text as {{name}}. */
export interface WorkDocument extends Made { title: string; text: string; gaps: string[] }

/** What a job made. Person only: real names and details are in it, in both modes. In memory until saved. */
export interface WorkResult {
  job_id: string; source: string; mode: Mode; title: string; /** The model that read the files. */ model: string; /** Others that did a kind of step. */ team?: Partial<Record<WorkKind, string>>;
  /** One of the two is empty, depending on the step that made the result. */
  columns: WorkColumn[]; rows: WorkRow[]; documents: WorkDocument[];
  /** Files with no answer, and files where nothing was found. Saving must name both. */
  failures: { unit_id: string; file: string; why: ErrorCode }[]; empty: { unit_id: string; file: string; /** Why that may be wrong. */ doubts?: Doubt[] }[];
  /** Files the model took for another kind than the job asks about, where this is or rests on a total. They are left out of it until the person counts them. */ other_kind?: { files: string[]; counted: boolean };
  /** Files behind one answer about all files that gave nothing to it, or may not belong in it. `step` is where the person can fill them in. */
  aside?: { unit_id: string; file: string; step: string; why: 'wrong_kind' | 'nothing_found'; /** What became of it in a total. */ total?: 'left_out' | 'counted' }[];
  /** What a doubt of the model's own check is worth. Only where there is one. */ about_checks?: string;
}

/** Scores for each kind of work (src/scores). */
export interface Scores {
  /** The strongest basis there is, for the person. May rest on their own private files. */
  forPerson(model: string): KindScore[];
  /** For Claude, and for every choice whose outcome Claude could notice. Nothing from a private folder is in it, and nothing says that something was left out. */
  forClaude(model: string): KindScore[];
  /** The person said whether an answer was right. Kept as a count, with no text and no file name. */
  mark(m: { model: string; kind: WorkKind; mode: Mode; right: boolean; /** Takes back an earlier mark, because the person changed their mind. */ undo?: true }): void;
}

export interface Saved { /** Full path, for the person's screen only. */ folder: string; files: string[]; /** Gaps still to fill. */ gaps: number; /** Files named in it as failed. */ failed: number }
/** Makes new files (src/files). Never writes over one. */
export interface Saver {
  /** What suits this result, the best first. */
  choices(r: WorkResult): SaveAs[];
  /** Checks the folder again at this moment. `name` has no ending. */
  save(r: WorkResult, as: SaveAs, name: string, /** Another private folder, for results from a mailbox, which has no folder of its own. */ into?: string): Promise<Saved>;
}

/** Jobs kept for next time (src/tasks). */
export interface KeptJobs {
  list(): KeptJob[];
  /** Throws if it holds a label or the name of a file. */
  keep(j: Omit<KeptJob, 'id'>): KeptJob;
  remove(id: string): void;
}

/** What the person says of an answer. */
export const Mark = z.enum(['right', 'missed_something', 'added_something', 'wrong_detail', 'wrong_format']);
export type Mark = z.infer<typeof Mark>;

/** A step with who will do it. */
export interface PlannedStep extends Step {
  who: Helper; /** What Halfdoor would pick. */ suggested: Helper;
  chosen_by: 'person' | 'claude' | 'halfdoor';
  /** The model's score for this kind of work. Missing for code. */ score?: KindScore;
  /** Who else can do it. */ can: Helper[];
  /** For code: what it does, in a sentence. */ says?: string;
  /** The model that does it, where that isn't the main one. */ model?: string;
}
export interface WorkJob {
  job_id: string; source: string; mode: Mode; title: string; /** How many files, if this is a trial. */ trial?: number; results_to: ResultsTo; /** Claude may see how far it is, as the person had chosen when it began. */ shows_progress?: true;
  /** `to_start`: a full run of a private folder, waiting for the person's button. */
  state: 'to_start' | 'running' | 'done' | 'failed' | 'stopped';
  /** Why it failed as a whole. */ error?: ErrorCode;
  steps: PlannedStep[]; /** The step whose answers are the result. */ output: string;
  files: number; /** How many the whole job would have, for a trial. */ all_files?: number; done: number; failed: number; doubtful: number;
  /** Marked by the person, so far. */ marked: Record<string, Mark>;
  /** Answers that are only in memory. They are lost if Halfdoor closes. */ unsaved: boolean;
  /** How often each piece was done again, and the most that is worth it here. */ rounds: Record<string, number>; most_rounds: number;
  /** Only for a job with a step that could look something up. */ online?: WorkOnline;
  /** Where a running job with several models is: its stretch of work, the model that does it, and how many files it has done. */ turn?: { n: number; of: number; model: string; done: number; files: number };
}

/** Jobs with steps, for Halfdoor's own window (src/work). Claude has no way to any of this. Every method throws LwError with a sentence for the person. */
export interface Work {
  /** Newest first. */
  jobs(): WorkJob[];
  /** `step` shows what another step made, such as totals beside letters. Those can't be edited. */
  result(job_id: string, step?: string): WorkResult;
  /** The file behind an answer, with its quotes marked. */
  source(job_id: string, unit_id: string): Promise<{ text: string; marks: { start: number; end: number }[]; /** Text that looks like an instruction to an AI. The model read the file without it, unless `read_whole`. */ left_out: { start: number; end: number }[]; /** Perhaps meant to steer an AI. The model read the file with and without it, and the answers differ. */ unsure: { start: number; end: number }[]; read_whole?: true }>;
  /** Before the job starts. Beats Claude's choice and the suggestion. */
  assign(job_id: string, step: string, who: Helper): void;
  /** What this job may do on the web. `undefined` goes back to the folder's setting. */
  goOnline(job_id: string, choice: OnlineChoice | undefined): void;
  /** The only way a full run of a private folder begins. */
  start(job_id: string): Promise<void>;
  /** A new job with the same steps: a trial on other files, or every file. */
  runAgain(job_id: string, files: number | 'all'): Promise<string>;
  redo(job_id: string, units: string[], note: string, /** Also what was left out as planted text. */ whole?: boolean): Promise<void>;
  /** Whether totals also count files that the model took for another kind. What is made from all files is made again. */
  countOthers(job_id: string, counted: boolean): Promise<void>;
  edit(job_id: string, unit_id: string, n: number, change: { values: Record<string, unknown> } | { text: string }): void;
  /**
   * The person fills in what an earlier step should have found in a file, or says that the file belongs here as it is (no values).
   * What rests on it is made again.
   */
  fill(job_id: string, step: string, unit_id: string, n: number, values: Record<string, unknown>): Promise<void>;
  mark(job_id: string, unit_id: string, mark: Mark): void;
  /** After saving, so that the window stops warning. */
  saved(job_id: string): void;
  stop(job_id: string): void;
  /** Forgets the job and everything it made. */
  discard(job_id: string): void;
}
