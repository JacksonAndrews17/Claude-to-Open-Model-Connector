import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { LwError } from '../src/contract/index.ts';
import type { PageItem } from '../src/private/types.ts';
import { call, office, redactorModel, signIn } from './private-helpers.ts';

const script = readFileSync(new URL('../pages/approval/41-review-table.js', import.meta.url), 'utf8');
interface Row { item: PageItem; list: Record<string, unknown>[] }
const T = new Function(`${script}; return ReviewTable`)() as { plan(items: PageItem[], columns: string[]): { columns: string[]; rows: Row[] }; findings(i: PageItem): unknown[] | null };

const make = async (t: TestContext, o?: Parameters<typeof office>[0]) => { const x = await office(o); t.after(() => x.close()); return x };
const shown = (o: Awaited<ReturnType<typeof office>>) => o.desk.jobs().flatMap(j => j.items);
const item = (key: string, list: unknown, more: Partial<PageItem> = {}): PageItem => ({
  key, file: `${key}.md`, alias: key, text: JSON.stringify(list, null, 2), hash: `h-${key}`, structured: true, flags: [], hidden: [], left_visible: [], expires_at: '', ...more,
});

test('flagged rows come first, the least certain at the top, and the rest keep their order', () => {
  const p = T.plan([
    item('a', [{ days: 1 }]), item('b', [{ days: 2 }], { flags: ['private_detail'] }), item('c', [{ days: 3 }]),
    item('d', [{ days: 4 }], { flags: ['private_detail', 'check_incomplete'] }), item('e', [{ days: 5 }], { flags: ['checker_failed'] }),
  ], []);
  assert.deepEqual(p.rows.map(r => r.item.key), ['d', 'e', 'b', 'a', 'c']);
});

test('a row holds all of the text, and anything a row cannot show in full stays a card', () => {
  assert.deepEqual(T.findings(item('a', [])), []);
  const full = item('a', [{ days: 14, note: null, ok: false, who: '[name 1]' }, { days: 30 }]);
  assert.equal(JSON.stringify(T.findings(full), null, 2), full.text);
  const cards: [string, PageItem][] = [
    ['long value', item('a', [{ x: 'y'.repeat(121) }])], ['nested', item('a', [{ x: ['y'] }])], ['long key', item('a', [{ ['k'.repeat(41)]: 1 }])],
    ['many findings', item('a', Array(9).fill({ x: 1 }))], ['free text', item('a', [{ x: 1 }], { structured: false, text: 'Hello' })],
    ['free_text flag', item('a', [{ x: 1 }], { flags: ['free_text'] })], ['too_long flag', item('a', [{ x: 1 }], { flags: ['too_long'] })],
    ['a flag it does not know', item('a', [{ x: 1 }], { flags: ['new_flag' as never] })],
    ['a repeated key, which reading would drop', item('a', [], { text: '[\n  {\n    "x": "secret",\n    "x": 1\n  }\n]' })],
  ];
  for (const [why, i] of cards) assert.equal(T.findings(i), null, why);
});

test('columns only grow, up to six, and an item that needs more stays a card', () => {
  const six = Object.fromEntries('abcdef'.split('').map(k => [k, 1]));
  const p = T.plan([item('a', [six]), item('b', [{ g: 1 }]), item('c', [{ b: 2 }])], ['z']);
  assert.deepEqual([p.columns, p.rows.map(r => r.item.key)], [['z', 'g', 'b'], ['b', 'c']]);
});

test('approving rows covers only text as it was shown: one changed row and nothing is released', async t => {
  const o = await make(t), s = await signIn(o);
  for (let n = 1; n <= 6; n++) await o.submit({ answer: { items: [{ tenant: `Mira Zanzibarova`, due: '4 May 2027', days: n }] }, source_text: 'Tenant: Mira Zanzibarova. Due 4 May 2027.', model: redactorModel(['Mira Zanzibarova']) });
  const seen = (await s.get('/api/state')).json.jobs[0].items as PageItem[];
  assert.equal(T.plan(seen, []).rows.length, 6);
  const ticked = seen.slice(0, 3).map(i => ({ key: i.key, hash: i.hash }));
  o.levels.changePrivacy('docs', { hide: ['people', 'organisations', 'contact', 'numbers', 'health', 'dates'] }, { confirm: true });
  assert.equal((await s.post('/api/approve', { items: ticked })).status, 400, 'the date is now hidden, so the text changed');
  assert.equal(o.desk.results('job_1').length, 0);
  const now = shown(o).slice(0, 3);
  assert.equal((await s.post('/api/approve', { items: now.map(i => ({ key: i.key, hash: i.hash })) })).status, 200);
  assert.deepEqual(o.desk.results('job_1').map(r => JSON.stringify(r.items, null, 2)), now.map(i => i.text));
  assert.equal(shown(o).length, 3, 'rows that were not ticked still wait');
  assert.throws(() => o.desk.approve([{ key: now[0]!.key, hash: now[0]!.hash }]), LwError);
});

test('the page carries the table, with its script and style allowed to run', async t => {
  const o = await make(t), { body } = await call(o.page.port, 'GET', '/');
  assert.ok(body.includes('const ReviewTable') && body.includes('.rt-bar'));
  assert.ok(!body.includes('__NONCE__') && !/__(STYLES|PARTS)__/.test(body));
  for (const m of body.matchAll(/<script nonce="[^"]+">([^]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]!));
});

test('no two parts of the page use the same name, because they share one scope', () => {
  const dir = new URL('../pages/approval/', import.meta.url), seen = new Map<string, string>();
  for (const f of readdirSync(dir).filter(x => x.endsWith('.js'))) {
    for (const [, name] of readFileSync(new URL(f, dir), 'utf8').matchAll(/^ {2}(?:(?:async )?function|const|let) (\w+)/gm)) {
      assert.equal(seen.get(name!), undefined, `${name} is in ${seen.get(name!)} and in ${f}`);
      seen.set(name!, f);
    }
  }
});
