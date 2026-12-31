/** Puts the dashboard's parts into one file that needs nothing from the internet. Run: npm run build:dashboard */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const text = (p: string) => readFileSync(at(p), 'utf8');
export const PAGE = at('dashboard/local-workers-floor.html');

const FONTS: [family: string, weight: number, file: string][] = [
  ['Barlow', 400, 'barlow-latin-400-normal'],
  ['Barlow', 600, 'barlow-latin-600-normal'],
  ['Barlow Semi Condensed', 600, 'barlow-semi-condensed-latin-600-normal'],
];

export function buildPage(): string {
  const fonts = FONTS.map(([family, weight, file]) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(at(`dashboard/fonts/${file}.woff2`)).toString('base64')}) format("woff2")}`).join('\n');
  const script = ['floor', 'sources', 'art', 'app'].map(f => text(`dashboard/${f}.js`).replace(/^export /gm, '')).join('\n');
  const parts: Record<string, string> = {
    '/*FONTS*/': `/* Barlow, Copyright 2017 The Barlow Project Authors, SIL Open Font License 1.1 */\n${fonts}`,
    '/*STYLE*/': text('dashboard/style.css'),
    '<!--ABOUT-->': text('dashboard/about.html'),
    '/*DEMO*/': text('fixtures/demo-run.jsonl').replaceAll('<', '\\u003c'),
    '/*SCRIPT*/': script,
  };
  return Object.entries(parts).reduce((page, [mark, part]) => page.replace(mark, () => part), text('dashboard/page.html'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(PAGE, buildPage());
