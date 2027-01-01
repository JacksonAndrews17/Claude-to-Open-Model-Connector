import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hidingTested, isFallback, OFFERS } from '../src/guide/models.ts';

test('the offered models have one plain name each, and only measured ones count as tested for hiding', () => {
  assert.deepEqual(OFFERS.map(o => o.tier), ['Light', 'Standard', 'Stronger']);
  // Figures: wiki/stage-0.md, "What gets past redaction". Add a name only together with its figures.
  assert.deepEqual(hidingTested(false), ['qwen3.5:4b']);
  assert.deepEqual(hidingTested(true), ['qwen3.5:4b', 'qwen3.5:2b'], 'Light was measured only with the extra check');
});

test('Light is only for computers that can\'t run Standard', () => {
  assert.equal(isFallback('qwen3.5:2b', 8), false);
  assert.equal(isFallback('qwen3.5:2b', 16), true);
  assert.equal(isFallback('qwen3.5:2b:latest', 16), true);
  assert.equal(isFallback('qwen3.5:4b', 16), false);
});
