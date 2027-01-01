/**
 * Builds the file people install in the Claude desktop app, one for each kind of computer.
 * It carries its own Node.js, because the app's built-in one cannot start the helper processes.
 * Run: npm run build:mcpb            (both Macs and Windows)
 *      npm run build:mcpb -- linux-x64   (only for testing the bundle on Linux)
 * The files go to build/.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOLS } from '../src/contract/index.ts';
import { ROOT } from './build-plugin.ts';

const NODE = 'v24.24.0';
/** From nodejs.org/dist/v24.24.0/SHASUMS256.txt. A download that does not match is refused. */
const TARGETS: Record<string, { file: string; sha256: string; platform: string }> = {
  'mac-apple-silicon': { file: `node-${NODE}-darwin-arm64.tar.gz`, sha256: 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14', platform: 'darwin' },
  'mac-intel': { file: `node-${NODE}-darwin-x64.tar.gz`, sha256: '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272', platform: 'darwin' },
  // Windows on ARM runs this one too, so there is only one file to choose.
  'windows': { file: `node-${NODE}-win-x64.zip`, sha256: '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc', platform: 'win32' },
};
const MCPB = '@anthropic-ai/mcpb@2.1.2';
const BUILD = join(ROOT, 'build');
const onWindows = process.platform === 'win32';
/** On Windows npm and npx are scripts, which only start through a shell. */
const run = (cmd: string, args: string[], cwd = ROOT) => onWindows && /^np[mx]$/.test(cmd)
  ? execFileSync([cmd, ...args.map(a => `"${a}"`)].join(' '), { cwd, stdio: ['ignore', 'ignore', 'inherit'], shell: true })
  : execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/** Everything that is the same on every computer. */
function common(dir: string): void {
  rmSync(join(ROOT, 'dist'), { recursive: true, force: true });
  run('npm', ['run', 'build']);
  mkdirSync(dir, { recursive: true });
  // The plugin folder has the exact package versions and none of the test tools.
  for (const f of ['package.json', 'package-lock.json', 'icon.png', 'roles', 'pages', 'dashboard', 'README.md', 'LICENSE', 'PRIVACY.md', 'SECURITY.md', 'LIMITATIONS.md', 'CREDITS.md']) cpSync(join(ROOT, 'plugin', f), join(dir, f), { recursive: true });
  // The 3D floor is too big for the plugin folder, but fits here. The server prefers it when it is there.
  cpSync(join(ROOT, 'dashboard', 'halfdoor-floor-3d.html'), join(dir, 'dashboard', 'halfdoor-floor-3d.html'));
  cpSync(join(ROOT, 'dist'), join(dir, 'dist'), { recursive: true, filter: f => !f.endsWith('.d.ts') && !f.includes(join('dist', 'fake-model')) });
  run('npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], dir);
  // Only these files of the big packages are used, and the rest is 70 MB.
  for (const [name, files] of Object.entries({
    '@cantoo/pdf-lib': ['package.json', 'LICENSE.md', 'dist/pdf-lib.min.js'],
    'tesseract.js-core': ['package.json', 'LICENSE', 'index.js', 'tesseract-core-simd-lstm.js', 'tesseract-core-simd-lstm.wasm'],
    '@tesseract.js-data/eng': ['package.json', 'README.md', 'index.js', '4.0.0_best_int/eng.traineddata.gz'],
  })) {
    const full = join(dir, 'node_modules', name), slim = `${full}.slim`;
    for (const f of files) cpSync(join(full, f), join(slim, f), { recursive: true });
    rmSync(full, { recursive: true });
    cpSync(slim, full, { recursive: true });
    rmSync(slim, { recursive: true });
  }
}

async function runtime(dir: string, target: string): Promise<void> {
  mkdirSync(join(dir, 'runtime'), { recursive: true });
  const out = join(dir, 'runtime', TARGETS[target]?.platform === 'win32' ? 'node.exe' : 'node');
  if (target === 'linux-x64') {
    cpSync(process.execPath, out, { dereference: true });
    return;
  }
  const t = TARGETS[target]!, cache = join(BUILD, 'downloads'), tar = join(cache, t.file);
  mkdirSync(cache, { recursive: true });
  if (!existsSync(tar)) {
    const res = await fetch(`https://nodejs.org/dist/${NODE}/${t.file}`);
    if (!res.ok) throw new Error(`Could not download ${t.file}: ${res.status}`);
    writeFileSync(tar, Buffer.from(await res.arrayBuffer()));
  }
  if (createHash('sha256').update(readFileSync(tar)).digest('hex') !== t.sha256) { rmSync(tar); throw new Error(`${t.file} is not the file nodejs.org published.`) }
  const top = t.file.replace(/\.(tar\.gz|zip)$/, '');
  if (t.platform === 'win32') {
    const files = [`${top}/LICENSE`, `${top}/node.exe`];
    if (onWindows) run(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-xf', tar, '-C', join(dir, 'runtime'), '--strip-components=1', ...files]);
    else run('unzip', ['-q', '-o', '-j', tar, ...files, '-d', join(dir, 'runtime')]);
    return;
  }
  run('tar', ['-xzf', tar, '-C', join(dir, 'runtime'), '--strip-components=1', `${top}/LICENSE`]);
  run('tar', ['-xzf', tar, '-C', join(dir, 'runtime'), '--strip-components=2', `${top}/bin/node`]);
  chmodSync(out, 0o755);
}

const targets = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TARGETS);
for (const t of targets) if (t !== 'linux-x64' && !TARGETS[t]) throw new Error(`Unknown computer "${t}". Use: ${Object.keys(TARGETS).join(', ')}`);
const shared = join(BUILD, 'common');
rmSync(shared, { recursive: true, force: true });
common(shared);
for (const t of targets) {
  const dir = join(BUILD, t), file = join(BUILD, `halfdoor-${pkg.version}-${t}.mcpb`);
  rmSync(dir, { recursive: true, force: true });
  cpSync(shared, dir, { recursive: true, verbatimSymlinks: true });
  await runtime(dir, t);
  const manifest = JSON.parse(readFileSync(join(ROOT, 'packaging', 'manifest.json'), 'utf8'));
  manifest.version = pkg.version;
  if (TARGETS[t]?.platform === 'win32') {
    manifest.server.entry_point += '.exe';
    manifest.server.mcp_config.command += '.exe';
  }
  manifest.tools = Object.entries(TOOLS).map(([name, tool]) => ({ name, description: tool.description }));
  manifest.compatibility = { platforms: [TARGETS[t]?.platform ?? 'linux'] };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  run('npx', ['--yes', MCPB, 'validate', join(dir, 'manifest.json')]);
  run('npx', ['--yes', MCPB, 'pack', dir, file]);
  console.log(`${file}  ${(statSync(file).size / 1e6).toFixed(0)} MB  sha256 ${createHash('sha256').update(readFileSync(file)).digest('hex')}`);
}
