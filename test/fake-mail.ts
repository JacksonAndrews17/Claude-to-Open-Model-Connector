/**
 * Stands in for Google's and Microsoft's sign-in and mail services, with invented people and messages.
 * Its `openBrowser` plays the person at the sign-in page. `room` is a data folder and core that use it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { LwError } from '../src/contract/index.ts';
import type { MailProvider, MailScope } from '../src/contract/index.ts';
import type { Core, LocalCore } from '../src/core/api.ts';
import { loadConfig } from '../src/core/config.ts';
import { createCore } from '../src/core/core.ts';
import { startFakeModel } from '../src/fake-model/server.ts';
import { sortPhrases } from './private-helpers.ts';
import type { FakeModelOptions } from '../src/fake-model/server.ts';
import { PERMISSION } from '../src/mail/apps.ts';
import type { Hosts } from '../src/mail/apps.ts';
import type { MailState } from '../src/mail/mail.ts';
import { createKeeper } from '../src/mail/keep.ts';
import type { KeyStore } from '../src/mail/keep.ts';

export type Folder = 'inbox' | 'sent' | 'starred' | 'projects';
export type Who = [name: string, address: string];
export interface Msg {
  id: string; in: Folder[]; /** Days old. */ age: number; from: Who[]; to: Who[]; cc?: Who[]; subject: string; text: string;
  /** Header lines exactly as sent, for Gmail, in place of the ones made from the lists above. */ raw?: Record<string, string>;
}
export const FOLDERS: Record<MailProvider, Record<Folder, string>> = {
  google: { inbox: 'INBOX', sent: 'SENT', starred: 'STARRED', projects: 'Label_1' },
  microsoft: { inbox: 'AAinbox', sent: 'AAsent', starred: 'AAstarred', projects: 'AAprojects' },
};
export const OWNER = 'jo.tester@mailbox.test';
const ME: Who = ['Jo Tester', OWNER];
export const PRIYA: Who = ['Priyanka Raghunathan', 'priyanka@acme.example.com'];
export const SEUN: Who = ['Oluwaseun Adebayo', 'seun@clinic.test'];
export const BART: Who = ['Bartholomew Quince', 'bart@partners.test'];
export const messages = (): Msg[] => [
  { id: 'm1', in: ['inbox', 'starred'], age: 1, from: [PRIYA], to: [ME], cc: [BART], subject: 'Pelican budget via priyanka@acme.example.com', text: 'Please review the walrus figures. Priyanka Raghunathan' },
  { id: 'm2', in: ['inbox'], age: 3, from: [SEUN], to: [ME], subject: 'Marmalade appointment', text: 'The narwhal slot is at ten.' },
  { id: 'm3', in: ['inbox'], age: 10, from: [['Digest', 'news@letters.example.com']], to: [ME], subject: 'Weekly kumquat digest', text: 'Nothing much this week.' },
  { id: 'm4', in: ['inbox'], age: 45, from: [BART], to: [ME], subject: 'Ancient gherkin invoice', text: 'Long ago.' },
  { id: 'm5', in: ['sent'], age: 2, from: [ME], to: [['Wilhelmina Strand', 'mina@sub.example.com']], subject: 'Turnip plan', text: 'See you then.' },
  { id: 'm6', in: ['projects'], age: 4, from: [BART], to: [ME], subject: 'Artichoke drawings', text: 'Attached.' },
];

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const header = (list: Who[]) => list.map(([n, a]) => n ? `"${n}" <${a}>` : a).join(', ');

export interface Options {
  refuse?: boolean; untick?: boolean; wrongStateFirst?: boolean; admin?: boolean;
  /** The person never finishes at the sign-in page. */ away?: boolean;
  /** The address of the account chosen at the sign-in page. */ account?: string;
  rotate?: boolean; pageSize?: number;
  /** Sent as Graph's next page address instead of its own. */ nextLink?: string;
}
export interface Seen { method: string; path: string; query: URLSearchParams; token: boolean }
interface Grant { provider: MailProvider; full: boolean; address: string; dead?: boolean }

