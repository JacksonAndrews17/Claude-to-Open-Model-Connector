/**
 * The event log: one JSON object per line, append-only, `seq` rising by exactly 1.
 *
 * Events hold counts, sizes, times and IDs. They never hold file contents, file names
 * (real ones, in either mode), instructions, error text or result text. The only free
 * text is `label` and `text`, which Claude wrote and which pass through the fixed
 * redaction patterns first. Every object is strict, so an extra field is an error.
 */
import { z } from 'zod';
import {
  ApprovalLevel, CONTRACT_VERSION, CopyId, Count, ErrorCode, ItemId, JobId, Mode, ReceiptId, RecordKind, RoleId, SourceId, UnitId,
} from './common.ts';

const model = z.string().max(200);
const Local = z.strictObject({ kind: z.literal('local'), id: z.string().max(48), role: RoleId, model });
const Claude = z.strictObject({ kind: z.literal('claude'), id: z.string().max(64) });
/** `from`: a button in the live view inside Claude. That call passes through the Claude app, so it is no proof of who pressed. */
const Person = z.strictObject({ kind: z.literal('person'), from: z.literal('view').optional() });
const Server = z.strictObject({ kind: z.literal('server') });
export const Actor = z.discriminatedUnion('kind', [Local, Claude, Person, Server]);
export type Actor = z.infer<typeof Actor>;

const Unit = z.strictObject({ id: UnitId, index: z.number().int().positive(), of: z.number().int().positive() });
const Item = z.strictObject({ id: ItemId, unit_id: UnitId, chars: Count });
/** No size: Claude writes the instruction, so an answer's length could be made to carry a private fact. */
const HeldItem = z.strictObject({ id: ItemId, unit_id: UnitId });
const Totals = z.strictObject({ done: Count, failed: Count, cancelled: Count });

const base = { v: z.literal(CONTRACT_VERSION), seq: z.number().int().positive(), ts: z.iso.datetime() };
const job = { job_id: JobId, mode: Mode };
const ev = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.strictObject({ ...base, type: z.literal(type), ...shape });

const gate = { ...job, item: Item };

