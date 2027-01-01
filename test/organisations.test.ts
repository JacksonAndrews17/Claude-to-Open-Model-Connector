/** Names of companies and other bodies, which the model often misses in a long document. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModelClient } from '../src/core/api.ts';
import { namedBodies, namePhrases } from '../src/private/organisations.ts';
import { createHider, modelSecrets, patternSecrets } from '../src/private/redact.ts';
import { office, redactorModel, sortPhrases } from './private-helpers.ts';

const FILE = `# Umbrella Hire Agreement

This Agreement is made between Tumbledown Imaginary Holdings (the Supplier) and Marzipan Button Syndicate (the Customer). Both organisations are invented for testing.

1. Price Changes. The Supplier may revise its rates by giving 21 days' notice.

2. Health and Safety. Visitors shall follow the local safety rules. The Customer pays within ten days.
`;
const SENTENCE = { text: 'This agreement is between Tumbledown Imaginary Holdings, who supply umbrellas, and Marzipan Button Syndicate, who hire them on 21 days\' notice.' };
const FIELD = { items: [{ party: 'Tumbledown Imaginary Holdings' }, { party: 'Marzipan Button Syndicate' }] };
const LEAK = /tumbledown|imaginary|marzipan|syndicate/i;

// The reported leak: the model answered "nothing private" for the file and for the answer, and both names went through.
for (const [shape, answer] of [['inside a sentence', SENTENCE], ['alone in a field', FIELD]] as const)
  for (const words of [[], ['Tumbledown']])
    test(`both parties are hidden ${shape}, ${words.length ? 'with' : 'without'} an added word, when the model finds nothing`, async () => {
      const o = await office();
      try {
        if (words.length) o.levels.changePrivacy('docs', { words });
        await o.submit({ source_text: FILE, answer: answer as never, model: redactorModel([]) });
        const [item] = o.desk.jobs()[0]!.items;
        assert.doesNotMatch(item!.text, LEAK);
        assert.match(item!.text, /\[organisation \d+\]/);
        if ('text' in answer) assert.match(item!.text, /who hire them on 21 days' notice/, 'the rest stays readable');
        o.desk.approve([{ key: item!.key, hash: item!.hash }]);
        assert.doesNotMatch(o.claudeSees(), LEAK);
      } finally { await o.close() }
    });

const values = (t: string) => namedBodies(t).map(b => b.value);

test('a role in a parties clause gives a name away, however it is written', () => {
  for (const [text, want] of [
    ['made between Vellichor (the "Supplier") and plumb & daughters (the "Customer")', ['Vellichor', 'plumb & daughters']],
    ['by and between **Oskeld** ("Licensor") and **The Copper Teasel** (hereinafter referred to as the "Licensee")', ['Oskeld', 'Copper Teasel']],
    ['between Juniper Foldaway, a company registered in Wales, (the Landlord) and Tobermore Nine (the Tenant)', ['Juniper Foldaway', 'Tobermore Nine']],
    ['between Quayle and Finchpenny (the Supplier) and Brask (the Buyer)', ['Quayle and Finchpenny', 'Brask']],
  ] as const) for (const w of want) assert.ok(values(text).includes(w), `${w} in ${JSON.stringify(values(text))}`);
});

test('a name over two lines, or joined to another, is found', () => {
  const t = 'This letter sets out what was agreed last week by the Wexcombe Lantern\nSociety and its friends. Alderbrook Works and Birchley Guild agreed.';
  for (const w of ['Wexcombe Lantern Society', 'Alderbrook Works', 'Birchley Guild']) assert.ok(values(t).includes(w), w);
  assert.match(createHider(patternSecrets(t)).hide(t), /\[organisation \d+\] and \[organisation \d+\] agreed/, 'two names get two labels');
});

test('ordinary headings and defined terms stay readable', () => {
  const t = 'The Supplier and the Customer agree. Each Company shall act. Health and Safety. Right to Withdraw. Entire Agreement. Open between Monday and Friday. Our Bank will pay. The goods and services (the "Services") and a trust or school. The Trust pays the School in March.';
  assert.deepEqual(values(t), []);
  assert.equal(createHider(patternSecrets(t)).hide(t), t);
});

/** Misses everything when given a document, but can sort a list. */
const sorter = (names: Record<string, string>, asked: string[] = []): ModelClient => ({
  ...redactorModel([]),
  async chat({ system, user }) {
    if (!system.startsWith('You sort')) return { text: '{"found":[]}', cut_off: false };
    asked.push(user);
    return { text: sortPhrases(user, names), cut_off: false };
  },
});
const signal = new AbortController().signal;

test('capitalised phrases the search left over are asked about again', async () => {
  const asked: string[] = [], text = 'We met Ottoline Brask at the Wexcombe Lantern Society. She now buys from Velloria. Entire Agreement applies. The agreement is entire.';
  const r = await modelSecrets(text, sorter({ 'Ottoline Brask': 'person', Velloria: 'organisation', 'Made Up': 'person' }, asked), 8192, signal);
  assert.deepEqual(r.secrets.map(s => [s.kind, s.value]), [['name', 'Ottoline Brask'], ['organisation', 'Velloria']]);
  assert.equal(r.complete, true);
  assert.doesNotMatch(asked.join(), /^\d+ .*Wexcombe/m, 'a name the rules already caught is not asked about');
});

test('an ordinary word inside a name is hidden with the name and not everywhere', async () => {
  const text = 'Marmalade Delivery Agreement. The delivery is weekly. This agreement ends in May. Marmalade is sold.';
  const { secrets } = await modelSecrets(text, sorter({ 'Marmalade Delivery Agreement': 'organisation' }), 8192, signal);
  assert.equal(createHider(secrets).hide(text), '[organisation 1]. The delivery is weekly. This agreement ends in May. [organisation 1] is sold.');
  // The first search found it too, so nothing it hid before is shown now.
  const both = createHider([...secrets, { kind: 'organisation', value: 'Marmalade Delivery Agreement' }]);
  assert.match(both.hide(text), /The \[organisation 1\] is weekly/);
});

test('a second question that fails holds the answer', async () => {
  const down: ModelClient = { ...redactorModel([]), chat: async ({ system }) => system.startsWith('You sort') ? { text: 'sorry', cut_off: false } : { text: '{"found":[]}', cut_off: false } };
  assert.equal((await modelSecrets('We met Ottoline Brask there.', down, 8192, signal)).complete, false);
});

test('a hostile file cannot stall the search for names', () => {
  const t = performance.now();
  for (const x of ['A', 'Aa ', 'Aa and ', 'between ', 'between a (', 'and Aa (the ', '(the ', "A'-."]) { const s = x.repeat(20_000); namedBodies(s); namePhrases(s) }
  assert.ok(performance.now() - t < 8_000, `${performance.now() - t}`);
});
