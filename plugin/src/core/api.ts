/**
 * What the core offers, and the only thing the daemon, MCP layer and tests depend on.
 * Every method throws LwError for an expected failure.
 */
import type { Config, Event, NewEvent, ToolInput, ToolOutput, Work } from '../contract/index.ts';
import type { Job, Reply } from './extract.ts';
import type { Asks } from '../private/asks.ts';
import type { Copies } from '../private/copies.ts';
import type { Desk } from '../private/desk.ts';
import type { Folders } from '../private/folders.ts';
import type { Levels } from '../private/levels.ts';
import type { Secret } from '../private/redact.ts';
import type { FileSaver } from '../files/saver.ts';
import type { Mail } from '../mail/mail.ts';
import type { Records } from './records.ts';
import type { Chat } from '../private/chat.ts';
import type { KeptStore } from '../tasks/kept.ts';
import type { Acts } from '../act/act.ts';
import type { Online } from '../online/online.ts';
import type { Preview } from '../private/preview.ts';
import type { LocalScores } from '../scores/scores.ts';
import type { Steer } from '../private/steer.ts';
import type { View } from './view.ts';

/** Which Claude app is calling, from the MCP handshake. Such as "claude-code". */
export interface Caller { app: string; /** Started by the person on the setup page, and logged as theirs. Only code in the helper can set it. */ person?: true }

export interface Core {
  listSources(c: Caller): Promise<ToolOutput<'list_sources'>>;
  startJob(c: Caller, i: ToolInput<'start_job'>, signal?: AbortSignal): Promise<ToolOutput<'start_job'>>;
  checkJob(c: Caller, i: ToolInput<'check_job'>, signal?: AbortSignal): Promise<ToolOutput<'check_job'>>;
  listScores(): Promise<ToolOutput<'list_scores'>>;
  cancelJob(c: Caller, i: ToolInput<'cancel_job'>): Promise<ToolOutput<'cancel_job'>>;
  floorStatus(): Promise<ToolOutput<'floor_status'>>;
  floorEvents(i: ToolInput<'floor_events'>): Promise<ToolOutput<'floor_events'>>;
  sayStep(c: Caller, i: ToolInput<'say_step'>): Promise<ToolOutput<'say_step'>>;
  getReceipt(c: Caller, i: ToolInput<'get_receipt'>): Promise<ToolOutput<'get_receipt'>>;
  stampCopy(c: Caller, i: ToolInput<'stamp_copy'>): Promise<ToolOutput<'stamp_copy'>>;
  /** Holds a draft for the person to fill in and save. */
  fillNames(c: Caller, i: ToolInput<'fill_names'>): Promise<ToolOutput<'fill_names'>>;
  /** Jobs kept for next time. Missing in tests that don't need them. */
  kept?: KeptStore;
  /** The person's stop button. Cancels every job and refuses new ones until resume(). */
  stopEverything(): Promise<void>;
  resume(): Promise<void>;
  /** True while any job is queued, running or waiting for approval. The daemon uses it to decide when to exit. */
  busy(): boolean;
  /** True while ending the process would lose something: what a label Claude was given, such as [name 3], stands for, or a sign-in kept only in memory. */
  readonly holding?: boolean;
  close(): Promise<void>;
}

