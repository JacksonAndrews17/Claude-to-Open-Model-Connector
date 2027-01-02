/** Builds the website and its one server function into build/service. Run npm ci in the folder above, then here: npm run models, npm run build */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Plugin } from 'esbuild';
import { ALL } from './src/files.ts';
import { HEADERS, policy } from './src/headers.ts';
import { markdown } from '../scripts/build-dashboard.ts';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export const OUT = here('../build/service/');
/** Where models.ts puts the model files. */
export const FILES = here('../build/online-models/');
/** The website already online carries the model files, because Vercel's free plan takes 100 MB at most. */
export const MODEL_SITE = 'https://halfdoor.app';

/** The finder only needs the error's name from the contract, and not the rest of it. */
const light: Plugin = { name: 'light', setup(b) {
  b.onResolve({ filter: /contract\/(index|errors)\.ts$/ }, () => ({ path: 'contract', namespace: 'light' }));
  b.onLoad({ filter: /.*/, namespace: 'light' }, () => ({ contents: 'export class LwError extends Error { constructor(code, message) { super(message ?? code); this.code = code } }' }));
} };
export const page = (title: string, md: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Halfdoor</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/style.css"></head>
<body><header class="bar"><a class="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28">Halfdoor</a></header><main><article class="doc">${markdown(md)}</article></main>
<footer><a href="/how">How it works</a><a href="/privacy">Privacy</a><a href="/security">Security</a><a href="https://github.com/JacksonAndrews17/Halfdoor">Source code</a></footer></body></html>\n`;

/** `models` copies the model files too. Without it the page asks for them at `from`. */
export async function buildSite({ out = OUT, models = true, bench = false, from = '/models/' } = {}): Promise<void> {
  rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'ort'), { recursive: true });
  await build({
    entryPoints: [here('page/page.ts'), here('page/computer.ts'), here('page/models.ts'), here('page/reader.ts'), ...(bench ? [here('bench/browser.ts')] : [])], outdir: out, entryNames: '[name]', chunkNames: 'part-[hash]',
    bundle: true, splitting: true, external: ['fs', 'path', 'crypto'], format: 'esm', minify: true, target: 'es2022', platform: 'browser', legalComments: 'none', plugins: [light], logLevel: 'error', conditions: ['browser', 'onnxruntime-web-use-extern-wasm'], define: { FROM: JSON.stringify(from) },
  });
  for (const f of ['index.html', 'computer.html', 'style.css']) copyFileSync(here(`page/${f}`), join(out, f));
  copyFileSync(here('../dashboard/logo/halfdoor-icon.svg'), join(out, 'icon.svg'));
  for (const [f, title] of [['how', 'How it works'], ['privacy', 'Privacy'], ['security', 'Security']] as const) writeFileSync(join(out, `${f}.html`), page(title, readFileSync(here(`${f.toUpperCase()}.md`), 'utf8')));
  for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) copyFileSync(here(`../node_modules/onnxruntime-web/dist/${f}`), join(out, 'ort', f));
  // Reads scans. Fetched only when someone opens one.
  mkdirSync(join(out, 'scan'));
  copyFileSync(here('../node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm'), join(out, 'scan', 'reader.wasm'));
  copyFileSync(here('../node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), join(out, 'scan', 'english.gz'));
  // Runs the larger model. Only fetched after a yes. A worker that isn't a module, because the package would otherwise need a rule that lets text run as a program.
  await build({ entryPoints: [here('page/chat.ts')], outfile: join(out, 'chat.js'), bundle: true, external: ['fs', 'path', 'crypto'], format: 'iife', minify: true, target: 'es2022', platform: 'browser', legalComments: 'none', logLevel: 'error' });
  // The package has copies for browsers that the page doesn't offer it in.
  mkdirSync(join(out, 'chat'));
  for (const f of ['litertlm_wasm_internal.js', 'litertlm_wasm_internal.wasm']) copyFileSync(here(`../node_modules/@litert-lm/core/wasm/${f}`), join(out, 'chat', f));
  if (models) { mkdirSync(join(out, 'models')); for (const f of ALL) { if (!existsSync(join(FILES, f.name))) throw new Error(`${f.name} is missing. Run npm run models first.`); copyFileSync(join(FILES, f.name), join(out, 'models', f.name)) } }
  if (bench) copyFileSync(here('bench/browser.html'), join(out, 'bench.html'));
}
/** The same site and function in the form Vercel takes as already built. */
export async function buildVercel(site = MODEL_SITE): Promise<string> {
  const out = here('../build/vercel/.vercel/output/'), fn = join(out, 'functions/server.func');
  rmSync(out, { recursive: true, force: true });
  await buildSite({ out: join(out, 'static'), models: false, from: `${site}/models/` });
  mkdirSync(fn, { recursive: true });
  await build({ entryPoints: [here('src/vercel.ts')], outfile: join(fn, 'index.mjs'), bundle: true, format: 'esm', minify: true, platform: 'node', target: 'node22', legalComments: 'none', logLevel: 'error', banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" } });
  writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 15 }));
  writeFileSync(join(out, 'config.json'), JSON.stringify({ version: 3, routes: [
    { src: '/(.*)', headers: { ...HEADERS, ...policy(site) }, continue: true },
    { src: '/(ort/.*|scan/.*|chat/.*|part-.*)', headers: { 'cache-control': 'public, max-age=86400' }, continue: true },
    { src: '/(mcp|api/.*)', dest: '/server' }, { handle: 'filesystem' }, { src: '/(computer|how|privacy|security)', dest: '/$1.html' }, { src: '/.*', status: 404 },
  ] }, null, 2));
  return out;
}
if (import.meta.main && process.argv.includes('--vercel')) console.log(await buildVercel());
else if (import.meta.main) { await buildSite({ bench: process.argv.includes('--bench') }); console.log(OUT) }
