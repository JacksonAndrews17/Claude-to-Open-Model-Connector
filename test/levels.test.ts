import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, LEVELS, SLOW, filesOf, lighter, totalOf } from '../service/src/files.ts';
import { fromMarks } from '../src/private/specialist.ts';
import { Doc } from '../service/src/work.ts';
import type { Level } from '../service/src/files.ts';

test('a slow computer is offered the next lighter level, and then the app', () => {
  assert.equal(lighter('strong', SLOW + 1), 'standard');
  assert.equal(lighter('standard', SLOW + 1), 'light');
  assert.equal(lighter('light', SLOW + 1), 'app');
  assert.equal(lighter('standard', SLOW), undefined);
  assert.equal(lighter('standard', undefined), undefined);
});
test('every file fits the free website, and the total counts each level once', () => {
  for (const f of ALL) assert.ok(f.bytes < 100_000_000, f.name);
  for (const level of Object.keys(LEVELS) as Level[]) assert.equal(totalOf(level), filesOf(level).reduce((n, f) => n + f.bytes, 0));
});
test('a stronger look reads everything again and keeps the chosen lines', () => {
  const d = new Doc('One line here.\nAnother line here.');
  d.picked = new Set([1]); d.read(0, [[]]);
  assert.equal(d.left(false), 0);
  const again = d.again();
  assert.equal(again.left(false), again.parts.length);
  assert.deepEqual([...again.picked], [1]);
});
test('reading part by part finds the same as weighing every mark at the end', () => {
  const d = new Doc(Array.from({ length: 200 }, (_, i) => `Ada Brook met Juno Vale in Fern Row ${i % 7} about the gate.`).join('\n')), name = (at: number, n: number, score: number) => ({ start: at, end: at + n, label: 'name', score, own: true as const });
  assert.ok(d.parts.length > 1);
  d.parts.forEach(([a, b], i) => { const t = d.text.slice(a, b), ada = t.indexOf('Ada Brook'), juno = t.indexOf('Juno Vale'); d.read(i, [[name(ada, 9, i ? 0.6 : 0.95), name(juno, 9, 0.9)]]) });
  const rules = new Doc(d.text).found();
  assert.deepEqual(d.found(), [...rules, ...fromMarks(d.text, d.marks)]);
});
