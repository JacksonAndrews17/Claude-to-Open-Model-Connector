import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildPage, markdown, PAGES } from '../scripts/build-dashboard.ts';

for (const which of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  const page = readFileSync(PAGES[which], 'utf8');

  test(`${which}: the built page is up to date. If not, run: npm run build:dashboard`, () => assert.ok(page === buildPage(which)));

  test(`${which}: loads nothing from the internet`, () => {
    // A canonical link only states the page's own address. Browsers don't fetch it.
    const markup = page.replace(/<script>[^]*?<\/script>/g, '').replace(/<link rel="canonical" href="https:\/\/halfdoor\.app\/[\w.]*">/, '');
    assert.doesNotMatch(markup, /<(script|img|link|iframe)[^>]+(src|href)=["']?(https?:)?\/\//i);
    assert.doesNotMatch(markup, /url\((?!data:|#)|@import/);
  });

  test(`${which}: its scripts parse`, () => {
    const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map(m => m[1]!);
    assert.equal(scripts.length, ({ light: 1, full: 2, chat: 1, site: 2, privacy: 0 })[which]);
    for (const s of scripts) assert.doesNotThrow(() => new Function(s));
  });
}

test('the light page stays within the plugin directory limit of 256 KiB and carries no three.js', () => {
  const page = readFileSync(PAGES.light);
  assert.ok(page.length < 250_000, String(page.length));
  assert.doesNotMatch(page.toString(), /WebGLRenderer/);
});

test('the full page keeps the three.js license', () => assert.match(readFileSync(PAGES.full, 'utf8'), /three\.js authors/));

test('the privacy page has the whole policy, and its links lead somewhere', () => {
  const page = readFileSync(PAGES.privacy, 'utf8'), policy = readFileSync(new URL('../PRIVACY.md', import.meta.url), 'utf8');
  const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));
  const plain = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\W+/g, '');
  const source = policy.replace(/\]\([^)]+\)/g, '').replace(/^\|[|\s:-]+$/gm, '').replace(/^\d+\. /gm, '').replace(/[*`]/g, '');
  assert.equal(plain(main), plain(source));
  for (const [, to] of main.matchAll(/href="([^"]+)"/g)) assert.match(to!, /^(https:\/\/|#|mailto:)/);
  assert.match(readFileSync(PAGES.site, 'utf8'), /<a href="privacy\.html">Privacy policy<\/a>/);
});

test('the privacy page builder escapes HTML and refuses Markdown it cannot show', () => {
  assert.equal(markdown('## A & B\nSee [the <b>](X.md#y)'), '<h2 id="a--b">A &amp; B</h2>\n<p>See <a href="https://github.com/JacksonAndrews17/Halfdoor/blob/main/X.md#y">the &lt;b&gt;</a></p>');
  for (const md of ['#### Too deep', '> quote', '```\ncode\n```', '**open', '[x](javascript:alert)', '- a\n  - b', '![x](y.png)']) assert.throws(() => markdown(md), /can't show/, md);
});

test('the card in the chat stays small, and carries no demo, folders or file names', () => {
  const page = readFileSync(PAGES.chat, 'utf8');
  assert.ok(page.length < 60_000, String(page.length));
  assert.doesNotMatch(page, /PLAY_|contracts|jsonl|\.sources/);
});
