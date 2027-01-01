/**
 * Mailboxes as private sources. Each message counts as one file. Messages are read from the mail
 * service when a job needs them and held in memory only: no copy of a mailbox is made on disk.
 * The sign-in never leaves this process except to the company it came from.
 */
import { createHash } from 'node:crypto';
import { LwError, MailScope, mailPath } from '../contract/index.ts';
import type { Config, MailApp, MailProvider, NewEvent, SourceConfig } from '../contract/index.ts';
import type { SourceFile } from '../core/api.ts';
import { editConfig, loadConfig } from '../core/config.ts';
import { confirmSource, forgetSource, needsConfirmation, readConfirmed } from '../core/confirm.ts';
import type { MailReader } from '../core/sources.ts';
import { openInBrowser } from '../private/browser.ts';
import type { Secret } from '../private/redact.ts';
import { APPS, HOSTS } from './apps.ts';
import type { Hosts } from './apps.ts';
import { request, signInNeeded, unavailable } from './http.ts';
import { createKeeper } from './keep.ts';
import type { Keeper } from './keep.ts';
import { google, microsoft } from './services.ts';
import type { Get, MailFolder, Service } from './services.ts';
import { renew, revoke, SIGN_IN_MS, signIn } from './signin.ts';
import type { Tokens } from './signin.ts';
import { compose } from './text.ts';
import type { Head, Person } from './text.ts';

/** How many messages of one folder are looked at while searching for the ones the person chose. */
export const MOST_LOOKED_AT = 1000;
const LIST_MS = 60_000, UNUSED_MS = 8 * 60 * 60_000, DAY = 86_400_000;

export interface MailBox {
  source: string; scope: MailScope; signed_in: boolean;
  /** The sign-in is kept on this computer after a restart. */
  kept: boolean;
  /** The person has chosen what may be read, and the settings file says the same. */
  chosen: boolean;
  /** What the last look found. */
  last?: { at: string; messages: number; /** There were more than could be looked at. */ cut_short: boolean };
}
export interface MailState {
  /** `ready` is false until there is an app registration to sign in with. */
  providers: { provider: MailProvider; ready: boolean }[];
  /** This computer can keep a sign-in safely enough to offer it. Missing until `checkKeep` has an answer. */
  can_keep?: boolean;
  signing_in?: { provider: MailProvider; source?: string };
  /** What went wrong with the last sign-in, in words for the person. */
  problem?: string;
  boxes: MailBox[];
}
export type ScopeChange = Partial<Pick<MailScope, 'read' | 'folders' | 'days' | 'most' | 'only' | 'never'>>;

export interface Mail extends MailReader {
  state(): Promise<MailState>;
  /** Tries the system's key store. It can be slow or ask the person something, so only when they are about to sign in. */
  checkKeep(): Promise<void>;
  /** Opens the company's sign-in page. With `source`, signs in to that mailbox again. */
  connect(o: { provider: MailProvider; read?: MailScope['read'] | undefined; keep?: boolean | undefined; source?: string | undefined }): void;
  cancel(): void;
  /** The folders or labels in a mailbox, for the person to choose from. */
  folders(source: string): Promise<MailFolder[]>;
  /** Reading more needs `confirm`. */
  choose(source: string, change: ScopeChange, o?: { confirm?: boolean }): void;
  signOut(source: string): Promise<void>;
  disconnect(source: string): Promise<void>;
  holding(): boolean;
  close(): void;
}

export interface MailOptions {
  home: string; now?: () => Date; emit: (e: NewEvent) => void;
  /** The person's own registrations, from the settings. */
  apps: () => Config['mail_apps'];
  /** A mailbox was disconnected, so nothing about it should stay in memory. */
  onRemoved?: (source: string) => void;
  hosts?: Hosts; keeper?: Keeper; openBrowser?: (url: string) => void;
}

interface Session extends Tokens { provider: MailProvider; keep: boolean; used: number; renewing?: Promise<void> }

