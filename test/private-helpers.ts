import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ApprovalLevel, NewEvent } from '../src/contract/index.ts';
import { Config, Event } from '../src/contract/index.ts';
import type { ModelClient } from '../src/core/api.ts';
import { readLimits } from '../src/private/agreed.ts';
import { createCopies } from '../src/private/copies.ts';
import { createDesk } from '../src/private/desk.ts';
import type { Answer } from '../src/private/desk.ts';
import { createNumbers } from '../src/private/numbers.ts';
import { createLevels } from '../src/private/levels.ts';
import { createRecords } from '../src/core/records.ts';
import { startPage } from '../src/private/page.ts';
import type { PageOptions } from '../src/private/page.ts';

/** Whether any file under a folder holds the words. */
export const onDisk = (dir: string, words: string): boolean => readdirSync(dir, { recursive: true, withFileTypes: true })
  .some(f => f.isFile() && readFileSync(join(f.parentPath, f.name), 'utf8').includes(words));

/** Answers the question that sorts leftover capitalised phrases: what each given phrase is, and ordinary for the rest. */
export const sortPhrases = (user: string, names: Record<string, string> = {}): string =>
  JSON.stringify(Object.fromEntries([...user.matchAll(/^\d+ (.*)$/gm)].map(m => [m[0], names[m[1]!] ?? 'ordinary'])));

/** A model that names the given private details when asked, and approves every check. */
export const redactorModel = (found: string[], o: { down?: () => boolean; supported?: boolean } = {}): ModelClient => ({
  async chat({ user, system }) {
    if (o.down?.()) throw new Error('down');
    if (system.startsWith('You check')) return { text: JSON.stringify({ supported: o.supported ?? true }), cut_off: false };
    if (system.startsWith('You sort')) return { text: sortPhrases(user), cut_off: false };
    return { text: JSON.stringify({ found: found.filter(f => user.includes(f)).map(text => ({ kind: 'name', text })) }), cut_off: false };
  },
  async probe() { return { context_tokens: 8192 } },
});

export async function office(o: { level?: ApprovalLevel; confirm?: boolean; page?: Partial<PageOptions> } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-private-')));
  const home = join(base, 'home'), docs = join(base, 'docs'), other = join(base, 'other');
  for (const d of [home, docs, other]) mkdirSync(d);
  const clock = { t: Date.parse('2027-01-10T14:00:00Z') }, now = () => new Date(clock.t);
  const writeConfig = (source: object = {}) => writeFileSync(join(home, 'config.json'), JSON.stringify({
    model: { base_url: 'http://127.0.0.1:1/v1', name: 'fake-model' }, sources: [{ id: 'docs', path: docs, mode: 'private', ...source }],
  }));
  writeConfig();
  const events: Event[] = [];
  const emit = (e: NewEvent) => { events.push(Event.parse({ v: 1, seq: events.length + 1, ts: now().toISOString(), ...e })) };
  let levels!: ReturnType<typeof createLevels>, desk!: ReturnType<typeof createDesk>, copies!: ReturnType<typeof createCopies>;
  const numbers = createNumbers();
  const start = () => {
    levels = createLevels({ home, emit, now, onChange: s => desk.levelChanged(s) });
    desk = createDesk({ levels, numbers, emit, now, expiresMinutes: () => 60, maxChars: () => 4000, limits: () => readLimits(home) });
    copies = createCopies({ names: s => desk.names(s), root: () => docs, config: () => Config.parse(JSON.parse(readFileSync(join(home, 'config.json'), 'utf8'))), emit, now });
    desk.open({ job_id: 'job_1', label: 'Test', instruction: 'List the facts', source: 'docs' });
  };
  start();
  if (o.level) levels.change('docs', o.level, { confirm: true });
  const urls: string[] = [];
  const records = createRecords({ home, now, onDeleted() {}, log: { append: e => { emit(e); return events.at(-1)! }, read: () => ({ events, last_seq: events.length, more: false }), lastSeq: 0, close() {} } });
  const page = await startPage({
    home, records, now: () => clock.t, routes: () => [], openBrowser: u => { urls.push(u) },
    desk: new Proxy({} as typeof desk, { get: (_, k) => { const v = Reflect.get(desk, k); return typeof v === 'function' ? v.bind(desk) : v } }),
    levels: new Proxy({} as typeof levels, { get: (_, k) => Reflect.get(levels, k) }),
    copies: new Proxy({} as typeof copies, { get: (_, k) => Reflect.get(copies, k) }),
    settings: () => ({ model: 'fake-model', bypass_minutes: 30, max_release_chars: 4000 }),
    stop: async () => desk.stop(), resume: async () => desk.resume(), ...o.page,
  });
  let n = 0;
  const answer = (a: Partial<Answer> & Pick<Answer, 'answer'>): Answer => {
    n++;
    return {
      job_id: 'job_1', unit_id: `u${n}`, item_id: `item_${n}`, file: 'Client Zanzibarova.md', alias: `file_00${n}`,
      source_text: 'Nothing here.', model: redactorModel([]), context: 8192, signal: new AbortController().signal, ...a,
    };
  };
  return {
    home, docs, other, numbers, clock, events, writeConfig, page, urls, answer,
    get levels() { return levels }, get desk() { return desk }, get copies() { return copies },
    submit: async (a: Partial<Answer> & Pick<Answer, 'answer'>) => { (await desk.review(answer(a)))() },
    restart() { desk.close(); levels.close(); start() },
    /** Everything Claude can reach: released results and the event log. */
    claudeSees: () => JSON.stringify([desk.results('job_1'), events]),
    async close() { records.close(); await page.close(); desk.close(); levels.close(); rmSync(base, { recursive: true, force: true }) },
  };
}
export type Office = Awaited<ReturnType<typeof office>>;

export interface Reply { status: number; headers: Record<string, string | string[] | undefined>; body: string; json: any }
/** Plain http, because fetch will not send a false Host or Origin. */
export const call = (port: number, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<Reply>((ok, fail) => {
  const self = `127.0.0.1:${port}`;
  const r = request({ host: '127.0.0.1', port, method, path, headers: { host: self, ...(method === 'POST' && { origin: `http://${self}`, 'content-type': 'application/json' }), ...headers } }, res => {
    let text = '';
    res.setEncoding('utf8').on('data', c => { text += c }).on('end', () => {
      let json; try { json = JSON.parse(text) } catch { /* a page */ }
      ok({ status: res.statusCode!, headers: res.headers, body: text, json });
    });
  });
  r.on('error', fail);
  r.end(body === undefined ? undefined : JSON.stringify(body));
});
export async function signIn(o: Office) {
  o.page.open();
  const code = o.urls.at(-1)!.split(/[#&]/)[1]!, r = await call(o.page.port, 'POST', '/api/session', { code });
  const token = r.json.token as string;
  return { code, token, get: (p: string) => call(o.page.port, 'GET', p, undefined, { 'x-lw-token': token }), post: (p: string, b: object) => call(o.page.port, 'POST', p, b, { 'x-lw-token': token }) };
}
