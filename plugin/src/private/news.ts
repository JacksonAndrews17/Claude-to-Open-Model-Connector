/**
 * Tells the person when a newer Halfdoor is out. It asks GitHub's public list of releases, and only once the person has read
 * what that means and agreed. The request holds nothing about them or their files, not even which version they have. Nothing is
 * downloaded or installed here: the button opens the download in their own browser.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import { LwError } from '../contract/common.ts';
import { ensureHome, replaceFile } from '../core/home.ts';
import { openInBrowser } from './browser.ts';
import { readChoices } from './choices.ts';
import type { PageNews } from './types.ts';

const REPO = 'JacksonAndrews17/Halfdoor';
const LIST = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const PAGE = `https://github.com/${REPO}/`;
const DAY = 86_400_000, TICK = 3_600_000, MAX = 2_000_000;
/** A security fix that was put off comes back after this long. */
const AGAIN = 7 * DAY;

const Version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
const Found = z.object({ version: Version, security: z.boolean(), file: z.boolean() });
/** Up to the year 2100, because a date far beyond that can't be written out. */
const Time = z.number().int().min(0).max(4_102_444_800_000);
const Saved = z.object({ looked_at: Time, newer: z.array(Found).max(30), later: z.object({ version: Version, at: Time }).optional() });
type Saved = z.infer<typeof Saved>;
const Releases = z.array(z.object({ tag_name: z.string().max(100), draft: z.boolean(), prerelease: z.boolean(), body: z.string().nullish(), assets: z.array(z.object({ name: z.string().max(300) })) }));

const parts = (v: string) => v.split('.').map(Number) as [number, number, number];
export const isNewer = (a: string, b: string): boolean => { const x = parts(a), y = parts(b), i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i]! > y[i]! };
/** A release with a heading that starts with "Security" fixes one. packaging/README.md says so to whoever writes the notes. */
const fixesSecurity = (notes: string) => /^#{1,6}[ \t]*security\b/im.test(notes);

/** The desktop file carries its own Node.js. Anything else is the Claude Code plugin, which Claude Code updates. */
export const fromFile = (node = process.execPath): boolean => basename(dirname(node)) === 'runtime';
const download = (platform: NodeJS.Platform) => platform === 'darwin' ? 'Halfdoor-Mac.mcpb' : platform === 'win32' ? 'Halfdoor-Windows.mcpb' : undefined;

export interface News {
  state(): PageNews;
  /** Looks now, because the person asked. */
  look(): Promise<void>;
  /** Not now. */
  later(): void;
  /** Opens the download, or what changed, in the browser. */
  open(what: 'get' | 'notes'): void;
  /** Looks if the person agreed and the last time was a day ago. Never throws. */
  tick(): Promise<void>;
  close(): void;
}
export interface NewsOptions {
  home: string; version: string; now?: () => number; fetch?: (url: string, init: RequestInit) => Promise<Response>;
  platform?: NodeJS.Platform; file?: boolean; openSite?: (url: string) => void;
}

export function createNews(o: NewsOptions): News {
  const { home, version, now = Date.now, fetch: get = fetch, platform = process.platform, file = fromFile(), openSite = openInBrowser } = o;
  const path = join(home, 'news.json'), stop = new AbortController();
  let looking: Promise<void> | undefined;
  const read = (): Saved | undefined => { try { return Saved.parse(JSON.parse(readFileSync(path, 'utf8'))) } catch { return undefined } };
  const write = (s: Saved) => {
    if (stop.signal.aborted) return;
    ensureHome(home);
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(s) + '\n', { mode: 0o600 });
    replaceFile(temp, path);
  };
  /** What is newer than this copy, the newest first. An update makes the list empty by itself. */
  const newer = (s = read()) => (s?.newer ?? []).filter(f => isNewer(f.version, version)).sort((a, b) => isNewer(a.version, b.version) ? -1 : 1);

  async function ask(): Promise<void> {
    const before = read();
    let list: z.infer<typeof Releases>;
    try {
      const res = await get(LIST, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Halfdoor' }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15_000)]) });
      if (!res.ok || !res.body) throw new Error();
      const got: Uint8Array[] = [];
      let size = 0;
      for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { if ((size += c.length) > MAX) throw new Error(); got.push(c) }
      list = Releases.parse(JSON.parse(Buffer.concat(got).toString('utf8')));
    } catch { throw new LwError('internal', 'Halfdoor could not reach GitHub to look for a new version. Check your internet connection, or try again later.') }
    const want = download(platform);
    const found = list.flatMap(r => {
      const v = Version.safeParse(r.tag_name.replace(/^v/, ''));
      return v.success && !r.draft && !r.prerelease && isNewer(v.data, version) ? [{ version: v.data, security: fixesSecurity(r.body ?? ''), file: r.assets.some(a => a.name === want) }] : [];
    });
    write({ looked_at: now(), newer: found, ...(before?.later && { later: before.later }) });
  }
  const look = () => looking ??= ask().finally(() => { looking = undefined });
  const tick = async () => {
    try {
      if (readChoices(home).updates !== 'on') return;
      const last = read()?.looked_at;
      if (last === undefined || now() - last >= DAY || last > now()) await look();
    } catch { /* Next hour again. Not worth a message: Settings shows when it last worked. */ }
  };
  const timer = setInterval(() => void tick(), TICK);
  timer.unref();

  return {
    state() {
      const s = read(), all = newer(s), best = all[0];
      if (!best) return { version, ...(s && { looked_at: new Date(s.looked_at).toISOString() }) };
      const security = all.some(f => f.security), put = s?.later?.version === best.version && (!security || now() - s.later.at < AGAIN);
      return { version, looked_at: new Date(s!.looked_at).toISOString(), newer: { version: best.version, security, how: !file ? 'plugin' : best.file ? 'file' : 'page', ...(put && { later: true as const }) } };
    },
    look,
    later() { const s = read(), best = newer(s)[0]; if (s && best) write({ ...s, later: { version: best.version, at: now() } }) },
    open(what) {
      const best = newer()[0], name = download(platform);
      if (!best) throw new LwError('bad_input', 'You have the newest version.');
      // Made from a checked version number, so nothing in the answer picks where this goes.
      openSite(what === 'get' && file && best.file && name ? `${PAGE}releases/download/v${best.version}/${name}` : `${PAGE}releases/tag/v${best.version}`);
    },
    tick,
    close() { stop.abort(); clearInterval(timer) },
  };
}
