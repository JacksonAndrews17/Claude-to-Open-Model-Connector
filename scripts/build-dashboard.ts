/** Puts the dashboard's parts into single files that need nothing from the internet. Run: npm run build:dashboard */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const text = (p: string) => readFileSync(at(p), 'utf8');
const dash = (p: string) => text(`dashboard/${p}`);
export const PAGES = {
  /** Readable and small, for the plugin and any browser. Has the simple view only. */
  light: at('dashboard/halfdoor-floor.html'),
  /** The same page with the 3D workshop. */
  full: at('dashboard/halfdoor-floor-3d.html'),
  /** The card Claude shows in the chat (an MCP App). Small, with no fonts, demo or guide. */
  chat: at('dashboard/halfdoor-floor-chat.html'),
  /** The landing page. */
  site: at('site/index.html'),
  /** The privacy policy, made from PRIVACY.md so there is one text to edit. */
  privacy: at('site/privacy.html'),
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

const REPO = 'https://github.com/JacksonAndrews17/Halfdoor';

/** The Markdown that PRIVACY.md uses. Anything else throws, so the page never shows half-converted text. */
export function markdown(md: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const href = (to: string) => /^(https:\/\/|#)/.test(to) ? to : /^[\w./-]+(#[\w-]+)?$/.test(to) ? `${REPO}/blob/main/${to}` : bad(to);
  const bad = (what: string): never => { throw new Error(`The privacy page can't show this Markdown: ${what}`); };
  const words = (s: string) => esc(s).split(/(`[^`]+`)/).map(part => {
    if (/^`[^`]+`$/.test(part)) return `<code>${part.slice(1, -1)}</code>`;
    const html = part.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, to: string) => `<a href="${href(to)}">${label}</a>`).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    return /!<a|\*\*|`|\]\(|(^|\s)[*_]\S/.test(html) ? bad(s) : html;
  }).join('');
  const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(c => words(c.trim()));
  return md.replace(/\r\n/g, '\n').trim().split(/\n{2,}/).flatMap(block => block.split(/\n(?=#)|(?<=^#.*)\n/)).map(block => {
    const lines = block.split('\n'), all = (re: RegExp) => lines.every(l => re.test(l));
    const head = /^(#{1,3}) (.+)$/.exec(block);
    if (head) return `<h${head[1]!.length} id="${head[2]!.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-')}">${words(head[2]!)}</h${head[1]!.length}>`;
    if (all(/^- /)) return `<ul>${lines.map(l => `<li>${words(l.slice(2))}</li>`).join('')}</ul>`;
    if (all(/^\d+\. /)) return `<ol>${lines.map(l => `<li>${words(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`;
    if (all(/^\|/) && /^[|\s:-]+$/.test(lines[1] ?? '')) return `<table><thead><tr>${cells(lines[0]!).map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${lines.slice(2).map(l => `<tr>${cells(l).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return lines.some(l => /^(\s|[-#>|]|\d+\. |```)/.test(l)) ? bad(block) : `<p>${words(lines.join(' '))}</p>`;
  }).join('\n');
}

export function buildPage(which: keyof typeof PAGES): string {
  const fonts = FONTS.map(([family, weight, file]) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(at(`dashboard/fonts/${file}.woff2`)).toString('base64')}) format("woff2")}`).join('\n');
  const solid = which === 'full' || which === 'site', files = which === 'chat' ? ['art', 'chat', 'chat-page'] : ['floor', 'sources', 'play', 'art', ...(solid ? ['scene'] : []), 'app'];
  const script = files.map(f => dash(`${f}.js`).replace(/^export /gm, '')).join('\n');
  const parts: Record<string, string> = {
    '/*FONTS*/': `/* Barlow, Copyright 2017 The Barlow Project Authors, SIL Open Font License 1.1 */\n${fonts}`,
    '/*STYLE*/': dash(which === 'chat' ? 'chat.css' : 'style.css'),
    '/*SITE*/': which === 'site' || which === 'privacy' ? text('site/site.css') : '',
    '<!--POLICY-->': which === 'privacy' ? markdown(text('PRIVACY.md')) : '',
    '<!--STAGE-->': dash('stage.html'),
    '<!--ABOUT-->': dash('about.html'),
    '<!--SCRIPT-->': `${solid ? `<script>${three()}</script>\n` : ''}<script>{\n${script}\n}</script>`,
  };
  const icon = `data:image/svg+xml;base64,${readFileSync(at('dashboard/logo/halfdoor-icon.svg')).toString('base64')}`;
  return Object.entries(parts).reduce((page, [mark, part]) => page.replace(mark, () => part), which === 'site' ? text('site/page.html') : which === 'privacy' ? text('site/privacy-page.html') : dash(which === 'chat' ? 'chat.html' : 'page.html')).replaceAll('<!--ICON-->', icon);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) for (const k of Object.keys(PAGES) as (keyof typeof PAGES)[]) writeFileSync(PAGES[k], buildPage(k));
