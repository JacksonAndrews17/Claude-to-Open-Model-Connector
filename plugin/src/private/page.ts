/** Serves the approval page on this computer only. See types.ts for the calls it answers. */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ApprovalLevel, DetailGroup, LwError, MailProvider, MailScope, Mode, Naming, PrivateWord, RecordKind, RECORD_KINDS, WorkKind } from '../contract/index.ts';
import type { KeptJobs, Work } from '../contract/index.ts';
import type { FileSaver } from '../files/saver.ts';
import { receivedPath } from '../core/home.ts';
import type { BlockPlan } from '../guide/block.ts';
import { buildRecord, jobSummary } from '../core/record.ts';
import type { Records } from '../core/records.ts';
import type { Mail } from '../mail/mail.ts';
import { appShell, browserOnly, openOr } from './window.ts';
import type { Shell } from './window.ts';
import { appFor } from './install.ts';
import type { AppInstaller } from './install.ts';
import type { Asks } from './asks.ts';
import { Change, changeChoices, readChoices, readWork, resetChoices, usualHere } from './choices.ts';
import type { Copies } from './copies.ts';
import { openInBrowser } from './browser.ts';
import { mailAddress } from './mail-draft.ts';
import { changeFollow, changeLimit, changeStart, changeUnread, Follow, followOf, LIMITS, MOST_CHARS, readLimits, startLevel, StartLevel, writeAgreed } from './agreed.ts';
import type { LimitName } from './agreed.ts';
import { goneFromForm, settleForm } from './form.ts';
import { createOther, otherInUse } from './other-computer.ts';
import type { OtherDeps } from './other-computer.ts';
import { MAX_ASK_CHARS } from './chat.ts';
import type { Care } from './care.ts';
import type { Chat } from './chat.ts';
import type { LocalScores } from '../scores/scores.ts';
import type { Steer } from './steer.ts';
import { KINDS_OF_ASK } from './chat-model.ts';
import type { Desk } from './desk.ts';
import type { Folders } from './folders.ts';
import type { Levels } from './levels.ts';
import { createPairing } from './pairing.ts';
import type { Pairing } from './pairing.ts';
import { applyPreset, PRESET_NOTE, PRESETS } from './presets.ts';
import { MAX_TRIAL_WORDS } from './preview.ts';
import type { Preview } from './preview.ts';
import { MAX_WISH_CHARS } from './wishes.ts';
import { otherRoutes } from './routes.ts';
import type { Acts } from '../act/act.ts';
import { createActsPage } from '../act/page.ts';
import type { Online } from '../online/online.ts';
import { createWorkPage, showFolder } from './work-page.ts';
import type { PageFolder, PageSettings, PageState, Received, TerminalState } from './types.ts';
import { SUPPORT_EMAIL } from './support.ts';
import { teamFor } from './team-page.ts';
import type { GuideModels } from '../guide/guide.ts';

const PAGES = fileURLToPath(new URL('../../pages/', import.meta.url));
/** The page's script and some of its styles are kept in parts, joined in the order of their names. The scripts share one scope. */
export function approvalHtml(): string {
  const dir = join(PAGES, 'approval'), parts = (end: string) => () => readdirSync(dir).filter(f => f.endsWith(end)).sort().map(f => readFileSync(join(dir, f), 'utf8')).join('\n');
  return readFileSync(join(PAGES, 'approval.html'), 'utf8').replace('/*__STYLES__*/', parts('.css')).replace('/*__PARTS__*/', parts('.js'))
    // The dark colors are written once. They count when the computer is dark, unless the person chose light, and when the person chose dark.
    .replace(/@media \(prefers-color-scheme:dark\)\{:root(\{[^}]*\})\}/, '@media (prefers-color-scheme:dark){:root:not([data-theme=light])$1}:root[data-theme=dark]$1:root[data-theme=dark]{color-scheme:dark}:root[data-theme=light]{color-scheme:light}');
}
const CODE_MS = 60_000, SEEN_MS = 10_000, REOPEN_MS = 3_000, ALIVE_MS = 4_000, MAX_BODY = 1_000_000;

