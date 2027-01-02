/** What the Halfdoor window can ask about acting online. Every call needs the page's own token, and a connected terminal is refused. */
import { z } from 'zod';
import { ActChoice } from '../contract/act.ts';
import type { ActTask } from '../contract/act.ts';
import { LwError } from '../contract/common.ts';
import type { Acts, ActSettings } from './act.ts';

export interface PageActs extends ActSettings { tasks: ActTask[] }
const host = z.string().min(1).max(300), id = z.string().max(60), confirm = z.boolean().default(false);
const Body = {
  'acts-choose': z.strictObject({ choice: ActChoice, confirm }),
  'acts-site-add': z.strictObject({ site: z.string().trim().min(1).max(500) }),
  'acts-site-remove': z.strictObject({ host }), 'acts-sign-in': z.strictObject({ host }), 'acts-signed-in': z.strictObject({ host }), 'acts-sign-out': z.strictObject({ host }),
  'acts-forget-forms': z.strictObject({}),
  'acts-start': z.strictObject({ task: z.string().trim().min(1).max(4000), choice: ActChoice.optional(), confirm }),
  'acts-answer': z.strictObject({ id, to: z.enum(['yes', 'no', 'always', 'carry_on', 'finished']), values: z.array(z.string().max(20_000)).max(100).optional() }),
  'acts-stop': z.strictObject({ id }), 'acts-discard': z.strictObject({ id }),
  'acts-clear': z.strictObject({ confirm }),
};

export function createActsPage(acts: Acts) {
  async function run(name: keyof typeof Body, raw: unknown): Promise<object> {
    const read = <T>(s: z.ZodType<T>): T => { const p = s.safeParse(raw); if (!p.success) throw new LwError('bad_input', 'The request could not be read.'); return p.data };
    switch (name) {
      case 'acts-choose': { const b = read(Body[name]); acts.choose(b.choice, b.confirm); break }
      case 'acts-site-add': return { ok: true, site: acts.addSite(read(Body[name]).site) };
      case 'acts-site-remove': await acts.removeSite(read(Body[name]).host); break;
      case 'acts-sign-in': await acts.signIn(read(Body[name]).host); break;
      case 'acts-signed-in': await acts.signedIn(read(Body[name]).host); break;
      case 'acts-sign-out': await acts.signOut(read(Body[name]).host); break;
      case 'acts-forget-forms': read(Body[name]); acts.forgetForms(); break;
      case 'acts-start': { const b = read(Body[name]); return { ok: true, id: acts.start({ task: b.task, confirm: b.confirm, ...(b.choice && { choice: b.choice }) }) } }
      case 'acts-answer': { const b = read(Body[name]); await acts.answer(b.id, b.to, b.values); break }
      case 'acts-stop': acts.stop(read(Body[name]).id); break;
      case 'acts-discard': acts.discard(read(Body[name]).id); break;
      case 'acts-clear': if (!read(Body[name]).confirm) throw new LwError('needs_confirmation', 'A deleted list can\'t be brought back, so this needs your confirmation.'); acts.clear(); break;
    }
    return { ok: true };
  }
  return {
    state: (): PageActs => ({ ...acts.settings(), tasks: acts.tasks().map(t => ({ ...t, did: t.did.slice(-60) })) }),
    waiting: () => acts.waiting().length,
    /** Undefined when the call is not one of these. */
    post: (name: string, raw: unknown): Promise<object> | undefined => Object.hasOwn(Body, name) ? run(name as keyof typeof Body, raw) : undefined,
  };
}
