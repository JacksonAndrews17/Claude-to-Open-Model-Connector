import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyStatus, createFloor, describe, duration, levelName, plainError, reduce, roleName, namesGiven } from '../dashboard/floor.js';
import { makeDemo } from '../scripts/make-demo.ts';
import { APPROVAL_LEVELS, ErrorCode, Event, parseEvent } from '../src/contract/index.ts';

const text = (name: string) => readFileSync(new URL(`../fixtures/${name}-run.jsonl`, import.meta.url), 'utf8');
const load = (name: string) => text(name).trim().split('\n').map(parseEvent);
const sample = load('sample'), demo = load('demo');
const replay = (events: any[], state = createFloor()) => { for (const e of events) reduce(state, e); return state };

function check(state: ReturnType<typeof createFloor>, seq: number) {
  const busy = state.workers.filter(w => w.state === 'working' || w.state === 'retrying');
  assert.equal(state.running, busy.length, `${seq}: running`);
  assert.ok(state.workers.length <= state.model.maxParallel || !state.model.maxParallel, `${seq}: workers`);
  for (const n of [state.running, state.queued, state.door.waiting, state.charsToClaude]) assert.ok(n >= 0, `${seq}`);
  for (const j of state.jobs.values()) for (const k of ['queued', 'running', 'done', 'failed', 'cancelled', 'waiting'] as const) assert.ok(j[k] >= 0, `${seq}: ${j.id} ${k}`);
}

test('both runs replay with counts that match the job totals at the end', () => {
  for (const events of [sample, demo]) {
    const state = createFloor();
    for (const e of events) {
      reduce(state, e);
      check(state, e.seq);
      if (e.type === 'job.done' || e.type === 'job.cancelled') {
        const j = state.jobs.get(e.job_id)!;
        assert.deepEqual({ done: j.done, failed: j.failed, cancelled: j.cancelled }, e.totals);
      }
    }
    // Counted from the unit events alone, before the server's totals overwrite them.
    for (const e of events) {
      if (e.type !== 'job.done') continue;
      const before = replay(events.filter(x => x.seq < e.seq)).jobs.get(e.job_id)!;
      assert.deepEqual([before.done, before.failed, before.queued, before.running], [e.totals.done, e.totals.failed, 0, 0]);
    }
    assert.equal(state.running + state.queued + state.door.waiting + state.door.items.size, 0);
    assert.equal(state.charsToClaude, events.reduce((n, e) => n + (e.type === 'claude.received' ? e.chars : 0), 0));
    assert.ok(state.log.length <= 500 && state.log.every(l => l.text));
  }
});

test('the demo is what make-demo writes, and tells the whole story', () => {
  assert.equal(text('demo'), makeDemo());
  demo.forEach((e, i) => assert.equal(e.seq, i + 1));
  const seconds = (Date.parse(demo.at(-1)!.ts) - Date.parse(demo[0]!.ts)) / 1000;
  assert.ok(seconds > 85 && seconds < 105, `${seconds}`);

  const started = new Map<string, number>(), holding = new Set<string>(), waiting = new Set<string>();
  for (const e of demo) {
    if (e.type === 'unit.started') { assert.ok(!holding.has(e.actor.id), `${e.seq}`); holding.add(e.actor.id); started.set(e.job_id + e.unit.id, Date.parse(e.ts)) }
    if (e.type === 'unit.done' || e.type === 'unit.failed') {
      const ms = Date.parse(e.ts) - started.get(e.job_id + e.unit.id)!;
      assert.equal(e.metrics.ms, e.mode === 'private' ? undefined : ms);
      assert.ok(ms >= 2000 && ms <= 7000, `${e.seq}: ${ms}`);
    }
    if (e.type === 'unit.done' || e.type === 'unit.failed' || e.type === 'unit.retried') holding.delete(e.actor.id);
    if (e.type === 'gate.waiting') waiting.add(e.item.id);
    if (e.type.startsWith('gate.') && 'item' in e && e.type !== 'gate.waiting') waiting.delete(e.item.id);
    if (e.type === 'job.done') assert.ok(e.job_id !== 'job_2' || !waiting.size);
  }
  const state = replay(demo);
  assert.deepEqual([state.door.approved, state.door.edited, state.door.rejected, state.door.auto], [9, 1, 1, 6]);
  assert.equal(demo.filter(e => e.type === 'receipt.created').length, 3);
});

