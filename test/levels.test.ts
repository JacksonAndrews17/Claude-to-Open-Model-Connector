import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, LEVELS, SLOW, filesOf, lighter, totalOf } from '../service/src/files.ts';
import { choose, machine } from '../service/src/choose.ts';
import { fromMarks } from '../src/private/specialist.ts';
import { Doc } from '../service/src/work.ts';
import type { Level } from '../service/src/files.ts';

test('a slow computer is offered the next lighter level, and then the app', () => {
  assert.equal(lighter('standard', SLOW + 1), 'light');
  assert.equal(lighter('light', SLOW + 1), 'app');
  assert.equal(lighter('standard', SLOW), undefined);
  assert.equal(lighter('standard', undefined), undefined);
});
test('a phone, a light or slow computer and a long document get Light, and the rest get Standard', () => {
  const level = (...a: Parameters<typeof choose>) => choose(...a).level, good = { phone: false, cores: 8, memory: 16 };
  assert.equal(level(good), 'standard');
  // Safari and Firefox say little, and that alone is no reason to take the lighter one.
  assert.equal(level({ phone: false }), 'standard');
  for (const m of [{ ...good, phone: true }, { ...good, cores: 2 }, { ...good, memory: 4 }, { ...good, pace: SLOW + 1 }]) assert.equal(level(m), 'light');
  // What was measured counts for more than what the browser says.
  assert.equal(level({ phone: false, cores: 2, pace: 1 }), 'standard');
  assert.equal(level({ ...good, pace: 1 }, 30_000), 'standard'); assert.equal(level({ ...good, pace: 1 }, 190_000), 'light');
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  assert.equal(machine({ userAgent: mac, maxTouchPoints: 0 }).phone, false); assert.equal(machine({ userAgent: mac, maxTouchPoints: 5 }).phone, true);
});
test('every file fits the free website, and the total counts each level once', () => {
  for (const f of ALL) assert.ok(f.bytes < 100_000_000, f.name);
  for (const level of Object.keys(LEVELS) as Level[]) assert.equal(totalOf(level), filesOf(level).reduce((n, f) => n + f.bytes, 0));
});
test('reading part by part finds the same as weighing every mark at the end', () => {
  const d = new Doc(Array.from({ length: 200 }, (_, i) => `Ada Brook met Juno Vale in Fern Row ${i % 7} about the gate.`).join('\n')), name = (at: number, n: number, score: number) => ({ start: at, end: at + n, label: 'name', score, own: true as const });
  assert.ok(d.parts.length > 1);
  d.parts.forEach(([a, b], i) => { const t = d.text.slice(a, b), ada = t.indexOf('Ada Brook'), juno = t.indexOf('Juno Vale'); d.read(i, [[name(ada, 9, i ? 0.6 : 0.95), name(juno, 9, 0.9)]]) });
  const rules = new Doc(d.text).found();
  assert.deepEqual(d.found(), [...rules, ...fromMarks(d.text, d.marks)]);
});
