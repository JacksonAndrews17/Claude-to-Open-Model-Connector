import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildPage, PAGE } from '../scripts/build-dashboard.ts';

const page = readFileSync(PAGE, 'utf8');

test('the built page is up to date. If not, run: npm run build:dashboard', () => assert.ok(page === buildPage()));

test('the page loads nothing from the internet', () => {
  assert.doesNotMatch(page, /<(script|img|link|iframe)[^>]+(src|href)=/i);
  assert.doesNotMatch(page, /url\((?!data:|#)|@import/);
});

test('its script parses as one piece', () => {
  const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
});