test('every file is in one place, and follows its real path', () => {
  const state = createFloor(), seen = new Set<string>(), was = new Map<string, string | null>();
  for (const e of demo) {
    reduce(state, e);
    for (const f of state.files.values()) {
      if (was.get(f.key) !== f.at) seen.add(`${was.get(f.key) ?? ''}>${f.at}`);
      was.set(f.key, f.at);
      if (f.at === 'worker') assert.ok(state.workers.some(w => w.id === f.workerId && w.unit?.index === f.index), `${e.seq}`);
    }
    assert.equal([...state.files.values()].filter(f => f.state === 'waiting').length, state.door.waiting, `${e.seq}`);
  }
  assert.deepEqual([...seen].sort(), ['>folder', 'door>bin', 'door>desk', 'folder>worker', 'hatch>desk', 'worker>bin', 'worker>door', 'worker>hatch']);
  const job = [...state.files.values()].filter(f => f.jobId === 'job_2');
  assert.equal(job.length, 12);
  assert.deepEqual(job.filter(f => f.at === 'bin').map(f => f.state).sort(), ['failed', 'rejected']);
  assert.ok(job.every(f => f.at === 'bin' || f.got));
  assert.deepEqual(job.find(f => f.state === 'approved')!.steps.map((s: any) => s.state), ['queued', 'reading', 'checking', 'waiting', 'approved']);
});

const at = (seq: number, type: string, fields: object = {}) => ({ v: 1, seq, ts: '2027-01-10T10:00:00Z', type, ...fields }) as any;
const server = { kind: 'server' }, person = { kind: 'person' }, claude = { kind: 'claude', id: 'claude-desktop' };

test('every event type has a sentence or is deliberately silent', () => {
  const job = { job_id: 'job_1', mode: 'private' }, totals = { done: 1, failed: 2, cancelled: 0 };
  const extra = [
    at(1, 'job.failed', { ...job, actor: server, totals, error_code: 'model_error' }),
    at(1, 'gate.expired', { ...job, actor: server, item: { id: 'item_1', unit_id: 'u3' } }),
    at(1, 'floor.stopped', { actor: person }), at(1, 'floor.resumed', { actor: person }),
    ...[person, { ...person, from: 'view' }].flatMap(actor => ['floor.paused', 'floor.went_on', 'floor.stopped', 'floor.resumed'].map(type => at(1, type, { actor }))), at(1, 'job.cancelled', { ...job, actor: { ...person, from: 'view' }, totals }),
    ...['folder_name', 'file_names', 'hide'].map(setting => at(1, 'gate.privacy_changed', { actor: person, source_id: 'contracts', setting })),
    ...['open', 'private'].map(mode => at(1, 'gate.mode_changed', { actor: person, source_id: 'contracts', mode })),
    ...['connected', 'signed_in', 'signed_out', 'reading', 'disconnected'].map(change => at(1, 'mail.changed', { actor: person, source_id: 'mail-1', change })),
    ...[person, server].map(actor => at(1, 'records.deleted', { actor, before: '2027-01-01T00:00:00Z', kinds: ['received'], counts: { received: 2, results: 0, receipts: 0 } })),
    ...['off', 'ask', 'auto'].map(mode => at(1, 'records.rule_changed', { actor: person, mode, keep_days: 30, kinds: ['received'] })),
    ...['folder.added', 'folder.removed'].map(type => at(1, type, { actor: person, source_id: 'private-2' })),
    at(1, 'copy.waiting', { actor: server, source_id: 'contracts', copy_id: 'copy_1' }),
    ...[person, server].map(actor => at(1, 'copy.discarded', { actor, source_id: 'contracts', copy_id: 'copy_1' })),
    at(1, 'copy.saved', { actor: person, source_id: 'contracts', copy_id: 'copy_1' }),
    ...[person, claude].map(actor => at(1, 'job.with_person', { ...job, actor, source_id: 'contracts', label: 'Bills' })),
    at(1, 'file.stamped', { actor: server, receipt_id: 'rcpt_1', setting: 'visible', format: 'pdf' }),
  ].map(e => Event.parse(e));
  const silent = (e: any) => e.type === 'unit.queued' || e.type === 'job.started'
    || (e.type === 'claude.called' && ['start_job', 'check_job'].includes(e.tool));
  const all = [...sample, ...demo, ...extra], state = replay(demo);
  for (const e of all) {
    const line = describe(e, state);
    if (silent(e)) assert.equal(line, null, e.type);
    else assert.ok(line && !/undefined|NaN|claude-desktop|anonymi|secure|compliant/i.test(line), `${e.type}: ${line}`);
  }
  assert.deepEqual([...new Set(all.map(e => e.type))].sort(), Event.options.map(o => o.shape.type.value).sort());
  assert.match(describe(extra[0]!, state)!, /2 failed/);
  assert.match(describe(extra[1]!, state)!, /NOT sent/);
});

