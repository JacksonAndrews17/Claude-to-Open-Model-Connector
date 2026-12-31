import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/command.ts';
import { confirmSource } from '../src/core/confirm.ts';
import { denyRules } from '../src/private/routes.ts';
import { startFakeModel } from '../src/fake-model/server.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-cli-')));
after(() => rmSync(base, { recursive: true, force: true }));

/** Runs a command with its own empty user folder, so the tester's own Claude settings play no part. */
const cli = (home: string, ...args: string[]) => new Promise<{ code: number; out: string; err: string }>(done => {
  const env = { PATH: process.env.PATH!, HOME: join(home, 'user'), USERPROFILE: join(home, 'user'), HALFDOOR_HOME: join(home, 'data') };
  execFile(process.execPath, [CLI, ...args], { env }, (e, out, err) => done({ code: e ? Number(e.code) : 0, out, err }))
    .stdin!.end();
});
function folder(name: string, config?: (docs: string) => object) {
  const home = join(base, name), docs = join(home, 'docs');
  for (const d of ['user/.claude', 'data', 'docs']) mkdirSync(join(home, d), { recursive: true });
  writeFileSync(join(docs, 'a.md'), 'hello');
  if (config) writeFileSync(join(home, 'data', 'config.json'), JSON.stringify(config(docs)));
  return { home, docs, data: join(home, 'data') };
}
const source = (path: string, mode = 'open') => ({ id: 'docs', path, mode, approval_level: 'ask_every' }) as any;

test('resume and confirm refuse to run without a person at a terminal', async () => {
  const { home } = folder('tty', docs => ({ model: { name: 'x' }, sources: [source(docs)] }));
  for (const args of [['resume'], ['confirm', 'docs']]) {
    const r = await cli(home, ...args);
    assert.equal(r.code, 1); assert.match(r.err, /Only you can/);
  }
});

test('help works, and an unknown command says so', async () => {
  const { home } = folder('help');
  assert.match((await cli(home, 'help')).out, /cli\.ts"[^]*\n  doctor /);
  const r = await cli(home, 'nonsense');
  assert.equal(r.code, 1); assert.match(r.err, /no command called "nonsense"/);
});

test('doctor passes a good setup', async () => {
  const fake = await startFakeModel();
  try {
    const { home, docs, data } = folder('good', d => ({ model: { base_url: fake.url, name: 'fake-model', max_parallel: 2 }, sources: [source(d)] }));
    confirmSource(data, source(docs), docs);
    const r = await cli(home, 'doctor');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /ready, 1 readable files/); assert.match(r.out, /Requests at once/);
    assert.doesNotMatch(r.out, /PROBLEM|sandbox/);
  } finally { await fake.close() }
});

test('doctor says what to fix: folder not confirmed, model app closed', async () => {
  const { home } = folder('bad', d => ({ model: { base_url: 'http://127.0.0.1:9/v1', name: 'x' }, sources: [source(d)] }));
  const r = await cli(home, 'doctor');
  assert.equal(r.code, 1);
  assert.match(r.out, /cli\.ts" confirm docs/); assert.match(r.out, /Open your model app/);
});

test('doctor warns when Claude Code can open a private folder itself', async () => {
  const { home, docs } = folder('private', d => ({ model: { base_url: 'http://127.0.0.1:9/v1', name: 'x' }, sources: [source(d, 'private')] }));
  const before = (await cli(home, 'doctor')).out;
  assert.match(before, /can still open the private folder "docs"/); assert.match(before, /sandbox/);
  writeFileSync(join(home, 'user/.claude/settings.json'), JSON.stringify({ permissions: { deny: denyRules(docs, join(home, 'user')) }, sandbox: { enabled: true } }));
  assert.doesNotMatch((await cli(home, 'doctor')).out, /can still open|type \/sandbox/);
});

test('commands are shown the way this copy was installed', () => {
  assert.equal(command('review', '/usr/bin/halfdoor'), 'halfdoor review');
  assert.equal(command('review', '/p/start.mjs', '/usr/bin/node'), 'node "/p/start.mjs" review');
  assert.equal(command('review', '/x/dist/cli.js', '/x/runtime/node'), '"/x/runtime/node" "/x/dist/cli.js" review');
  assert.equal(command('review', 'C:\\x\\dist\\cli.js', 'C:\\x\\runtime\\node.exe'), '& "C:\\x\\runtime\\node.exe" "C:\\x\\dist\\cli.js" review');
});
