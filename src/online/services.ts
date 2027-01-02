/**
 * Who does the searching. The person picks: nobody is chosen for them, because each company keeps and uses searches in
 * its own way. A key is the person's own. It is kept like a mailbox sign-in, and goes to that company only.
 */
import { LwError } from '../contract/common.ts';
import type { SearchPick, SearchState } from '../contract/online.ts';
import { createKeeper } from '../mail/keep.ts';
import type { Keeper } from '../mail/keep.ts';
import { readAgreed, writeAgreed } from '../private/agreed.ts';
import { createSearch, hitsIn, readAnswer } from './search.ts';
import type { Hit, SearchService } from './search.ts';

export interface SearchDesk extends SearchService { state(): SearchState; choose(pick: SearchPick): Promise<void>; forgetKey(): void }

const MS = 20_000, KEY = 'brave', BRAVE = 'https://api.search.brave.com/res/v1/web/search';
const NAMES = { parallel: 'Parallel (parallel.ai)', brave: 'Brave Search' } as const;
const none = () => new LwError('bad_input', 'No search company is chosen yet.');

/** The person typed it, so it may be on this computer or at home. */
export function serverAddress(text: string): string {
  let u: URL | undefined;
  try { u = new URL(text.trim()) } catch { /* said below */ }
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) throw new LwError('bad_input', 'Type the address of your search server, such as http://192.168.1.20:8080');
  return u.href.replace(/\/+$/, '');
}

export function createServices(o: { home: string; keeper?: Keeper; fetch?: typeof fetch }): SearchDesk {
  const { home, keeper = createKeeper(home, undefined, 'search-key.json'), fetch: go = fetch } = o;
  const parallel = createSearch({ fetch: go });
  let held: string | undefined;
  const chosen = () => readAgreed(home).search;
  const hasKey = () => held !== undefined || keeper.names().includes(KEY);

  async function get(url: string, outer: AbortSignal, headers: Record<string, string>, refused: string): Promise<unknown> {
    const res = await go(url, { redirect: 'error', signal: AbortSignal.any([outer, AbortSignal.timeout(MS)]), headers: { accept: 'application/json', 'user-agent': 'Halfdoor', ...headers } });
    if (res.ok) return readAnswer(res);
    await res.body?.cancel();
    throw new LwError('model_error', [401, 403, 422].includes(res.status) ? refused : res.status === 429 ? 'The search company says its limit is reached for now.' : 'The search service did not answer as expected.');
  }
  async function brave(words: string, signal: AbortSignal): Promise<Hit[]> {
    const key = held ??= await keeper.get(KEY);
    if (!key) throw new LwError('bad_input', 'The key for Brave is gone. Type it in again.');
    // Brave takes 400 characters and 50 words.
    const q = new URLSearchParams({ q: words.split(' ').slice(0, 50).join(' ').slice(0, 400), count: '10', text_decorations: 'false' });
    const v = await get(`${BRAVE}?${q}`, signal, { 'x-subscription-token': key }, 'Brave did not accept the key.') as { web?: { results?: unknown } } | null;
    const list = Array.isArray(v?.web?.results) ? v.web.results as Record<string, unknown>[] : [];
    return hitsIn(list.map(r => ({ url: r?.url, title: r?.title, text: [r?.description, r?.extra_snippets] })));
  }
  const own = async (at: string, words: string, signal: AbortSignal) => hitsIn(await get(`${at}/search?${new URLSearchParams({ q: words, format: 'json' })}`, signal, {}, 'Your search server refused. It has to allow answers as JSON, in its settings under "formats".'));

  return {
    get name() { const c = chosen(); return !c ? 'nobody yet' : c.service === 'own' ? `your own server (${new URL(c.address!).host})` : NAMES[c.service] },
    ready: () => { const c = chosen(); return !!c && (c.service !== 'brave' || hasKey()) },
    async search(words, signal) {
      const c = chosen();
      if (!c) throw none();
      return c.service === 'parallel' ? parallel.search(words, signal) : c.service === 'brave' ? brave(words, signal) : own(c.address!, words, signal);
    },
    state() { const c = chosen(); return { ...(c && { service: c.service, name: this.name, ...(c.address && { address: c.address }) }), has_key: hasKey(), key_kept: keeper.names().includes(KEY) } },
    async choose(pick) {
      if (pick.service === 'own') { writeAgreed(home, { search: { service: 'own', address: serverAddress(pick.address ?? '') } }); return }
      if (pick.service === 'brave') {
        const key = pick.key?.trim();
        if (key) {
          if (!/^[\x21-\x7e]{8,300}$/.test(key)) throw new LwError('bad_input', 'That does not look like a key. Copy it again from your Brave account.');
          held = key;
          // Without a safe place for it, it stays in memory and has to be typed again after a restart.
          if (await keeper.available()) await keeper.set(KEY, key).catch(() => {});
        } else if (!hasKey()) throw new LwError('bad_input', 'Type your key for Brave first.');
      }
      writeAgreed(home, { search: { service: pick.service } });
    },
    forgetKey() { held = undefined; keeper.delete(KEY) },
  };
}
