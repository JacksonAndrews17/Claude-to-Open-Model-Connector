import { z } from 'zod';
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
});
export type Privacy = z.infer<typeof Privacy>;

export const SourceConfig = z.strictObject({
  id: SourceId,
  path: z.string().min(1),
  mode: Mode.default('private'),
  approval_level: ApprovalLevel.default('ask_every'),
  privacy: Privacy.optional(),
});
export type SourceConfig = z.infer<typeof SourceConfig>;

/** ~/.halfdoor/config.json. See docs/CONTRACT.md for what each field means. */
export const Config = z.strictObject({
  model: z.strictObject({
    base_url: z.url(),
    name: z.string().min(1).max(200),
    max_parallel: z.number().int().min(1).max(16).default(2),
    timeout_seconds: z.number().int().min(5).max(290).default(240),
    /** Tokens one request may use, prompt and answer together. Left out, the server asks the model app, then assumes 4096. */
    context_tokens: z.number().int().min(1024).max(1_000_000).optional(),
    /** A model server elsewhere on the home network. Off unless the person turns it on. */
    allow_local_network: z.boolean().default(false),
  }),
  sources: z.array(SourceConfig).default([]),
  /** The person's own words to hide in every private folder. */
  words_everywhere: z.array(PrivateWord).max(1000).default([]),
  approval: z.strictObject({
    expires_minutes: z.number().int().min(1).max(1440).default(60),
    max_release_chars: z.number().int().min(100).max(60_000).default(4000),
    bypass_minutes: z.number().int().min(1).max(480).default(30),
  }).prefault({}),
  attribution: z.strictObject({
    pull_requests: z.enum(['visible', 'off']).default('visible'),
    documents: z.enum(['visible', 'properties', 'log_only']).default('properties'),
  }).prefault({}),
  output_folder: z.string().min(1).optional(),
});
export type Config = z.infer<typeof Config>;