export interface PageOptions {
  home: string; desk: Desk; levels: Levels; copies: Copies; mail?: Mail; records: Records; preview?: Preview; chat?: Chat; scores?: LocalScores; steer?: Steer;
  /** Jobs with steps, and making files of them. */ work?: Work; saver?: FileSaver; kept?: KeptJobs; /** What models may do on the web. */ online?: Online; /** What models may do on websites. */ acts?: Acts; /** For tests. */ showFolder?: (folder: string) => void;
  /** Left out in tests of the other parts. */
  asks?: Asks; folders?: Folders; about?: (source: string) => Pick<PageFolder, 'broad' | 'left_out' | 'size'>;
  settings: () => { model: string; model_off?: boolean; model_saves?: 'ask' | 'agreed'; saved_at?: string; bypass_minutes: number; max_release_chars: number };
  askModelAgain?: () => Promise<void>;
  /** The person's stop and start buttons. */
  stop: () => Promise<void>; resume: () => Promise<void>;
  /** Holding all jobs for a while, without losing any. */ hold?: { readonly paused: boolean; pause(): void; goOn(): void };
  /** Rules that keep Claude Code out of private folders. */
  guard?: { plan(): BlockPlan; add(sandbox: boolean): void };
  /** The models on this computer, and choosing one. */
  models?: Omit<GuideModels, 'remove'>;
  /** For tests. */ other?: OtherDeps;
  /** True where an icon can show that something waits. */ icon?: boolean;
  openBrowser?: (url: string) => void; now?: () => number;
  /** Left out: Halfdoor's own window, or only `openBrowser` when that is given. `fallbackMs` is how long a window has to sign in. */
  shell?: Shell; fallbackMs?: number; /** How long an open window may stay quiet when something needs it. */ aliveMs?: number;
  app?: AppInstaller;
  /** New versions, help, and deleting everything. */ care?: Care;
  routes?: (path: string) => string[];
  /** Other pages on the same local server, such as the dashboard. Returns true if it answered. It gets no access to this page's token. */
  also?: (req: IncomingMessage, res: ServerResponse) => boolean;
}
/** What the page shows first: `tab:folders`, `folder:<source>`, `work:<job_id>` (a job with steps), `job:<job_id>` or `item:<job_id>/<item_id>`. The person's own floor sets it. Buttons inside Claude can ask for a few of these, and then a window the person is using stays as it is. */
export const SHOW = /^(?:tab:(?:home|online|waiting|drafts|work|folders|mail|privacy|settings|model|received|app)|folder:[a-z0-9][a-z0-9_-]{0,63}|(?:job|work):job_\d{1,9}|item:job_\d{1,9}\/item_\d{1,9})$/;
export interface Page { port: number; /** Opens the page in Halfdoor's window, or else the browser. The address is never returned. `show` picks what is seen first and does nothing else. */ open(show?: string): void; /** Shows the open window, at `show` if given, or opens one. */ bring(show?: string, o?: { /** Claude may be the one asking, so someone at work in the window keeps their screen. */ fromClaude?: boolean }): void; /** How much waits for the person. */ waiting(): number; /** Where that is, if anything waits. */ due(): string | undefined; /** Shows Home, where the floor is. */ openFloor(): void; /** Opens it unless one is already up. `front` then asks that one to come to the front. */ nudge(front?: boolean): void; /** What the socket may do about a terminal. None of it gives out private text. */ terminal: Pick<Pairing, 'ask' | 'claim' | 'cancel'>; close(): Promise<void> }

const secret = () => randomBytes(32).toString('base64url');
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) };

