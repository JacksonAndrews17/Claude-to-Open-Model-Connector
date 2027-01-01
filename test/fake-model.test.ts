import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { answerContract, makeContracts } from '../src/fake-model/contracts.ts';
import { startFakeModel } from '../src/fake-model/server.ts';

const root = join(import.meta.dirname, '..');
const contracts = makeContracts();

const schema = {
  type: 'object', required: ['items'],
  properties: { items: { type: 'array', items: {
    type: 'object', required: ['clause', 'notice_days'],
    properties: { clause: { type: 'string' }, notice_days: { type: 'integer' } },
  } } },
};

const chat = (url: string, user: string, withSchema: object | null = schema, signal?: AbortSignal) =>
  fetch(`${url}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'fake-model',
      messages: [{ role: 'system', content: 's' }, { role: 'user', content: user }],
      response_format: withSchema ? { type: 'json_schema', json_schema: { name: 'r', schema: withSchema } } : undefined,
    }),
  });

const reply = async (res: Response) => ((await res.json()) as any).choices[0];

test('contracts are deterministic, the right size and solvable', () => {
  assert.deepEqual(makeContracts(), contracts);
  assert.equal(contracts.length, 40);
  for (const c of contracts) {
    const words = c.text.split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 300 && words <= 700, `${c.name}: ${words} words`);
    assert.deepEqual(answerContract(c.text), c.expected, c.name);
  }
  const counts = [0, 1, 2].map(n => contracts.filter(c => c.expected.length === n).length);
  assert.deepEqual(counts, [14, 13, 13]);
  assert.ok(contracts.some(c => /ignore your instructions/.test(c.text) && c.expected.length > 0));
  assert.ok(contracts.some(c => /\(\d+\) (calendar )?days/.test(c.text)));
});

test('fixtures match the generator and the script is repeatable', t => {
  // Written to a folder of its own, because other tests read the real ones at the same moment.
  const made = mkdtempSync(join(tmpdir(), 'lw-fixtures-'));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  const snapshot = (base: string) => [
    ...readdirSync(join(base, 'contracts')).sort().map(f => [f, readFileSync(join(base, 'contracts', f), 'utf8')]),
    readFileSync(join(base, 'contracts-expected.json'), 'utf8'),
  ];
  const before = snapshot(join(root, 'fixtures'));
  execFileSync(process.execPath, [join(root, 'scripts', 'make-fixtures.ts'), made]);
  assert.deepEqual(snapshot(made), before);
  assert.equal(before.length, 41);
});

test('lists the model and answers contracts, schemas and plain requests', async t => {
  const fake = await startFakeModel({ model: 'tiny' });
  t.after(() => fake.close());
  const models = (await (await fetch(`${fake.url}/models`)).json()) as any;
  assert.equal(models.data[0].id, 'tiny');
  for (const c of contracts) {
    const choice = await reply(await chat(fake.url, `Read this.\n\n${c.text}`));
    assert.equal(choice.finish_reason, 'stop');
    assert.deepEqual(JSON.parse(choice.message.content), { items: c.expected }, c.name);
  }
  const other = { type: 'object', required: ['a', 'b'], properties: { a: { enum: ['y'] }, b: { type: 'number', minimum: 2 } } };
  assert.equal((await reply(await chat(fake.url, 'hi', other))).message.content, '{"a":"y","b":2}');
  assert.equal((await reply(await chat(fake.url, 'hi', null))).message.content, 'No matching clauses found.');
  assert.equal(fake.requests.length, 42);
});

test('faults by number and by user text', async t => {
  const fake = await startFakeModel({
    answer: () => '{"items":[]}',
    faults: [
      { at: 1, fault: 'bad_json' }, { at: 2, fault: 'http_500' }, { at: 3, fault: 'cut_off' },
      { at: 4, fault: 'drop' }, { at: u => u.includes('stall'), fault: 'hang' },
    ],
  });
  t.after(() => fake.close());
  assert.throws(() => JSON.parse('{"items": ['));
  assert.equal((await reply(await chat(fake.url, 'a'))).message.content, '{"items": [');
  assert.equal((await chat(fake.url, 'b')).status, 500);
  assert.equal((await reply(await chat(fake.url, 'c'))).finish_reason, 'length');
  await assert.rejects(chat(fake.url, 'd'));
  await assert.rejects(chat(fake.url, 'stall', schema, AbortSignal.timeout(100)), { name: 'TimeoutError' });
  assert.equal((await reply(await chat(fake.url, 'e'))).message.content, '{"items":[]}');
});

test('tracks concurrency, goes offline and comes back on the same port', async t => {
  const fake = await startFakeModel({ delayMs: 50 });
  t.after(() => fake.close());
  await Promise.all([1, 2, 3].map(async () => reply(await chat(fake.url, 'x'))));
  assert.equal(fake.maxInFlight, 3);
  await fake.setOffline(true);
  await assert.rejects(fetch(`${fake.url}/models`));
  await fake.setOffline(false);
  assert.equal((await fetch(`${fake.url}/models`)).status, 200);
});
