/**
 * Draws site/preview.png, the picture shown when the page's link is shared: the logo, the headline and the
 * drawing at the top of the home page. Needs Playwright, which is not a dependency of this project: run it
 * with a copy you have, after npm run build:dashboard. Remake it when the logo, headline or drawing changes.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', deviceScaleFactor: 2 });
await page.goto(pathToFileURL(join(root, 'site/index.html')).href);
const drawing = (await page.locator('.s-chat').screenshot()).toString('base64');
await page.close();

const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const logo = readFileSync(join(root, 'dashboard/logo/halfdoor-icon.svg')).toString('base64');
const headline = /<h1>(.+?)<\/h1>/.exec(readFileSync(join(root, 'site/page.html'), 'utf8'))![1];
await card.setContent(`<style>
body{margin:0;width:1200px;height:630px;background:#f4f7f8;color:#12222c;font-family:Inter,system-ui,sans-serif;overflow:hidden}
header{position:absolute;left:56px;top:52px;display:flex;align-items:center;gap:18px;font-size:44px;font-weight:650}header img{width:72px}
h1{position:absolute;left:56px;top:196px;width:500px;margin:0;font-size:72px;line-height:1.05;font-weight:650;letter-spacing:-.03em}
p{position:absolute;left:56px;top:478px;width:480px;margin:0;font-size:32px;line-height:1.3;color:#566873}
.drawing{position:absolute;right:40px;top:50%;transform:translateY(-50%);height:550px;border-radius:24px}
</style><header><img src="data:image/svg+xml;base64,${logo}">Halfdoor</header><h1>${headline}</h1><p>Claude only sees what you allow.</p><img class="drawing" src="data:image/png;base64,${drawing}">`);
await card.screenshot({ path: join(root, 'site/preview.png') });
await browser.close();
