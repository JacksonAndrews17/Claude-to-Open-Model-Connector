/**
 * What we measured before release, on invented files. Add a line only for a run that is written up in the wiki, with its wrong
 * answers counted. Exact names in Ollama only: the same model in another app can be packed differently.
 *
 * One line for each model and kind, so a newer run takes the place of the older one. Count in the unit of our pass marks, such as
 * fields for copying and texts without a fault for writing.
 */
import type { WorkKind } from '../contract/index.ts';

export interface Tested { model: string; kind: WorkKind; right: number; of: number; when: string; /** For `check`: right answers it didn't accept. One figure for all answers would hide them. */ doubted_right?: { doubted: number; of: number }; /** And wrong ones it caught. */ caught_wrong?: { caught: number; of: number }; /** The version of Halfdoor that was tested, because its wording is part of the result. Left out for runs from before there were steps. */ halfdoor?: string; /** The start of the model's fingerprint in Ollama (`ollama list`). Then the line is only about those files, and a model changed under the same name doesn't get it. Give it for every new run. */ digest?: string; /** What it was tried on, for the person. */ on: string }
const CONTRACTS = '40 short invented contracts: which clauses allow ending early';
/** wiki/stage-0.md, "Speed". The 2B was run twice, and this is the lower of the two. */
export const TESTED: readonly Tested[] = [
  { model: 'qwen3.5:2b', kind: 'judge', right: 20, of: 40, when: '2027-01-01', on: CONTRACTS },
  { model: 'qwen3.5:4b', kind: 'judge', right: 33, of: 40, when: '2027-01-01', on: CONTRACTS },
  { model: 'qwen3.5:9b', kind: 'judge', right: 38, of: 40, when: '2026-12-31', on: CONTRACTS },
];
