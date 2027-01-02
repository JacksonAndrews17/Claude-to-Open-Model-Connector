/**
 * The rules between a local model and a website. The model only ever names a next step. What happens is decided here,
 * from the person's choices and from what the page really holds, so a page that talks the model round gains nothing by it.
 * Claude has no way to any of this.
 */
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { LwError } from '../contract/common.ts';
import { ActChoice, looserActs, NO_ACTS } from '../contract/act.ts';
import type { ActAsk, ActDid, ActField, ActGroup, ActLevel, ActLine, ActSite, ActTask, ActWarning } from '../contract/act.ts';
import type { ModelClient } from '../core/api.ts';
import { ensureHome, replaceFile } from '../core/home.ts';
import { tokens } from '../core/split.ts';
import { clean } from '../private/redact.ts';
import { readAddress } from '../online/address.ts';
import { findBrowser, openForPerson, openPage } from './browser.ts';
import type { BrowserDeps, Page } from './browser.ts';
import { planted, without } from '../work/planted.ts';
import type { Place } from '../work/planted.ts';
import { spot } from '../work/spot.ts';
import { nextMove } from './drive.ts';
import type { Move } from './drive.ts';
import { openGate } from './gate.ts';
import type { Gate, Own, Resolve } from './gate.ts';
import type { Seen, SeenThing } from './look.ts';
import { isTerms, linkSense, senseOf } from './signs.ts';
import type { Sense } from './signs.ts';

export interface ActDeps {
  home: string; now: () => Date;
  /** The person's model, and how much it can read at once. */ model(): Promise<{ model: ModelClient; context: number }>;
  /** Looks for private details in words that may go out. */ check(words: string, task: string, signal: AbortSignal, source?: string): Promise<{ warnings: ActWarning[]; private: string[] }>;
  onWaiting(): void; /** The person paused all work. Nothing new is begun until they go on. */ paused?(): boolean; /** What of Halfdoor itself no page may reach. */ own?(): Own[]; browser?: BrowserDeps; resolve?: Resolve; /** When a start counts as slow. */ slowMs?: number;
  /** What to do with text on a page that talks to an AI, and whether the model is asked to look for it too. */ planted?(): 'leave_out' | 'tell' | 'off'; steering?(): boolean;
}
export interface ActSettings { choice: ActChoice; sites: ActSite[]; /** How many forms no longer wait. */ known: number; /** A browser that can be used is here. */ browser: boolean; signing_in?: string; /** They said they are done, and the browser is saving it. */ saving?: true }
export type ActAnswer = 'yes' | 'no' | /** Yes, and this form no longer waits. */ 'always' | /** After a hand-over or a sign-in. */ 'carry_on' | 'finished';
export interface Acts {
  settings(): ActSettings;
  choose(to: ActChoice, confirm?: boolean): void;
  addSite(text: string): ActSite;
  /** Its sign-in goes too. */ removeSite(host: string): Promise<void>;
  /** Opens the browser for the person, with nothing connected to it. */ signIn(host: string): Promise<void>;
  /** They say they are done. */ signedIn(host: string): Promise<void>;
  signOut(host: string): Promise<void>;
  forgetForms(): void;
  start(o: { task: string; facts?: string; choice?: ActChoice; confirm?: boolean }): string;
  /** The same task for each part of a job's results, one after another. Results of private files go out this way, so it always needs the person's yes. */
  startAll(o: { task: string; title: string; source: string; parts: { about?: string; facts: string }[]; choice?: ActChoice; confirm?: boolean }): string;
  groups(): ActGroup[]; /** The folder was removed: what was made from it stops. */ dropSource(source: string): void;
  answer(id: string, to: ActAnswer, values?: string[]): Promise<void>;
  tasks(): ActTask[]; waiting(): ActAsk[];
  /** A task, or all of a group. */ stop(id: string): void; stopAll(): void; /** A task runs or waits, or the person is signing in. */ busy(): boolean; discard(id: string): void;
  /** A port of Halfdoor's own pages, which no website may reach. */ closePort(port: number): void;
  history(): ActLine[]; clear(): void; prune(before: string): void;
  close(): Promise<void>;
}

const Saved = z.object({ choice: ActChoice, sites: z.array(z.object({ host: z.string(), start: z.string(), signed_in: z.string().optional() })), known: z.array(z.string()) });
interface Saved { choice: ActChoice; sites: ActSite[]; known: string[] }
interface Waits { ask: ActAsk; done(a: { to: ActAnswer; values?: string[] }): void }
interface Group { id: string; title: string; source: string; ids: string[] }
interface Running {
  view: ActTask; facts: string; group?: Group; own?: ActChoice; abort: AbortController; waits?: Waits;
  /** What each site showed, to notice text that moves from one to another. */ read: Map<string, string>;
  pages: Map<string, Page>; folder?: string; now?: { page: Page; site: string; folder: string }; /** Sites the person signed in to for this task. */ signed?: Set<string>;
}
/** A finished plan. Nothing of it has touched the page. */
interface Plan { look: Seen; fields: { thing: SeenThing; value: string }[]; button?: SeenThing; sense?: Sense; left: string[]; form: number; /** Where it sends to. */ to: string;
  /** What the page itself had filled in there. It goes along. */ also: { n: number; label: string; value: string }[] }

