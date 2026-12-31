import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fullLinks, PLUGIN, stale } from '../scripts/build-plugin.ts';

const files = readdirSync(PLUGIN, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !e.parentPath.includes('node_modules')).map(e => join(e.parentPath, e.name));

test('plugin/ matches the source it is built from', () => {
  assert.deepEqual(stale(), [], 'Run: npm run build:plugin');
});

test('plugin/ keeps to the directory\'s limits', () => {
  assert.ok(files.length <= 512);
  for (const f of files) if (!/\.(png|woff2?)$/.test(f)) assert.ok(statSync(f).size < 256 * 1024, `${f} is over 256 KiB`);
  for (const f of files) assert.ok(!/fake-model|\.mcpb$|\.npmrc$|\.DS_Store$/.test(f), f);
  const pkg = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8')), lock = JSON.parse(readFileSync(join(PLUGIN, 'package-lock.json'), 'utf8'));
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
  assert.equal(JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')).version, pkg.version);
  for (const [name, p] of Object.entries<{ resolved?: string }>(lock.packages)) if (name) assert.match(p.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//, name);
});

test('links in copied pages work away from the repository', () => {
  assert.equal(fullLinks('[a](docs/X.md#y) [b](#z) [c](https://e.org)'), '[a](https://github.com/JacksonAndrews17/Claude-to-Open-Model-Connector/blob/main/docs/X.md#y) [b](#z) [c](https://e.org)');
});