test('private sentences leave out what the log does not say', () => {
  const state = createFloor();
  for (const e of demo) {
    reduce(state, e);
    if ('mode' in e && e.mode === 'private') assert.doesNotMatch(describe(e, state) ?? '', /undefined|null|NaN|under a second|\b0 /, `${e.seq}`);
  }
  const lines = state.log.map(l => l.text).join('\n');
  assert.match(lines, /finished file \d+ of 12 in \d+ seconds/);
  assert.match(lines, /the reason is kept on this computer/);
  assert.match(lines, /11 files done, 1 failed, 1 not sent to Claude\./);
  assert.match(lines, /finished: 10 files done\./);
  assert.equal(state.jobs.get('job_2')!.withheld, 1);
  assert.ok(state.workers.every(w => w.last!.ms === null || w.last!.ms >= 2000));
  const queued = demo.find(e => e.type === 'job.queued')!;
  assert.match(describe({ ...queued, skipped: 2 } as any, state)!, /10 files, 2 skipped/);
});

test('a private job waits for approval only once every file has ended', () => {
  const state = createFloor();
  let waited = false;
  for (const e of demo) {
    reduce(state, e);
    const j = state.jobs.get('job_2');
    if (!j || j.status === 'done') continue;
    const ended = j.done + j.failed === j.units;
    assert.equal(j.status === 'waiting_approval', ended && j.waiting > 0, `${e.seq}: ${j.status}`);
    waited ||= j.status === 'waiting_approval';
  }
  assert.ok(waited);
});

test('plain words for codes, levels, roles and times', () => {
  for (const code of ErrorCode.options) assert.notEqual(plainError(code), plainError('nonsense'), code);
  for (const level of APPROVAL_LEVELS) assert.notEqual(levelName(level), 'Unknown level');
  assert.equal(roleName('reader'), 'Reader');
  assert.deepEqual([duration(400), duration(14_000), duration(125_000)], ['under a second', '14 seconds', '2 min 5 s']);
});

test('unknown types, old events and a start in the middle do no harm', () => {
  const state = createFloor();
  reduce(state, at(4, 'worker.sneezed'));
  assert.equal(state.seq, 4);
  assert.ok(state.lastEventAt);
  reduce(state, at(4, 'floor.stopped', { actor: person }));
  assert.equal(state.stopped, false);
  for (const events of [sample, demo]) {
    for (let from = 1; from < events.length; from += 7) {
      const part = createFloor();
      for (const e of events.slice(from)) { reduce(part, e); check(part, e.seq) }
    }
  }
});

