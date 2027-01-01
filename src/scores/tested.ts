/**
 * What we measured before release, on invented files. Add a line only for a run that is written up in the wiki, with its wrong
 * answers counted. Exact names in Ollama only: the same model in another app can be packed differently.
 */
import type { WorkKind } from '../contract/index.ts';

export interface Tested { model: string; kind: WorkKind; right: number; of: number; when: string; /** What it was tried on, for the person. */ on: string }
const CONTRACTS = '40 short invented contracts: which clauses allow ending early';
/** wiki/stage-0.md, "Speed". The 2B was run twice, and this is the lower of the two. */
export const TESTED: readonly Tested[] = [
  { model: 'qwen3.5:2b', kind: 'judge', right: 20, of: 40, when: '2027-01-01', on: CONTRACTS },
  { model: 'qwen3.5:4b', kind: 'judge', right: 33, of: 40, when: '2027-01-01', on: CONTRACTS },
  { model: 'qwen3.5:9b', kind: 'judge', right: 38, of: 40, when: '2026-12-31', on: CONTRACTS },
];
