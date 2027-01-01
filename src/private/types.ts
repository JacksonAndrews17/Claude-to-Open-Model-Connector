/** What the approval page and the private-mode code agree on. Everything here stays on this computer. */
import type { ApprovalLevel, DetailGroup, ErrorCode, Mode, Privacy, SourceKind } from '../contract/index.ts';
import type { MailState } from '../mail/mail.ts';

export type Kind = 'name' | 'organisation' | 'address' | 'email' | 'phone' | 'account' | 'id' | 'number' | 'link' | 'health' | 'code' | 'other'
  // Found only when the person asked for them. `hidden` is one of the person's own words.
  | 'date' | 'amount' | 'hidden';

/** Why an item needs a person's eyes. Any one of these holds it at `ask_if_flagged`. */
export type Flag =
  | 'private_detail'   // a fixed pattern or the Redactor found something, now hidden
  | 'free_text'        // free writing where a short, fixed answer was expected
  | 'left_visible'     // a detail was found and shown, because the person switched off hiding that kind
  | 'checker_failed'   // the Checker says the file does not support the answer
  | 'too_long'         // over the size limit
  | 'check_incomplete'; // a check could not run, so nothing is known about it

export interface Hidden { /** What Claude sees instead, such as "[name 1]". */ label: string; value: string }

export interface PageItem {
  /** Such as "job_7/item_12". */
  key: string;
  /** Real file name. Shown on the page only. */
  file: string;
  /** What Claude calls the file: "file_012", or its real name if the person chose to show names. */
  alias: string;
  part?: string;
  /** Exactly what Claude will receive if approved. */
  text: string;
  /** Sent back with a decision, so only the text that was on screen can be approved. */
  hash: string;
  /** True when `text` is a JSON list and must stay one after an edit. */
  structured: boolean;
  flags: Flag[];
  hidden: Hidden[];
  /** Kinds of detail found in this answer and left visible, because the person chose that. */
  left_visible: DetailGroup[];
  expires_at: string;
}

export interface PageJob {
  job_id: string; label: string; instruction: string; source: string; level: ApprovalLevel;
  /** More results may still arrive. */
  running: boolean;
  /** The person pressed "Approve the rest of this job". */
  rest_approved: boolean;
  released: number; withheld: number; items: PageItem[];
  /** Files that gave no answer. Claude is told only that they failed. */
  failures: { file: string; code: ErrorCode }[];
}

export interface PageFolder {
  source: string; kind: SourceKind; path: string; mode: Mode; level: ApprovalLevel;
  bypass_ends_at?: string;
  /** What the settings file asks for but nobody has confirmed. It has no effect until confirmed here. */
  asked_for?: { mode: Mode; level: ApprovalLevel };
  /** In force now. */
  privacy: Privacy;
  /** The settings file asks to show Claude more than the person confirmed. That has no effect. */
  privacy_file_looser: boolean;
  /** Other ways Claude may be able to open this folder. */
  warnings: string[];
}

export interface PageState {
  server_time: string; stopped: boolean; model: string;
  approval: { bypass_minutes: number; max_release_chars: number };
  jobs: PageJob[]; folders: PageFolder[];
  /** Mailboxes, which are in `folders` too. */
  mail?: MailState;
}

export interface PageSource { text: string; marks: { start: number; end: number; kind: 'private' | 'quoted' }[] }

/** One line of received.jsonl: what Claude actually got. */
export interface Received { ts: string; /** Missing when Claude listed the folders and was shown names. */ job_id?: string; mode: Mode; chars: number; results: unknown[] }

/*
 * HTTP API of the approval page. JSON both ways. Every call except the first two needs the
 * header `x-lw-token`. Errors: {"error": {"code", "message"}} with a plain-English message.
 *
 *   POST /api/session       {code}                    -> {token}   code comes from the address, works once
 *   POST /api/reopen        {}                        -> {ok}      opens a fresh page in the browser
 *   GET  /api/state                                   -> PageState
 *   GET  /api/source?item=job_7/item_12               -> PageSource
 *   GET  /api/received                                -> {entries: Received[]}   newest first, last 200
 *   POST /api/approve       {items: [{key, hash}]}    -> {ok}      all or nothing
 *   POST /api/approve-rest  {job_id, items: [{key, hash}]} -> {ok} those, plus everything still to come in the job
 *   POST /api/edit          {key, hash, text}         -> {ok}      saves and releases `text`
 *   POST /api/reject        {key}                     -> {ok}
 *   POST /api/level         {source, level, confirm, minutes?} -> {ok}   looser needs confirm: true
 *   POST /api/mode          {source, mode, confirm}   -> {ok}      private to open needs confirm: true
 *   POST /api/privacy       {source, change, confirm} -> {ok}      change: any of folder_name, file_names, hide, words.
 *                                                             A list replaces the old one. Showing more needs confirm: true
 *   GET  /api/mail-folders?source=mail-1              -> {folders: {id, name}[]}   asks the mail service, so it can take a few seconds
 *   POST /api/mail-connect  {provider, read?, keep, source?} -> {ok}  opens the company's sign-in page. `source` signs in again. Watch `mail` in the state
 *   POST /api/mail-cancel   {}                        -> {ok}      gives up waiting for a sign-in, or clears its `problem`
 *   POST /api/mail-choose   {source, change, confirm} -> {ok}      change: any of read, folders, days, most, only, never. Reading more, and the
 *                                                             first choice, need confirm: true. read can only go from full to details here
 *   POST /api/mail-signout  {source}                  -> {ok}
 *   POST /api/mail-disconnect {source}                -> {ok}      signs out and forgets the mailbox's settings
 *   POST /api/stop          {}                        -> {ok}
 *   POST /api/resume        {}                        -> {ok}
 */
