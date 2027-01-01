import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIDING_TESTED, OFFERS } from '../src/guide/models.ts';

test('the offered models have one plain name each, and only measured ones count as tested for hiding', () => {
  assert.deepEqual(OFFERS.map(o => o.tier), ['Light', 'Standard', 'Stronger']);
  // wiki/stage-0.md, "What gets past redaction", has figures for these models only. Add a name here together with its figures.
  assert.deepEqual(HIDING_TESTED, ['qwen3.5:2b', 'qwen3.5:4b']);
});