export async function startFakeMail() {
  const options: Options = {}, seen: Seen[] = [], complaints: string[] = [], secrets: string[] = [], opened: string[] = [], callbacks: number[] = [];
  const fails: { path: RegExp; status: number; times: number; headers?: Record<string, string> }[] = [];
  const codes = new Map<string, Grant & { challenge: string; redirect: string; used?: boolean }>();
  const access = new Map<string, Grant>(), refresh = new Map<string, Grant>();
  const mail: Record<MailProvider, Msg[]> = { google: messages(), microsoft: messages() };
  let n = 0, base = '';
  const secret = (kind: string) => { const s = `fake-${kind}-${++n}-zzqx`; secrets.push(s); return s };
  const clientId: Record<MailProvider, string> = { google: 'fake-client.google', microsoft: 'fake-client-ms' };

  function issue(g: Grant, withRefresh: boolean) {
    const a = secret('access'), r = withRefresh ? secret('refresh') : undefined;
    access.set(a, g); if (r) refresh.set(r, g);
    const scope = g.provider === 'google' ? PERMISSION.google[g.full ? 'full' : 'details'] : `openid profile ${g.full ? 'Mail.Read' : 'Mail.ReadBasic'}`;
    return { access_token: a, ...(r && { refresh_token: r }), expires_in: 3600, token_type: 'Bearer', scope: options.untick ? 'openid profile' : scope,
      ...(g.provider === 'microsoft' && { id_token: `${b64('{}')}.${b64(JSON.stringify({ email: g.address }))}.sig` }) };
  }

  function tokenCall(provider: MailProvider, form: URLSearchParams): [number, unknown] {
    const no = (error: string): [number, unknown] => [400, { error }];
    if (form.get('client_id') !== clientId[provider]) return no('invalid_client');
    if (form.get('grant_type') === 'authorization_code') {
      const c = codes.get(form.get('code') ?? '');
      if (!c || c.used) return no('invalid_grant');
      c.used = true;
      if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== c.challenge) { complaints.push('wrong verifier'); return no('invalid_grant') }
      if (form.get('redirect_uri') !== c.redirect) { complaints.push('redirect_uri changed'); return no('invalid_grant') }
      return [200, issue(c, true)];
    }
    const old = form.get('refresh_token') ?? '', g = refresh.get(old);
    if (!g || g.dead) return no('invalid_grant');
    if (options.rotate) refresh.delete(old);
    return [200, issue(g, !!options.rotate)];
  }

  const gmailParts = (m: Msg) => ({
    mimeType: 'multipart/mixed', filename: '', headers: [], body: { size: 0 }, parts: [
      { mimeType: 'multipart/alternative', filename: '', body: { size: 0 }, parts: [
        { mimeType: 'text/plain', filename: '', headers: [{ name: 'Content-Type', value: 'text/plain; charset="UTF-8"' }], body: { data: b64(m.text) } },
        { mimeType: 'text/html', filename: '', body: { data: b64(`<p>${m.text}</p>`) } },
      ] },
      { mimeType: 'text/plain', filename: 'attached-notes.txt', body: { data: b64('ATTACHMENT-CONTENT') } },
    ],
  });

  function gmail(g: Grant, path: string, q: URLSearchParams): [number, unknown] {
    const list = mail.google;
    if (path === 'profile') return [200, { emailAddress: g.address }];
    if (path === 'labels') return [200, { labels: [{ id: 'INBOX', type: 'system', name: 'INBOX' }, { id: 'SENT', type: 'system', name: 'SENT' }, { id: 'STARRED', type: 'system', name: 'STARRED' }, { id: 'SPAM', type: 'system', name: 'SPAM' }, { id: 'Label_1', type: 'user', name: 'Projects' }] }];
    if (path === 'messages') {
      const query = q.get('q');
      if (query !== null && !g.full) return [403, { error: 'metadata scope does not support q' }];
      const after = Number(/after:(\d+)/.exec(query ?? '')?.[1] ?? 0) * 1000, people = [...(query ?? '').matchAll(/(?:from|to|cc):([^\s{}]+)/g)].map(x => x[1]!);
      const hit = list.filter(m => m.in.some(f => FOLDERS.google[f] === q.get('labelIds')) && Date.now() - m.age * 86_400_000 >= after
        && (!people.length || [...m.from, ...m.to, ...m.cc ?? []].some(([, a]) => people.some(p => a.toLowerCase().includes(p))))).sort((a, b) => a.age - b.age);
      const size = options.pageSize ?? 100, start = Number(q.get('pageToken') ?? 0);
      return [200, { messages: hit.slice(start, start + size).map(m => ({ id: m.id, threadId: m.id })), ...(start + size < hit.length && { nextPageToken: String(start + size) }) }];
    }
    const m = list.find(x => path === `messages/${x.id}`);
    if (!m) return [404, {}];
    const headers = Object.entries(m.raw ?? { From: header(m.from), To: header(m.to), ...(m.cc && { Cc: header(m.cc) }), Subject: m.subject }).map(([name, value]) => ({ name, value }));
    const internalDate = String(Date.now() - m.age * 86_400_000);
    if (q.get('format') === 'metadata') return [200, { id: m.id, internalDate, payload: { headers } }];
    return g.full ? [200, { id: m.id, internalDate, payload: { ...gmailParts(m), headers } }] : [403, {}];
  }

  function graph(g: Grant, path: string, q: URLSearchParams, prefer: string): [number, unknown] {
    const folder = (f: Folder, displayName: string, childFolderCount = 0) => ({ id: FOLDERS.microsoft[f], displayName, childFolderCount });
    if (path === 'mailFolders') return [200, { value: [folder('inbox', 'Inbox', 1), folder('sent', 'Sent Items'), folder('starred', 'Flagged')] }];
    if (path === `mailFolders/${FOLDERS.microsoft.inbox}/childFolders`) return [200, { value: [folder('projects', 'Projects')] }];
    const many = (w: Who[]) => w.map(([name, address]) => ({ emailAddress: { name, address } }));
    const dated = mail.microsoft.map(m => ({ m, at: Date.now() - m.age * 86_400_000 }));
    const inFolder = /^mailFolders\/([^/]+)\/messages$/.exec(path)?.[1];
    if (inFolder) {
      const since = Date.parse(/^receivedDateTime ge (.+)$/.exec(q.get('$filter') ?? '')?.[1] ?? '');
      if (Number.isNaN(since) || q.get('$orderby') !== 'receivedDateTime desc') complaints.push('unexpected Graph query');
      const hit = dated.filter(x => x.m.in.some(f => FOLDERS.microsoft[f] === inFolder) && x.at >= since).sort((a, b) => b.at - a.at);
      const size = options.pageSize ?? Number(q.get('$top') ?? 10), skip = Number(q.get('$skip') ?? 0);
      const value = hit.slice(skip, skip + size).map(({ m, at }) => ({ id: m.id, subject: m.subject, receivedDateTime: new Date(at).toISOString(), from: many(m.from)[0], toRecipients: many(m.to), ccRecipients: many(m.cc ?? []), bccRecipients: [] }));
      const next = new URLSearchParams(q); next.set('$skip', String(skip + size));
      return [200, { value, ...(skip + size < hit.length && { '@odata.nextLink': options.nextLink ?? `${base}/m/api/${path}?${next}` }) }];
    }
    const m = mail.microsoft.find(x => path === `messages/${x.id}`);
    if (!m) return [404, {}];
    if (!g.full) return [403, {}];
    return [200, { id: m.id, body: prefer.includes('outlook.body-content-type="text"') ? { contentType: 'text', content: m.text } : { contentType: 'html', content: `<p>${m.text}</p>` } }];
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', base), bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    seen.push({ method: req.method!, path: url.pathname, query: url.searchParams, token: !!bearer });
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)) };
    const fail = fails.find(f => f.times > 0 && f.path.test(url.pathname));
    if (fail) { fail.times--; return send(fail.status, { error: 'busy' }, fail.headers) }
    const provider: MailProvider = url.pathname.startsWith('/g/') ? 'google' : 'microsoft', rest = url.pathname.slice(3);
    if (rest === 'token' || rest === 'revoke') {
      let body = '';
      for await (const c of req) body += c;
      if (req.method !== 'POST') return send(405, {});
      const form = new URLSearchParams(body);
      if (rest === 'token') return send(...tokenCall(provider, form));
      const g = refresh.get(form.get('token') ?? '') ?? access.get(form.get('token') ?? '');
      if (g) g.dead = true;
      return send(200, {});
    }
    const g = access.get(bearer ?? '');
    if (!g || g.dead || g.provider !== provider) return send(401, {});
    if (req.method !== 'GET' || !rest.startsWith('api/')) return send(405, {});
    const path = decodeURIComponent(rest.slice(4));
    send(...(provider === 'google' ? gmail(g, path, url.searchParams) : graph(g, path, url.searchParams, String(req.headers.prefer ?? ''))));
  }
  const server = createServer((req, res) => void handle(req, res).catch(e => { complaints.push(String(e)); res.destroy() }));
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const hosts: Hosts = {
    google: { authorize: `${base}/g/authorize`, token: `${base}/g/token`, revoke: `${base}/g/revoke`, api: `${base}/g/api` },
    microsoft: { authorize: `${base}/m/authorize`, token: `${base}/m/token`, api: `${base}/m/api` },
  };

  /** The person at the sign-in page. */
  async function person(address: string) {
    const url = new URL(address), q = url.searchParams, provider: MailProvider = url.pathname.startsWith('/g/') ? 'google' : 'microsoft';
    const redirect = q.get('redirect_uri') ?? '', state = q.get('state') ?? '', wanted = (q.get('scope') ?? '').split(' ');
    const full = wanted.includes(PERMISSION[provider].full);
    if (q.get('client_id') !== clientId[provider]) complaints.push('wrong client_id');
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(redirect)) complaints.push('redirect_uri is not this computer');
    if (state.length < 32 || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge') || q.get('response_type') !== 'code') complaints.push('weak authorize request');
    if (!wanted.includes(PERMISSION[provider][full ? 'full' : 'details']) || wanted.some(s => /send|modify|compose|write|https:\/\/mail\.google\.com/i.test(s))) complaints.push('wrong permission');
    if (options.away) return;
    const answer = async (more: Record<string, string>) => {
      const back = new URL(redirect); for (const [k, v] of Object.entries({ state, ...more })) back.searchParams.set(k, v);
      const r = await fetch(back, { headers: { connection: 'close' } }); await r.text(); callbacks.push(r.status);
    };
    if (options.admin) return answer(provider === 'google' ? { error: 'admin_policy_enforced' } : { error: 'access_denied', error_description: 'AADSTS90094: an administrator must approve' });
    if (options.refuse) return answer({ error: 'access_denied' });
    const code = secret('code');
    codes.set(code, { provider, full, address: options.account ?? OWNER, challenge: q.get('code_challenge') ?? '', redirect });
    if (options.wrongStateFirst) await answer({ code, state: 'x'.repeat(state.length) });
    await answer({ code });
  }

  return {
    hosts, options, seen, complaints, secrets, opened, callbacks, fails, mail,
    openBrowser: (url: string) => { opened.push(url); void person(url).catch(e => complaints.push(String(e))) },
    /** The service stops accepting the short-lived passes. */
    expire: () => access.clear(),
    /** The person takes the app's access away on their account page. */
    revokeAll: () => { for (const g of [...access.values(), ...refresh.values()]) g.dead = true },
    close: () => new Promise<void>(ok => { server.close(() => ok()); server.closeAllConnections() }),
  };
}
export type FakeMail = Awaited<ReturnType<typeof startFakeMail>>;

