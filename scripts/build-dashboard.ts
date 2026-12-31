/** Puts the dashboard's parts into single files that need nothing from the internet. Run: npm run build:dashboard */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const text = (p: string) => readFileSync(at(p), 'utf8');
const dash = (p: string) => text(`dashboard/${p}`);
export const PAGES = {
  /** Readable and small, for the plugin and any browser. Has the simple view only. */
  light: at('dashboard/local-workers-floor.html'),
  /** The same page with the 3D workshop. */
  full: at('dashboard/local-workers-floor-3d.html'),
  /** The landing page. */
  site: at('site/index.html'),
};

const FONTS: [family: string, weight: number, file: string][] = [
  ['Barlow', 400, 'barlow-latin-400-normal'],
  ['Barlow', 600, 'barlow-latin-600-normal'],
  ['Barlow Semi Condensed', 600, 'barlow-semi-condensed-latin-600-normal'],
];

export const three = () => {
  const js = buildSync({ entryPoints: [fileURLToPath(at('dashboard/three-parts.js'))], bundle: true, minify: true, format: 'iife', globalName: 'THREE', write: false, legalComments: 'none', target: 'es2022' }).outputFiles[0]!.text;
  return `/*\nthree.js\n${text('node_modules/three/LICENSE').trim()}\n*/\n${js.replaceAll('</script', '<\\/script')}`;
};

export function buildPage(which: keyof typeof PAGES): string {
  const fonts = FONTS.map(([family, weight, file]) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(at(`dashboard/fonts/${file}.woff2`)).toString('base64')}) format("woff2")}`).join('\n');
  const solid = which !== 'light', files = ['floor', 'sources', 'art', ...(solid ? ['scene'] : []), 'app'];
  const script = files.map(f => dash(`${f}.js`).replace(/^export /gm, '')).join('\n');
  const parts: Record<string, string> = {
    '/*FONTS*/': `/* Barlow, Copyright 2017 The Barlow Project Authors, SIL Open Font License 1.1 */\n${fonts}`,
    '/*STYLE*/': dash('style.css'),
    '/*SITE*/': which === 'site' ? text('site/site.css') : '',
    '<!--STAGE-->': dash('stage.html'),
    '<!--ABOUT-->': dash('about.html'),
    '<!--DATA-->': `<script type="application/x-ndjson" id="demo">${text('fixtures/demo-run.jsonl').replaceAll('<', '\\u003c')}</script>`,
    '<!--SCRIPT-->': `${solid ? `<script>${three()}</script>\n` : ''}<script>{\n${script}\n}</script>`,
  };
  return Object.entries(parts).reduce((page, [mark, part]) => page.replace(mark, () => part), which === 'site' ? text('site/page.html') : dash('page.html'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) for (const k of Object.keys(PAGES) as (keyof typeof PAGES)[]) writeFileSync(PAGES[k], buildPage(k));