const Pick = z.strictObject({ key: z.string().max(80), hash: z.string().max(80) });
const Items = z.array(Pick).max(2000);
const source = z.string().max(80);
const Kinds = z.array(RecordKind).max(RECORD_KINDS.length);
const Days = z.coerce.number().int().min(0).max(3650);
const When = z.iso.datetime();
const Query = {
  record: z.strictObject({ from: When, to: When, source: source.optional(), job: z.string().max(40).optional() }),
  plan: z.strictObject({ days: Days, kinds: z.preprocess(v => String(v).split(',').filter(Boolean), Kinds.min(1)) }),
};
const Body = {
  'model-saves': z.strictObject({ agree: z.boolean(), confirm: z.boolean().default(false) }),
  'records-rule': z.strictObject({ mode: z.enum(['off', 'ask', 'auto']), keep_days: z.number().int().min(1).max(3650), kinds: Kinds, confirm: z.boolean().default(false) }),
  'records-delete': z.strictObject({ before: When, kinds: Kinds.min(1), confirm: z.boolean().default(false) }),
  approve: z.strictObject({ items: Items.min(1) }),
  'approve-rest': z.strictObject({ job_id: z.string().max(40), items: Items }),
  edit: Pick.extend({ text: z.string() }),
  reject: z.strictObject({ key: z.string().max(80) }),
  level: z.strictObject({ source, level: ApprovalLevel, confirm: z.boolean().default(false), minutes: z.number().optional() }),
  privacy: z.strictObject({
    source, confirm: z.boolean().default(false),
    change: z.strictObject({ folder_name: Naming, file_names: Naming, codes: Naming, hide: z.array(DetailGroup).max(20), words: z.array(PrivateWord).max(1000) }).partial(),
  }),
  preset: z.strictObject({ source, preset: z.string().max(40) }),
  'mail-connect': z.strictObject({ provider: MailProvider, read: MailScope.shape.read.unwrap().optional(), keep: z.boolean().default(false), source: source.optional() }),
  'mail-choose': z.strictObject({
    source, confirm: z.boolean().default(false),
    change: z.strictObject({ read: MailScope.shape.read.unwrap(), folders: MailScope.shape.folders.unwrap(), days: MailScope.shape.days.unwrap(), most: MailScope.shape.most.unwrap(), only: MailScope.shape.only.unwrap(), never: MailScope.shape.never.unwrap() }).partial(),
  }),
  'mail-source': z.strictObject({ source }),
  everywhere: z.strictObject({ words: z.array(PrivateWord).max(1000), confirm: z.boolean().default(false) }),
  'folder-add': z.strictObject({ paths: z.array(z.string().min(1).max(4096)).min(1).max(200), confirm: z.boolean().default(false) }),
  'folder-remove': z.strictObject({ source, confirm: z.boolean().default(false) }),
  'folder-include': z.strictObject({ source, path: z.string().max(4096), confirm: z.boolean().default(false) }),
  pick: z.strictObject({ id: z.string().max(40), paths: z.array(z.string().max(4096)).min(1).max(2000), matching: z.boolean().default(false), best: z.boolean().default(false) }),
  'pick-none': z.strictObject({ id: z.string().max(40) }),
  'copy-save': z.strictObject({ copy_id: z.string().max(40), values: z.record(z.string().max(80), z.string().max(1000)), text: z.string().optional(), name: z.string().max(400), folder: z.string().max(400) }),
  'terminal-allow': z.strictObject({ id: z.string().max(40) }),
  'mail-draft': z.strictObject({ title: z.string().max(1000), text: z.string().max(400_000), confirm: z.boolean().default(false) }),
  'copy-discard': z.strictObject({ copy_id: z.string().max(40) }),
  preview: z.strictObject({
    source, file: z.string().min(1).max(4096), part: z.number().int().min(1).max(100_000).optional(),
    instruction: z.string().max(4000).optional(), words: z.array(PrivateWord).max(MAX_TRIAL_WORDS).optional(),
  }),
  chat: z.strictObject({ text: z.string().trim().min(1).max(MAX_ASK_CHARS), about: Pick.optional(), source: source.optional(), as: z.enum(KINDS_OF_ASK).optional() }),
  wishes: z.strictObject({ wishes: z.array(z.string().trim().min(1).max(MAX_WISH_CHARS)).max(50) }),
  guard: z.strictObject({ sandbox: z.boolean() }),
  team: z.strictObject({ kinds: z.array(WorkKind).min(1).max(5), name: z.string().min(1).max(200).nullable() }),
  'team-get': z.strictObject({ kinds: z.array(WorkKind).min(1).max(5), name: z.string().min(1).max(200) }),
  'scores-check': z.strictObject({ name: z.string().min(1).max(200).optional() }),
  model: z.strictObject({ app: z.string().max(40), name: z.string().min(1).max(200) }),
  'start-level': z.strictObject({ level: StartLevel, confirm: z.boolean().optional() }),
  'unread-chars': z.strictObject({ chars: z.number().int().min(1000).max(MOST_CHARS), confirm: z.boolean().optional() }),
  limits: z.strictObject({ name: z.enum(Object.keys(LIMITS) as [LimitName, ...LimitName[]]), value: z.string().max(40), confirm: z.boolean().optional() }),
  follow: z.strictObject({ source, to: Follow, confirm: z.boolean().optional() }),
  'other-look': z.strictObject({ address: z.string().min(1).max(200) }),
  'other-use': z.strictObject({ origin: z.string().max(200), name: z.string().min(1).max(200), confirm: z.boolean().optional() }),
  'form-folders': z.strictObject({ keep: z.boolean() }),
  'model-get': z.strictObject({ name: z.string().max(200) }),
  mode: z.strictObject({ source, mode: Mode, confirm: z.boolean().default(false) }),
};