export const Event = z.discriminatedUnion('type', [
  // Job. `skipped` counts files the server could not queue, such as unsupported types.
  ev('job.queued', {
    // The person, for the practice job on the setup page.
    ...job, actor: z.discriminatedUnion('kind', [Claude, Person]), source_id: SourceId, role: RoleId, label: z.string().max(120),
    units: Count, skipped: Count, approval_level: ApprovalLevel.optional(),
  }),
  /** A job whose results stay with the person. Nothing more is ever logged about it: not its start, its end, its failures or its size. */
  ev('job.with_person', { ...job, actor: z.discriminatedUnion('kind', [Claude, Person]), source_id: SourceId, label: z.string().max(120) }),
  ev('job.started', { ...job, actor: Server }),
  ev('job.done', { ...job, actor: Server, totals: Totals }),
  ev('job.failed', { ...job, actor: Server, totals: Totals, error_code: ErrorCode }),
  ev('job.cancelled', { ...job, actor: z.discriminatedUnion('kind', [Claude, Person, Server]), totals: Totals }),

  // Unit. One unit is one file, or one chunk of a long file.
  ev('unit.queued', { ...job, actor: Server, unit: Unit }),
  ev('unit.started', { ...job, actor: Local, unit: Unit, metrics: z.strictObject({ chars_in: Count }) }),
  ev('unit.done', { ...job, actor: Local, unit: Unit, metrics: z.strictObject({ chars_in: Count, chars_out: Count.optional(), ms: Count.optional() }) }),
  ev('unit.retried', { ...job, actor: Local, unit: Unit, error_code: ErrorCode }),
  ev('unit.failed', { ...job, actor: Local, unit: Unit, error_code: ErrorCode, metrics: z.strictObject({ ms: Count.optional() }) }),

  // Approval. Private folders only.
  ev('gate.waiting', { ...job, item: HeldItem, actor: Server }),
  ev('gate.approved', { ...gate, actor: Person }),
  ev('gate.edited', { ...gate, actor: Person }),
  ev('gate.rejected', { ...job, item: HeldItem, actor: Person }),
  ev('gate.expired', { ...job, item: HeldItem, actor: Server }),
  ev('gate.auto_released', { ...gate, actor: Server, approval_level: ApprovalLevel }),
  ev('gate.level_changed', {
    actor: z.discriminatedUnion('kind', [Person, Server]), source_id: SourceId,
    from: ApprovalLevel, to: ApprovalLevel, ends_at: z.iso.datetime().optional(),
  }),

  /** Which setting, and nothing more. A change to the person's own words is logged as `hide`, so nobody learns there is a list. */
  ev('gate.privacy_changed', {
    actor: Person, source_id: SourceId, setting: z.enum(['folder_name', 'file_names', 'hide']),
  }),

  /** A folder was made open or private. `mode` is the new one. The server is the actor when an edit to the settings file did it, which can only make a folder private. */
  ev('gate.mode_changed', { actor: z.discriminatedUnion('kind', [Person, Server]), source_id: SourceId, mode: Mode }),

  /** The person connected a mailbox, changed what may be read in it, or disconnected it. Never says whose, or what changed. */
  ev('mail.changed', { actor: Person, source_id: SourceId, change: z.enum(['connected', 'signed_in', 'signed_out', 'reading', 'disconnected']) }),
  /** The person added or removed a folder on the approval page. Its name and place are not here. */
  ev('folder.added', { actor: Person, source_id: SourceId }),
  ev('folder.removed', { actor: Person, source_id: SourceId }),
  // A draft waiting to get its real details back, on this computer. Never its title, size or place.
  ev('copy.waiting', { source_id: SourceId, copy_id: CopyId, actor: Server }),
  ev('copy.saved', { source_id: SourceId, copy_id: CopyId, actor: Person }),
  ev('copy.discarded', { source_id: SourceId, copy_id: CopyId, actor: z.discriminatedUnion('kind', [Person, Server]) }),

  // Claude. Only what this server saw. `floor_status` and `floor_events` are never logged,
  // because a dashboard polling them would fill the log with its own reads.
  ev('claude.called', { actor: Claude, tool: z.string().max(64), job_id: JobId.optional() }),
  ev('claude.received', { actor: Claude, tool: z.string().max(64), job_id: JobId, mode: Mode, items: Count, chars: Count }),
  ev('claude.step', { actor: Claude, text: z.string().max(240), job_id: JobId.optional() }),

  // Records.
  ev('receipt.created', { actor: Server, job_id: JobId, receipt_id: ReceiptId }),
  ev('file.stamped', { actor: Server, receipt_id: ReceiptId, setting: z.enum(['visible', 'properties', 'log_only']), format: z.string().max(16) }),
  /** Halfdoor's own old records were deleted, or the rule for that changed. Counts only. `before` is the cut-off. */
  ev('records.deleted', {
    actor: z.discriminatedUnion('kind', [Person, Server]), before: z.iso.datetime(), kinds: z.array(RecordKind).max(3),
    counts: z.strictObject({ received: Count, results: Count, receipts: Count }),
  }),
  ev('records.rule_changed', { actor: Person, mode: z.enum(['off', 'ask', 'auto']), keep_days: z.number().int().min(1).max(3650), kinds: z.array(RecordKind).max(3) }),

  // System. `server.*` and `floor.*` are additions to the brief: without them a reader
  // cannot tell why running units vanished, or that everything is on hold.
  ev('model.online', { actor: Server, model, max_parallel: z.number().int().positive() }),
  ev('model.offline', { actor: Server, model, error_code: ErrorCode }),
  ev('server.started', { actor: Server, version: z.string().max(32) }),
  ev('floor.stopped', { actor: Person }),
  ev('floor.resumed', { actor: Person }),
  /** No new file is begun until `floor.went_on`, or until everything is stopped or work is allowed again. */
  ev('floor.paused', { actor: Person }),
  ev('floor.went_on', { actor: Person }),
]).superRefine((e, ctx) => {
  if (!('mode' in e) || e.mode !== 'private') return;
  const say = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (e.type === 'unit.done' && (e.metrics.chars_out !== undefined || e.metrics.ms !== undefined)) say('private unit.done must not say how long the answer was or took');
  if (e.type === 'unit.failed' && e.metrics.ms !== undefined) say('private unit.failed must not say how long it took');
  if ((e.type === 'unit.failed' || e.type === 'unit.retried') && e.error_code !== 'withheld' && e.error_code !== 'model_offline') say('private unit errors must be "withheld"');
});
export type Event = z.infer<typeof Event>;
export type EventType = Event['type'];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** What callers hand to the log. The log adds `v`, `seq` and `ts`. */
export type NewEvent = DistributiveOmit<Event, 'v' | 'seq' | 'ts'>;

export const parseEvent = (line: string): Event => Event.parse(JSON.parse(line));
