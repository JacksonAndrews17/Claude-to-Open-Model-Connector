import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-ignore plain browser module
import { claudeReader, liveSource, parseLog, replaySource } from '../dashboard/sources.js';

const settle = () => new Promise(r => setImmediate(r));

function fakeTimers() {
  let now = 1000, id = 0;
  const due = new Map<number, { at: number; f: () => void }>();
  return {
    now: () => now,
    setTimeout: (f: () => void, ms: number) => { due.set(++id, { at: now + ms, f }); return id; },
    clearTimeout: (i: number) => { due.delete(i); },
    pending: () => due.size,
    async advance(ms: number) {
      const end = now + ms;
      await settle();
      for (;;) {
        const next = [...due].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].f();
        await settle();
      }
      now = end;
    },
  };
}

function recorder() {
  const batches: { seqs: number[]; reset: boolean }[] = [], problems: { message: string; retrying: boolean }[] = [];
  const clocks: number[] = [], contacts: number[] = [];
  return {
    batches, problems, clocks, contacts,
    batch: (b: { events: { seq: number }[]; reset: boolean }) => batches.push({ seqs: b.events.map(e => e.seq), reset: b.reset }),
    problem: (p: { message: string; retrying: boolean }) => problems.push(p),
    clock: (ms: number) => clocks.push(ms),
    contact: (ms: number) => contacts.push(ms),
  };
}

const ev = (seq: number, ms: number) => ({ seq, ts: new Date(Date.UTC(2026, 0, 1) + ms).toISOString(), type: 'x' });

test('parseLog skips blank and broken lines and sorts', () => {
  const r = parseLog([JSON.stringify(ev(2, 1)), '', '{oops', 'null', '{"seq":"1"}', JSON.stringify(ev(1, 0)), ''].join('\n'));
  assert.deepEqual(r.events.map((e: { seq: number }) => e.seq), [1, 2]);
  assert.equal(r.skipped, 3);
});

test('replay: order, seek both ways, speed, stops at the end', async () => {
  const t = fakeTimers(), on = recorder();
  const s = replaySource([ev(1, 0), ev(2, 1000), ev(3, 2000), ev(4, 4000)], on, t);
  assert.equal(s.length, 4000);
  s.start();
  assert.deepEqual(on.batches, [{ seqs: [1], reset: true }]);
  await t.advance(2100);
  assert.deepEqual(on.batches.slice(1), [{ seqs: [2], reset: false }, { seqs: [3], reset: false }]);
  assert.ok(on.clocks.length >= 8);
  s.seek(1500);
  assert.deepEqual(on.batches.at(-1), { seqs: [1, 2], reset: true });
  s.seek(3000);
  assert.deepEqual(on.batches.at(-1), { seqs: [1, 2, 3], reset: true });
  s.pause();
  await t.advance(5000);
  assert.equal(s.position, 3000);
  s.setSpeed(2);
  s.play();
  await t.advance(600);
  assert.deepEqual(on.batches.at(-1), { seqs: [4], reset: false });
  assert.deepEqual([s.playing, s.position, s.speed, t.pending()], [false, 4000, 2, 0]);
  const n = on.batches.length;
  s.play();
  await t.advance(10000);
  assert.equal(on.batches.length, n);
});

function fakeFloor(total: number) {
  const f = {
    total, fail: null as object | null, hold: null as Promise<void> | null, reads: 0, active: 0, most: 0, asked: [] as number[],
    async status() {
      f.reads++;
      f.most = Math.max(f.most, ++f.active);
      await f.hold;
      f.active--;
      if (f.fail) throw f.fail;
      return { last_seq: f.total };
    },
    async events(after: number, limit: number) {
      f.asked.push(after);
      const size = Math.min(limit, 3);
      const events = [];
      for (let seq = after + 1; seq <= Math.min(f.total, after + size); seq++) events.push({ seq });
      return { events, last_seq: f.total, more: after + size < f.total };
    },
  };
  return f;
}

test('live: history, paging, new events only, reset when seq goes down', async () => {
  const t = fakeTimers(), on = recorder(), f = fakeFloor(10);
  const s = liveSource(f, on, { everyMs: 1000, history: 7, timers: t });
  s.start();
  await t.advance(0);
  assert.deepEqual(on.batches, [{ seqs: [4, 5, 6, 7, 8, 9, 10], reset: true }]);
  assert.deepEqual(f.asked, [3, 6, 9]);
  f.total = 11;
  await t.advance(1000);
  assert.deepEqual(on.batches.at(-1), { seqs: [11], reset: false });
  f.total = 2;
  await t.advance(1000);
  assert.deepEqual(on.batches.at(-1), { seqs: [1, 2], reset: true });
  assert.equal(on.contacts.length, 3);
  s.stop();
  assert.equal(t.pending(), 0);
});

