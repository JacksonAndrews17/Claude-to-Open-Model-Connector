import { totalmem } from 'node:os';
import { z } from 'zod';
import { WorkKind } from './work.ts';
import { ApprovalLevel, DetailGroup, HIDDEN_BY_DEFAULT, Mode, Naming, SourceId } from './common.ts';

/**
 * One of the person's own words or phrases to hide. Two or more # in a row stand for that many digits, and
 * a * at the end for the rest of the word. Needs two letters or digits, or three #, or it would match too much.
 */
export const PrivateWord = z.string().trim().max(100).refine(w => {
  const s = w.normalize('NFKC'), count = (re: RegExp) => s.match(re)?.join('').length ?? 0;
  return count(/[\p{L}\p{N}]/gu) >= 2 || count(/#{2,}/g) >= 3;
}, 'needs at least two letters or numbers');

/** What Claude may see of a private folder. Showing more takes effect only once the person confirms it on the local page. */
export const Privacy = z.strictObject({
  folder_name: Naming.default('hidden'),
  file_names: Naming.default('hidden'),
  hide: z.array(DetailGroup).max(20).default([...HIDDEN_BY_DEFAULT]),
  words: z.array(PrivateWord).max(1000).default([]),
  /** Passwords, long codes, and anything found to be private without a clear kind. */
  codes: Naming.default('hidden'),
});
export type Privacy = z.infer<typeof Privacy>;

export const MailProvider = z.enum(['google', 'microsoft']);
export type MailProvider = z.infer<typeof MailProvider>;

/** An email address, or a whole domain such as "example.com". */
export const MailMatch = z.string().trim().toLowerCase().max(320).regex(/^(?:[^\s@<>",;:(){}\\]+@)?[^\s@<>",;:(){}\\]+\.[^\s@<>",;:(){}\\]+$/, 'needs to be an email address or a domain such as example.com');

/** One mailbox, and how much of it Halfdoor may read. Nothing is read until the person confirms exactly this on the local page. */
export const MailScope = z.strictObject({
  provider: MailProvider,
  address: z.string().trim().toLowerCase().min(3).max(320),
  /** `details` leaves the text of messages out: only sender, recipients, date and subject are read. */
  read: z.enum(['full', 'details']).default('full'),
  folders: z.array(z.strictObject({ id: z.string().min(1).max(512), name: z.string().max(200) })).max(50).default([]),
  days: z.number().int().min(1).max(3650).default(30),
  /** The newest messages first, up to this many. */
  most: z.number().int().min(1).max(500).default(100),
  /** When not empty, only messages to or from these. */
  only: z.array(MailMatch).max(200).default([]),
  /** Messages to or from these are never read. Wins over `only`. */
  never: z.array(MailMatch).max(200).default([]),
});
export type MailScope = z.infer<typeof MailScope>;
/** Stands where a folder has its path. */
export const mailPath = (m: Pick<MailScope, 'provider' | 'address'>) => `mail:${m.provider}:${m.address}`;

/** The app registration Halfdoor signs in with. Neither value is a secret in an app people install. */
const MailApp = z.strictObject({ client_id: z.string().min(1).max(300), client_secret: z.string().min(1).max(300).optional() });
export type MailApp = z.infer<typeof MailApp>;

export const SourceConfig = z.strictObject({
  id: SourceId,
  path: z.string().min(1),
  mode: Mode.default('private'),
  approval_level: ApprovalLevel.default('ask_every'),
  privacy: Privacy.optional(),
  mail: MailScope.optional(),
})
  .refine(s => s.mail ? s.path === mailPath(s.mail) : !s.path.startsWith('mail:'), { path: ['mail'], message: 'does not match "path"' })
  // A mailbox is always private: most of what is in it was written by other people.
  .transform(s => s.mail ? { ...s, mode: 'private' as const } : s);
export type SourceConfig = z.infer<typeof SourceConfig>;

/** Two at once is quicker, and took more memory in our tests. So with 16 GB of memory or less it starts at one. */
export const atOnceFor = (memory = totalmem()): number => memory <= 17.5e9 ? 1 : 2;

/** ~/.halfdoor/config.json. See docs/CONTRACT.md for what each field means. */
export const Config = z.strictObject({
  model: z.strictObject({
    base_url: z.url(),
    name: z.string().min(1).max(200),
    /** Files read at the same time. Left out, it depends on this computer's memory. */
    max_parallel: z.number().int().min(1).max(16).default(() => atOnceFor()),
    timeout_seconds: z.number().int().min(5).max(290).default(240),
    /** Tokens one request may use, prompt and answer together. Left out, the server asks the model app, then assumes 4096. */
    context_tokens: z.number().int().min(1024).max(1_000_000).optional(),
    /** A model server elsewhere on the home network. Off unless the person turns it on. */
    allow_local_network: z.boolean().default(false),
    /** Other models in the same app for single kinds of steps. The main one does the rest, and alone finds private details. */
    team: z.partialRecord(WorkKind, z.string().min(1).max(200)).optional(),
  }),
  sources: z.array(SourceConfig).default([]),
  /** The person's own words to hide in every private folder. */
  words_everywhere: z.array(PrivateWord).max(1000).default([]),
  approval: z.strictObject({
    expires_minutes: z.number().int().min(1).max(10_080).default(60),
    max_release_chars: z.number().int().min(100).max(60_000).default(4000),
    bypass_minutes: z.number().int().min(1).max(480).default(30),
  }).prefault({}),
  attribution: z.strictObject({
    pull_requests: z.enum(['visible', 'off']).default('visible'),
    documents: z.enum(['visible', 'properties', 'log_only']).default('properties'),
  }).prefault({}),
  output_folder: z.string().min(1).optional(),
  /** Someone's own app registrations, used instead of Halfdoor's. */
  mail_apps: z.strictObject({ google: MailApp.optional(), microsoft: MailApp.optional() }).optional(),
});
export type Config = z.infer<typeof Config>;
