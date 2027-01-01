/**
 * Builds the files people install in the Claude desktop app: one for every Mac, and one for Windows.
 * It carries its own Node.js, because the app's built-in one cannot start the helper processes.
 * Run: npm run build:mcpb            (Mac and Windows)
 *      npm run build:mcpb -- linux-x64   (only for testing the bundle on Linux)
 * The files go to build/.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOLS } from '../src/contract/index.ts';
import { FILES } from '../src/private/specialist-files.ts';
import { ROOT } from './build-plugin.ts';

const NODE = 'v24.24.0';
/** From nodejs.org/dist/v24.24.0/SHASUMS256.txt. A download that does not match is refused. */
const NODES: Record<string, { file: string; sha256: string }> = {
  'mac-arm64': { file: `node-${NODE}-darwin-arm64.tar.gz`, sha256: 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14' },
  'mac-x64': { file: `node-${NODE}-darwin-x64.tar.gz`, sha256: '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272' },
  // Windows on ARM runs this one too, so there is only one file to choose.
  'windows': { file: `node-${NODE}-win-x64.zip`, sha256: '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc' },
};
/** The names stay the same in every version, so a download link always gets the newest file. */
const TARGETS: Record<string, { name: string; platform: string }> = {
  mac: { name: 'Halfdoor-Mac.mcpb', platform: 'darwin' },
  windows: { name: 'Halfdoor-Windows.mcpb', platform: 'win32' },
  'linux-x64': { name: 'Halfdoor-Linux-test.mcpb', platform: 'linux' },
};
/** People shouldn't have to know which chip their Mac has, so the Mac file carries both and this picks one. */
const MAC_START = `#!/bin/sh
# Starts Halfdoor with the copy of Node.js that fits this Mac's chip.
here=$(cd "$(dirname "$0")" && pwd)
chip=x64
if [ "$(uname -m)" = arm64 ] || [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then chip=arm64; fi
node="$here/runtime/$chip/node"
[ -x "$node" ] || chmod +x "$node"
exec "$node" "$here/dist/cli.js" "$@"
`;
const MCPB = '@anthropic-ai/mcpb@2.1.2';
const BUILD = join(ROOT, 'build');
const onWindows = process.platform === 'win32';
/** On Windows npm and npx are scripts, which only start through a shell. */
const run = (cmd: string, args: string[], cwd = ROOT) => onWindows && /^np[mx]$/.test(cmd)
  ? execFileSync([cmd, ...args.map(a => `"${a}"`)].join(' '), { cwd, stdio: ['ignore', 'ignore', 'inherit'], shell: true })
  : execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/** ONNX Runtime's license and the notices of what is built into it. Its npm package has neither. */
const ONNX = '1.31.1';
const ONNX_TEXTS = {
  'LICENSE': '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
  'ThirdPartyNotices.txt': '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3',
};
async function onnxTexts(out: string): Promise<void> {
  const { version } = JSON.parse(readFileSync(join(out, 'package.json'), 'utf8'));
  if (version !== ONNX) throw new Error(`onnxruntime-web is now ${version}. Change ONNX and the checksums of its license texts in this file.`);
  for (const [name, sha256] of Object.entries(ONNX_TEXTS)) {
    const res = await fetch(`https://raw.githubusercontent.com/microsoft/onnxruntime/v${ONNX}/${name}`);
    if (!res.ok) throw new Error(`Could not download ONNX Runtime's ${name}: ${res.status}`);
    const text = Buffer.from(await res.arrayBuffer());
    if (createHash('sha256').update(text).digest('hex') !== sha256) throw new Error(`ONNX Runtime's ${name} is not the expected file.`);
    writeFileSync(join(out, name), text);
  }
}

/** Everything that is the same on every computer. */
async function common(dir: string): Promise<void> {
  rmSync(join(ROOT, 'dist'), { recursive: true, force: true });
  run('npm', ['run', 'build']);
  mkdirSync(dir, { recursive: true });
  // The plugin folder has the exact package versions and none of the test tools.
  for (const f of ['package.json', 'package-lock.json', 'icon.png', 'roles', 'pages', 'dashboard', 'README.md', 'LICENSE', 'PRIVACY.md', 'SECURITY.md', 'LIMITATIONS.md', 'CREDITS.md']) cpSync(join(ROOT, 'plugin', f), join(dir, f), { recursive: true });
  // The 3D floor is too big for the plugin folder, but fits here. The server prefers it when it is there.
  cpSync(join(ROOT, 'dashboard', 'halfdoor-floor-3d.html'), join(dir, 'dashboard', 'halfdoor-floor-3d.html'));
  cpSync(join(ROOT, 'dist'), join(dir, 'dist'), { recursive: true, filter: f => !f.endsWith('.d.ts') && !f.includes(join('dist', 'fake-model')) });
  run('npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], dir);
  // The small private-detail model, so there is nothing to download. scripts/specialist-model.py makes it.
  for (const f of FILES) {
    const from = join(BUILD, 'specialist', f.name);
    if (!existsSync(from) || createHash('sha256').update(readFileSync(from)).digest('hex') !== f.sha256) throw new Error(`${from} is missing or is not the expected file. Run: python scripts/specialist-model.py`);
    cpSync(from, join(dir, 'models', f.name));
  }
  cpSync(join(ROOT, 'packaging', 'private-details', 'CREDITS.txt'), join(dir, 'models', 'CREDITS.txt'));
  // Only used by onnxruntime-web's other builds.
  for (const name of ['onnxruntime-common', 'protobufjs', '@protobufjs', 'flatbuffers', 'guid-typescript', 'long', 'platform']) rmSync(join(dir, 'node_modules', name), { recursive: true, force: true });
  // Only these files of the big packages are used, and the rest is 200 MB.
  for (const [name, files] of Object.entries({
    '@cantoo/pdf-lib': ['package.json', 'LICENSE.md', 'dist/pdf-lib.min.js'],
    'onnxruntime-web': ['package.json', 'README.md', 'dist/ort.wasm.bundle.min.mjs', 'dist/ort-wasm-simd-threaded.wasm'],
    'tesseract.js-core': ['package.json', 'LICENSE', 'index.js', 'tesseract-core-simd-lstm.js', 'tesseract-core-simd-lstm.wasm'],
    '@tesseract.js-data/eng': ['package.json', 'README.md', 'index.js', '4.0.0_best_int/eng.traineddata.gz'],
  })) {
    const full = join(dir, 'node_modules', name), slim = `${full}.slim`;
    for (const f of files) cpSync(join(full, f), join(slim, f), { recursive: true });
    rmSync(full, { recursive: true });
    cpSync(slim, full, { recursive: true });
    rmSync(slim, { recursive: true });
  }
  await onnxTexts(join(dir, 'node_modules', 'onnxruntime-web'));
}

/** Puts one published copy of Node.js, and its license, in a folder. */
async function node(out: string, which: string): Promise<void> {
  mkdirSync(out, { recursive: true });
  const t = NODES[which]!, cache = join(BUILD, 'downloads'), tar = join(cache, t.file);
  mkdirSync(cache, { recursive: true });
  if (!existsSync(tar)) {
    const res = await fetch(`https://nodejs.org/dist/${NODE}/${t.file}`);
    if (!res.ok) throw new Error(`Could not download ${t.file}: ${res.status}`);
    writeFileSync(tar, Buffer.from(await res.arrayBuffer()));
  }
  if (createHash('sha256').update(readFileSync(tar)).digest('hex') !== t.sha256) { rmSync(tar); throw new Error(`${t.file} is not the file nodejs.org published.`) }
  const top = t.file.replace(/\.(tar\.gz|zip)$/, '');
  if (which === 'windows') {
    const files = [`${top}/LICENSE`, `${top}/node.exe`];
    if (onWindows) run(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-xf', tar, '-C', out, '--strip-components=1', ...files]);
    else run('unzip', ['-q', '-o', '-j', tar, ...files, '-d', out]);
    return;
  }
  run('tar', ['-xzf', tar, '-C', out, '--strip-components=1', `${top}/LICENSE`]);
  run('tar', ['-xzf', tar, '-C', out, '--strip-components=2', `${top}/bin/node`]);
  chmodSync(join(out, 'node'), 0o755);
}

async function runtime(dir: string, target: string): Promise<void> {
  const out = join(dir, 'runtime');
  if (target === 'windows') return node(out, 'windows');
  if (target === 'mac') {
    for (const chip of ['arm64', 'x64']) await node(join(out, chip), `mac-${chip}`);
  } else {
    mkdirSync(join(out, 'x64'), { recursive: true });
    cpSync(process.execPath, join(out, 'x64', 'node'), { dereference: true });
  }
  writeFileSync(join(dir, 'start.sh'), MAC_START, { mode: 0o755 });
}

const targets = process.argv.slice(2).length ? process.argv.slice(2) : ['mac', 'windows'];
for (const t of targets) if (!TARGETS[t]) throw new Error(`Unknown computer "${t}". Use: ${Object.keys(TARGETS).join(', ')}`);
const shared = join(BUILD, 'common');
rmSync(shared, { recursive: true, force: true });
await common(shared);
for (const t of targets) {
  const dir = join(BUILD, t), { name, platform } = TARGETS[t]!, file = join(BUILD, name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(shared, dir, { recursive: true, verbatimSymlinks: true });
  await runtime(dir, t);
  const manifest = JSON.parse(readFileSync(join(ROOT, 'packaging', 'manifest.json'), 'utf8'));
  manifest.version = pkg.version;
  if (platform !== 'win32') {
    const { mcp_config } = manifest.server;
    manifest.server.entry_point = 'start.sh';
    mcp_config.command = '/bin/sh';
    mcp_config.args[0] = '${__dirname}/start.sh';
  }
  manifest.tools = Object.entries(TOOLS).map(([name, tool]) => ({ name, description: tool.description }));
  manifest.compatibility = { platforms: [platform] };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  run('npx', ['--yes', MCPB, 'validate', join(dir, 'manifest.json')]);
  run('npx', ['--yes', MCPB, 'pack', dir, file]);
  console.log(`${file}  ${(statSync(file).size / 1e6).toFixed(0)} MB  sha256 ${createHash('sha256').update(readFileSync(file)).digest('hex')}`);
}
