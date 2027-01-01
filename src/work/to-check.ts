/** Which answers of an open job Claude should look at: the doubtful ones, and a few of the others, because a doubt can be missing where it matters. */
import { createHash } from 'node:crypto';
import type { ResultItem } from '../contract/index.ts';

/** Picked by chance, but the same ones each time it is asked for, so that pages fit together. */
export function toCheck(job_id: string, all: ResultItem[]): ResultItem[] {
  const fine = all.filter(r => !r.doubts?.length), by = (r: ResultItem) => createHash('sha256').update(`${job_id}/${r.item_id}`).digest('hex');
  const some = new Set(fine.map(r => ({ r, k: by(r) })).sort((a, b) => a.k < b.k ? -1 : 1).slice(0, Math.min(10, Math.max(3, Math.ceil(fine.length / 10)))).map(x => x.r));
  return all.filter(r => r.doubts?.length || some.has(r));
}
