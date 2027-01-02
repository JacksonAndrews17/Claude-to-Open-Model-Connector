/** The screen "The model that reads your files", run with a stand-in for the page, so what it shows follows what the server says. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

class Node_ {
  dataset: Record<string, string> = {}; style = {}; hidden = false; value = ''; kids: unknown[]; tag: string; props: Record<string, unknown>;
  constructor(tag: string, props: Record<string, unknown> | null, kids: unknown[]) { this.tag = tag; this.props = props ?? {}; this.kids = kids.flat(9).filter(k => k !== null && k !== undefined && k !== false) }
  get children() { return this.kids.filter((k): k is Node_ => k instanceof Node_) }
  get childElementCount() { return this.children.length }
  get lastChild() { return this.children.at(-1) }
  get text(): string { return this.kids.map(k => k instanceof Node_ ? k.text : String(k)).join('') }
  append(...kids: unknown[]) { this.kids.push(...kids) }
  replaceChildren(...kids: unknown[]) { this.kids = kids }
  setAttribute(k: string, v: unknown) { this.props[k] = v }
  querySelector() { return null }
  focus() {} blur() {} scrollIntoView() {}
  all(tag: string): Node_[] { return this.children.flatMap(c => [...(c.tag === tag ? [c] : []), ...c.all(tag)]) }
}

const KINDS = ['copy', 'sort', 'judge', 'write', 'check'], BOLT = 'halfdoor-bolt:e4b';
/** Opens the screen. `answers` is what the server says now, and `due` runs the page's own waiting times. */
async function screen(answers: Record<string, unknown>) {
  const waiting = new Map<number, () => unknown>(), asked: string[] = []; let n = 0;
  const el = (tag: string, props: Record<string, unknown> | null, ...kids: unknown[]) => new Node_(tag, props, kids), plain = (v: unknown) => String(v ?? '');
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() };
  const page = createContext({
    MAC: false, tab: 'settings', generation: 1, ui: {}, home: { draw() {} }, flow: { left: () => 0 }, shell: { tell() {} }, window: { scrollTo() {} }, document: { activeElement: null, documentElement: { dataset: {} } },
    state: { folders: [], everywhere: [], other_computer: null }, keepsPart: { build: () => el('div', null), shown() {} }, checks: () => [], secret: () => [], renderOverall() {},
    el, plain, safe: plain, number: plain, minutes: plain, bdi: (v: unknown) => el('bdi', null, plain(v)), option: (value: string, label: string) => el('option', { value }, label),
    button: (label: unknown, press: () => unknown, o: object = {}) => el('button', { ...o, press }, label), setText(node: Node_ | undefined, text: string) { node?.replaceChildren(text) },
    swap(node: Node_, kids: unknown[]) { node.replaceChildren(...new Node_('', null, kids).kids) }, act: async () => true,
    ask: async (_: string, path: string) => { asked.push(path); return { data: structuredClone(answers[path]) } },
    setTimeout: (f: () => unknown) => { waiting.set(++n, f); return n }, clearTimeout: (id: number) => { waiting.delete(id) },
  });
  const code = readFileSync(new URL('../pages/approval/63-settings.js', import.meta.url), 'utf8');
  const settings = runInContext(`${code}\nsettings`, page) as { build(u: object): void; go(to: string): void };
  const panel = new Node_('div', null, []);
  settings.build({ panels: { settings: panel } });
  await settle(); settings.go('models'); await settle();
  return {
    asked, text: () => panel.text, picked: () => panel.all('select').filter(s => String(s.props['data-fid']).startsWith('t-')).map(s => s.value), settle,
    async due() { const now = [...waiting.values()]; waiting.clear(); for (const f of now) f(); await settle() },
    async again() { settings.go('keeps'); await settle(); settings.go('models'); await settle() },
  };
}
const models = (download: object | undefined, here: string[]) => ({ models: { memory_gb: 16, chosen: { name: 'qwen3.5:4b', app: 'Ollama', ready: true }, apps: [{ app: 'Ollama', models: here }], offers: [], hiding_tested: here, ...(download && { download }) } });
const worth = ['judge', 'check'].map(kind => ({ kind, model: BOLT, title: 'Bolt', gb: 7.9, right: .9, main_right: .7, basis: 'tested_by_us' }));
const before = { team: { main: 'qwen3.5:4b', on: {}, missing: [], others: [], better: [], scores: [], worth } };
const after = { team: { ...before.team, on: { judge: BOLT, check: BOLT }, worth: [], others: [{ model: BOLT, title: 'Bolt', scores: [], checked: false }] } };
const OFFER = /Download and use it for these/;

test('when the download of a second model ends, the screen shows the work it was given and stops offering it', async () => {
  const answers: Record<string, unknown> = { '/api/scores': {}, '/api/team': before, '/api/settings?models=1': models({ name: BOLT, state: 'running', done: 1, total: 2 }, ['qwen3.5:4b']) };
  const s = await screen(answers);
  assert.match(s.text(), /Downloading/); assert.match(s.text(), /7\.9 GB to download/);
  answers['/api/settings?models=1'] = models({ name: BOLT, state: 'done', done: 2, total: 2 }, ['qwen3.5:4b', BOLT]); answers['/api/team'] = after;
  await s.due();
  assert.doesNotMatch(s.text(), OFFER); assert.doesNotMatch(s.text(), /7\.9 GB to download/);
  assert.deepEqual(s.picked(), KINDS.map(k => k === 'judge' || k === 'check' ? BOLT : ''));
  const n = s.asked.length; await s.due(); assert.equal(s.asked.length, n, 'it asks no more once the download is over');
});

test('a change in which model does what is drawn even when nothing else changed', async () => {
  const answers: Record<string, unknown> = { '/api/scores': {}, '/api/team': before, '/api/settings?models=1': models(undefined, ['qwen3.5:4b', BOLT]) };
  const s = await screen(answers);
  assert.match(s.text(), OFFER);
  answers['/api/team'] = after;
  await s.again();
  assert.doesNotMatch(s.text(), OFFER); assert.equal(s.picked()[2], BOLT);
});
