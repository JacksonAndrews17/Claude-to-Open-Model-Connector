import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript, inlined into the page
import { cardUnread, cardView, hostLink, roomView } from '../dashboard/chat.js';

const zero = { units: 5, queued: 0, running: 0, done: 0, failed: 0, cancelled: 0, waiting_approval: 0, withheld: 0 };
const job = (status: string, progress = {}, id = 'job_1') => ({ job_id: id, source: 's', mode: 'private', label: `Label ${id}`, status, progress: { ...zero, ...progress } });
const floor = (jobs: object[], o = {}) => ({ stopped: false, model: { name: 'm', online: true }, workers: [], jobs, ...o });

test('a job card follows its own job only, and has at most two buttons', () => {
  const s = floor([job('waiting_approval', { done: 5, waiting_approval: 2 }), job('running', { queued: 4, running: 1 }, 'job_2')]);
  const one = cardView(s, 'job_1'), two = cardView(s, 'job_2');
  assert.equal(one.title, 'Label job_1');
  assert.match(one.line, /^2 answers are waiting for you\. Claude can’t see them yet\.$/);
  assert.deepEqual(one.acts, ['review', 'floor']);
  assert.match(two.line, /starting on 5 files/);
  assert.deepEqual(two.acts, ['floor']);
  assert.equal(cardView(s, null).title, 'Halfdoor');
});

test('a finished job says what Claude has, and offers to continue only when Claude has not collected', () => {
  const s = floor([job('done', { done: 4, failed: 1, withheld: 1 })]);
  assert.deepEqual([cardView(s, 'job_1', 3).acts, cardView(s, 'job_1', 3).live], [['tell'], true]);
  assert.equal(cardView(s, 'job_1', 3).line, 'Done. 3 answers can go to Claude. 1 answer was not sent. 1 file could not be read.');
  assert.deepEqual([cardView(s, 'job_1', 0).acts, cardView(s, 'job_1', 0).live], [[], false]);
  assert.match(cardView(s, 'job_1', 0).line, /^Done\. Claude has 3 answers\./);
  assert.match(cardView(floor([job('done', { done: 2, withheld: 2 })]), 'job_1', 0).line, /No answers went to Claude/);
});

test('it is plain about trouble, and stops asking for news when there is none to come', () => {
  assert.match(cardView(floor([job('running', { queued: 5 })], { model: { name: 'm', online: false } }), 'job_1').line, /On hold/);
  assert.match(cardView(floor([job('running', { queued: 5 })], { model: { name: 'no-model-chosen', online: false } }), 'job_1').line, /No model chosen yet/);
  assert.match(cardView(floor([job('running', { queued: 5 })], { stopped: true }), 'job_1').line, /You stopped everything/);
  for (const v of [cardView(floor([]), 'job_9'), cardView(floor([]), null), cardView(floor([job('cancelled')]), 'job_1'), cardView(floor([job('failed')]), 'job_1')]) assert.equal(v.live, false);
  assert.deepEqual(cardView(floor([]), null).acts, ['practice', 'folder']);
});

test('what Claude has not collected is counted from this job alone', () => {
  const got = (job_id: string, items: number) => ({ type: 'claude.received', job_id, items });
  assert.equal(cardUnread([got('job_1', 2), got('job_2', 9), { type: 'gate.approved', job_id: 'job_1' }], 'job_1', 3), 1);
  assert.equal(cardUnread([got('job_1', 9)], 'job_1', 3), 0);
});

test('it listens only to the app around it, and turns an error answer into a failure', async () => {
  let hear: (e: object) => void = () => {};
  const sent: any[] = [], parent = { postMessage: (m: object) => { sent.push(m); } }, results: unknown[] = [];
  const link = hostLink({ parent, addEventListener: (_: string, f: typeof hear) => { hear = f; } }, { 'tool-result': (p: unknown) => results.push(p) });
  const say = (data: object, source: object = parent) => hear({ data: { jsonrpc: '2.0', ...data }, source });
  say({ method: 'ui/notifications/tool-result', params: 'bad' }, {});
  say({ method: 'ui/notifications/tool-result', params: 'good' });
  assert.deepEqual(results, ['good']);
  const ok = link.tool('floor_status'), no = link.tool('floor_status');
  say({ id: sent[0].id, result: { content: [{ type: 'text', text: '{"a":1}' }] } });
  say({ id: sent[1].id, result: { isError: true, content: [] } });
  assert.deepEqual(await ok, { a: 1 });
  await assert.rejects(no);
  say({ id: 7, method: 'ui/resource-teardown' });
  assert.deepEqual(sent.at(-1), { jsonrpc: '2.0', id: 7, result: {} });
});

test('the control room says no more of a private job than it was told, and offers to start only when allowed', () => {
  const p = (o: object) => ({ ...zero, units: 6, ...o });
  const view = (may_start: boolean) => roomView({ floor: { ...floor([job('running', { done: 2, queued: 3 })]), paused: false, chars_to_claude: 1200 }, may_start, kept: [{ kept: 'kept_1', title: 'Bills' }],
    with_you: [{ job_id: 'job_2', label: 'A private job' }, { job_id: 'job_3', label: 'Letters', progress: p({ done: 1, queued: 5 }) }, { job_id: 'job_4', label: 'Letters', progress: p({ done: 6 }) }] });
  const v = view(false);
  assert.deepEqual(v.yours.map((j: any) => [j.start, j.stop]), [[false, false], [false, true], [false, false]]);
  assert.deepEqual(v.yours.map((j: any) => j.text), ['How it goes is shown only in Halfdoor.', '1 of 6 files done.', 'Finished. The results are in Halfdoor.']);
  assert.deepEqual([v.received, v.again[0].title, v.jobs[0].share], ['1,200 characters so far.', 'Bills', 40]);
  assert.deepEqual(view(true).yours.map((j: any) => [j.start, j.stop]), [[true, true], [false, true], [false, false]]);
  assert.match(cardView({ ...floor([job('running', { done: 2, queued: 3 })]), paused: true }, 'job_1').line, /^Paused\. 3 files left to read/);
});
