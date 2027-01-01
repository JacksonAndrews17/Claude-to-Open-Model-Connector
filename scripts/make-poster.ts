/**
 * Draws site/preview.png, the picture shown when the page's link is shared. With --hero it first redraws
 * site/hero.webp with the dashboard's own 3D figures: look at the result, because the figures have changed
 * since the current picture was made. Needs Playwright, which is not a
 * dependency of this project: run it with a copy you have. The picture is only remade when the figures, logo or headline change.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { three } from './build-dashboard.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
if (process.argv.includes('--hero')) {
  await page.setContent('<canvas></canvas>');
  for (const content of [three(), readFileSync(join(root, 'dashboard/scene.js'), 'utf8').replace('export function', 'function')]) await page.addScriptTag({ content });
  const url: string = await page.evaluate('createScene(document.querySelector("canvas")).poster(1400, 1050)');
  writeFileSync(join(root, 'site/hero.webp'), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
}

const data = (path: string, type: string) => `data:${type};base64,${readFileSync(join(root, path)).toString('base64')}`;
const headline = /<h1>(.+?)<\/h1>/.exec(readFileSync(join(root, 'site/page.html'), 'utf8'))![1];
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<style>
@font-face{font-family:B;src:url(${data('dashboard/fonts/barlow-semi-condensed-latin-600-normal.woff2', 'font/woff2')})}
body{margin:0;width:1200px;height:630px;background:#ffd23f;color:#12222c;font-family:B;position:relative;overflow:hidden}
header{position:absolute;left:64px;top:56px;display:flex;align-items:center;gap:24px;font-size:72px}header img{width:104px}
h1{position:absolute;left:64px;top:212px;width:520px;margin:0;font-size:84px;line-height:1.02;font-weight:600}
p{position:absolute;left:64px;top:508px;margin:0;font-size:38px}
.hero{position:absolute;right:10px;bottom:10px;width:650px}
</style><header><img src="${data('dashboard/logo/halfdoor-icon.svg', 'image/svg+xml')}">Halfdoor</header><h1>${headline}</h1><p>Claude only sees what you allow.</p><img class="hero" src="${data('site/hero.webp', 'image/webp')}">`);
await page.evaluate('document.fonts.ready');
await page.screenshot({ path: join(root, 'site/preview.png') });
await browser.close();
