import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Config } from '../src/contract/config.ts';
import { confirmSource } from '../src/core/confirm.ts';
import { createSources } from '../src/core/sources.ts';

const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-sources-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
const put = (rel: string, body: string | Buffer = 'hello') => {
  const p = join(tmp, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, body);
  return p;
};
const link = (target: string, rel: string) => symlinkSync(target, join(tmp, rel));

const home = join(tmp, 'data');
mkdirSync(home);
const secret = put('outside/secret.txt', 'SECRET');
put('contracts-old/old.txt', 'OLD');
put('contracts/b.txt');
put('contracts/B.md');
put('contracts/sub/a.json', '{}');
put('contracts/.env', 'SECRET');
put('contracts/.git/config.txt');
put('contracts/node_modules/x.js');
put('contracts/photo.gif');
put('contracts/client-name.acmesecret');
put('contracts/README');
link(secret, 'contracts/out.txt');
link(join(tmp, 'outside'), 'contracts/outdir');
link(join(tmp, 'contracts/sub'), 'contracts/indir');
link(join(tmp, 'contracts/b.txt'), 'contracts/in.txt');
link(join(tmp, 'contracts/.env'), 'contracts/env.txt');
link(join(tmp, 'contracts-old/old.txt'), 'contracts/old.txt');
link(join(tmp, 'missing.txt'), 'contracts/dangling.txt');

const config = (sources: unknown[]) => Config.parse({ model: { base_url: 'http://127.0.0.1:1/v1', name: 't' }, sources });
const cfg = config([{ id: 'c', path: join(tmp, 'contracts'), mode: 'open' }]);
confirmSource(home, cfg.sources[0]!, join(tmp, 'contracts'));
const sources = createSources(cfg, home);
/** A new look at the folder. `sources` keeps its last one for a while when that one was slow, as it can be on a busy computer. */
const lookNow = () => createSources(cfg, home).list('c');
const refused = (rel: string, code = 'path_blocked') => assert.rejects(sources.read('c', rel), (e: Error & { code: string }) => {
  assert.equal(e.code, code, `${JSON.stringify(rel)}: ${e.code}`);
  assert.ok(!e.message.includes(tmp) && !e.message.includes('secret') && !e.message.includes('.txt'));
  return true;
});

test('lists text files, sorted, without following links out', async () => {
  const r = await sources.list('c');
  assert.deepEqual(r.files.map(f => f.rel), ['B.md', 'b.txt', 'in.txt', 'sub/a.json']);
  assert.equal(r.files[1]!.bytes, 5);
  // photo.gif, acmesecret, README, out, outdir, indir, env, old, dangling
  assert.equal(r.skipped, 9);
  assert.equal(r.types.gif, 1);
  assert.ok(r.types.other! >= 2);
  assert.ok(!('acmesecret' in r.types));
});

test('reads files and links inside the folder', async () => {
  assert.equal(await sources.read('c', 'b.txt'), 'hello');
  assert.equal(await sources.read('c', 'in.txt'), 'hello');
  assert.equal(await sources.read('c', 'sub/a.json'), '{}');
});

test('refuses names that leave the folder', async () => {
  for (const rel of ['', '../outside/secret.txt', '../contracts-old/old.txt', 'sub/../../outside/secret.txt',
    'sub/../b.txt', secret, join(tmp, 'contracts/b.txt'), 'b.txt\0.png', '.env', '.git/config.txt', 'node_modules/x.js']) {
    await refused(rel);
  }
});

test('refuses links that leave the folder', async () => {
  for (const rel of ['out.txt', 'outdir/secret.txt', 'old.txt']) await refused(rel);
  // A link to a hidden file inside the folder is as hidden as the file.
  await refused('env.txt');
  await refused('dangling.txt', 'unreadable_file');
});

