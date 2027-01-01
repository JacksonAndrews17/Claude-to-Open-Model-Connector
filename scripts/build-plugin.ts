/**
 * Builds plugin/, the folder people install in Claude Code and the one the directory reads.
 * It holds readable source, not compiled code. Run: npm run build:plugin
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const PLUGIN = join(ROOT, 'plugin');
const BLOB = 'https://github.com/JacksonAndrews17/Halfdoor/blob/main/';

/** Copied as they are. src/fake-model is for tests only. */
const COPY = ['src', 'roles', 'pages', 'dashboard/halfdoor-floor.html', 'dashboard/halfdoor-floor-chat.html', 'dashboard/fonts/OFL.txt', 'LICENSE', 'CREDITS.md'];
/** Shown away from the repository, so their links have to be full addresses. */
const PAGES = ['README.md', 'PRIVACY.md', 'SECURITY.md', 'LIMITATIONS.md'];

export const fullLinks = (markdown: string) =>
  markdown.replace(/\]\((?!https?:|#|mailto:)(?:\.\/)?([^)\s]+)\)/g, (_, path: string) => `](${BLOB}${path})`);

export function buildPlugin(out: string): void {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  // The lock file is kept when the packages have not changed, so building twice gives the same thing.
  const oldLock = existsSync(join(PLUGIN, 'package-lock.json')) ? readFileSync(join(PLUGIN, 'package-lock.json')) : undefined;
  const oldPkg = existsSync(join(PLUGIN, 'package.json')) ? readFileSync(join(PLUGIN, 'package.json'), 'utf8') : '';
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, '.claude-plugin'), { recursive: true });
  for (const p of COPY) cpSync(join(ROOT, p), join(out, p), { recursive: true, filter: f => !f.includes(join('src', 'fake-model')) && !f.endsWith('.DS_Store') });
  for (const p of PAGES) writeFileSync(join(out, p), fullLinks(readFileSync(join(ROOT, p), 'utf8')));
  const from = (p: string) => join(ROOT, 'packaging', p);
  cpSync(from('skills'), join(out, 'skills'), { recursive: true });
  cpSync(from('start.mjs'), join(out, 'start.mjs'));
  cpSync(from('icon.png'), join(out, 'icon.png'));
  cpSync(from('mcp.json'), join(out, '.mcp.json'));
  writeFileSync(join(out, '.claude-plugin', 'plugin.json'), JSON.stringify({ ...JSON.parse(readFileSync(from('plugin.json'), 'utf8')), version: pkg.version }, null, 2) + '\n');

  // Exact versions, taken from the lock file the tests ran with.
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  const dependencies = Object.fromEntries(Object.keys(pkg.dependencies).map(n => [n, lock.packages[`node_modules/${n}`].version]));
  const slim = JSON.stringify({ name: pkg.name, version: pkg.version, description: pkg.description, license: pkg.license, type: pkg.type, private: true, engines: pkg.engines, dependencies }, null, 2) + '\n';
  writeFileSync(join(out, 'package.json'), slim);
  if (oldLock && oldPkg === slim) writeFileSync(join(out, 'package-lock.json'), oldLock);
  else execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: out, stdio: 'inherit', shell: process.platform === 'win32' });
}

const files = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !e.parentPath.includes('node_modules')).map(e => relative(dir, join(e.parentPath, e.name))).sort();

/** What differs between plugin/ and a fresh build. */
export function stale(): string[] {
  const fresh = mkdtempSync(join(tmpdir(), 'lw-plugin-'));
  try {
    buildPlugin(fresh);
    const text = (dir: string, f: string) => { try { return readFileSync(join(dir, f)).toString('latin1').replaceAll('\r\n', '\n') } catch { return undefined } };
    return [...new Set([...files(fresh), ...(existsSync(PLUGIN) ? files(PLUGIN) : [])])].filter(f => text(fresh, f) !== text(PLUGIN, f));
  } finally { rmSync(fresh, { recursive: true, force: true }) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  buildPlugin(PLUGIN);
  console.log(`Built plugin/ with ${files(PLUGIN).length} files.`);
}