test('offline keeps a busy worker on its file; online brings the others back', () => {
  const state = replay(sample.slice(0, 82));
  assert.equal(state.running, 3);
  reduce(state, sample[82]!);
  assert.equal(state.model.online, false);
  assert.equal(state.running, 3);
  assert.ok(state.workers.every(w => w.unit));
  reduce(state, at(state.seq + 1, 'job.cancelled', { job_id: 'job_1', mode: 'open', actor: person, totals: { done: 1, failed: 0, cancelled: 39 } }));
  assert.ok(state.workers.every(w => w.state === 'offline'));
  reduce(state, at(state.seq + 1, 'model.online', { actor: server, model: 'fake-model', max_parallel: 2 }));
  assert.deepEqual(state.workers.map(w => w.state), ['idle', 'idle']);
});

test('a restart or a stop clears the floor; a finished job keeps what still waits', () => {
  const busy = () => replay(demo.slice(0, demo.findIndex(e => e.type === 'gate.waiting') + 1));
  for (const [type, actor] of [['server.started', server], ['floor.stopped', person]] as const) {
    const state = busy();
    assert.ok(state.running && state.door.waiting);
    assert.ok(state.workers.some(w => w.state === 'waiting' || w.unit));
    reduce(state, at(state.seq + 1, type, { actor, version: '1' }));
    assert.equal(state.running + state.queued + state.door.waiting + state.door.items.size, 0);
    assert.ok(state.workers.every(w => w.state === 'idle'));
  }
  const state = busy(), end = { job_id: 'job_2', mode: 'private', totals: { done: 1, failed: 0, cancelled: 11 } };
  reduce(state, at(state.seq + 1, 'job.done', { ...end, actor: server }));
  assert.equal(state.door.waiting, 1);
  assert.ok(state.workers.some(w => w.state === 'waiting'));
  reduce(state, at(state.seq + 1, 'job.cancelled', { ...end, actor: claude }));
  assert.equal(state.door.waiting, 0);
});

test('a status snapshot wins, and what only events know stays', () => {
  const state = replay(demo.slice(0, demo.findIndex(e => e.type === 'gate.approved') + 1));
  const { log, desk } = state, approved = state.door.approved;
  const progress = { units: 12, queued: 3, running: 1, done: 8, failed: 0, cancelled: 0, waiting_approval: 2, withheld: 1 };
  const status = {
    server_time: '2027-01-10T10:00:30Z', last_seq: 999, stopped: false, paused: false, model: { name: 'm', online: true, max_parallel: 2 },
    running: 1, queued: 3, chars_to_claude: 77,
    workers: [
      { id: 'worker-1', role: 'reader', state: 'working', job_id: 'job_2', unit: { id: 'u9', index: 9, of: 12 }, since: '2027-01-10T10:00:29Z' },
      { id: 'worker-2', state: 'idle', since: '2027-01-10T10:00:29Z' },
    ],
    jobs: [{ job_id: 'job_2', source: 'contracts', mode: 'private', label: 'L', status: 'running', progress }],
    sources: [{ source: 'contracts', mode: 'private', approval_level: 'bypass', bypass_ends_at: '2027-01-10T10:30:00Z' }],
  };
  applyStatus(state, status);
  assert.deepEqual([state.running, state.queued, state.charsToClaude, state.door.waiting, state.workers.length], [1, 3, 77, 2, 2]);
  assert.equal(state.jobs.size, 1);
  assert.equal(state.jobs.get('job_2')!.withheld, 1);
  assert.equal(state.sources.get('contracts')!.bypassEndsAt, Date.parse('2027-01-10T10:30:00Z'));
  assert.ok(state.log === log && state.desk === desk && state.door.approved === approved);
  applyStatus(state, { ...status, jobs: [{ ...status.jobs[0]!, progress: { ...progress, waiting_approval: 0 } }] });
  assert.equal(state.door.items.size, 0);
});