/** A key store held in memory, in place of the system's. */
export function stubStore(): KeyStore & { keys: Map<string, Buffer> } {
  const keys = new Map<string, Buffer>();
  return {
    keys,
    async save(key, id) { keys.set(id, Buffer.from(key)); return undefined },
    async load(id) { const k = keys.get(id); if (!k) throw new Error('no key'); return k },
    async drop(id) { keys.delete(id) },
  };
}

export const me = { app: 'test-client' };
export const yes = { confirm: true };
export const code = (c: string) => (e: unknown) => e instanceof LwError && e.code === c;
export const jobFor = (source = 'mail-1') => ({ source, label: 'Mail job', instruction: 'Say who wrote and why.', role: 'reader', split: 'per_file' }) as const;

export async function until(what: () => unknown, ms = 5000) {
  for (const end = Date.now() + ms; !(await what()); await sleep(5)) assert.ok(Date.now() < end, 'waited too long');
}

/** Answers the private-detail search with nothing, so only what Halfdoor knows itself is hidden, and answers a job with `say`. */
export const blindModel = (say: (user: string) => string = u => u): FakeModelOptions => ({
  answer: ({ system, user }) => system.startsWith('You mark') ? '{"found":[]}' : system.startsWith('You sort') ? sortPhrases(user) : system.startsWith('You check') ? '{"supported":true}' : say(user),
});