test('live: never overlaps reads', async () => {
  const t = fakeTimers(), on = recorder(), f = fakeFloor(1);
  let open!: () => void;
  f.hold = new Promise<void>(r => { open = r; });
  const s = liveSource(f, on, { timers: t });
  s.start();
  s.refresh();
  s.stop();
  s.start();
  await t.advance(60000);
  assert.equal(f.reads, 1);
  f.hold = null;
  open();
  await t.advance(0);
  assert.deepEqual([f.reads, f.most, on.batches.length], [2, 1, 1]);
  s.stop();
});

test('live: backs off, respects retryAfterMs, recovers', async () => {
  const t = fakeTimers(), on = recorder(), f = fakeFloor(1);
  f.fail = {};
  const s = liveSource(f, on, { everyMs: 1000, timers: t });
  s.start();
  await t.advance(0);
  for (const wait of [2000, 4000, 8000, 16000, 30000, 30000]) {
    const before = f.reads;
    await t.advance(wait - 1);
    assert.equal(f.reads, before, `before ${wait}`);
    await t.advance(1);
    assert.equal(f.reads, before + 1, `after ${wait}`);
  }
  assert.equal(on.problems[0]!.retrying, true);
  f.fail = { retryAfterMs: 90000 };
  await t.advance(30000);
  const before = f.reads;
  s.refresh();
  await t.advance(89999);
  assert.equal(f.reads, before);
  f.fail = null;
  await t.advance(1);
  assert.equal(on.batches.length, 1);
  await t.advance(1000);
  assert.equal(on.batches.length, 2);
  s.stop();
});

test('live: pauses while hidden and reads on return; a refusal is not retried', async () => {
  let seeing = () => {};
  const doc = { hidden: false, addEventListener: (_: string, f: () => void) => { seeing = f; }, removeEventListener: () => {} };
  Object.assign(globalThis, { document: doc });
  try {
    const t = fakeTimers(), on = recorder(), f = fakeFloor(1);
    const s = liveSource(f, on, { everyMs: 1000, timers: t });
    s.start();
    await t.advance(0);
    doc.hidden = true; seeing();
    await t.advance(10000);
    assert.equal(f.reads, 1);
    doc.hidden = false; seeing();
    await t.advance(0);
    assert.equal(f.reads, 2);
    f.fail = { retry: false, plain: 'no' };
    await t.advance(60000);
    seeing();
    await t.advance(60000);
    assert.equal(f.reads, 3);
    assert.deepEqual(on.problems, [{ message: 'no', retrying: false }]);
    s.refresh();
    await t.advance(0);
    assert.equal(f.reads, 4);
    s.stop();
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
});

test('claude reader: payload, text block, plain errors', async () => {
  let reply: () => unknown = () => ({ payload: { last_seq: 1 } });
  const calls: unknown[][] = [];
  const read = claudeReader({ callTool: async (...a: unknown[]) => { calls.push(a); return reply(); } }, 'host:x');
  assert.deepEqual(await read.status(), { last_seq: 1 });
  reply = () => ({ payload: 'text', content: [{ type: 'text', text: '{"more":false}' }] });
  assert.deepEqual(await read.events(2, 3), { more: false });
  assert.deepEqual(calls[1], ['host:x', 'floor_events', { after: 2, limit: 3 }, { cache: false }]);
  const failing = async (code: string) => {
    reply = () => { throw { code, retryAfterMs: 5 }; };
    return read.status().then(() => assert.fail(), (e: { plain: string; retry?: boolean; retryAfterMs?: number }) => e);
  };
  assert.match((await failing('server_not_connected')).plain, /not connected on this computer/);
  const no = await failing('not_in_manifest');
  assert.deepEqual([no.plain, no.retry], ['You chose not to let this page show your live view.', false]);
  const slow = await failing('rate_limited');
  assert.deepEqual([slow.retry, slow.retryAfterMs], [undefined, 5]);
  assert.equal((await failing('upstream_error')).plain, 'Could not reach Halfdoor.');
});

test('the frame on the app\'s Home screen asks the app, and listens to nobody else', async () => {
  const { frameReader } = await import('../dashboard/sources.js');
  const sent: any[] = [], parent = { postMessage: (m: any) => sent.push(m) };
  let hear: (e: any) => void = () => {};
  const read = frameReader({ parent, addEventListener: (_: string, f: any) => { hear = f; } } as any);
  const status = read.status(), events = read.events(4, 50);
  assert.deepEqual(sent, [{ halfdoor: 1, id: 1, read: 'status' }, { halfdoor: 1, id: 2, read: 'events', after: 4, limit: 50 }]);
  hear({ source: {}, data: { halfdoor: 1, id: 1, data: { last_seq: 99 } } });
  hear({ source: parent, data: { halfdoor: 1, id: 1, data: { last_seq: 7 } } });
  hear({ source: parent, data: { halfdoor: 1, id: 2, failed: true } });
  assert.deepEqual(await status, { last_seq: 7 });
  await assert.rejects(events, /Cannot reach Halfdoor/);
});
