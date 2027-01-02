import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, LEVELS, SLOW, filesOf, lighter, totalOf } from '../service/src/files.ts';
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
