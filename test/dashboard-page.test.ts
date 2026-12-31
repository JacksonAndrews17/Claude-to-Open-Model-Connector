import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildPage, PAGES } from '../scripts/build-dashboard.ts';

for (const which of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  const page = readFileSync(PAGES[which], 'utf8');

  test(`${which}: the built page is up to date. If not, run: npm run build:dashboard`, () => assert.ok(page === buildPage(which)));

  test(`${which}: loads nothing from the internet`, () => {
    const markup = page.replace(/<script>[^]*?<\/script>/g, '');
    assert.doesNotMatch(markup, /<(script|img|link|iframe)[^>]+(src|href)=["']?(https?:)?\/\//i);
    assert.doesNotMatch(markup, /url\((?!data:|#)|@import/);
  });

  test(`${which}: its scripts parse`, () => {
    const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map(m => m[1]!);
    assert.equal(scripts.length, which === 'light' ? 1 : 2);
    for (const s of scripts) assert.doesNotThrow(() => new Function(s));
  });
}

test('the light page stays within the plugin directory limit of 256 KiB and carries no three.js', () => {
  const page = readFileSync(PAGES.light);
  assert.ok(page.length < 250_000, String(page.length));
  assert.doesNotMatch(page.toString(), /WebGLRenderer/);
});

test('the full page keeps the three.js license', () => assert.match(readFileSync(PAGES.full, 'utf8'), /three\.js authors/));
