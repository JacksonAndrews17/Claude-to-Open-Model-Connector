/**
 * Draws site/hero.webp with the dashboard's own 3D figures. Needs Playwright, which is not a
 * dependency of this project: run it with a copy you have. The picture is only remade when the figures change.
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
await page.setContent('<canvas></canvas>');
for (const content of [three(), readFileSync(join(root, 'dashboard/scene.js'), 'utf8').replace('export function', 'function')]) await page.addScriptTag({ content });
const url: string = await page.evaluate('createScene(document.querySelector("canvas")).poster(1400, 1050)');
writeFileSync(join(root, 'site/hero.webp'), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
await browser.close();
