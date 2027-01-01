/**
 * Starts an unpacked desktop file, or a copy of plugin/ with its packages installed, the way the Claude app does, with a stand-in model, runs a private
 * job up to the approval page, then deletes the program while its helper is still running.
 *   node scripts/check-bundle.ts build/windows [--browser]
 * With --browser it also checks that the approval page was opened. It deletes the folder it is given.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { startFakeModel } from '../src/fake-model/server.ts';
import { socketPathFor } from '../src/daemon/paths.ts';
import { request } from 'node:http';

const dir = resolve(process.argv[2]!), json = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
assert.ok(!existsSync(join(dir, '..', '.git')), 'Give it a copy: the folder is deleted at the end.');
const start: { command: string; args: string[] } = existsSync(join(dir, 'manifest.json')) ? json('manifest.json').server.mcp_config : json('.mcp.json').mcpServers.halfdoor;
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-bundle-'))), home = join(base, 'data'), docs = join(base, 'Invented clients');
mkdirSync(home); mkdirSync(docs);
for (const n of [1, 2, 3]) writeFileSync(join(docs, `Zanzibarova ${n}.md`), `Client: Mira Zanzibarova. Notice is ${n * 10} days.`);
// Shows that the installed copy has everything it needs to read a picture.
cpSync(fileURLToPath(new URL('../fixtures/scans/photo-upside-down.jpg', import.meta.url)), join(docs, 'Zanzibarova 4.jpg'));
const fake = await startFakeModel();
// The form can only name a model, so its address is written first, as a returning user's would be.
writeFileSync(join(home, 'config.json'), JSON.stringify({ model: { base_url: fake.url, name: 'fake-model', context_tokens: 8192 }, sources: [] }));

const form: Record<string, string[]> = { folders: [docs], folder: [docs], model: ['fake-model'], output: [''] };
const fill = (s: string) => s.replaceAll('${__dirname}', dir).replaceAll('${CLAUDE_PLUGIN_ROOT}', dir);
const { command } = start;
const all = start.args.flatMap(a => { const field = /^\$\{user_config\.(\w+)\}$/.exec(a)?.[1]; return field ? form[field]! : [fill(a)] });
// The small private-detail model comes with the desktop file, and has to run from there.
if (existsSync(join(dir, 'models'))) {
  const from = (f: string) => import(pathToFileURL(join(dir, 'dist', 'private', f)).href), files = (await from('specialist-files.js')).specialistFiles(home);
  const check = (await from('specialist-host.js')).createSpecialist(() => files), r = await check.find('Otto Quillfeather will pay the rent for Brask & Lune.', AbortSignal.timeout(60_000));
  check.close();
  assert.ok(files && r.complete && r.secrets.some((s: { value: string }) => s.value === 'Otto Quillfeather'), `the privacy check works: ${JSON.stringify(r)}`);
  console.log('The privacy check found the name');
}
const began = Date.now(), took = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;
const client = new Client({ name: 'check-bundle', version: '1' });
await client.connect(new StdioClientTransport({ command: fill(command), args: all, env: { ...process.env, HALFDOOR_HOME: home } as Record<string, string> }));
const call = async (name: string, input: object = {}): Promise<any> => {
  const r = await client.callTool({ name, arguments: input as Record<string, unknown> }, { timeout: 60_000 });
  assert.ok(!r.isError, JSON.stringify(r.content));
  return r.structuredContent;
};
const { sources } = await call('list_sources');
console.log(`First answer after ${took()}`);
assert.deepEqual(sources.map((s: any) => [s.source, s.mode, s.ready, s.files]), [['private-1', 'private', true, 4]]);
const { job_id } = await call('start_job', { source: 'private-1', label: 'Notice periods', instruction: 'Say what the notice period is.', role: 'reader', split: 'per_file' });
let seen = '', waiting = 0;
for (let i = 0; i < 30 && waiting < 4; i++) {
  const r = await call('check_job', { job_id, after: 0, wait_seconds: 1 });
  seen += JSON.stringify(r); waiting = r.progress.waiting_approval;
}
assert.equal(waiting, 4, 'all four answers wait for the person');
assert.doesNotMatch(seen, /zanzibarova|invented clients/i);
console.log(`Four private answers waiting for approval after ${took()}`);

if (process.argv.includes('--browser')) {
  const list = () => process.platform === 'win32'
    ? execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }'], { encoding: 'utf8' })
    : execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' });
  let opened = false;
  for (let i = 0; i < 10 && !opened; i++) { opened = /(edge|chrome|firefox).*http:\/\/127\.0\.0\.1:\d+\/#\S+/i.test(list()); if (!opened) await sleep(500) }
  assert.ok(opened, 'a browser was opened on the approval page, with its sign-in code');
  console.log('A browser opened the approval page');
}

await client.close();
const alive = () => new Promise<boolean>(done => { request({ socketPath: socketPathFor(home), path: '/health', agent: false }, r => { r.resume(); done(true) }).on('error', () => done(false)).end() });
assert.ok(await alive(), 'the helper carries on after the app closes');
await sleep(500); // The app's own process has just ended.
rmSync(dir, { recursive: true });
console.log('The program was deleted while the helper was running');
for (let i = 0; i < 40 && await alive(); i++) await sleep(500);
assert.ok(!await alive(), 'the helper stops once the program is gone');
await sleep(1000);
await fake.close();
// The app window keeps its profile in the data folder, so it is closed first: only the one this check opened.
if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'msedge.exe' -or $_.Name -eq 'chrome.exe') -and $_.CommandLine -and $_.CommandLine.Contains($env:HD_BASE) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"], { env: { ...process.env, HD_BASE: base } });
rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
console.log(`Passed in ${took()}`);
