/** Only what differs on Windows. Everything else in this folder runs there too. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { ensureHome } from '../src/core/home.ts';
import { helperNode } from '../src/daemon/client.ts';
import { acquireLock } from '../src/daemon/lock.ts';
import { forgetSocketPath, newSocketPath, socketPathFor } from '../src/daemon/paths.ts';
import { desktopFolders } from '../src/private/routes.ts';
import { finish, job, me, setup } from './helpers.ts';

const skip = process.platform !== 'win32' && 'Windows only';
const temp = (t: TestContext) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-win-')));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
};

test('the data folder and what is in it are closed to other accounts', { skip }, t => {
  const base = temp(t), home = join(base, 'home');
  mkdirSync(home);
  execFileSync('icacls', [home, '/grant', '*S-1-1-0:(OI)(CI)F']);
  writeFileSync(join(home, 'config.json'), '{}');
  ensureHome(home);
  writeFileSync(join(home, 'later.json'), '{}');
  for (const p of [home, join(home, 'config.json'), join(home, 'later.json'), join(home, 'receipts')]) {
    const sids = execFileSync('powershell', ['-NoProfile', '-Command',
      `${p === home || p.endsWith('receipts') ? '[IO.Directory]' : '[IO.File]'}::GetAccessControl('${p}').GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value }`], { encoding: 'utf8' }).trim().split(/\s+/);
    const mine = /S-1-[\d-]+/.exec(execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }))![0];
    assert.deepEqual([...new Set(sids)].sort(), ['S-1-5-18', 'S-1-5-32-544', mine].sort(), p);
  }
});

test('each start listens on a new name that only the data folder tells', { skip }, t => {
  const home = ensureHome(join(temp(t), 'home'));
  assert.notEqual(socketPathFor(home), socketPathFor(home), 'nothing to connect to yet');
  const first = newSocketPath(home);
  assert.equal(socketPathFor(home), first);
  assert.notEqual(newSocketPath(home), first);
  forgetSocketPath(home);
  assert.match(socketPathFor(home), /none-/);
});

test('a lock whose number now belongs to a newer process does not block', { skip }, t => {
  const home = ensureHome(join(temp(t), 'home')), lock = join(home, 'daemon.lock');
  writeFileSync(lock, String(process.ppid));
  assert.equal(acquireLock(home), null, 'its writer is still running');
  // As if its writer died a minute ago, and a new program then got the same number.
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => other.kill());
  writeFileSync(lock, String(other.pid));
  assert.equal(acquireLock(home), null);
  utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  const release = acquireLock(home);
  assert.ok(release);
  release();
});

test('the helper runs from a copy, so the installed program can be removed', { skip }, t => {
  const base = temp(t), home = ensureHome(join(base, 'home')), installed = join(base, 'runtime', 'node.exe');
  mkdirSync(join(base, 'runtime'));
  writeFileSync(installed, 'program');
  const copy = helperNode(home, installed);
  assert.equal(copy, join(home, 'runtime', `node-${process.version}.exe`));
  assert.equal(readFileSync(copy, 'utf8'), 'program');
  const at = statSync(copy).mtimeMs;
  assert.equal(helperNode(home, installed), copy);
  assert.equal(statSync(copy).mtimeMs, at, 'copied once');
  assert.equal(helperNode(home), process.execPath, 'an ordinary Node.js is used as it is');
});

test('folder junctions and hidden streams lead nowhere', { skip }, async t => {
  const s = await setup();
  t.after(() => s.close());
  const out = join(temp(t), 'outside');
  mkdirSync(out);
  writeFileSync(join(out, 'far.md'), 'far away');
  symlinkSync(out, join(s.docs, 'way-out'), 'junction');
  writeFileSync(join(s.docs, 'a.md:stream.md'), 'hidden words');
  const { job_id } = await s.core.startJob(me, job), r = await finish(s.core, job_id);
  assert.equal(r.progress.units, 3);
  assert.doesNotMatch(JSON.stringify([r, s.fake.requests]), /far away|hidden words/);
});

test('every place Claude Desktop may keep its settings is looked at', { skip }, t => {
  const home = temp(t), local = join(home, 'AppData', 'Local');
  mkdirSync(join(local, 'Packages', 'Claude_abc'), { recursive: true });
  mkdirSync(join(local, 'Claude-Data', 'claude_abc'), { recursive: true });
  const found = desktopFolders(home, 'win32', false);
  for (const d of [join(home, 'AppData', 'Roaming', 'Claude'), join(local, 'Claude-Data', 'claude_abc'), join(local, 'Packages', 'Claude_abc', 'LocalCache', 'Roaming', 'Claude')]) assert.ok(found.includes(d), d);
  assert.ok(!existsSync(found[0]!));
});
