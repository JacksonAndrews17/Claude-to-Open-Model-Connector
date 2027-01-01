/** The word search that picks files before the model reads anything. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Sources } from '../src/core/api.ts';
import { Find, LwError } from '../src/contract/index.ts';
import { best, startSearch, typedText } from '../src/core/find.ts';

const files: Record<string, string> = {
  'letters/overdue_invoice.md': 'Please pay.',
  'letters/b.md': 'The INVOICE is unpaid. Invoices follow. A late\n  payment fee applies.',
  'letters/c.md': 'Our subcontract with Café Örebro. She said “don’t”.',
  'notes/d.txt': 'Nothing of interest.',
  'notes/e.txt': '契約書の確認をお願いします',
  'scan.pdf': '',
};
const begin = (find: object, o: { read?: (rel: string) => Promise<{ text: string; unread?: boolean }>; all?: Record<string, string>; away?: string } = {}) => startSearch({
  files: async () => Object.keys(o.all ?? files).sort().map(rel => ({ rel, bytes: 1, ...(rel === o.away && { away: true as const }) })), find: Find.parse(find),
  read: o.read ?? (async rel => { if (rel.endsWith('.pdf')) throw new LwError('unreadable_file', 'no'); return { text: (o.all ?? files)[rel]! } }),
});
const look = async (find: object, o?: Parameters<typeof begin>[1]) => {
  const s = begin(find, o); await s.finished;
  return { hits: best(s.hits.values(), Find.parse(find).max_files), matched: s.hits.size, unread: s.unread, away: s.away };
};
const names = async (find: object) => (await look(find)).hits.map(h => h.rel);

test('finds words by how they start, in text and names, ignoring capitals, accents and line breaks', async () => {
  assert.deepEqual(await names({ words: ['invoice'] }), ['letters/b.md', 'letters/overdue_invoice.md']);
  assert.deepEqual(await names({ words: ['contract'] }), [], 'not the middle of a word');
  assert.deepEqual(await names({ words: ['late payment'] }), ['letters/b.md']);
  assert.deepEqual(await names({ words: ['Overdue Invoice'] }), ['letters/overdue_invoice.md']);
  assert.deepEqual(await names({ words: ['cafe orebro'] }), ['letters/c.md']);
  assert.deepEqual(await names({ words: ["don't"] }), ['letters/c.md']);
  assert.deepEqual(await names({ words: ['確認'] }), ['notes/e.txt'], 'languages without spaces');
  assert.deepEqual(await names({ words: ['unpa.d'] }), [], 'words are never patterns');
  assert.deepEqual(await names({ words: ['invoice overdue'], look_in: 'names' }), ['letters/overdue_invoice.md'], 'a name can have a phrase in any order');
  assert.deepEqual(await names({ words: ['late payments'] }), ['letters/b.md'], 'plural finds single');
});

test('any or all, types, names only, and what could not be read', async () => {
  assert.deepEqual(await names({ words: ['invoice', 'unpaid'], match: 'all' }), ['letters/b.md']);
  assert.deepEqual(await names({ words: ['invoice', 'INVOICE'], match: 'all' }), ['letters/b.md', 'letters/overdue_invoice.md'], 'one word written twice');
  assert.deepEqual(await names({ words: ['invoice', 'interest'], file_types: ['txt'] }), ['notes/d.txt']);
  const r = await look({ words: ['invoice'] });
  assert.deepEqual([r.matched, r.unread, r.hits[0]!.words], [2, 1, ['invoice']]);
  const quick = await look({ words: ['notes', 'scan'], look_in: 'names' }, { read: async () => { throw new Error('must not read') } });
  assert.deepEqual([quick.hits.map(h => h.rel), quick.unread], [['notes/d.txt', 'notes/e.txt', 'scan.pdf'], 0]);
  assert.deepEqual((await look({ words: ['scan'] })).hits.map(h => h.rel), ['scan.pdf'], 'a file that cannot be read still matches by name');
});

test('keeps the best matches when there are too many', async () => {
  const all = { 'a.md': 'rent rent rent rent', 'b.md': 'rent and deposit', 'c.md': 'rent', 'deposit.md': 'rent' };
  const r = await look({ words: ['rent', 'deposit'], max_files: 2 }, { all });
  assert.deepEqual([r.hits.map(h => h.rel), r.matched], [['b.md', 'deposit.md'], 4]);
});

test('stops when told to, passes on a real fault, and leaves files in the cloud', async () => {
  const all = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`${i}.md`, 'x']));
  let reads = 0;
  const s = begin({ words: ['rent'] }, { all, read: async () => { if (++reads === 10) s.stop(); return { text: '' } } });
  await s.finished;
  assert.ok(reads < 20 && s.done);
  await assert.rejects(look({ words: ['rent'] }, { read: async () => { throw new TypeError('bug') } }), TypeError);
  const part = await look({ words: ['rent'] }, { all: { 'a.pdf': '' }, read: async () => ({ text: 'rent', unread: true }) });
  assert.deepEqual([part.matched, part.unread], [1, 1], 'a typed page matches and a scanned one still counts');
  const r = await look({ words: ['invoice'] }, { away: 'letters/b.md' });
  assert.deepEqual([r.hits.map(h => h.rel), r.away], [['letters/overdue_invoice.md'], 1]);
});

test('refuses words that would match almost everything', () => {
  for (const words of [[], ['a'], ['--'], ['x'.repeat(101)], Array.from({ length: 11 }, (_, i) => `word${i}`)]) assert.equal(Find.safeParse({ words }).success, false);
});

test('a scan is asked for its outline only, and counts as not searched', async () => {
  const asked: unknown[] = [], give = (r: object) => ({ readAll: async (...a: unknown[]) => { asked.push(a); return r } }) as unknown as Sources;
  assert.deepEqual(await typedText(give({ text: '', scanned: true, pages: [40, null] }), 'docs', 'a.pdf'), { text: '', unread: true });
  assert.deepEqual(await typedText(give({ text: 'rent' }), 'docs', 'b.md'), { text: 'rent' });
  assert.deepEqual(asked[0], ['docs', 'a.pdf', { outline: true }]);
});