export async function room(t: TestContext, o: { model?: FakeModelOptions; parallel?: number; /** In place of the key store held in memory. */ keys?: KeyStore } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-mail-'))), home = join(base, 'home');
  const fake = await startFakeMail(), model = await startFakeModel(o.model ?? blindModel()), store = stubStore(), clock = { ahead: 0 };
  const now = () => new Date(Date.now() + clock.ahead);
  const open = () => createCore({ home, now, mail: { hosts: fake.hosts, openBrowser: fake.openBrowser, keeper: createKeeper(home, o.keys ?? store) } });
  mkdirSync(home);
  writeFileSync(join(home, 'config.json'), JSON.stringify({
    model: { base_url: model.url, name: 'fake-model', max_parallel: o.parallel ?? 2, context_tokens: 8192 }, sources: [],
    mail_apps: { google: { client_id: 'fake-client.google', client_secret: 'not-a-real-secret' }, microsoft: { client_id: 'fake-client-ms' } },
  }));
  let core: LocalCore = await open();
  const cores: Core[] = [core];
  t.after(async () => { for (const c of cores) await c.close(); await fake.close(); await model.close(); rmSync(base, { recursive: true, force: true }) });

  const r = {
    home, fake, model, store, clock,
    get core() { return core },
    get mail() { return core.mail },
    /** As after a restart: the old core is gone and a new one reads the same folder. */
    async restart() { await core.close(); core = await open(); cores.push(core) },
    async signedIn(): Promise<MailState> { await until(async () => !(await core.mail.state()).signing_in); return core.mail.state() },
    async connect(provider: MailProvider, more: { read?: MailScope['read']; keep?: boolean; source?: string } = {}): Promise<MailState> {
      core.mail.connect({ provider, ...more });
      const s = await r.signedIn();
      assert.equal(s.problem, undefined);
      return s;
    },
    config: () => JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')),
    /** Edits the settings file by hand. */
    edit(change: (source: any, all: any) => void) { const c = r.config(); change(c.sources[0], c); writeFileSync(join(home, 'config.json'), JSON.stringify(c, null, 2)) },
    scope: (id = 'mail-1') => loadConfig(home).sources.find(s => s.id === id)!.mail!,
    folders: (provider: MailProvider, ...names: Folder[]) => names.map(f => ({ id: FOLDERS[provider][f], name: f })),
    choose(provider: MailProvider, change: Partial<MailScope> = {}) { core.mail.choose('mail-1', { folders: r.folders(provider, 'inbox'), ...change }, yes) },
    /** Connected, with the inbox chosen. */
    async ready(provider: MailProvider, change: Partial<MailScope> = {}, more: { read?: MailScope['read']; keep?: boolean } = {}): Promise<void> { await r.connect(provider, more); r.choose(provider, change) },
    /** The subjects of what may be read now. */
    async subjects() { return (await core.mail.list(r.scope())).files.map(f => f.rel.slice(11, -11)) },
    /** Every message that may be read, as the local model would get it. */
    async texts() { const s = r.scope(), out: string[] = []; for (const f of (await core.mail.list(s)).files) out.push(await core.mail.read(s, f.rel)); return out },
    status: async () => (await core.listSources(me)).sources[0]!,
    events: () => readFileSync(join(home, 'events.jsonl'), 'utf8'),
    /** Which files in the data folder hold any of these. */
    holding: (words: string[], except: string[] = []) => readdirSync(home, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && !except.includes(f.name))
      .flatMap(f => { const text = readFileSync(join(f.parentPath, f.name), 'utf8'); return words.filter(w => text.includes(w)).map(w => `${f.name}: ${w}`) }),
    items: () => core.desk.jobs().flatMap(j => j.items),
  };
  return r;
}
export type Room = Awaited<ReturnType<typeof room>>;