const LIVE = new Set<ActTask['state']>(['queued', 'working', 'waiting', 'handed_over']);
const MOST_TASKS = 30, MOST_PARTS = 500, MOST_LINES = 2000, KEEP_READ = 400_000;
export const AUTOMATIC = 'Sent automatically by an assistant on my computer. I have not read this message myself.';
const same = (s: string) => clean(s).toLowerCase().replace(/\s+/g, ' ').trim();
const words = (s: string) => same(s).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Whether a text brings something along from another one: all of it, four words in a row, or a number or address. */
export function brings(value: string, from: string, known: string): boolean {
  const f = same(from), k = same(known), v = same(value), new_ = (s: string) => f.includes(s) && !k.includes(s);
  if (v.length >= 4 && v.length < 300 && new_(v)) return true;
  if ((v.match(/\S*[@\d]\S*/g) ?? []).some(t => { const s = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return s.length >= 5 && new_(s) })) return true;
  const w = words(value), fw = ` ${words(from).join(' ')} `, kw = ` ${words(known).join(' ')} `;
  return w.some((_, i) => { if (i + 4 > w.length) return false; const run = ` ${w.slice(i, i + 4).join(' ')} `; return fw.includes(run) && !kw.includes(run) });
}
/** Whether the person wrote this site or address as a whole. hop.example is not named by shop.example. */
export function names(task: string, what: string): boolean {
  const t = same(task), w = same(what);
  for (let i = t.indexOf(w); w && i >= 0; i = t.indexOf(w, i + 1)) if (!/[\p{L}\p{N}-]$/u.test(t.slice(0, i)) && !/^(?:[\p{L}\p{N}-]|[./?&=#%_~+:@]+[\p{L}\p{N}])/u.test(t.slice(i + w.length))) return true;
  return false;
}
const covers = (site: string, host: string) => host === site || host.endsWith(`.${site}`);
/** Names under which anyone can have a site, so one of them alone is not a site. */
/** Gmail stays out: the text for Google's review says that Halfdoor only reads its messages. */
export const closedSite = (host: string): boolean => /^(?:mail|inbox)\.google\.com$|(?:^|\.)(?:gmail|googlemail)\.com$/.test(host);
const SHARED = /^(?:(?:co|com|org|net|gov|ac|edu|ne|or|go)\.[a-z]{2}|github\.io|gitlab\.io|vercel\.app|netlify\.app|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|herokuapp\.com|blogspot\.com|wordpress\.com|appspot\.com|azurewebsites\.net|cloudfront\.net|amazonaws\.com|myshopify\.com)$/;

/** A site is named too by an address on it. */
const hostNamed = (task: string, host: string) => { const bare = host.replace(/^www\./, ''); return (same(task).match(/[\p{L}\p{N}.-]+\.[\p{L}\p{N}-]+/gu) ?? []).some(h => h.replace(/^www\./, '') === bare) };

/**
 * The places to cut, without the things in them that can be pressed or filled. Only what look.ts wrote for such a thing
 * counts as one, so a page can't keep its text by writing "[9]" in it. What a thing holds, such as its choices, stays
 * unless that is planted text itself.
 */
export function around(page: Pick<Seen, 'text' | 'things'>, places: readonly Place[]): Place[] {
  if (!places.length) return [];
  const by = new Map(page.things.map(t => [t.n, t])), keep: Place[] = [], out: Place[] = [];
  for (const m of page.text.matchAll(/\[(\d+)\] /g)) {
    const t = by.get(Number(m[1])), [head, holds] = t?.wrote ?? ['', ''];
    if (!head || m.index < (keep.at(-1)?.to ?? 0) || !page.text.startsWith(head, m.index)) continue;
    const to = m.index + head.length;
    keep.push({ from: m.index, to: holds && page.text.startsWith(holds, to) && !planted(holds).length ? to + holds.length : to });
  }
  for (const p of places) {
    let at = p.from;
    for (const k of keep) if (k.to > at && k.from < p.to) { if (k.from > at) out.push({ from: at, to: k.from }); at = k.to }
    if (at < p.to) out.push({ from: at, to: p.to });
  }
  return out;
}

export function createActs(o: ActDeps): Acts {
  const { home, now } = o, path = join(home, 'acts.json'), list = join(home, 'acts.jsonl'), folders = join(home, 'online-browser');
  const tasks = new Map<string, Running>(), groups = new Map<string, Group>(), /** Windows the person took over and still has open. */ taken = new Map<Page, { r: Running; folders: string[] }>();
  const ports = new Set<number>();
  let turn: Promise<unknown> = Promise.resolve(), signing: { host: string; close(keep?: boolean): Promise<boolean>; gate: Gate; ending?: Promise<boolean> } | undefined, gone = false;

  const read = (): Saved => { try { return Saved.parse(JSON.parse(readFileSync(path, 'utf8'))) as Saved } catch { return { choice: NO_ACTS, sites: [], known: [] } } };
  function write(change: Partial<Saved>) {
    ensureHome(home);
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ ...read(), ...change }, null, 2) + '\n', { mode: 0o600 });
    replaceFile(temp, path);
  }
  const siteFor = (host: string, s = read()) => s.sites.filter(x => covers(x.host, host)).sort((a, b) => b.host.length - a.host.length)[0];
  const folderOf = (host: string) => join(folders, createHash('sha256').update(host).digest('hex').slice(0, 20));
  const choiceOf = (r: Running): ActChoice => r.own ?? read().choice;
  const change = (r: Running, v: Partial<ActTask>) => { Object.assign(r.view, v) };

  /** Written down before it is done: if this fails, it doesn't happen. */
  function note(r: Running, did: ActDid, site: string, what: string, by: 'asked' | 'allowed', fields?: { label: string; value: string }[]) {
    const line: ActLine = { ts: now().toISOString(), task_id: r.view.id, task: r.view.task.slice(0, 200), ...(r.view.about && { about: r.view.about }), did, site, words: what.slice(0, 500), by, ...(fields?.length && { fields: fields.map(f => ({ label: f.label.slice(0, 200), value: f.value.slice(0, 2000) })) }) };
    ensureHome(home);
    appendFileSync(list, JSON.stringify(line) + '\n', { mode: 0o600 });
    r.view.did.push(line);
  }
  function wait(r: Running, ask: Omit<ActAsk, 'id' | 'task_id'>, state: 'waiting' | 'handed_over' = 'waiting'): Promise<{ to: ActAnswer; values?: string[] }> {
    const full: ActAsk = { id: randomUUID(), task_id: r.view.id, ...ask };
    return new Promise((ok, no) => {
      const stop = () => no(new LwError('cancelled', 'Stopped.'));
      if (r.abort.signal.aborted) return stop();
      r.abort.signal.addEventListener('abort', stop, { once: true });
      r.waits = { ask: full, done: a => { r.abort.signal.removeEventListener('abort', stop); delete r.waits; change(r, { asks: [], state: 'working' }); ok(a) } };
      change(r, { asks: [full], state });
      o.onWaiting();
    });
  }

  /** The browser for one address. Each named site has its own, and all others share one that is thrown away. */
  async function pageFor(r: Running, url: string, gate: Gate): Promise<{ page: Page; site: string; folder: string } | undefined> {
    const host = new URL(url).hostname, site = siteFor(host), c = choiceOf(r);
    if (!site && c.sites !== 'any') return undefined;
    const own = site && c.sign_in && site.signed_in, folder = own ? folderOf(site.host) : (r.folder ??= join(folders, `task-${r.view.id}`));
    // The choices as they are at each moment, so that a tightened one counts at once.
    const may = (u: string) => {
      if (u === 'about:blank') return true;
      let at: URL;
      try { at = readAddress(u) } catch { return false }
      if (closedSite(at.hostname)) return false;
      const s = siteFor(at.hostname), c2 = choiceOf(r);
      if (own) return s?.host === site.host && c2.sign_in;
      return s ? !(c2.sign_in && s.signed_in) : c2.sites === 'any';
    };
    let page = r.pages.get(folder);
    if (!page) {
      const slow = setTimeout(() => change(r, { note: 'The browser is starting. The first time can take a minute or two.' }), o.slowMs ?? 4000);
      try { r.pages.set(folder, page = await openPage({ folder, gate: gate.port, signal: r.abort.signal }, may, o.browser)) } finally { clearTimeout(slow); delete r.view.note }
    }
    return { page, site: site?.host ?? host, folder };
  }

  /** Turns what the model wants into a plan, or says why it can't be one. */
  function plan(look: Seen, m: Move): Plan | string {
    const by = new Map(look.things.map(t => [t.n, t])), fields: Plan['fields'] = [], left: string[] = [];
    let button = m.n === undefined ? undefined : by.get(m.n);
    if (m.n !== undefined && (!button || button.role === 'field')) return 'There is no such button on this page.';
    for (const f of m.do === 'fill' ? m.fields : []) {
      const t = by.get(f.n);
      if (t?.role !== 'field') return `Number ${f.n} is not a field that can be filled.`;
      const box = t.type === 'checkbox' || t.type === 'radio', value = box ? (/^(?:yes|true|on|ticked|1)$/i.test(f.value.trim()) ? 'yes' : 'no') : f.value;
      if (t.type === 'select' && !t.options?.includes(value)) return `"${value.slice(0, 80)}" is not one of the choices of "${t.label}".`;
      // Saying yes to terms is never filled in for someone.
      if (box && value === 'yes' && isTerms(t.label)) { left.push(t.label); continue }
      fields.push({ thing: t, value });
    }
    // Small models often fill in a form and leave its button out. Where the form has only one, that is the one meant.
    const filledIn = m.do === 'fill' ? [...new Set(m.fields.map(f => by.get(f.n)!.form))] : [], ofForm = look.things.filter(x => x.role === 'button' && x.form === filledIn[0]);
    if (!button && filledIn.length === 1 && look.forms[filledIn[0]!]!.real && ofForm.length === 1) button = ofForm[0];
    if (!button) return fields.length || left.length ? 'Name the button that goes with these fields.' : 'Name what to fill in or press.';
    if (button.type === 'off') return 'That button is switched off. Something may still be missing.';
    const form = look.forms[button.form]!, other = fields.find(f => f.thing.form !== button.form);
    if (other) return `"${other.thing.label}" and the button belong to different forms.`;
    const to = button.action ?? form.action, asks = button.asks ?? form.asks, beside = look.things.filter(t => t.role === 'field' && t.form === button.form), filled = (t: SeenThing) => { const f = fields.find(x => x.thing.n === t.n), box = t.checked !== undefined; return box ? (f ? f.value === 'yes' : !!t.checked) : !!(f ? f.value : t.value)?.trim() };
    const sense = senseOf({ labels: button.labels, near: form.near, page: look.text, url: look.url, to, pays: look.pays, unread: form.unread, asks, sends: form.real && !asks, fields: beside.map(t => ({ label: t.label, type: t.type ?? '', filled: filled(t) })) });
    const also = beside.filter(t => !fields.some(f => f.thing.n === t.n) && filled(t)).map(t => ({ n: t.n, label: t.label, value: t.checked !== undefined ? 'ticked' : t.value ?? '' }));
    return { look, fields, button, sense, left: [...left, ...form.secrets, ...form.files], form: button.form, to, also };
  }
  /** What a plan is, apart from its values. The same form has the same one tomorrow. */
  const shapeOf = (p: Plan) => { const u = new URL(p.look.url); return createHash('sha256').update(JSON.stringify([u.hostname, u.pathname.replace(/\d+/g, '#'), p.to.split(/[?#]/)[0]!.replace(/\d+/g, '#'), p.button?.labels, p.fields.map(f => [f.thing.label, f.thing.type]), p.sense?.means, p.also.map(f => [f.label, f.value])])).digest('hex').slice(0, 32) };
  /** Everything that has to be the same between the yes and the press. */
  const exact = (p: Plan) => JSON.stringify([p.look.doc, p.look.url, p.to, p.button?.n, p.button?.labels, p.sense?.means, p.fields.map(f => [f.thing.n, f.thing.label, f.thing.type]), p.left, p.also]);

  /** One form, message or button: asked about if needed, written down, done and looked at. Says what came of it. */
  async function act(r: Running, m: Move, look: Seen): Promise<string> {
    const at = r.now!, p = plan(look, m);
    if (typeof p === 'string') return p;
    const s = p.sense!, c = choiceOf(r), kind = s.message ? 'message' as const : 'form' as const, level: ActLevel = s.looks && !p.fields.length ? 'allow' : kind === 'message' ? c.messages : c.forms;
    const told = `"${p.button!.label || 'a button without words'}"`, refuse = (why: string) => { note(r, 'not_allowed', at.site, `${p.button!.label}: ${why}`, 'allowed'); return why };
    if (level === 'off') return refuse(`The person has not allowed ${kind === 'message' ? 'sending messages' : 'filling in forms or pressing buttons'}.`);
    if ((s.means === 'buys' || s.order) && !c.orders) return refuse('The person has not allowed preparing orders.');
    const secret = look.forms[p.form]!.secrets.length > 0;
    if (secret && look.password && !look.pays) return 'This form asks for a password. Choose sign_in, so that the person can sign in.';
    const mine = s.means === 'buys' || s.means === 'agrees' || secret ? (secret && s.means !== 'buys' && s.means !== 'agrees' ? 'secret' as const : s.means as 'buys' | 'agrees') : p.left.some(isTerms) ? 'agrees' as const : undefined;

    const host = new URL(look.url).hostname, goes = (() => { try { const u = new URL(p.to); return u.protocol === 'javascript:' ? host : u.hostname || '?' } catch { return '?' } })();
    // Wherever its answer would show, in this window or another, the form itself would be gone.
    if (goes !== host && !siteFor(goes) && c.sites !== 'any') return refuse(`It sends to ${goes === '?' ? 'an address that can\'t be read' : goes}, which is not one of the sites the person named.`);
    const known = r.view.task + '\n' + r.facts, others = [...r.read].filter(([h]) => h !== at.site).map(([, t]) => t).join('\n'), here = r.read.get(at.site) ?? '';
    const isKnown = read().known.includes(shapeOf(p)), fields: ActField[] = [], all = new Set<ActWarning>();
    for (const f of p.fields) {
      const w = new Set<ActWarning>(), typed = ['text', 'long', 'rich', 'search', 'email', 'tel', 'url', 'number'].includes(f.thing.type ?? '');
      let hidden: string[] = [];
      if (typed && f.value.trim()) {
        if (brings(f.value, others, known)) w.add('from_other_site');
        if (brings(f.value, here, known)) w.add('from_page');
        if (level !== 'allow') { const r2 = await o.check(f.value, known, r.abort.signal, r.group?.source); 
          // What the person wrote in the task themselves is meant to be used.
          hidden = r2.private.filter(v => !same(r.view.task).includes(same(v)));
          for (const x of r2.warnings) if (x !== 'private_detail' || hidden.length) w.add(x);
        }
      }
      fields.push({ label: f.thing.label || 'A field without a name', value: f.value, private: hidden, warnings: [...w] });
      w.forEach(x => all.add(x));
    }
    const along = p.also.map(f => ({ label: f.label || 'A field without a name', value: f.value }));
    if (goes !== host && !(siteFor(goes)?.host === at.site)) all.add('goes_elsewhere');
    if (s.means === 'unclear' && !isKnown) all.add(look.forms[p.form]!.unread ? 'unread_part' : 'unclear');
    if (!isKnown && !s.looks) all.add('new_form');
    // A page can send the model to a site the person never heard of.
    if (!s.looks && !siteFor(host) && !hostNamed(r.view.task, host)) all.add('unnamed_site');
    r.abort.signal.throwIfAborted();
    // Without room for the line that says nobody read it, a message waits for the person.
    const long = kind === 'message' ? p.fields.filter(f => (f.thing.type === 'long' || f.thing.type === 'rich') && f.value.trim()).sort((a, b) => b.value.length - a.value.length)[0] : undefined;
    const free = level === 'allow' ? !all.has('unclear') && !all.has('unread_part') && !(kind === 'message' && !mine && !long)
      : level === 'ask_if_unsure' && !all.size && !(kind === 'message' && !mine && !long);
    let by: 'asked' | 'allowed' = 'allowed';
    if (!free) {
      const a = await wait(r, { kind, site: at.site, to: goes !== host ? [goes] : [], button: p.button!.label, fields: [...fields, ...along.map(f => ({ ...f, private: [], warnings: [], by_page: true as const }))], warnings: [...all], left: p.left, ...(mine && { why: mine }) });
      if (a.to === 'no') { note(r, 'not_allowed', at.site, p.button!.label, 'asked'); return `The person said no to ${told}. Don't try it again.` }
      a.values?.forEach((v, i) => { const f = p.fields[i]; if (f && typeof v === 'string' && !(f.thing.type === 'select' && !f.thing.options?.includes(v))) f.value = v });
      if (a.to === 'always' && !mine) write({ known: [...new Set([...read().known, shapeOf(p)])].slice(-500) });
      by = 'asked';
    } else if (kind === 'message' && !mine && long) long.value = `${long.value.trimEnd()}\n\n${AUTOMATIC}`;

    // The setting as it is now, and the page as it is now.
    await held(r); r.abort.signal.throwIfAborted();
    const c2 = choiceOf(r);
    if ((kind === 'message' ? c2.messages : c2.forms) === 'off' && !(s.looks && !p.fields.length)) return refuse('The person has switched this off.');
    const again = async (): Promise<Plan | undefined> => { const l = await at.page.look(), q = plan(l, { ...m, n: p.button!.n, fields: [...p.fields.map(f => ({ n: f.thing.n, value: f.value })), ...m.fields.filter(f => p.left.includes(look.things.find(t => t.n === f.n)?.label ?? '\0'))] }); return typeof q === 'string' || exact(q) !== exact(p) ? undefined : q };
    const moved = 'The page changed before this could be done, so nothing was sent. Look at it again.';
    if (!await again()) return moved;
    if (p.fields.length) note(r, 'filled', at.site, p.button!.label, by, p.fields.map(f => ({ label: f.thing.label, value: f.value })));
    for (const f of p.fields) {
      const done = await at.page.set(f.thing.n, f.value);
      if (done !== 'ok') return done === 'gone' ? moved : `"${f.thing.label}" did not take that value.`;
    }
    const q = await again();
    if (!q) return 'The page changed while it was being filled in, so the button was not pressed. Look at it again.';
    const off = q.fields.find(f => f.thing.type === 'checkbox' || f.thing.type === 'radio' ? f.thing.checked !== (f.value === 'yes') : same(f.thing.value ?? '') !== same(f.value).slice(0, 5000).trim());
    if (off && !/^(?:number|tel|color|range)$/.test(off.thing.type ?? '')) return `"${off.thing.label}" shows something else than what was filled in, so the button was not pressed.`;

    if (mine) return hand(r, p.button!.label, fields, mine, p.left, by);
    note(r, kind === 'message' ? 'sent' : 'pressed', at.site, p.button!.label, by, s.looks ? undefined : along);
    const done = await at.page.press(p.button!.n);
    return done === 'ok' ? `${told} was pressed. Look at the page to see what came of it.` : done === 'covered' ? 'Something lies over that button, so it was not pressed.' : moved;
  }

  /** Lets go of the page. The person does the last step there. */
  async function hand(r: Running, label: string, fields: ActField[], why: 'buys' | 'agrees' | 'secret', left: string[], by: 'asked' | 'allowed'): Promise<string> {
    const at = r.now!;
    note(r, 'handed_over', at.site, label, by);
    await at.page.handOver();
    const a = await wait(r, { kind: 'hand_over', site: at.site, to: [], button: label, fields, warnings: [], why, left }, 'handed_over');
    if (a.to !== 'carry_on') throw new Ended();
    await at.page.takeBack();
    return `The person took over at "${label || 'a button without words'}" and says to go on. Look at the page to see where things are.`;
  }

  async function open(r: Running, text: string, gate: Gate): Promise<string> {
    // An address in a file is not one the person gave.
    const said = text.trim(), known = r.view.task;
    let u: URL;
    try { u = readAddress(/^https?:\/\//i.test(said) ? said : `https://${said}`) } catch { return 'That is not a web address.' }
    if (closedSite(u.hostname)) return 'Halfdoor does not act in Gmail.';
    const site = siteFor(u.hostname), c = choiceOf(r);
    if (!site && c.sites !== 'any') { note(r, 'not_allowed', u.hostname, 'Opening it', 'allowed'); return `${u.hostname} is not one of the sites the person named.` }
    // The bare site opens where the person said. Any other name or a longer address can carry words, so it has to come from them too.
    const bare = u.pathname === '/' && !u.search, its = !!site && [site.host, `www.${site.host}`, new URL(site.start).hostname].includes(u.hostname);
    if (bare && its) return go(r, new URL(site!.start).href, gate);
    if (names(known, said) || (bare && hostNamed(known, u.hostname))) return go(r, u.href, gate);
    if (c.forms === 'off' && (!bare || site)) return 'Open the site by its name only, and go on from there.';
    if (c.forms !== 'allow') {
      const name = u.hostname.replace(/^www\./, ''), sub = site ? name.slice(0, -site.host.length - 1) : name;
      // Anyone can have a site whose name takes words along, such as what-it-read.example.com.
      const carried = (bare ? sub : decodeURIComponent(u.href.replace(/%(?![\da-f]{2})/gi, ''))).replace(/[/?&=#_.:;,+~-]+/g, ' '), { warnings: seen, private: hidden } = await o.check(carried, known, r.abort.signal, r.group?.source), warnings = new Set(seen);
      const others = [...r.read].filter(([h]) => h !== (site?.host ?? u.hostname)).map(([, t]) => t).join('\n');
      if (brings(carried, others, known)) warnings.add('from_other_site');
      if (brings(carried, r.facts, known)) warnings.add('from_file');
      const odd = bare && (site ? sub.length > 15 || /\d{3}|-.*-/.test(sub) : name.split('.').length > 2 || name.length > 40), worry = odd || [...warnings].some(w => !bare || w !== 'not_checked') || (!bare && !site);
      if (worry || (c.forms === 'ask_each' && (!bare || site))) {
        if (c.forms === 'off') return 'That address is not in the task, so it was not opened.';
        const a = await wait(r, { kind: 'address', site: site?.host ?? u.hostname, to: [], fields: [{ label: 'Address', value: u.href, private: hidden, warnings: [...warnings] }], warnings: ['address', ...warnings], left: [] });
        if (a.to === 'no') return 'The person said no to that address.';
      }
    }
    return go(r, u.href, gate);
  }
  async function go(r: Running, url: string, gate: Gate): Promise<string> {
    const at = await pageFor(r, url, gate);
    if (!at) { note(r, 'not_allowed', new URL(url).hostname, 'Opening it', 'allowed'); return `${new URL(url).hostname} is not one of the sites the person named.` }
    r.now = at; change(r, { site: at.site });
    note(r, 'opened', at.site, url.split(/[?#]/)[0]!, 'allowed');
    const done = await at.page.go(url);
    return done === 'ok' ? 'The page opened.' : done === 'not_allowed' ? 'The page led to another site, and was stopped.' : 'The page could not be opened.';
  }
  async function follow(r: Running, m: Move, look: Seen, gate: Gate): Promise<string> {
    const t = look.things.find(x => x.n === m.n && x.role === 'link');
    if (!t?.href) return 'There is no such link on this page.';
    let u: URL;
    try { u = readAddress(t.href, new URL(look.url)) } catch { return 'That link does not lead to a page.' }
    if (u.href === look.url) return 'You are on that page already: it is the one shown. Do the next step of the task on it.';
    const means = linkSense({ labels: t.labels, href: u.href, page: look.text, url: look.url, pays: look.pays }), c = choiceOf(r);
    if (means === 'buys' || means === 'agrees') {
      const no = c.forms === 'off' ? 'pressing things' : means === 'buys' && !c.orders ? 'preparing orders' : undefined;
      if (no) { note(r, 'not_allowed', r.now!.site, t.label, 'allowed'); return `That link may ${means === 'buys' ? 'order or pay for something' : 'agree to something'}, and the person has not allowed ${no}.` }
      return hand(r, t.label, [], means, [], 'allowed');
    }
    if (means === 'unclear') {
      const key = createHash('sha256').update(JSON.stringify([new URL(look.url).hostname, u.hostname, u.pathname.replace(/\d+/g, '#'), t.labels])).digest('hex').slice(0, 32);
      if (c.forms === 'off') { note(r, 'not_allowed', r.now!.site, t.label, 'allowed'); return 'That link may do something, and the person has not allowed pressing things.' }
      if (!read().known.includes(key)) {
        const a = await wait(r, { kind: 'form', site: r.now!.site, to: u.hostname !== new URL(look.url).hostname ? [u.hostname] : [], button: t.label, fields: [], warnings: ['unclear'], left: [] });
        if (a.to === 'no') return 'The person said no to that link.';
        if (a.to === 'always') write({ known: [...read().known, key].slice(-500) });
      }
    }
    return go(r, u.href, gate);
  }
  /** A site the person signed in to shows its sign-in again. */
  const signedOut = (r: Running, look?: Seen) => !!look && !!r.now && choiceOf(r).sign_in && !!siteFor(r.now.site)?.signed_in
    && (look.password || (look.things.some(t => /^(sign|log) ?in\b/i.test(t.label)) && !look.things.some(t => /\b(sign|log) ?(out|off)\b/i.test(t.label))));
  async function askSignIn(r: Running, again = false): Promise<string> {
    const at = r.now;
    if (!at) return 'Open the site first.';
    if (!choiceOf(r).sign_in) return 'The person has not allowed using sites they signed in to.';
    // Closed first: while the person signs in, nothing of Halfdoor is connected to this site.
    for (const [folder, p] of r.pages) if (p === at.page) { r.pages.delete(folder); await p.close() }
    delete r.now;
    const a = await wait(r, { kind: 'sign_in', site: at.site, ...(again && { again }), to: [], fields: [], warnings: [], left: [] });
    if (a.to === 'no' || !siteFor(at.site)?.signed_in) return 'The person did not sign in.';
    (r.signed ??= new Set()).add(at.site);
    return `The person signed in to ${at.site}. Open it again.`;
  }

  /** Waits while all work is paused. */
  async function held(r: Running) { while (o.paused?.() && !r.abort.signal.aborted) await new Promise(ok => setTimeout(ok, 200)) }
  /** What the model reads of a page. What can be pressed or filled always stays, or the model could not do that. It never replaces the rules on what may be pressed. */
  async function readable(r: Running, page: Seen, seen: Map<string, string>, model: ModelClient, context: number): Promise<string> {
    const how = o.planted?.() ?? 'off', had = seen.get(page.text);
    if (how === 'off' || had !== undefined) return had ?? page.text;
    const { places } = await spot(page.text, { model, context, signal: r.abort.signal, steering: !!o.steering?.() });
    if (places.length && page.url.startsWith('http')) change(r, { steered: [...new Set([...r.view.steered ?? [], new URL(page.url).hostname])] });
    const text = how === 'tell' ? page.text : without(page.text, around(page, places));
    seen.set(page.text, text);
    return text;
  }
  class Ended extends Error {}
  const TOOK_OVER = 'You took over from here.';
  async function run(r: Running) {
    let gate: Gate | undefined, over: Partial<ActTask> = { state: 'failed' };
    const signal = r.abort.signal, notes: string[] = [], seen = new Map<string, string>();
    try {
      signal.throwIfAborted();
      const { model, context } = await o.model();
      if (tokens(r.view.task + r.facts) > context / 2) { over = { state: 'stuck', note: 'This is too long for the model to read next to a page. Choose fewer results, or a model that reads more at once.' }; return }
      gate = await openGate({ home_network: () => choiceOf(r).home_network, own: () => [...ports].map(port => ({ port })).concat(o.own?.() ?? []), ...(o.resolve && { resolve: o.resolve }) });
      let said = '', part = 0, bad = 0, last = '', repeats = 0, early = false;
      for (let step = 0; ; step++) {
        await held(r); signal.throwIfAborted();
        if (step >= (choiceOf(r).long ? 200 : 40)) { over = { state: 'stuck', note: 'It took too many steps, so it stopped.' }; return }
        const look = r.now ? await r.now.page.look() : undefined;
        if (look && r.now) {
          const host = look.url.startsWith('http') ? new URL(look.url).hostname : '', had = r.read.get(r.now.site) ?? '';
          if (host && !had.includes(look.text)) r.read.set(r.now.site, `${had}\n${look.text}`.slice(-KEEP_READ));
          const n = r.now.page.news();
          if (n.stopped.length) said += ` It tried to go to ${n.stopped[0]}, which was stopped.`;
          if (n.asked.length) said += ` The page asked "${n.asked[0]}", and Halfdoor answered no. Only the person can say yes to that.`;
        }
        const c = choiceOf(r), sites = read().sites.map(s => s.host);
        const shown = look?.url.startsWith('http') ? { ...look, text: await readable(r, look, seen, model, context) } : undefined;
        const m = await nextMove(model, context, { task: r.view.task, facts: r.facts, sites, any: c.sites === 'any', done: r.view.did.filter(d => d.did !== 'not_allowed').map(d => `${d.did} "${d.words.slice(0, 80)}" on ${d.site}`), notes, ...(shown && { page: shown }), part, said }, signal);
        await held(r); signal.throwIfAborted();
        if (!m) { if (++bad >= 3) { over = { state: 'stuck', note: 'The model did not give usable answers. Another model may do better.' }; return } said = 'Your answer could not be used. Answer with the JSON asked for.'; continue }
        bad = 0;
        const key = m.end ? 'end' : JSON.stringify([m.do, m.n, m.text, m.fields, look?.text.length, part]);
        repeats = key === last ? repeats + 1 : 0; last = key;
        if (repeats >= 3) { over = { state: 'stuck', note: 'The model kept trying the same thing, so it stopped.' }; return }
        if (m.note) notes.push(m.note);
        // Giving up before looking at anything gets one more try.
        if (m.do === 'stuck' && !look && sites.length && !early) { early = true; said = 'No page was open yet. Open one of the sites and look at it first.'; continue }
        if ((m.do === 'stuck' || m.do === 'sign_in') && r.now && signedOut(r, look)) {
          const site = r.now.site;
          // Signing in once more would end the same way.
          if (r.signed?.has(site)) { over = { state: 'stuck', note: `${site} forgot your sign-in when its window closed. Sign in again and tick "Keep me signed in", if the site offers it. Without that, your model can't use this site signed in yet.` }; return }
          said = await askSignIn(r, true); part = 0;
          if (!r.signed?.has(site)) { over = { state: 'stuck', note: `You are no longer signed in to ${site}, so it stopped.` }; return }
          continue;
        }
        if (m.do === 'answer' || m.do === 'stuck') { over = { state: m.do === 'answer' ? 'done' : 'stuck', answer: clean(m.text) || 'It gave no answer.' }; return }
        const was = part; part = 0;
        if (m.end) { part = was; said = look ? 'That was all of this page. To read or use another site, choose open with its name.' : 'Open a site first.' }
        else if (m.do === 'more') { part = was + 1; said = '' }
        else if (m.do === 'open') said = await open(r, m.text, gate);
        else if (m.do === 'sign_in') said = await askSignIn(r);
        else if (!look) said = 'Open a site first.';
        else if (m.do === 'follow' || (m.do === 'press' && look.things.find(t => t.n === m.n)?.role === 'link')) said = await follow(r, m, look, gate);
        else said = await act(r, m, look);
      }
    } catch (e) {
      if (e instanceof Ended) over = { state: 'done', note: TOOK_OVER };
      else if (signal.aborted) over = { state: 'stopped' };
      else over = { state: 'failed', note: e instanceof LwError ? e.message : 'Something went wrong, so it stopped.' };
    } finally {
      delete r.waits; change(r, { asks: [] });
      // The window the person took over stays theirs until they close it.
      const theirs = over.note === TOOK_OVER ? r.now?.page : undefined;
      if (theirs && !signal.aborted) { taken.set(theirs, { r, folders: [...r.pages.keys()] }); void theirs.closed.then(() => taken.delete(theirs), () => taken.delete(theirs)) }
      for (const p of r.pages.values()) if (p !== theirs) await p.close();
      const tidy = () => { gate?.close(); if (r.folder) rmSync(r.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
      if (theirs && !signal.aborted) void theirs.closed.then(tidy, tidy); else { await theirs?.close(); tidy() }
      if (!theirs) r.pages.clear();
      change(r, over);
    }
  }

  const need = (host: string): ActSite => { const s = read().sites.find(x => x.host === host); if (!s) throw new LwError('bad_input', 'That site is not on your list.'); return s };
  const busy = () => { if ([...tasks.values()].some(r => LIVE.has(r.view.state) && !(r.view.asks[0]?.kind === 'sign_in'))) throw new LwError('bad_input', 'A task is using the browser. Wait for it, or stop it first.') };
  /** Closes the sign-in window. One that is being saved is waited for, unless everything stops. Says if the sign-in was kept. */
  async function shut(how: 'save' | 'close' | 'now' = 'close'): Promise<boolean> {
    const s = signing;
    if (!s) return false;
    if (s.ending && how === 'now') void s.close();
    s.ending ??= (async () => { try { return await s.close(how === 'save') } finally { s.gate.close(); if (signing === s) signing = undefined } })();
    return s.ending;
  }
  function ready(task: string, choice?: ActChoice, confirm?: boolean): string {
    if (gone) throw new LwError('floor_stopped', 'Halfdoor is closing.');
    const text = task.trim(), all = read();
    if (!text) throw new LwError('bad_input', 'Say what your model should do.');
    if (choice && looserActs(all.choice, choice) && confirm !== true) throw new LwError('needs_confirmation', 'This lets your model do more, so it needs your confirmation.');
    if (!all.sites.length && (choice ?? all.choice).sites !== 'any') throw new LwError('bad_input', 'Name a site first, or allow any site.');
    if (!(o.browser?.program ?? findBrowser())) throw new LwError('bad_input', 'This needs Chrome, Edge or Brave on this computer. Install one of them, then try again.');
    return text;
  }
  function put(task: string, facts: string, choice?: ActChoice, group?: Group, about?: string): string {
    const id = randomUUID(), first = ![...tasks.values()].some(x => LIVE.has(x.view.state));
    const r: Running = { view: { id, task, ...(group && { group: group.id }), ...(about && { about }), state: first ? 'working' : 'queued', choice: choice ?? read().choice, asks: [], did: [] }, facts, ...(group && { group }), ...(choice && { own: choice }), abort: new AbortController(), read: new Map(), pages: new Map() };
    tasks.set(id, r);
    // The files of one job stay together, so that none that went wrong drops out of sight.
    const old = [...tasks.values()].filter(x => !x.group && !LIVE.has(x.view.state));
    for (const x of old.slice(0, Math.max(0, old.length - MOST_TASKS))) tasks.delete(x.view.id);
    for (const g of [...groups.values()].slice(0, -5)) if (!g.ids.some(k => LIVE.has(tasks.get(k)?.view.state ?? 'done'))) { g.ids.forEach(k => tasks.delete(k)); groups.delete(g.id) }
    turn = turn.then(async () => { await shut(); await free(r); delete r.view.note; if (r.abort.signal.aborted) { change(r, { state: 'stopped' }); return } change(r, { state: 'working' }); await run(r) }).catch(() => {});
    return id;
  }
  /** A window the person took over is theirs until they close it. Another task of the same job, or one that needs the same sign-in, waits for that. */
  async function free(r: Running) {
    for (;;) {
      const c = choiceOf(r), mine = c.sign_in ? read().sites.filter(s => s.signed_in).map(s => folderOf(s.host)) : [];
      const w = [...taken].find(([, t]) => (r.group && t.r.group === r.group) || t.folders.some(f => mine.includes(f)))?.[0];
      if (!w || r.abort.signal.aborted) return;
      change(r, { state: 'queued', note: 'This goes on when you close the browser window you took over.' });
      await Promise.race([w.closed.catch(() => {}), new Promise<void>(ok => r.abort.signal.addEventListener('abort', () => ok(), { once: true }))]);
      if (!r.abort.signal.aborted) taken.delete(w);
    }
  }
  const acts: Acts = {
    closePort(port) { ports.add(port) },
    settings: () => { const s = read(); return { choice: s.choice, sites: s.sites, known: s.known.length, browser: !!(o.browser?.program ?? findBrowser()), ...(signing && { signing_in: signing.host, ...(signing.ending && { saving: true }) }) } },
    choose(to, confirm) {
      if (looserActs(read().choice, to) && confirm !== true) throw new LwError('needs_confirmation', 'This lets your model do more, so it needs your confirmation.');
      const was = read().choice;
      write({ choice: to });
      // Stricter for everything is stricter for what runs too.
      if (!looserActs(was, to)) for (const r of tasks.values()) if (r.own && looserActs(to, r.own)) delete r.own;
    },
    addSite(text) {
      const t = text.trim();
      let u: URL;
      try { u = readAddress(/^https?:\/\//i.test(t) ? t : `https://${t}`) } catch { throw new LwError('bad_input', 'Type the address of a site, such as example.com.') }
      const host = u.hostname.replace(/^www\./, '');
      if (closedSite(host)) throw new LwError('bad_input', 'Your model can\'t act in Gmail yet. Halfdoor can read Gmail under Mail, once Google has approved it.');
      if (!host.includes('.') || SHARED.test(host)) throw new LwError('bad_input', 'That covers many sites at once. Type the whole name of one site.');
      const s = read(), had = s.sites.find(x => x.host === host);
      if (had) return had;
      const site: ActSite = { host, start: u.href };
      write({ sites: [...s.sites, site] });
      return site;
    },
    async removeSite(host) { await acts.signOut(host); write({ sites: read().sites.filter(s => s.host !== host) }) },
    async signIn(host) {
      const s = siteFor(host) ?? acts.addSite(host);
      busy(); await shut();
      const gate = await openGate({ home_network: () => read().choice.home_network, ...(o.resolve && { resolve: o.resolve }) });
      mkdirSync(folders, { recursive: true, mode: 0o700 });
      try { const b = openForPerson({ folder: folderOf(s.host), gate: gate.port }, s.start, o.browser); signing = { host: s.host, close: b.close, gate } } catch (e) { gate.close(); throw e }
    },
    async signedIn(host) {
      const s = siteFor(host);
      if (!s || signing?.host !== s.host) throw new LwError('bad_input', 'Open the site to sign in first.');
      if (!await shut('save')) throw new LwError('bad_input', 'Your browser closed before it had saved the sign-in. Sign in once more, please.');
      write({ sites: read().sites.map(x => x.host === s.host ? { ...x, signed_in: now().toISOString() } : x) });
    },
    async signOut(host) {
      const s = need(host);
      busy(); if (signing?.host === s.host) await shut('now');
      rmSync(folderOf(s.host), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      write({ sites: read().sites.map(x => x.host === s.host ? { host: x.host, start: x.start } : x) });
    },
    forgetForms() { write({ known: [] }) },
    start({ task, facts = '', choice, confirm }) {
      const text = ready(task, choice, confirm), id = put(text, facts, choice);
      return id;
    },
    startAll({ task, title, source, parts, choice, confirm }) {
      if (confirm !== true) throw new LwError('needs_confirmation', 'What these results hold can go to the websites, so this needs your confirmation.');
      const text = ready(task, choice, confirm);
      if (!parts.length) throw new LwError('bad_input', 'There are no results to use.');
      if (parts.length > MOST_PARTS) throw new LwError('bad_input', `This can do ${MOST_PARTS} at a time. Choose fewer.`);
      const g: Group = { id: randomUUID(), title, source, ids: [] };
      groups.set(g.id, g);
      for (const x of parts) g.ids.push(put(text, x.facts, choice, g, x.about));
      return g.id;
    },
    groups: () => [...groups.values()].reverse().map(g => {
      const all = g.ids.flatMap(id => tasks.get(id)?.view ?? []), n = (s: ActTask['state']) => all.filter(t => t.state === s).length;
      return { id: g.id, title: g.title, total: g.ids.length, queued: n('queued'), done: n('done'), trouble: all.filter(t => ['stuck', 'failed', 'stopped'].includes(t.state)).map(t => t.about ?? 'All together') };
    }),
    dropSource(source) { for (const g of groups.values()) if (g.source === source) { acts.stop(g.id); for (const id of g.ids) tasks.delete(id); groups.delete(g.id) } },
    async answer(id, to, values) {
      const r = [...tasks.values()].find(x => x.waits?.ask.id === id), w = r?.waits;
      if (!w) throw new LwError('bad_input', 'That is not waiting any more.');
      const after = w.ask.kind === 'hand_over' || w.ask.kind === 'sign_in';
      if (after ? to === 'yes' || to === 'always' : to === 'carry_on' || to === 'finished') throw new LwError('bad_input', 'That is not an answer to this.');
      w.done({ to, ...(values && { values }) });
    },
    tasks: () => [...tasks.values()].reverse().map(r => ({ ...r.view, choice: choiceOf(r), did: [...r.view.did] })),
    waiting: () => [...tasks.values()].flatMap(r => r.view.asks),
    stop(id) {
      const g = groups.get(id);
      if (g) { g.ids.forEach(k => acts.stop(k)); return }
      const r = tasks.get(id);
      if (!r || (!LIVE.has(r.view.state) && !r.pages.size)) return;
      r.abort.abort();
      if (r.view.state === 'queued') { change(r, { state: 'stopped' }); delete r.view.note }
      for (const p of r.pages.values()) void p.close();
    },
    stopAll() { for (const id of tasks.keys()) acts.stop(id); void shut('now') },
    busy: () => !!signing || [...tasks.values()].some(r => LIVE.has(r.view.state)),
    discard(id) { acts.stop(id); groups.get(id)?.ids.forEach(k => tasks.delete(k)); groups.delete(id); tasks.delete(id) },
    history() {
      let text = '';
      try { text = readFileSync(list, 'utf8') } catch { return [] }
      return text.split('\n').flatMap(l => { try { return l ? [JSON.parse(l) as ActLine] : [] } catch { return [] } }).reverse().slice(0, MOST_LINES);
    },
    clear() { rmSync(list, { force: true }); for (const r of tasks.values()) r.view.did = [] },
    prune(before) {
      const all = acts.history().reverse(), keep = all.filter(l => l.ts >= before);
      if (keep.length === all.length) return;
      const temp = `${list}.${process.pid}.tmp`;
      writeFileSync(temp, keep.map(l => JSON.stringify(l) + '\n').join(''), { mode: 0o600 }); replaceFile(temp, list);
    },
    async close() { gone = true; const open = [...tasks.values()].flatMap(r => [...r.pages.values()]); for (const id of tasks.keys()) acts.stop(id); await shut('now'); await turn; await Promise.all(open.map(p => p.close().catch(() => {}))) },
  };
  return acts;
}
