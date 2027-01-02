/**
 * New versions, help for the person, and deleting everything, for the Halfdoor app. Only the person gets here: every call needs the
 * page's own token, a connected terminal is refused, and nothing in this file answers Claude.
 */
import { lstatSync } from 'node:fs';
import { z } from 'zod';
import { LwError } from '../contract/common.ts';
import type { Event } from '../contract/index.ts';
import { practicePath, removeLetters } from '../guide/practice.ts';
import type { Mail } from '../mail/mail.ts';
import { openInBrowser } from './browser.ts';
import { readChoices } from './choices.ts';
import { eraseFiles, measure } from './erase.ts';
import type { AppInstaller } from './install.ts';
import type { News } from './news.ts';
import { specialistFiles } from './specialist-files.ts';
import { ISSUES, SUPPORT_EMAIL, supportText } from './support.ts';
import type { PageErased, PageKeeps, PageModels, PageNews, PageState } from './types.ts';

const MAIL_MS = 10_000;
const Erase = z.strictObject({ models: z.array(z.string().max(200)).max(10).default([]), confirm: z.boolean().default(false) });
const Nothing = z.strictObject({});
const there = (path: string) => { try { lstatSync(path); return true } catch { return false } };

export interface CareOptions {
  home: string; version: string; news: News; app: AppInstaller; mail?: Mail;
  models?: { state(): Promise<PageModels>; /** From Ollama, for good. */ remove(name: string): Promise<void> };
  /** Claude Code was told to stay out of a folder. */ blocked?: () => boolean;
  /** Takes the key for a search company out of the system's own key store. */ forgetKey?: () => void;
  /** Ends every job and lets go of the files in the data folder. */ shut(): Promise<void>;
  /** Everything is deleted and the person's screen knows. The helper ends. */ ended(): void;
  openSite?: (url: string) => void; now?: () => number; /** For tests. */ userHome?: string;
}
export interface Care {
  news(): PageNews & { ask?: true };
  /** Undefined when the call is not one of these. */
  get(name: string, state: () => Promise<PageState>, events: () => Event[]): Promise<object> | undefined;
  post(name: string, raw: unknown): Promise<object> | undefined;
  /** Set once everything was deleted. Nothing else may be answered after that. */
  readonly over: boolean;
  ended(): void;
  close(): void;
}

export function createCare(o: CareOptions): Care {
  const { home, news, app, now = Date.now, openSite = openInBrowser } = o, practice = practicePath(o.userHome);
  let over = false;

  async function keeps(state: PageState): Promise<PageKeeps> {
    const models = await o.models?.state().catch(() => undefined), mailboxes = state.folders.filter(f => f.kind === 'mail').length;
    return {
      ...measure(home), mailboxes, folders: state.folders.filter(f => f.kind !== 'mail' && f.source !== 'practice').length,
      app: app.installed(), practice: there(practice), blocked: !!o.blocked?.(),
      models: (models?.offers ?? []).filter(m => m.installed).map(({ name, title, gb }) => ({ name, title, gb })),
    };
  }

  async function erase(models: string[]): Promise<PageErased> {
    const out: PageErased = { ok: true, files: false, linked: false, window: false, models: [], outlook: false, mail: false, app: false };
    over = true;
    try {
      // While the sign-ins are still there, because Google is asked to withdraw the permission.
      for (const m of (await o.mail?.state())?.boxes ?? []) {
        if (m.scope.provider === 'microsoft') out.outlook = true;
        const gone = await Promise.race([o.mail!.disconnect(m.source).then(() => true, () => false), new Promise<false>(done => { setTimeout(done, MAIL_MS, false).unref() })]);
        if (!gone) out.mail = true;
      }
    } catch { out.mail = true }
    for (const name of models) try { await o.models!.remove(name) } catch { out.models.push(name) }
    try { app.remove() } catch { out.app = true }
    try { o.forgetKey?.() } catch { /* without its file, what is left in the store opens nothing */ }
    try { removeLetters(practice) } catch { /* only made-up letters */ }
    news.close();
    try { await o.shut() } catch { /* what could not be let go of shows below */ }
    // A program file in use can't go on Windows. It says nothing about the person, and goes with the folder later.
    const r = eraseFiles(home);
    out.files = r.failed.some(g => g !== 'programs'); out.linked = r.linked; out.window = r.window;
    return out;
  }

  const done = async (work: () => unknown) => { await work(); return { ok: true } };
  return {
    news: () => ({ ...news.state(), ...(readChoices(home).updates === 'ask' && { ask: true as const }) }),
    get over() { return over }, ended: () => o.ended(), close: () => news.close(),
    get(name, state, events) {
      if (name === 'keeps') return state().then(keeps);
      if (name === 'support') return (async () => {
        const [page, models] = await Promise.all([state(), o.models?.state().catch(() => undefined)]);
        return { text: supportText({ version: o.version, now: now(), events: events(), page, ...(models && { models }), check: !!specialistFiles(home), updates: readChoices(home).updates }), ...((SUPPORT_EMAIL as string) ? { email: SUPPORT_EMAIL } : {}) };
      })();
      return undefined;
    },
    post(name, raw) {
      const check = <T>(s: z.ZodType<T>): T => { const p = s.safeParse(raw); if (!p.success) throw new LwError('bad_input', 'The request could not be read.'); return p.data };
      switch (name) {
        case 'news-look': check(Nothing); return done(() => news.look());
        case 'news-later': check(Nothing); return done(() => news.later());
        case 'news-get': check(Nothing); return done(() => news.open('get'));
        case 'news-notes': check(Nothing); return done(() => news.open('notes'));
        case 'ask-help': check(Nothing); return done(() => openSite(ISSUES));
        case 'erase': {
          const b = check(Erase);
          if (!b.confirm) throw new LwError('needs_confirmation', 'This can\'t be undone, so it needs your confirmation.');
          if (over) throw new LwError('bad_input', 'Everything is being deleted already.');
          return erase(b.models);
        }
        default: return undefined;
      }
    },
  };
}
