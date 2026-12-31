import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Event, parseEvent } from '../src/contract/index.ts';

const lines = readFileSync(new URL('../fixtures/sample-run.jsonl', import.meta.url), 'utf8').trim().split('\n');

test('the recorded run replays: every line fits the contract and every state adds up', () => {
  const jobs = new Map<string, { units: number; open: Set<string>; done: number; failed: number; ended: boolean }>();
  lines.map(parseEvent).forEach((e, i) => {
    assert.equal(e.seq, i + 1);
    if (!('job_id' in e) || !e.job_id) return;
    if (e.type === 'job.queued') jobs.set(e.job_id, { units: e.units, open: new Set(), done: 0, failed: 0, ended: false });
    const j = jobs.get(e.job_id);
    if (!j) { assert.equal(e.type, 'claude.called'); return }
    if (e.type.startsWith('unit.')) assert.ok(!j.ended, `${e.seq}: nothing about units after the job ends`);
    if (e.type === 'unit.started') j.open.add(e.unit.id);
    if (e.type === 'unit.done' || e.type === 'unit.failed') { assert.ok(j.open.delete(e.unit.id)); e.type === 'unit.done' ? j.done++ : j.failed++ }
    if (e.type === 'job.done' || e.type === 'job.failed' || e.type === 'job.cancelled') {
      assert.ok(!j.ended); j.ended = true;
      assert.deepEqual(e.totals, { done: j.done, failed: j.failed, cancelled: j.units - j.done - j.failed });
    }
  });
  assert.ok([...jobs.values()].every(j => j.ended));
});

test('the recorded run shows the states a dashboard has to draw', () => {
  const seen = new Set(lines.map(l => parseEvent(l).type));
  for (const t of ['server.started', 'job.done', 'job.cancelled', 'unit.retried', 'unit.failed', 'model.offline', 'model.online', 'claude.step', 'claude.received', 'receipt.created'] as const) assert.ok(seen.has(t), t);
});

const at = { v: 1, seq: 1, ts: '2027-01-10T14:03:22Z' }, item = { id: 'item_1', unit_id: 'u1', chars: 10 }, gate = { ...at, job_id: 'job_1', mode: 'private', item };

test('approval events fit the contract', () => {
  for (const e of [
    { ...gate, type: 'gate.waiting', actor: { kind: 'server' }, flagged: true },
    { ...gate, type: 'gate.approved', actor: { kind: 'person' } },
    { ...gate, type: 'gate.auto_released', actor: { kind: 'server' }, approval_level: 'auto' },
    { ...at, type: 'gate.level_changed', actor: { kind: 'person' }, source_id: 'contracts', from: 'ask_every', to: 'bypass', ends_at: '2027-01-10T14:33:22Z' },
  ]) Event.parse(e);
});

test('the contract refuses what must never be logged', () => {
  for (const e of [
    { ...gate, type: 'gate.approved', actor: { kind: 'claude', id: 'x' } },
    { ...gate, type: 'gate.waiting', actor: { kind: 'server' }, flagged: true, text: 'released text' },
    { ...gate, type: 'gate.waiting', actor: { kind: 'server' }, flagged: true, item: { ...item, file: 'smith-contract.docx' } },
    { ...at, type: 'gate.level_changed', actor: { kind: 'claude', id: 'x' }, source_id: 'a', from: 'ask_every', to: 'auto' },
    { ...at, type: 'model.offline', actor: { kind: 'server' }, model: 'm', error_code: 'could not read smith.docx' },
  ]) assert.equal(Event.safeParse(e).success, false, JSON.stringify(e));
});