/** Kept sign-ins are filed under this, so the file does not say whose they are. */
const keyOf = (path: string) => createHash('sha256').update(path).digest('hex');
const everyone = (h: Head): Person[] => [...h.from, ...h.to, ...h.cc, ...h.bcc];
const matches = (address: string, wanted: string) => wanted.includes('@') ? address === wanted : address.slice(address.lastIndexOf('@') + 1) === wanted || address.endsWith(`.${wanted}`);
const involves = (h: Head, list: string[]) => everyone(h).some(p => list.some(w => matches(p.address, w)));
/** Whether the person's choices let this message be read. */
export function allowed(s: MailScope, h: Head, now: number): boolean {
  return h.at >= now - s.days * DAY && !(s.never.length && (!everyone(h).length || involves(h, s.never))) && (!s.only.length || involves(h, s.only));
}

/** True when `to` lets more be read than `from`. */
export function wider(from: MailScope, to: MailScope): boolean {
  return to.days > from.days || to.most > from.most || (from.read === 'details' && to.read === 'full')
    || to.folders.some(f => !from.folders.some(x => x.id === f.id)) || from.never.some(n => !to.never.includes(n))
    || (from.only.length > 0 && (!to.only.length || to.only.some(a => !from.only.includes(a))));
}

/** A name for the approval page, and for Claude if the person shows subjects. The end keeps two alike apart and says nothing. */
const nameOf = (h: Head) => `${new Date(h.at).toISOString().slice(0, 10)} ${h.subject.replace(/[/\\]/g, '-').slice(0, 120) || 'No subject'} (${createHash('sha256').update(h.id).digest('hex').slice(0, 8)})`;