export async function startPage(o: PageOptions): Promise<Page> {
  const { desk, levels, copies, records, now = Date.now, routes = otherRoutes, app = appFor(o.home) } = o;
  const shell = o.shell ?? (o.openBrowser ? browserOnly(o.openBrowser) : appShell);
  const work = o.work && createWorkPage({ work: o.work, ...(o.saver && { saver: o.saver }), ...(o.kept && { kept: o.kept }), ...(o.online && { online: o.online }), ...(o.showFolder && { show: o.showFolder }) });
  const acts = o.acts && createActsPage(o.acts, { ...(o.work && { work: o.work }), closed: source => levels.folders().some(f => f.source === source && f.path.startsWith('mail:google:')) });
  let signedIn = () => { /* nothing was opened yet */ };
  const html = approvalHtml();
  let code: { value: string; until: number } | undefined, token: string | undefined, seen = 0, looks = 0, opened = 0, port = 0, show = 1, wish = '', canFront = false, editing = false, focused = false, fromClaude = false;
  const pairing = createPairing({ now, port: () => port, stops: () => desk.stops });
  const warned = new Map<string, { at: number; list: string[] }>();

  let asking: NodeJS.Timeout | undefined;
  const open = (first?: string, quiet = false) => {
    clearTimeout(asking);
    signedIn(); // An older address stops mattering once there is a newer one.
    signedIn = openOr(shell, () => {
      code = { value: secret(), until: now() + CODE_MS };
      opened = now();
      // After the #, so the browser never sends it in a request. It works once and not for long.
      return `http://127.0.0.1:${port}/#${code.value}${first && SHOW.test(first) ? `&show=${first}` : ''}`;
    }, o.fallbackMs, quiet);
  };
  /**
   * Asks a window that was there a moment ago. It looks every two seconds, so one that stays quiet was closed
   * with its own close button, and a new one has to open or the answers would wait unseen.
   */
  const orElse = (wanted: () => boolean, first: () => string | undefined, quiet = false) => {
    clearTimeout(asking);
    const before = looks;
    asking = setTimeout(() => { if (looks === before && wanted()) open(first(), quiet) }, o.aliveMs ?? ALIVE_MS).unref();
  };
  /** Where the window starts when it opens because something waits. Otherwise it starts on Home. */
  const due = () => desk.jobs().some(j => j.items.length) || elsewhere() > 0 ? 'tab:waiting' : acts?.waiting() ? 'tab:online' : work?.due() ?? (choosing() ? 'tab:home' : undefined);
  let started = false;
  const bring = (first?: string, o: { fromClaude?: boolean } = {}) => {
    const there = now() - seen <= SEEN_MS;
    // Claude could be the one asking, so the screen never changes under someone who is about to press something.
    if (o.fromClaude && there && (focused || editing)) return;
    fromClaude = o.fromClaude === true;
    // Only our own window can come forward when asked. A browser can't, so there a new window takes over,
    // unless the person is in the middle of typing something that would be lost.
    if (!there || (!canFront && !editing)) return open(first);
    wish = first && SHOW.test(first) ? first : ''; show++;
    orElse(() => true, () => first);
  };
  const warnings = (path: string) => {
    const w = warned.get(path);
    if (w && now() - w.at < 30_000) return w.list;
    const list = routes(path);
    warned.set(path, { at: now(), list });
    return list;
  };

  /** The newest job, if it ended early within the last hour. Nothing else would tell the person. */
  const endedEarly = (): PageState['ended_early'] => {
    const all = records.events(), e = all.findLast(x => x.type.startsWith('job.'));
    if (e?.type !== 'job.failed' || now() - Date.parse(e.ts) > 3_600_000) return undefined;
    const job = all.findLast(x => x.type === 'job.queued' && x.job_id === e.job_id);
    return job?.type === 'job.queued' ? { label: job.label, model_off: e.error_code === 'model_offline' } : undefined;
  };

  const state = async (): Promise<PageState> => {
    const s = o.settings(), due = records.due(), away = otherInUse(o.home), terminal = pairing.waiting(), early = endedEarly();
    return {
      ...(terminal && { terminal }), ...(early && { ended_early: early }), ...(pairing.on && { terminal_on: true as const }),
      ...(due && { records_due: due }),
      server_time: new Date(now()).toISOString(), show, started: started ||= records.events().some(e => e.type === 'job.queued'), ...(wish && { show_first: wish }), ...(fromClaude && { show_from_claude: true as const }), ...(s.model_off && { model_off: true as const }), ...(s.model_saves && { model_saves: s.model_saves }), ...(s.saved_at && { saved_at: s.saved_at }), stopped: desk.stopped, ...(o.hold?.paused && { paused: true as const }), model: s.model, ...(o.online && { search: o.online.company() }),
      approval: { bypass_minutes: s.bypass_minutes, max_release_chars: s.max_release_chars },
      limits: readLimits(o.home), start_level: startLevel(o.home), presets: PRESETS, preset_note: PRESET_NOTE,
      app: { installed: app.installed(), can_install: app.canInstall() },
      ...(o.care && { news: o.care.news(), ...((SUPPORT_EMAIL as string) ? { support_email: SUPPORT_EMAIL } : {}) }),
      jobs: desk.jobs(), copies: copies.list(), names_kept: desk.namesKept, asks: o.asks?.waiting() ?? [], everywhere: levels.everywhere(), form_gone: goneFromForm(o.home), ...(away && { other_computer: away }),
      folders: levels.folders().map(f => ({ ...f, broad: false, left_out: [], ...o.about?.(f.source), ...(o.online && !f.path.startsWith('mail:google:') && { online: o.online.folder(f.source) }), follow: f.mode === 'private' ? followOf(o.home, f.source, f.path) : 'nothing' as const, kind: f.path.startsWith('mail:') ? 'mail' as const : 'folder' as const, warnings: f.mode === 'private' && !f.path.startsWith('mail:') && f.source !== 'practice' ? warnings(f.path) : [] })),
      ...(work && { work: work.list(), kept: work.kept() }),
      ...(acts && { acts: acts.state() }),
      ...(o.mail && { mail: await o.mail.state() }),
    };
  };
  const other = createOther(o.home, o.other);
  const received = (): Received[] => {
    let text = '';
    try { text = readFileSync(receivedPath(o.home), 'utf8') } catch { return [] }
    const jobs = new Map(records.events().flatMap(e => e.type === 'job.queued' ? [[e.job_id, { label: e.label, source: e.source_id }] as const] : []));
    const alone = new Set(records.events().flatMap(e => e.type === 'gate.auto_released' ? [`${e.job_id}/${e.item.id}`] : []));
    return text.split('\n').filter(Boolean).slice(-200).reverse().flatMap(l => {
      try {
        const { ts, job_id, mode, chars, results } = JSON.parse(l) as Received, job = job_id ? jobs.get(job_id) : undefined;
        const names = job ? results.flatMap(r => { const alias = (r as { file?: unknown } | null)?.file, real = typeof alias === 'string' && desk.fileName(job.source, alias); return real ? [[alias, real]] : [] }) : [];
        const said = JSON.stringify(results), stands_for = job ? [...desk.names(job.source).values()].filter(s => said.includes(s.label)).map(s => ({ label: s.label, value: s.value ?? s.forms.join(' or ') })) : [];
        const unseen = results.flatMap(r => { const id = (r as { item_id?: unknown } | null)?.item_id; return typeof id === 'string' && alone.has(`${job_id}/${id}`) ? [id] : [] });
        return [{ ts, job_id, mode, chars, results, ...job, ...(names.length && { names: Object.fromEntries(names) as Record<string, string> }), ...(stands_for.length && { stands_for }), ...(unseen.length && { unseen }) }];
      } catch { return [] }
    });
  };

  /** What was let through comes from memory, or else from the copy of what Claude received. */
  const summaryOf = (job: string) => {
    let texts: unknown[] = [];
    try { if (desk.has(job)) texts = desk.results(job) } catch { /* everything is stopped */ }
    if (!texts.length) {
      try { texts = readFileSync(receivedPath(o.home), 'utf8').split('\n').filter(l => l.includes(`"${job}"`)).flatMap(l => { const r = JSON.parse(l) as Received; return r.job_id === job ? r.results : [] }) } catch { /* nothing kept */ }
    }
    return jobSummary(records.events(), job, texts);
  };

  const send = (res: ServerResponse, status: number, body: object) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  const refuse = (res: ServerResponse, status: number, message: string) => send(res, status, { error: { code: 'bad_input', message } });

  async function body(req: IncomingMessage): Promise<unknown> {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) { size += c.length; if (size > MAX_BODY) throw new LwError('too_large', 'That is too much text.'); parts.push(c) }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { throw new LwError('bad_input', 'The request could not be read.') }
  }

  /** What waits that a terminal can't show: files to pick and drafts. */
  const elsewhere = () => (o.asks?.waiting().length ?? 0) + copies.list().length;
  /** The model may not be asked before the person has chosen what happens to saved texts. */
  const choosing = () => o.settings().model_saves === 'ask' ? 1 : 0;
  /** Everything that only the window can show. */
  const inWindow = () => elsewhere() + (work?.waiting() ?? 0) + (acts?.waiting() ?? 0) + choosing();
  const checked = <T>(s: z.ZodType<T>, v: unknown): T => {
    const p = s.safeParse(v);
    if (!p.success) throw new LwError('bad_input', 'The request could not be read.');
    return p.data;
  };

  /** All a connected terminal can do: read what waits and decide about it, one answer at a time. Nothing here can show Claude more in future. */
  async function fromTerminal(name: string, post: boolean, url: URL, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!post && name === 'state') {
      if (url.searchParams.has('used')) pairing.used();
      return send(res, 200, {
        server_time: new Date(now()).toISOString(), elsewhere: elsewhere(),
        jobs: desk.jobs().map(({ job_id, label, running, items }) => ({ job_id, label, running, items })),
      } satisfies TerminalState);
    }
    if (!post && name === 'source') { pairing.used(); return send(res, 200, desk.source(url.searchParams.get('item') ?? '')) }
    if (!post || !['approve', 'reject', 'terminal-bye'].includes(name)) return refuse(res, 403, 'This can only be done in the Halfdoor window.');
    const raw = await body(req);
    pairing.used();
    if (name === 'approve') desk.approve(checked(Body.approve.extend({ items: z.array(Pick).length(1) }), raw).items);
    else if (name === 'reject') desk.reject(checked(Body.reject, raw).key);
    else pairing.end();
    send(res, 200, { ok: true });
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const self = `127.0.0.1:${port}`, url = new URL(req.url ?? '/', `http://${self}`), post = req.method === 'POST';
    const nonce = randomBytes(16).toString('base64');
    for (const [k, v] of Object.entries({
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; frame-src http://127.0.0.1:${port}/floor; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin',
    })) res.setHeader(k, v);

    // The exact address only: a website can point its own name at this computer.
    if (req.headers.host !== self) return refuse(res, 403, 'This address is not allowed.');
    if (req.headers.origin !== undefined ? req.headers.origin !== `http://${self}` : post) return refuse(res, 403, 'Another website cannot use this page.');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      const { look } = readChoices(o.home);
      res.end(html.replaceAll('__NONCE__', nonce).replace('<html lang="en">', look === 'auto' ? '$&' : `<html lang="en" data-theme="${look}">`));
      return;
    }
    if (!url.pathname.startsWith('/api/') || (!post && req.method !== 'GET')) return refuse(res, 404, 'There is nothing here.');
    if (post && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) return refuse(res, 415, 'The request could not be read.');
    const name = url.pathname.slice(5);

    if (post && name === 'session') {
      const given = z.strictObject({ code: z.string().max(200), front: z.boolean().default(false) }).safeParse(await body(req));
      const c = code;
      if (!given.success || !c || now() > c.until || !same(given.data.code, c.value)) return refuse(res, 403, 'This link was already used or is too old.');
      code = undefined;
      signedIn();
      o.preview?.forget();
      token = secret(); // Any page opened earlier stops working.
      seen = now(); looks++;
      canFront = given.data.front; wish = ''; editing = focused = false;
      return send(res, 200, { token });
    }
    if (post && name === 'reopen') {
      if (now() - opened < REOPEN_MS) return refuse(res, 429, 'A page was just opened. Look for the Halfdoor window.');
      open(due());
      return send(res, 200, { ok: true });
    }

    if (o.care?.over) return refuse(res, 401, 'Halfdoor was deleted from this computer.');
    const given = req.headers['x-lw-token'];
    if (typeof given === 'string' && pairing.check(given)) return fromTerminal(name, post, url, req, res);
    if (!token || typeof given !== 'string' || !same(given, token)) return refuse(res, 401, 'This page is not signed in.');
    seen = now(); looks++;
    if (!post) {
      const query = Object.fromEntries(url.searchParams);
      if (name === 'state') { editing = url.searchParams.has('editing'); focused = url.searchParams.has('focused'); return send(res, 200, await state()) }
      if (name === 'source') return send(res, 200, desk.source(url.searchParams.get('item') ?? ''));
      if (name === 'mail-folders' && o.mail) return send(res, 200, { folders: await o.mail.folders(url.searchParams.get('source') ?? '') });
      const ask = (k: string) => url.searchParams.get(k) ?? '';
      if (name === 'places' && o.folders) return send(res, 200, { places: await o.folders.places() });
      if (name === 'browse' && o.folders) return send(res, 200, await o.folders.browse(ask('path') || undefined));
      if (name === 'pick' && o.asks) return send(res, 200, await o.asks.look(ask('id'), ask('at')));
      if (name === 'files' && o.preview) return send(res, 200, await o.preview.files(url.searchParams.get('source') ?? '', url.searchParams.get('find') ?? ''));
      if (name === 'chat' && o.chat) return send(res, 200, o.chat.state());
      if (name === 'team' && o.scores && o.models) return send(res, 200, { team: await teamFor(o.home, o.scores, o.models) ?? null });
      if (name === 'scores' && o.scores) { await o.scores.refresh(); const scores = o.scores.page(); return send(res, 200, { ...(scores && { scores }) }) }
      if (name === 'guard' && o.guard) return send(res, 200, o.guard.plan());
      if (name === 'settings') return send(res, 200, { choices: readChoices(o.home), work: readWork(o.home), start_level: startLevel(o.home), unread_chars: o.settings().max_release_chars, limits: readLimits(o.home), ...(o.steer && { steer: o.steer.state() }), ...(usualHere() && { dates_here: usualHere()! }), can: { icon: !!o.icon }, ...(o.models && url.searchParams.has('models') && { models: await o.models.state() }) } satisfies PageSettings);
      if (name === 'summary') { const summary = summaryOf(ask('job')); return send(res, 200, { ...(summary && { summary }) }) }
      if (name === 'received') return send(res, 200, { entries: received() });
      if (name === 'record') return send(res, 200, buildRecord(records.events(), o.home, checked(Query.record, query), new Date(now())));
      if (name === 'records') return send(res, 200, records.state());
      if (name === 'records-plan') { const q = checked(Query.plan, query); return send(res, 200, records.plan(q.days, q.kinds)) }
      if (name === 'acts-history' && o.acts) return send(res, 200, { lines: o.acts.history() });
      const cared = o.care?.get(name, state, records.events);
      if (cared) return send(res, 200, await cared);
      const made = work?.get(name, url.searchParams);
      return made ? send(res, 200, await made) : refuse(res, 404, 'There is nothing here.');
    }
    const raw = await body(req);
    const cared = o.care?.post(name, raw);
    if (cared) {
      const answer = await cared;
      // Everything is gone, so this page has nothing left to ask. The screen it shows now needs no answer.
      if (o.care!.over) { token = undefined; seen = 0; if (res.destroyed) o.care!.ended(); else res.on('close', () => o.care!.ended()) }
      return send(res, 200, answer);
    }
    const done = acts?.post(name, raw) ?? work?.post(name, raw);
    if (done) return send(res, 200, await done);
    const read = <T>(s: z.ZodType<T>): T => checked(s, raw);
    const need = <T>(x: T | undefined): T => { if (!x) throw new LwError('internal', 'This is not available here.'); return x };
    switch (name) {
      case 'bye': token = undefined; seen = 0; o.preview?.forget(); break; // The person closed the window, so the next one may open at once.
      case 'everywhere': { const b = read(Body.everywhere); levels.changeEverywhere(b.words, { confirm: b.confirm }); break }
      case 'folder-add': { const b = read(Body['folder-add']); return send(res, 200, { ok: true, added: need(o.folders).add(b.paths, { confirm: b.confirm }) }) }
      case 'folder-remove': { const b = read(Body['folder-remove']); need(o.folders).remove(b.source, { confirm: b.confirm }); break }
      case 'folder-include': { const b = read(Body['folder-include']); need(o.folders).include(b.source, b.path, { confirm: b.confirm }); break }
      case 'pick': { const b = read(Body.pick); return send(res, 200, { ok: true, files: await need(o.asks).pick(b.id, b.paths, b.matching, b.best) }) }
      case 'pick-none': need(o.asks).none(read(Body['pick-none']).id); break;
      case 'approve': desk.approve(read(Body.approve).items); break;
      case 'approve-rest': { const b = read(Body['approve-rest']); desk.approveRest(b.job_id, b.items); break }
      case 'edit': { const b = read(Body.edit); desk.edit(b.key, b.hash, b.text); break }
      case 'reject': desk.reject(read(Body.reject).key); break;
      case 'level': { const b = read(Body.level); levels.change(b.source, b.level, { confirm: b.confirm, ...(b.minutes !== undefined && { minutes: b.minutes }) }); break }
      case 'mode': { const b = read(Body.mode); levels.setMode(b.source, b.mode, { confirm: b.confirm }); break }
      case 'preset': { const b = read(Body.preset); applyPreset(levels, b.source, b.preset); break }
      case 'privacy': {
        const b = read(Body.privacy);
        levels.changePrivacy(b.source, Object.fromEntries(Object.entries(b.change).filter(([, v]) => v !== undefined)), { confirm: b.confirm });
        break;
      }
      case 'mail-connect': o.mail?.connect(read(Body['mail-connect'])); break;
      case 'mail-check-keep': await o.mail?.checkKeep(); break;
      case 'mail-cancel': o.mail?.cancel(); break;
      case 'mail-choose': { const b = read(Body['mail-choose']); o.mail?.choose(b.source, Object.fromEntries(Object.entries(b.change).filter(([, v]) => v !== undefined)), { confirm: b.confirm }); break }
      case 'mail-signout': await o.mail?.signOut(read(Body['mail-source']).source); break;
      case 'mail-disconnect': await o.mail?.disconnect(read(Body['mail-source']).source); break;
      case 'records-rule': { const { confirm, ...rule } = read(Body['records-rule']); records.setRule(rule, confirm); break }
      case 'records-delete': { const b = read(Body['records-delete']); records.remove(b.before, b.kinds, b.confirm); break }
      case 'records-later': records.later(); break;
      case 'copy-save': return send(res, 200, { ok: true, saved: copies.save(read(Body['copy-save'])) });
      case 'mail-draft': {
        const b = read(Body['mail-draft']);
        if (!b.confirm) throw new LwError('needs_confirmation', 'A mail app may save this online, so it needs your confirmation.');
        (o.openBrowser ?? openInBrowser)(mailAddress(b.title, b.text)); break;
      }
      case 'copy-discard': copies.discard(read(Body['copy-discard']).copy_id); break;
      case 'terminal-allow': pairing.allow(read(Body['terminal-allow']).id); break;
      case 'terminal-deny': pairing.deny(read(Body['terminal-allow']).id); break;
      case 'terminal-off': pairing.end(); break;
      case 'forget-names': copies.clear(); desk.forgetNames(); break;
      case 'preview': {
        if (!o.preview) return refuse(res, 404, 'There is nothing here.');
        const gone = new AbortController();
        res.on('close', () => { if (!res.writableFinished) gone.abort() });
        const made = await o.preview.run(read(Body.preview), gone.signal);
        // A newer page may have signed in meanwhile. This one may no longer see anything.
        if (!token || !same(given, token)) return refuse(res, 401, 'This page is not signed in.');
        return send(res, 200, made);
      }
      case 'chat': { const c = need(o.chat); c.ask(read(Body.chat)); return send(res, 200, c.state()) }
      case 'chat-stop': { const c = need(o.chat); c.stop(); return send(res, 200, c.state()) }
      case 'chat-clear': { const c = need(o.chat); c.clear(); return send(res, 200, c.state()) }
      case 'wishes': { const c = need(o.chat); await c.setWishes(read(Body.wishes).wishes); return send(res, 200, c.state()) }
      case 'preview-forget': o.preview?.forget(); break;
      case 'settings': changeChoices(o.home, read(Change)); break;
      case 'settings-reset': resetChoices(o.home, levels); break;
      case 'model': { const b = read(Body.model); await need(o.models).choose(b.app, b.name); break }
      case 'team': { const b = read(Body.team); await need(o.models).team(b.kinds, b.name ?? undefined); break }
      case 'team-get': { const b = read(Body['team-get']); await need(o.models).download(b.name, b.kinds); break }
      case 'model-get': await need(o.models).download(read(Body['model-get']).name); break;
      case 'model-stop': need(o.models).cancel(); break;
      case 'scores-check': { const s = need(o.scores), { name: which } = read(Body['scores-check']); await s.refresh(which === undefined ? [] : [which]); s.start(which); break }
      case 'scores-stop': need(o.scores).stop(); break;
      case 'scores-forget': need(o.scores).forget(); break;
      case 'steer-add': need(o.steer).add(); break;
      case 'steer-stop': need(o.steer).stop(); break;
      // It is turned off first, which asks for a yes. Adding it again turns it on.
      case 'steer-remove': {
        if (readLimits(o.home).steer_check === 'on') throw new LwError('needs_confirmation', 'Turn it off first.');
        need(o.steer).remove(); changeLimit(o.home, 'steer_check', 'on'); o.settings(); break;
      }
      case 'start-level': { const b = read(Body['start-level']); changeStart(o.home, b.level, b.confirm); break }
      case 'unread-chars': { const b = read(Body['unread-chars']); changeUnread(o.home, b.chars, b.confirm); break }
      // Asking for the settings makes the core read them again, so that a stricter one counts at once.
      case 'limits': { const b = read(Body.limits); changeLimit(o.home, b.name, b.value, b.confirm); o.settings(); break }
      case 'follow': {
        const b = read(Body.follow), f = levels.folders().find(x => x.source === b.source);
        if (!f) throw new LwError('unknown_source', 'That folder is not here any more.');
        if (f.mode !== 'private') throw new LwError('bad_input', 'This folder is open, so Claude gets its answers anyway.');
        changeFollow(o.home, b.source, f.path, b.to, b.confirm);
        break;
      }
      case 'other-look': return send(res, 200, { ok: true, ...await other.look(read(Body['other-look']).address) });
      case 'other-use': { const b = read(Body['other-use']); await other.use(b.origin, b.name, b.confirm); o.chat?.clear(); break }
      case 'other-stop': other.stop(); break;
      case 'model-saves': {
        const b = read(Body['model-saves']);
        if (b.agree && !b.confirm) throw new LwError('needs_confirmation', 'The model app would save your files\' text, so it needs your confirmation.');
        writeAgreed(o.home, { saved: b.agree ? true : undefined });
        changeChoices(o.home, { saves_seen: false });
        break;
      }
      case 'model-again': await o.askModelAgain?.(); break;
      case 'saved-folder': {
        // Shows the folder around it, so the person can delete the one inside. Halfdoor never deletes what another app saved.
        const at = o.settings().saved_at;
        if (!at) throw new LwError('bad_input', 'There is nothing saved there any more.');
        (o.showFolder ?? showFolder)(dirname(at));
        break;
      }
      case 'form-folders': {
        if (!read(Body['form-folders']).keep) for (const id of goneFromForm(o.home)) need(o.folders).remove(id, { confirm: true });
        settleForm(o.home);
        break;
      }
      case 'guard': need(o.guard).add(read(Body.guard).sandbox); break;
      case 'app-install': return send(res, 200, { ok: true, where: app.install() });
      case 'app-remove': app.remove(); break;
      case 'stop': await o.stop(); break;
      case 'resume': await o.resume(); break;
      case 'pause': need(o.hold).pause(); break;
      case 'go-on': need(o.hold).goOn(); break;
      default: return refuse(res, 404, 'There is nothing here.');
    }
    send(res, 200, { ok: true });
  }

  const server = createServer((req, res) => {
    if (o.also?.(req, res)) return;
    handle(req, res).catch((e: unknown) => {
      if (res.headersSent) return void res.destroy();
      if (e instanceof LwError) return send(res, 400, { error: { code: e.code, message: e.message } });
      console.error('review window failed:', (e as Error).name);
      send(res, 500, { error: { code: 'internal', message: 'Something went wrong. Nothing was released.' } });
    });
  });
  server.requestTimeout = 15_000;
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) });
  port = (server.address() as AddressInfo).port;

  return {
    port, open,
    waiting: () => desk.jobs().reduce((n, j) => n + j.items.length, 0) + inWindow(),
    due,
    openFloor: () => bring('tab:home', { fromClaude: true }),
    bring,
    nudge(front = false) {
      if (!front && pairing.here && !inWindow()) return; // The person is reviewing in a terminal, and the answer shows up there.
      if (now() - seen <= SEEN_MS) {
        if (!front) return orElse(() => !pairing.here ? !!due() : inWindow() > 0, due, true);
        if (!canFront && !editing) return open(due());
        if (focused) return;
        wish = ''; fromClaude = true; show++;
        return orElse(() => true, due);
      }
      // A window that is still starting has an unused code. Once it signed in, only whether it is still there counts.
      if (!code || now() - opened > CODE_MS) open(due(), !front);
    },
    terminal: {
      ask(hash) {
        if (desk.stopped) throw new LwError('floor_stopped', 'Everything is stopped, so nothing is waiting for you.');
        return pairing.ask(hash);
      },
      claim: pairing.claim, cancel: pairing.cancel,
    },
    close: () => new Promise(ok => { signedIn(); clearTimeout(asking); token = code = undefined; pairing.end(); server.close(() => ok()); server.closeAllConnections() }),
  };
}