test('case tricks on macOS', { skip: process.platform !== 'darwin' }, async () => {
  await refused('NODE_MODULES/x.js');
  await refused('OUT.TXT');
  await refused('OutDir/secret.txt');
  // A differently cased settings path still resolves to the same confirmed folder.
  const upper = createSources(config([{ id: 'c', path: join(tmp, 'CONTRACTS'), mode: 'open' }]), home);
  assert.equal(upper.get('c').root, join(tmp, 'contracts'));
  assert.equal(await upper.read('c', 'SUB/A.JSON'), '{}');
});

test('a file or folder replaced by a link after listing', async () => {
  const p = put('contracts/later.txt');
  const d = join(tmp, 'contracts/later');
  put('contracts/later/secret.txt');
  assert.ok((await lookNow()).files.some(f => f.rel === 'later.txt'));
  unlinkSync(p);
  symlinkSync(secret, p);
  await refused('later.txt');
  unlinkSync(p);
  rmSync(d, { recursive: true });
  symlinkSync(join(tmp, 'outside'), d);
  await refused('later/secret.txt');
  unlinkSync(d);
});

test('content and type rules', async () => {
  put('contracts/bom.txt', '\uFEFFhi');
  put('contracts/bad.txt', Buffer.from([0x61, 0xff, 0xfe]));
  put('contracts/max.txt', 'a'.repeat(5 * 1024 * 1024));
  put('contracts/big.txt', 'a'.repeat(5 * 1024 * 1024 + 1));
  mkdirSync(join(tmp, 'contracts/folder.txt'));
  // Windows has no pipes that are files.
  if (process.platform === 'win32') put('contracts/pipe.txt', Buffer.from([0xff]));
  else execFileSync('mkfifo', [join(tmp, 'contracts/pipe.txt')]);
  linkSync(secret, join(tmp, 'contracts/hard.txt'));
  assert.equal(await sources.read('c', 'bom.txt'), 'hi');
  assert.equal((await sources.read('c', 'max.txt')).length, 5 * 1024 * 1024);
  await refused('big.txt', 'too_large');
  for (const rel of ['bad.txt', 'folder.txt', 'pipe.txt', 'hard.txt', 'gone.txt']) await refused(rel, 'unreadable_file');
  await refused('photo.gif', 'unsupported_type');
  const names = (await lookNow()).files.map(f => f.rel);
  assert.ok(!names.includes('hard.txt') && (process.platform === 'win32' || !names.includes('pipe.txt')));
  unlinkSync(join(tmp, 'contracts/hard.txt'));
});

test('unknown, unconfirmed, missing and swapped folders', async () => {
  assert.throws(() => sources.get('nope'), { code: 'unknown_source' });
  const fresh = createSources(config([{ id: 'o', path: join(tmp, 'contracts-old'), mode: 'open' }]), home);
  assert.deepEqual([fresh.get('o').ready, fresh.get('o').not_ready_reason], [false, 'needs_confirmation']);
  await assert.rejects(fresh.read('o', 'old.txt'), { code: 'needs_confirmation' });

  const priv = createSources(config([{ id: 'p', path: join(tmp, 'contracts-old') }]), home);
  assert.equal(priv.get('p').ready, true);
  await assert.rejects(priv.read('p', 'nothing-here.txt'), (e: Error) => !e.message.includes('nothing') && !e.message.includes(tmp));

  const gone = createSources(config([{ id: 'g', path: join(tmp, 'no-such') }]), home);
  assert.equal(gone.all()[0]!.not_ready_reason, 'path_blocked');
  await assert.rejects(gone.list('g'), { code: 'path_blocked' });

  // Links added after the settings were loaded, pointing at the data folder or another source.
  link(home, 'to-data');
  link(join(tmp, 'contracts'), 'to-other');
  const swapped = createSources(config([
    { id: 'd', path: join(tmp, 'to-data') },
    { id: 'c', path: join(tmp, 'contracts') },
    { id: 't', path: join(tmp, 'to-other') },
  ]), home);
  assert.deepEqual(swapped.all().map(s => s.not_ready_reason), ['path_blocked', 'path_blocked', 'path_blocked']);
  await assert.rejects(swapped.read('d', 'confirmed.json'), { code: 'path_blocked' });
});
