/**
 * What a local model may do on websites. All of it starts off, and only the person changes it, in Halfdoor's own window.
 * Nothing here answers Claude.
 */
import { z } from 'zod';

/**
 * Strict to relaxed. ask_each: the person sees every field and where it goes before anything is typed.
 * ask_if_unsure: only what is new, looks private or can't be read for certain waits. allow: it goes ahead.
 * At no level does Halfdoor press a button that binds the person, or one whose meaning it can't tell.
 */
export const ACT_LEVELS = ['off', 'ask_each', 'ask_if_unsure', 'allow'] as const;
export const ActLevel = z.enum(ACT_LEVELS);
export type ActLevel = z.infer<typeof ActLevel>;

export const ActChoice = z.strictObject({
  /** Only sites the person named, or any. */ sites: z.enum(['named', 'any']),
  /** It may use sites the person signed in to. */ sign_in: z.boolean(),
  forms: ActLevel, messages: ActLevel,
  /** It may fill a basket and an order form. The person always places the order. */ orders: z.boolean(),
  home_network: z.boolean(),
  /** Up to 200 steps instead of 40. */ long: z.boolean(),
});
export type ActChoice = z.infer<typeof ActChoice>;
export const NO_ACTS: ActChoice = { sites: 'named', sign_in: false, forms: 'off', messages: 'off', orders: false, home_network: false, long: false };

/** True when `to` allows anything that `from` does not. */
export const looserActs = (from: ActChoice, to: ActChoice): boolean =>
  (['forms', 'messages'] as const).some(k => ACT_LEVELS.indexOf(to[k]) > ACT_LEVELS.indexOf(from[k]))
  || (['sign_in', 'orders', 'home_network', 'long'] as const).some(k => to[k] && !from[k]) || (to.sites === 'any' && from.sites === 'named');

/** A site the person named. It covers the names below it, such as mail.example.com for example.com. */
export interface ActSite { host: string; /** Where it opens. */ start: string; /** The person said they signed in. */ signed_in?: string }

export type ActWarning =
  | 'new_form' | 'private_detail' | 'from_file' | 'long_code' | 'not_checked'
  /** The value stands only in the page, not in the task. A page can plant it. */ | 'from_page'
  /** It was read on another site. */ | 'from_other_site'
  /** The form says it sends to another site. */ | 'goes_elsewhere'
  /** What the button does is not certain. */ | 'unclear' | 'unread_part' | 'address'
  /** The person named this site nowhere. The model came to it by itself, or a page sent it. */ | 'unnamed_site';
export interface ActField { label: string; value: string; /** Parts that look private. */ private: string[]; warnings: ActWarning[]; /** The page had filled it in. It goes along, and can't be changed here. */ by_page?: true }
/** Something that waits for the person. */
export interface ActAsk {
  id: string; task_id: string; kind: 'form' | 'message' | 'address' | 'sign_in' | 'hand_over';
  site: string; /** For a sign-in: the person had signed in, and the site no longer knows them. */ again?: true; /** The sites it goes to, if not only that one. */ to: string[];
  /** The words on the button. */ button?: string; fields: ActField[]; warnings: ActWarning[];
  /** For a hand-over: why the person does the rest. */ why?: 'buys' | 'agrees' | 'secret';
  /** What is left for the person to fill in or tick. */ left: string[];
}
export type ActDid = 'opened' | 'filled' | 'pressed' | 'sent' | 'handed_over' | 'signed_in' | 'not_allowed';
/** One thing done. Written down before it is done. */
export interface ActLine { ts: string; task_id: string; task: string; /** The file it was for. */ about?: string; did: ActDid; site: string; words: string; fields?: { label: string; value: string }[]; /** asked: the person said yes to exactly this. */ by: 'asked' | 'allowed' }
export type ActState = /** Others go first. */ 'queued' | 'working' | 'waiting' | 'handed_over' | 'done' | 'stuck' | 'stopped' | 'failed';
export interface ActTask {
  id: string; task: string; /** For a task made from a job's results: which job, and which of its files. */ group?: string; about?: string; state: ActState; choice: ActChoice; /** Where the browser is. */ site?: string; asks: ActAsk[]; did: ActLine[];
  /** The model's own words, which may be wrong. What was done is in `did`. */ answer?: string; /** Why it ended, or what it waits for, in a sentence. */ note?: string; /** Sites with text that looks like an instruction to an AI. */ steered?: string[];
}
/** Tasks made from the results of one job, one for each file or one for all of them. */
export interface ActGroup { id: string; title: string; total: number; queued: number; done: number; /** Files whose task did not come to an end. */ trouble: string[] }