export function createMail(o: MailOptions): Mail {
  const { home, emit, now = () => new Date(), hosts = HOSTS, keeper = createKeeper(home), openBrowser = openInBrowser } = o;
  const services: Record<MailProvider, Service> = { google: google(hosts.google), microsoft: microsoft(hosts.microsoft) };
  const sessions = new Map<string, Session>(), heads = new Map<string, Map<string, Head>>();
  const listed = new Map<string, { key: string; at: number; result: Promise<SourceFile[]>; cut: boolean; count?: number }>();
  const time = () => now().getTime();
  const kept = new Set(keeper.names());
  let pending: { provider: MailProvider; source?: string; abort: AbortController } | undefined, problem: string | undefined, closed = false;
  let saving = Promise.resolve(), canKeep: boolean | undefined;

  const appFor = (p: MailProvider): MailApp | undefined => o.apps()?.[p] ?? APPS[p];
  const find = (id: string): SourceConfig & { mail: MailScope } => {
    const s = loadConfig(home).sources.find(x => x.id === id);
    if (!s?.mail) throw new LwError('unknown_source', 'There is no mailbox with that name in the settings.');
    return s as SourceConfig & { mail: MailScope };
  };
  const person = { kind: 'person' } as const;

  function forget(path: string) {
    sessions.delete(path); listed.delete(path); heads.delete(path);
    kept.delete(keyOf(path)); keeper.delete(keyOf(path));
  }
  const fresh = () => { for (const [path, s] of sessions) if (!s.keep && time() - s.used > UNUSED_MS) sessions.delete(path) };

  /** Saved one at a time, so two mailboxes cannot overwrite each other. */
  function keep(path: string, s: Session): Promise<void> {
    const value = JSON.stringify({ provider: s.provider, refresh: s.refresh });
    return saving = saving.then(async () => {
      if (sessions.get(path) !== s) return; // Signed out meanwhile.
      await keeper.set(keyOf(path), value);
      if (sessions.get(path) === s) kept.add(keyOf(path)); else keeper.delete(keyOf(path));
    }).catch(() => { s.keep = false; kept.delete(keyOf(path)); problem = 'You are signed in, but this computer could not keep the sign-in. You will need to sign in again after a restart.' });
  }

  async function session(path: string): Promise<Session> {
    fresh();
    let s = sessions.get(path);
    if (!s && kept.has(keyOf(path))) {
      const value = await keeper.get(keyOf(path));
      s = sessions.get(path); // Another request may have been first.
      if (!s) {
        if (!value || !kept.has(keyOf(path))) { kept.delete(keyOf(path)); throw signInNeeded() }
        const v = JSON.parse(value) as { provider: MailProvider; refresh: string };
        s = { provider: v.provider, refresh: v.refresh, access: '', until: 0, keep: true, used: time() };
        sessions.set(path, s);
      }
    }
    if (!s) throw signInNeeded();
    s.used = time();
    return s;
  }

  async function renewed(path: string, s: Session): Promise<void> {
    const app = appFor(s.provider);
    if (!s.refresh || !app) { forget(path); throw signInNeeded() }
    return s.renewing ??= (async () => {
      const before = s.refresh!;
      try {
        Object.assign(s, await renew(s.provider, app, hosts, before, time));
        if (s.keep && s.refresh !== before) await keep(path, s);
      } catch (e) {
        if (e instanceof LwError && e.code === 'sign_in_needed' && sessions.get(path) === s) forget(path);
        throw e;
      } finally { delete s.renewing }
    })();
  }

  /** Only ever a GET, and only to the service's own address. */
  const getter = (path: string): Get => async (url, headers) => {
    const s = await session(path);
    if (!url.startsWith(`${hosts[s.provider].api}/`)) throw unavailable();
    if (s.until - time() < 60_000) await renewed(path, s);
    const ask = () => request(url, { token: s.access, ...(headers && { headers }) });
    let r = await ask();
    if (r.status === 401) { await renewed(path, s); r = await ask() }
    if (closed || sessions.get(path) !== s) throw signInNeeded();
    if (r.status === 401) { forget(path); throw signInNeeded() }
    if (r.status !== 200) throw unavailable();
    return r.json;
  };

  async function look(scope: MailScope, path: string, entry: { cut: boolean }): Promise<SourceFile[]> {
    const get = getter(path), at = time(), since = at - scope.days * DAY, found = new Map<string, Head>();
    for (const f of scope.folders) {
      let seen = 0, good = 0;
      folder: for await (const some of services[scope.provider].heads(get, scope, f.id, since)) {
        for (const h of some) {
          if (allowed(scope, h, at)) { found.set(h.id, h); good++ }
          if (good >= scope.most) break folder;
        }
        seen += some.length;
        // Newest first, so a whole batch that is too old means the rest is too.
        if (some.length && some.every(h => h.at < since)) break;
        if (seen >= MOST_LOOKED_AT) { entry.cut = true; break }
      }
    }
    const chosen = [...found.values()].sort((a, b) => b.at - a.at).slice(0, scope.most), known = heads.get(path) ?? new Map<string, Head>();
    const files = chosen.map(h => { const rel = nameOf(h); known.set(rel, h); return { rel, bytes: 0 } });
    if (sessions.has(path)) heads.set(path, known);
    return files;
  }

  function list(scope: MailScope) {
    const path = mailPath(scope), key = JSON.stringify(scope), old = listed.get(path);
    const use = (files: SourceFile[]) => ({ files, skipped: 0, types: (files.length ? { email: files.length } : {}) as Record<string, number> });
    if (old && old.key === key && time() - old.at < LIST_MS) return old.result.then(use);
    const entry = { key, at: time(), cut: false, result: undefined as unknown as Promise<SourceFile[]>, count: undefined as number | undefined };
    entry.result = look(scope, path, entry).then(f => { entry.count = f.length; return f }, e => { if (listed.get(path) === entry) listed.delete(path); throw e });
    listed.set(path, entry as typeof entry & { count?: number });
    return entry.result.then(use);
  }

  const headOf = (scope: MailScope, rel: string) => heads.get(mailPath(scope))?.get(rel);

  async function finish(p: NonNullable<typeof pending>, read: MailScope['read'], wantKeep: boolean) {
    const again = p.source === undefined ? undefined : find(p.source);
    const app = appFor(p.provider)!;
    const t = await signIn({
      provider: p.provider, read, app, hosts, openBrowser, now: time, ...(again && { hint: again.mail.address }),
      signal: AbortSignal.any([p.abort.signal, AbortSignal.timeout(SIGN_IN_MS)]),
    });
    if (closed || p.abort.signal.aborted) return;
    const path = mailPath({ provider: p.provider, address: t.address });
    if (again && again.path !== path) { void revoke(p.provider, hosts, t.refresh ?? t.access); throw new LwError('bad_input', 'You signed in to a different account than this mailbox. To add it, connect it as a new mailbox.') }
    const sources = loadConfig(home).sources, had = again ?? sources.find(s => s.path === path);
    forget(path);
    const s: Session = { provider: p.provider, access: t.access, until: t.until, ...(t.refresh && { refresh: t.refresh }), keep: wantKeep && !!t.refresh, used: time() };
    sessions.set(path, s);
    if (s.keep) await keep(path, s);
    if (had?.mail) {
      if (had.mail.read !== read) put(had as SourceConfig & { mail: MailScope }, { ...had.mail, read });
      emit({ type: 'mail.changed', actor: person, source_id: had.id, change: 'signed_in' });
      return;
    }
    let n = 1;
    while (sources.some(x => x.id === `mail-${n}`)) n++;
    const id = `mail-${n}`;
    forgetSource(home, { source_id: id, real_path: path });
    // No folders yet and nothing confirmed, so nothing can be read until the person chooses.
    editConfig(home, raw => { raw.sources.push({ id, path, mode: 'private', approval_level: 'ask_every', mail: MailScope.parse({ provider: p.provider, address: t.address, read }) }) });
    emit({ type: 'mail.changed', actor: person, source_id: id, change: 'connected' });
  }

  /** Writes what the person chose. Until both files say the same, nothing is read. */
  function put(src: SourceConfig & { mail: MailScope }, mail: MailScope) {
    const chosen = !needsConfirmation(src, src.path, home);
    editConfig(home, raw => { raw.sources.find(s => s.id === src.id)!.mail = mail });
    if (chosen) confirm(src, mail);
    listed.delete(src.path);
  }
  function confirm(src: SourceConfig, mail: MailScope) {
    // The level and privacy choices are whatever was agreed before, never the settings file's. Only what may be read is new.
    const { privacy: _, ...rest } = src, before = readConfirmed(home).find(c => c.source_id === src.id && c.real_path === src.path);
    confirmSource(home, { ...rest, mail, approval_level: before?.approval_level ?? 'ask_every', ...(before?.privacy && { privacy: before.privacy }) }, src.path, now(), { mail });
  }

  const mail: Mail = {
    signedIn(path) { fresh(); return sessions.has(path) || kept.has(keyOf(path)) },
    list,
    async read(scope, rel) {
      const h = headOf(scope, rel);
      if (!h || !allowed(scope, h, time() - DAY)) throw new LwError('unreadable_file', 'A message could not be read.');
      if (scope.read === 'details') return compose(h);
      return compose(h, await services[scope.provider].body(getter(mailPath(scope)), h.id));
    },
    /** The address is always there, because the name is whatever the writer typed. */
    sender(scope, rel) {
      return headOf(scope, rel)?.from.map(p => p.name && p.name !== p.address ? `${p.name} <${p.address}>` : p.address).filter(Boolean).join(', ').slice(0, 300) || undefined;
    },
    known(scope, rel): Secret[] {
      const h = headOf(scope, rel);
      return [...(h ? everyone(h) : []), { name: '', address: scope.address }].flatMap((p): Secret[] => [
        { kind: 'email', value: p.address }, ...(p.name && !p.name.includes('@') ? [{ kind: 'name' as const, value: p.name }] : []),
      ]);
    },

    async state() {
      fresh();
      const boxes = loadConfig(home).sources.flatMap((s): MailBox[] => {
        if (!s.mail) return [];
        const l = listed.get(s.path);
        return [{
          source: s.id, scope: s.mail, signed_in: mail.signedIn(s.path), kept: kept.has(keyOf(s.path)), chosen: !needsConfirmation(s, s.path, home),
          ...(l?.count !== undefined && { last: { at: new Date(l.at).toISOString(), messages: l.count, cut_short: l.cut } }),
        }];
      });
      return {
        providers: (['google', 'microsoft'] as const).map(provider => ({ provider, ready: !!appFor(provider) })), ...(canKeep !== undefined && { can_keep: canKeep }),
        ...(pending && { signing_in: { provider: pending.provider, ...(pending.source && { source: pending.source }) } }), ...(problem && { problem }), boxes,
      };
    },
    async checkKeep() { canKeep = await keeper.available() },
    connect({ provider, read, keep: wantKeep = false, source }) {
      if (!appFor(provider)) throw new LwError('bad_input', 'Halfdoor is not registered with this company yet, so you cannot sign in to it.');
      const box = source === undefined ? undefined : find(source);
      if (box && box.mail.provider !== provider) throw new LwError('bad_input', 'That mailbox belongs to the other company.');
      pending?.abort.abort();
      problem = undefined;
      const p = { provider, abort: new AbortController(), ...(source !== undefined && { source }) };
      pending = p;
      finish(p, read ?? box?.mail.read ?? 'full', wantKeep).catch((e: unknown) => {
        if (pending !== p || closed) return;
        problem = e instanceof LwError ? e.message : 'The sign-in could not be completed. Try again.';
        if (!(e instanceof LwError)) console.error('mail sign-in failed:', (e as Error).name);
      }).finally(() => { if (pending === p) pending = undefined });
    },
    cancel() { pending?.abort.abort(); pending = undefined; problem = undefined },
    async folders(source) { const s = find(source); return services[s.mail.provider].folders(getter(s.path)) },
    choose(source, change, { confirm: yes = false } = {}) {
      const src = find(source), to = MailScope.parse({ ...src.mail, ...change });
      to.only = [...new Set(to.only)]; to.never = [...new Set(to.never)];
      if (src.mail.read === 'details' && to.read === 'full') throw new LwError('bad_input', 'Reading the text of messages needs a wider permission, so sign in again to allow it.');
      if (!to.folders.length) throw new LwError('bad_input', 'Choose at least one folder.');
      if ((needsConfirmation(src, src.path, home) || wider(src.mail, to)) && yes !== true) throw new LwError('needs_confirmation', 'This lets Halfdoor read more, so it needs your confirmation.');
      editConfig(home, raw => { raw.sources.find(s => s.id === source)!.mail = to });
      confirm(src, to);
      listed.delete(src.path);
      emit({ type: 'mail.changed', actor: person, source_id: source, change: 'reading' });
    },
    async signOut(source) {
      const s = find(source), t = await session(s.path).catch(() => undefined);
      forget(s.path);
      emit({ type: 'mail.changed', actor: person, source_id: source, change: 'signed_out' });
      if (t) await revoke(t.provider, hosts, t.refresh ?? t.access);
    },
    async disconnect(source) {
      const s = find(source), t = await session(s.path).catch(() => undefined);
      forget(s.path);
      editConfig(home, raw => { raw.sources = raw.sources.filter(x => x.id !== source) });
      forgetSource(home, { source_id: source, real_path: s.path });
      emit({ type: 'mail.changed', actor: person, source_id: source, change: 'disconnected' });
      o.onRemoved?.(source);
      if (t) await revoke(t.provider, hosts, t.refresh ?? t.access);
    },
    holding() { fresh(); return !!pending || [...sessions.values()].some(s => !s.keep) },
    close() { closed = true; pending?.abort.abort(); sessions.clear(); heads.clear(); listed.clear() },
  };
  return mail;
}
