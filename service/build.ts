/** Builds the website and its one server function into build/service. Run from this folder after npm ci here and in the folder above: npm run build */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Plugin } from 'esbuild';
import { HEADERS } from './src/headers.ts';
import { markdown } from '../scripts/build-dashboard.ts';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export const OUT = here('../build/service/');

/** The finder only needs the error's name from the contract, and not the rest of it. */
const light: Plugin = { name: 'light', setup(b) {
  b.onResolve({ filter: /contract\/(index|errors)\.ts$/ }, () => ({ path: 'contract', namespace: 'light' }));
  b.onLoad({ filter: /.*/, namespace: 'light' }, () => ({ contents: 'export class LwError extends Error { constructor(code, message) { super(message ?? code); this.code = code } }' }));
} };
export const page = (title: string, md: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Halfdoor</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/style.css"></head>
<body><header class="bar"><a class="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28">Halfdoor</a></header><main><article class="doc">${markdown(md)}</article></main>
<footer><a href="/how">How it works</a><a href="/privacy">Privacy</a><a href="/security">Security</a><a href="https://github.com/JacksonAndrews17/Halfdoor">Source code</a></footer></body></html>\n`;

/** `parts` leaves out the model workers, which need this folder's own packages. */
export async function buildSite({ out = OUT, models = true, bench = false } = {}): Promise<void> {
  rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'ort'), { recursive: true });
  await build({
    entryPoints: [here('page/page.ts'), ...(models ? [here('page/finder.ts'), here('page/reader.ts')] : []), ...(bench ? [here('bench/browser.ts')] : [])], outdir: out, entryNames: '[name]', chunkNames: 'part-[hash]',
    bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', platform: 'browser', legalComments: 'none', plugins: [light], logLevel: 'error', conditions: ['browser'],
  });
  for (const f of ['index.html', 'style.css']) copyFileSync(here(`page/${f}`), join(out, f));
  copyFileSync(here('../dashboard/logo/halfdoor-icon.svg'), join(out, 'icon.svg'));
  for (const [f, title] of [['how', 'How it works'], ['privacy', 'Privacy'], ['security', 'Security']] as const) writeFileSync(join(out, `${f}.html`), page(title, readFileSync(here(`${f.toUpperCase()}.md`), 'utf8')));
  if (models) for (const f of ['mjs', 'wasm']) copyFileSync(join(dirname(here('node_modules/onnxruntime-web/package.json')), 'dist', `ort-wasm-simd-threaded.asyncify.${f}`), join(out, 'ort', `ort-wasm-simd-threaded.asyncify.${f}`));
  if (bench) copyFileSync(here('bench/browser.html'), join(out, 'bench.html'));
}
/** The same site and function in the form Vercel takes as already built. */
export async function buildVercel(models = true): Promise<string> {
  const out = here('../build/vercel/.vercel/output/'), fn = join(out, 'functions/server.func');
  rmSync(out, { recursive: true, force: true });
  await buildSite({ out: join(out, 'static'), models });
  mkdirSync(fn, { recursive: true });
  await build({ entryPoints: [here('src/vercel.ts')], outfile: join(fn, 'index.mjs'), bundle: true, format: 'esm', minify: true, platform: 'node', target: 'node22', legalComments: 'none', logLevel: 'error', banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" } });
  writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 15 }));
  writeFileSync(join(out, 'config.json'), JSON.stringify({ version: 3, routes: [
    { src: '/(.*)', headers: HEADERS, continue: true },
    { src: '/(ort/.*|part-.*)', headers: { 'cache-control': 'public, max-age=86400' }, continue: true },
    { src: '/(mcp|api/.*)', dest: '/server' }, { handle: 'filesystem' }, { src: '/(how|privacy|security)', dest: '/$1.html' }, { src: '/.*', status: 404 },
  ] }, null, 2));
  return out;
}
if (import.meta.main && process.argv.includes('--vercel')) console.log(await buildVercel());
else if (import.meta.main) { await buildSite({ bench: process.argv.includes('--bench') }); console.log(OUT) }
