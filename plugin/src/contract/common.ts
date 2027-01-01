import { z } from 'zod';

/** Contract version. Bump only for a change that breaks readers. */
export const CONTRACT_VERSION = 1;

export const Mode = z.enum(['open', 'private']);
export type Mode = z.infer<typeof Mode>;

/** Strictest first. "Looser" means a later position in this list. */
export const APPROVAL_LEVELS = ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'] as const;
export const ApprovalLevel = z.enum(APPROVAL_LEVELS);
export type ApprovalLevel = z.infer<typeof ApprovalLevel>;

/** Kinds of detail a private folder can hide. `code` and `other` finds are always hidden, so they are not here. */
export const DETAIL_GROUPS = ['people', 'organisations', 'contact', 'numbers', 'health', 'dates', 'amounts'] as const;
export const DetailGroup = z.enum(DETAIL_GROUPS);
export type DetailGroup = z.infer<typeof DetailGroup>;
/** Hidden unless the person says otherwise. Dates and amounts are extra, because many jobs are about them. */
export const HIDDEN_BY_DEFAULT: readonly DetailGroup[] = ['people', 'organisations', 'contact', 'numbers', 'health'];

export const Naming = z.enum(['hidden', 'shown']);
export type Naming = z.infer<typeof Naming>;

/** Halfdoor's own records that the person can have deleted. Never their files, the settings or the activity log. */
export const RECORD_KINDS = ['received', 'results', 'receipts'] as const;
export const RecordKind = z.enum(RECORD_KINDS);
export type RecordKind = z.infer<typeof RecordKind>;

/** Where a stored piece of text came from. Kept when text is edited or combined. */
export const Origin = z.enum(['source_file', 'local', 'person', 'claude', 'mixed']);
export type Origin = z.infer<typeof Origin>;

/** Two origins combined: unchanged when equal, otherwise `mixed`. */
export const combineOrigins = (...o: Origin[]): Origin =>
  o.length > 0 && o.every(x => x === o[0]) ? o[0]! : 'mixed';

/** Kinds of paperwork that ready-made tasks and hiding presets are grouped by. */
export const TaskField = z.enum(['law', 'accounting', 'health', 'home', 'teaching', 'charity', 'research', 'office']);
export type TaskField = z.infer<typeof TaskField>;
export const TaskId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
/** Where a source's text comes from. */
export const SourceKind = z.enum(['folder', 'mail']);
export type SourceKind = z.infer<typeof SourceKind>;

export const RoleId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const SourceId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const JobId = z.string().regex(/^job_\d+$/);
export const UnitId = z.string().regex(/^u\d+$/);
export const ItemId = z.string().regex(/^item_\d+$/);
export const ReceiptId = z.string().regex(/^rcpt_\d+$/);
/** A draft the person is asked to fill in and save. */
export const CopyId = z.string().regex(/^copy_\d+$/);

/** The only reasons a job, unit or tool call can fail. Safe to show for private folders. */
export const ErrorCode = z.enum([
  'model_offline', 'model_timeout', 'model_error', 'cloud_model_refused',
  'bad_format', 'unreadable_file', 'unsupported_type', 'too_large', 'path_blocked',
  'still_searching', 'unknown_source', 'unknown_job', 'unknown_role', 'bad_schema', 'bad_input', 'nothing_to_do',
  'needs_confirmation', 'private_mode_unavailable', 'floor_stopped',
  'sign_in_needed', 'mail_unavailable',
  'withheld', 'cancelled', 'server_restarted', 'config_invalid', 'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** `with_person`: the results stay with the person. It is the only status such a job ever has for Claude. */
export const JobStatus = z.enum(['queued', 'running', 'waiting_approval', 'done', 'failed', 'cancelled', 'with_person']);
export type JobStatus = z.infer<typeof JobStatus>;

export const Count = z.number().int().nonnegative();

export class LwError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) { super(message); this.name = 'LwError'; this.code = code; }
}
