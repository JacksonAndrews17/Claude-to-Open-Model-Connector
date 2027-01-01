/** Makes Halfdoor-Online-Trial.mcpb, which runs the online version on one computer: node service/pack-local.ts <folder> */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildSite } from './build.ts';
import { TOOLS } from './src/server.ts';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url)), out = here('../build/trial/'), to = resolve(process.argv[2] ?? here('../build'));
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
await buildSite({ out: join(out, 'site/') });
await build({ entryPoints: [here('local.ts')], outfile: join(out, 'server.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node20', legalComments: 'none', logLevel: 'error', banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" } });
copyFileSync(here('../packaging/icon.png'), join(out, 'icon.png')); copyFileSync(here('../LICENSE'), join(out, 'LICENSE'));
writeFileSync(join(out, 'manifest.json'), JSON.stringify({
  manifest_version: '0.3', name: 'halfdoor-online-trial', display_name: 'Halfdoor online (trial)', version: '0.0.1',
  description: 'A trial of Halfdoor online that runs only on this computer. Ask about a private document, check the lines it picks, and send them to Claude.',
  author: { name: 'JacksonAndrews17', url: 'https://github.com/JacksonAndrews17' }, icon: 'icon.png', license: 'Apache-2.0',
  server: { type: 'node', entry_point: 'server.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server.mjs'] } },
  tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.title })),
}, null, 2));
mkdirSync(to, { recursive: true });
execFileSync('npx', ['--yes', '@anthropic-ai/mcpb@2.1.2', 'pack', out, join(to, 'Halfdoor-Online-Trial.mcpb')], { stdio: 'inherit' });
