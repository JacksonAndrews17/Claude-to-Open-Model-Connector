/**
 * Turns a job's results into the facts a task on websites works with. Each file's task gets that file's results and
 * nothing of the others, so a file that talks the model round can at most give away itself.
 */
import type { WorkDocument, WorkResult, WorkRow } from '../contract/index.ts';

export interface FactsPart { about?: string; facts: string }
const shown = (v: unknown): string => v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/** `units` names the ones to use, a whole piece or one row of it as `piece#row`. `together` makes one task of them all. */
export function factsOf(r: WorkResult, units: string[] | undefined, together: boolean): FactsPart[] {
  const want = units && new Set(units), made: (WorkRow | WorkDocument)[] = r.rows.length ? r.rows : r.documents, by = new Map<string, { about: string; texts: string[] }>();
  for (const x of made) {
    // Results from all files together have one piece, and each row may still come from its own file.
    const key = x.file ?? `${x.unit_id}/${x.n}`;
    if (want && !want.has(x.unit_id) && !want.has(`${x.unit_id}#${x.n}`)) continue;
    const text = 'values' in x ? r.columns.map(c => [c.title, shown(x.values[c.key])] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n') : x.text;
    if (!text.trim()) continue;
    const had = by.get(key) ?? { about: x.file ?? ('title' in x ? x.title : `Row ${x.n + 1}`), texts: [] };
    had.texts.push(text); by.set(key, had);
  }
  const all = [...by.values()].map(({ about, texts }) => ({ about, facts: texts.join('\n\n') }));
  return together ? all.length ? [{ facts: all.map(x => `From ${x.about}\n${x.facts}`).join('\n\n') }] : [] : all;
}