test('bypass sets an end time and any other level clears it', () => {
  const i = demo.findIndex(e => e.type === 'gate.level_changed');
  const state = replay(demo.slice(0, i + 1));
  assert.equal(state.sources.get('test-files')!.bypassEndsAt, Date.parse((demo[i] as any).ends_at));
  assert.equal(state.log.at(-1)!.kind, 'problem');
  replay(demo.slice(i + 1), state);
  assert.equal(state.sources.get('test-files')!.bypassEndsAt, null);
});

test('says which folders Claude can have file names from, and never that it has nothing once it asked', () => {
  const state = createFloor(), ts = '2026-12-31T10:00:00.000Z', claude = { kind: 'claude', app: 'claude-code' };
  const source = (source: string, extra: object) => ({ source, ...extra });
  const status = (names: string) => ({
    server_time: ts, last_seq: 1, stopped: false, paused: false, model: { name: 'm', online: true, max_parallel: 1 }, running: 0, queued: 0, chars_to_claude: 0, workers: [], jobs: [],
    sources: [source('guides', { mode: 'open' }), source('contracts', { mode: 'private', privacy: { folder_name: 'hidden', file_names: names, hide: [] } }), source('old', { mode: 'private' })],
  });
  applyStatus(state, status('hidden'));
  assert.deepEqual(namesGiven(state), []);
  reduce(state, { v: 1, seq: 1, ts, type: 'claude.called', actor: claude, tool: 'list_sources' });
  assert.deepEqual(namesGiven(state).map((s: any) => [s.id, s.names]), [['guides', 'given'], ['contracts', 'hidden'], ['old', 'unknown']]);
  applyStatus(state, status('shown'));
  assert.equal(namesGiven(state)[1]!.names, 'given');
});

test('a folder made open or private changes on the floor at once', () => {
  const state = createFloor(), last = () => state.log.at(-1)!.text;
  reduce(state, Event.parse(at(1, 'gate.mode_changed', { actor: person, source_id: 'contracts', mode: 'open' })));
  assert.equal(state.sources.get('contracts')!.mode, 'open');
  assert.match(last(), /made the folder “Contracts” open.*without your approval/);
  reduce(state, Event.parse(at(2, 'gate.mode_changed', { actor: person, source_id: 'contracts', mode: 'private' })));
  assert.deepEqual([state.sources.get('contracts')!.mode, state.sources.get('contracts')!.level], ['private', 'ask_every']);
  assert.match(last(), /^You made .* private.*wait for your approval/);
  assert.match(describe(Event.parse(at(3, 'gate.mode_changed', { actor: server, source_id: 'contracts', mode: 'private' })), state)!, /^An edit to the settings file made/);
});

test('a folder made private again still counts as one Claude has names from, if Claude asked while it was open', () => {
  const claude = { kind: 'claude', app: 'claude-code' }, ts = (n: number) => `2026-12-31T10:00:0${n}.000Z`;
  const mode = (n: number, to: string) => ({ v: 1, seq: n, ts: ts(n), type: 'gate.mode_changed', actor: { kind: 'person' }, source_id: 'contracts', mode: to });
  const list = (n: number) => ({ v: 1, seq: n, ts: ts(n), type: 'claude.called', actor: claude, tool: 'list_sources' });
  const names = (...events: object[]) => { const state = createFloor(); events.forEach(e => reduce(state, e)); return namesGiven(state).find((s: any) => s.id === 'contracts')?.names; };
  assert.equal(names(mode(1, 'open'), list(2), mode(3, 'private')), 'had');
  assert.equal(names(list(1), mode(2, 'open'), mode(3, 'private')), 'unknown');
  assert.equal(names(list(1), mode(2, 'private')), 'had');
  assert.equal(names(mode(1, 'open'), list(2)), 'given');
});

test('folders and a missing model are named in plain words', async () => {
  const { folderWords, unchosen } = await import('../dashboard/floor.js');
  assert.deepEqual(['private-1', 'private-2', 'client-letters', ''].map(folderWords), ['Private folder', 'Private folder 2', 'Client letters', '']);
  assert.ok(unchosen('no-model-chosen')); assert.ok(!unchosen('qwen3.5:4b'));
});
