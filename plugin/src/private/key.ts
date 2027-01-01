/**
 * Every way the detail behind a stand-in was written, so a letter can say "Hana Abara" where an answer
 * said "Abara". numbers.ts gives out the stand-ins. Kept in memory only, like there, because a file
 * could be read by another program running as the person, including Claude Code.
 */
import { clean } from './redact.ts';
import type { Secret } from './redact.ts';
import { standInsIn } from './copies.ts';
import type { Hidden, StandIn } from './types.ts';

const TITLES = new Set('mr mrs ms miss mx dr prof professor sir lady lord sr sra senor senora herr herrn frau mme madame monsieur'.split(' '));
const words = (s: string) => clean(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(w => !TITLES.has(w)) ?? [];
const inside = (a: string[], b: string[]) => a.every(w => b.includes(w));

/**
 * One form to use when all of them are plainly the same: each holds only words of the fullest one.
 * Two people who share a surname are not, so then there is none.
 */
function pick(forms: string[]): string | undefined {
  const all = forms.map(f => ({ f, w: words(f), run: words(f).join('') })).sort((a, b) => b.w.length - a.w.length || b.f.length - a.f.length), most = all[0];
  return most && all.every(x => inside(x.w, most.w) || x.run === most.run) ? most.f : undefined;
}

export interface Key {
  /** Takes in one released answer. Only stand-ins that are in its text count, because Claude has no others. */
  learn(text: string, hidden: Hidden[], secrets: Secret[]): void;
  all(): ReadonlyMap<string, StandIn>;
}

export function createKey(): Key {
  const kept = new Map<string, Set<string>>();
  return {
    learn(text, hidden, secrets) {
      const given = new Set(standInsIn(text));
      for (const h of hidden) {
        if (!given.has(h.label)) continue;
        const forms = kept.get(h.label) ?? new Set();
        kept.set(h.label, forms.add(h.value));
        // The answer may say only "Abara" where the file has the full name.
        const part = words(h.value);
        if (h.label.startsWith('[name ') && part.length) for (const s of secrets) if (s.kind === 'name' && inside(part, words(s.value))) forms.add(s.value);
      }
    },
    all: () => new Map([...kept].map(([label, f]) => { const forms = [...f], value = pick(forms); return [label, { label, forms, ...(value !== undefined && { value }) }] })),
  };
}
