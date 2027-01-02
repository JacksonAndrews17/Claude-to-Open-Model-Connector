/**
 * What a local model may do on the web. It starts off, and only the person changes it, in Halfdoor's own window.
 * Claude can mark a step that would be better with a look at the web, and nothing more. Everything here is person only.
 */
import { z } from 'zod';

/**
 * Strict to relaxed. off: nothing goes out. ask_each: the person sees the exact words before each one is sent.
 * ask_if_private: only words that look private wait. allow: everything goes, and is still written down.
 */
export const ONLINE_LEVELS = ['off', 'ask_each', 'ask_if_private', 'allow'] as const;
export const OnlineLevel = z.enum(ONLINE_LEVELS);
export type OnlineLevel = z.infer<typeof OnlineLevel>;

export const OnlineChoice = z.strictObject({
  level: OnlineLevel,
  /** The model may open an address it wrote itself. An address can carry words out, and it goes to whoever owns it. */
  own_addresses: z.boolean().default(false),
  /** Those addresses may also lead to this computer and the home network, such as a router. Nothing without own_addresses. */
  home_network: z.boolean().default(false),
});
export type OnlineChoice = z.infer<typeof OnlineChoice>;
export const OFFLINE: OnlineChoice = { level: 'off', own_addresses: false, home_network: false };

/** True when `to` allows anything that `from` does not. */
export function looserOnline(from: OnlineChoice, to: OnlineChoice): boolean {
  if (to.level === 'off') return false;
  const was = from.level === 'off' ? OFFLINE : from, own = (c: OnlineChoice) => c.own_addresses, net = (c: OnlineChoice) => c.own_addresses && c.home_network;
  return ONLINE_LEVELS.indexOf(to.level) > ONLINE_LEVELS.indexOf(was.level) || (own(to) && !own(was)) || (net(to) && !net(was));
}

/** Who does the searching: a company that needs no account, one that needs the person's key, or a SearXNG server of their own. */
export const SearchPick = z.strictObject({ service: z.enum(['parallel', 'brave', 'own']), /** Of their own server. */ address: z.string().max(500).optional(), /** Goes in and never comes out again. */ key: z.string().max(400).optional() });
export type SearchPick = z.infer<typeof SearchPick>;
/** Nothing is chosen until the person picks. */
export interface SearchState { service?: SearchPick['service']; /** As the person is told. */ name?: string; address?: string; has_key: boolean; /** It is still there after a restart. */ key_kept: boolean }

/** search: words for the search service. page: an address the model wrote. result: a page that a search found. */
export type OnlineKind = 'search' | 'page' | 'result';
/** Why words look as if they should stay here. */
export type OnlineWarning = 'private_detail' | 'from_file' | 'long_code' | 'carries_words' | 'not_checked';
/** Words that wait for the person. */
export interface OnlineAsk {
  id: string; job_id: string; /** Real name. */ file: string; kind: 'search' | 'page'; words: string;
  warnings: OnlineWarning[]; /** Parts of the words that look private. */ private: string[];
}
/** One thing that went out. Written down before it is sent. */
export interface OnlineLine {
  ts: string; job_id: string; source: string; title: string; file: string; kind: OnlineKind; words: string; /** The company or site that got it. */ to: string;
  /** asked: the person said yes to these words. allowed: their setting let it through. */ by: 'asked' | 'allowed'; warnings: OnlineWarning[];
}
/** The web side of one job, for the window. */
export interface WorkOnline { /** What counts now. */ choice: OnlineChoice; /** Chosen for this job only. */ own: boolean; /** The folder's own setting. */ folder: OnlineChoice; waiting: OnlineAsk[]; looked: OnlineLine[] }