/** The core itself, in the background process. The page and the web server need more than Claude's tools do. */
export interface LocalCore extends Core {
  desk: Desk; levels: Levels; copies: Copies; records: Records; mail: Mail; asks: Asks; folders: Folders;
  /** Jobs with steps, for the person's own page. Claude has no way to it. */
  work: Work;
  /** What the local model may do on the web, and what it did. Claude has no way to it. */
  online: Online;
  /** What the local model may do on websites, and what it did. Claude has no way to it. */
  acts: Acts;
  /** Makes new files of what a job made. */
  saver: FileSaver;
  /** What the page shows about a folder's size and reach. */
  about(source: string): { broad: boolean; left_out: string[]; size?: { files: number; counting: boolean; unopened: number; cut: boolean } };
  /** For the person's own page. Claude has no way to it. */
  preview: Preview;
  /** The person's private chat with the local model. Claude has no way to it. */
  chat: Chat;
  /** How well the model is likely to do each kind of work, and the short check. Claude gets only `forClaude`. */
  scores: LocalScores;
  /** The small model that warns about text meant to steer an AI. For the app only. */
  steer: Steer;
  /** `model_off`: the model app did not answer when it was last asked. */
  settings(): { model: string; model_off?: boolean; model_saves?: 'ask' | 'agreed'; /** Where Ollama saved texts earlier. */ saved_at?: string; bypass_minutes: number; max_release_chars: number };
  /** Asks the model app again now, such as after it was updated. */
  askModelAgain(): Promise<void>;
  /** The person cancels one job from the local dashboard. Logged as theirs, not Claude's. */
  cancelForPerson(jobId: string): void;
  /** No new file is begun while this is true. Work of another kind has to look here itself before each step. */
  readonly paused: boolean;
  pause(): void;
  goOn(): void;
  /** The live view inside Claude. */
  view: View;
  /** Called when something needs the person. Set by whoever can show it. */
  onWaiting?: () => void;
}

export interface EventLog {
  append(e: NewEvent): Event;
  read(after: number, limit: number): { events: Event[]; last_seq: number; more: boolean };
  readonly lastSeq: number;
  close(): void;
}

/** A folder after its path was resolved and the person's confirmation was checked. */
export interface ReadySource {
  id: string;
  /** Real path, symlinks resolved. */
  root: string;
  /** As the person wrote it, for its name. */
  path: string;
  mode: 'open' | 'private';
  approval_level: Config['sources'][number]['approval_level'];
  kind: 'folder' | 'mail';
  ready: boolean;
  not_ready_reason?: 'needs_confirmation' | 'path_blocked' | 'sign_in_needed';
  /** A whole home folder, drive or computer. */
  broad: boolean;
  /** Private folders inside this one that are no longer in the settings. They stay closed until the person says otherwise. */
  left_out: string[];
}

export interface SourceFile { /** Relative to root, with "/" separators. */ rel: string; bytes: number; /** Seems to be kept only in the cloud, so reading it would download it. */ away?: true }

export interface ReadOptions extends Pick<Job, 'pages' | 'outline'> { signal?: AbortSignal }

export interface Sources {
  all(): ReadySource[];
  get(id: string): ReadySource;
  /** Readable text files, sorted by name, plus how many were skipped and why. Never follows a link out of root. */
  list(id: string, /** Most milliseconds to wait. Past that, what was found so far, with `counting` true. */ wait?: number):
    Promise<{ files: SourceFile[]; skipped: number; types: Record<string, number>; counting: boolean; /** There were more files than we list. */ cut: boolean }>;
  /** What is known of a folder's size without looking through it. */
  peek(s: ReadySource): { files: number; counting: boolean; unopened: number; cut: boolean } | undefined;
  /** Re-checks the real path at read time. Throws path_blocked, unreadable_file or too_large. */
  read(id: string, rel: string): Promise<string>;
  /** Private details known for certain, such as who a message is from. To hide, on top of what the search finds. */
  known(id: string, rel: string): Secret[];
  /** Who a message is from, for the person only. */
  sender(id: string, rel: string): string | undefined;
  /** The same, and whether any of it was read from a picture. Use this one for anything that could reach Claude: such an answer must wait for the person. */
  readAll(id: string, rel: string, o?: ReadOptions): Promise<Reply>;
}

export interface ModelReply { text: string; /** The answer hit the token limit. */ cut_off: boolean }
/** Something said before the question, such as a file that was handed over. */
export interface Turn { role: 'user' | 'assistant'; content: string }
export interface ModelClient {
  chat(r: { system: string; before?: Turn[]; user: string; schema?: object; max_tokens: number; signal: AbortSignal }): Promise<ModelReply>;
  /** Throws model_offline, or cloud_model_refused when the name would run on someone else's computer. */
  probe(): Promise<{ context_tokens: number; /** False where the model app says that it doesn't have this model. */ installed?: boolean }>;
}
