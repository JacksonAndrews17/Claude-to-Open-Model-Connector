import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { SourceConfig } from '../src/contract/config.ts';
import { loadConfig } from '../src/core/config.ts';
import { confirmSource, needsConfirmation } from '../src/core/confirm.ts';
import * as h from '../src/core/home.ts';

const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-config-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
const dir = (...p: string[]) => { const d = join(tmp, ...p); mkdirSync(d, { recursive: true }); return d; };
const data = dir('data');
const model = { base_url: 'http://127.0.0.1:1234/v1', name: 'tiny' };

const load = (config: unknown) => {
  writeFileSync(h.configPath(data), typeof config === 'string' ? config : JSON.stringify(config));
  return loadConfig(data);
};
const refused = (config: unknown, match: RegExp) =>
  assert.throws(() => load(config), { code: 'config_invalid', message: match });
const withSources = (...paths: string[]) => ({ model, sources: paths.map((path, i) => ({ id: `s${i}`, path })) });

test('home folder: env override, mode 0700, helpers', () => {
  const old = process.env.HALFDOOR_HOME;
  delete process.env.HALFDOOR_HOME;
  assert.equal(h.homeDir(), join(homedir(), '.halfdoor'));
  process.env.HALFDOOR_HOME = join(tmp, 'made');
  assert.equal(h.homeDir(), join(tmp, 'made'));
  if (old === undefined) delete process.env.HALFDOOR_HOME; else process.env.HALFDOOR_HOME = old;
  const home = dir('loose');
  h.ensureHome(home);
  // Windows has no such modes. Who may open the folder is checked in windows.test.ts.
  if (process.platform !== 'win32') {
    assert.equal(statSync(home).mode & 0o777, 0o700);
    assert.equal(statSync(h.receiptsDir(home)).mode & 0o777, 0o700);
  }
  assert.deepEqual(
    [h.configPath, h.confirmedPath, h.eventsPath, h.receivedPath, h.socketPath, h.lockPath].map(f => f('/x')),
    ['config.json', 'confirmed.json', 'events.jsonl', 'received.jsonl', 'run.sock', 'daemon.lock'].map(n => join('/x', n)),
  );
});

test('loads a good file with defaults', () => {
  const c = load(withSources(dir('contracts'), dir('contracts-old')));
  assert.equal(c.sources.length, 2);
  assert.equal(c.sources[0]!.mode, 'private');
});

test('refuses missing, broken and wrong-shaped files', () => {
  assert.throws(() => loadConfig(join(tmp, 'nowhere')), { code: 'config_invalid' });
  refused('{ "model": SECRET', /not valid JSON/);
  assert.throws(() => load('{ SECRET'), e => !(e as Error).message.includes('SECRET'));
  refused({ model: { ...model, max_parallel: 99 } }, /model\.max_parallel/);
  refused({ model, surprise: 1 }, /surprise/);
});

test('refuses duplicate ids and overlapping folders', () => {
  const a = dir('a'), inner = dir('a', 'inner'), b = dir('b');
  refused({ model, sources: [{ id: 'x', path: a }, { id: 'x', path: b }] }, /two folders have the id/);
  refused(withSources(a, a), /overlaps the folder/);
  symlinkSync(inner, join(tmp, 'alias'));
  const open = (outer: string, outerMode: string, in_: string) => [{ id: 'x', path: outer, mode: outerMode }, { id: 'y', path: in_ }];
  for (const p of [inner, join(tmp, 'alias'), join(tmp, 'alias', 'not-yet')]) {
    // Only a private folder may hold another one, in either order and by any name.
    assert.equal(load(withSources(a, p)).sources.length, 2); load(withSources(p, a));
    refused({ model, sources: open(a, 'open', p) }, /overlaps the folder/);
    refused({ model, sources: open(a, 'open', p).reverse() }, /overlaps the folder/);
  }
  load({ model, sources: [{ id: 'x', path: a }, { id: 'y', path: inner, mode: 'open' }] });
  refused(withSources('relative/path'), /full path/);
});

test('refuses case tricks', { skip: process.platform !== 'darwin' }, () => {
  const a = dir('Cased'), inner = dir('Cased', 'inner');
  refused(withSources(a, a.replace('Cased', 'CASED')), /overlaps the folder/);
  refused({ model, sources: [{ id: 'x', path: a, mode: 'open' }, { id: 'y', path: inner.replace('Cased', 'CASED') }] }, /overlaps the folder/);
  refused(withSources(data.replace(/data$/, 'DATA')), /data folder/);
  refused({ model, sources: [{ id: 'x', path: homedir().toUpperCase(), mode: 'open' }] }, /home folder/);
});

test('a whole home folder or disk, and one around our own folders, can only be private', () => {
  const a = dir('o', 'src');
  const opened = (p: string) => ({ model, sources: [{ id: 'x', path: p, mode: 'open' }] });
  for (const output_folder of [a, join(tmp, 'o')]) refused({ ...withSources(a), output_folder }, /output folder/);
  refused({ ...opened(a), output_folder: join(a, 'out') }, /output folder/); load({ ...withSources(a), output_folder: join(a, 'out') });
  refused({ ...withSources(a), output_folder: 'out' }, /full path/);
  for (const p of [data, join(data, 'receipts')]) refused(withSources(p), /data folder/);
  refused(opened(tmp), /data folder/); load(withSources(tmp));
  for (const p of ['/', homedir(), join(homedir(), '..')]) { refused(opened(p), /home folder/); load(withSources(p)) }
  for (const p of ['Passwords', '.ssh/Keychains', 'Recovery codes']) refused(withSources(dir('o', p)), /passwords or keys/);
});

test('model address rules', () => {
  const at = (base_url: string, allow_local_network = false) => ({ model: { name: 'tiny', base_url, allow_local_network } });
  for (const u of ['http://127.0.0.1:1/v1', 'http://localhost:1/v1', 'https://[::1]:1/v1']) load(at(u));
  for (const u of ['http://10.0.0.2/v1', 'http://172.16.0.1/v1', 'http://172.31.9.9/v1', 'http://192.168.1.4/v1', 'http://box.local/v1']) {
    refused(at(u), /this computer/);
    load(at(u, true));
  }
  for (const u of ['http://8.8.8.8/v1', 'http://172.32.0.1/v1', 'http://169.254.1.1/v1', 'http://example.com/v1',
    'http://10.example.com/v1', 'http://localhost.example.com/v1', 'http://box.local.example.com/v1', 'http://[fd00::1]/v1']) {
    refused(at(u, true), /base_url/);
  }
  refused(at('http://me:pw@127.0.0.1/v1'), /password/);
  refused(at('ftp://127.0.0.1/v1'), /http/);
  refused(at('file:///etc'), /http/);
});

test('confirmation rules', () => {
  const home = dir('confirm');
  const src = (mode: string, approval_level = 'ask_every', id = 'docs') =>
    SourceConfig.parse({ id, path: '/x', mode, approval_level });
  const needs = (s: ReturnType<typeof src>, p = '/real/docs') => needsConfirmation(s, p, home);
  assert.equal(needs(src('private')), false);
  assert.equal(needs(src('private', 'auto')), false, 'runs, at the stricter level');
  assert.equal(needs(src('open')), true);

  confirmSource(home, src('private', 'ask_if_flagged'), '/real/docs');
  assert.equal(needs(src('private', 'ask_per_job')), false);
  assert.equal(needs(src('private', 'ask_if_flagged')), false);
  assert.equal(needs(src('open')), true);

  confirmSource(home, src('open'), '/real/docs');
  assert.equal(needs(src('open')), false);
  assert.equal(needs(src('open', 'auto')), false, 'an open folder has no level');
  assert.equal(needs(src('open'), '/real/other'), true);
  assert.equal(needs(src('open', 'ask_every', 'renamed')), true);
  if (process.platform !== 'win32') assert.equal(statSync(h.confirmedPath(home)).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(h.confirmedPath(home), 'utf8')).length, 1);
  assert.deepEqual(readdirSync(home).filter(f => f.endsWith('.tmp')), []);

  for (const bad of ['not json', '{}', '[{"source_id":"docs"}]']) {
    writeFileSync(h.confirmedPath(home), bad);
    assert.equal(needs(src('open')), true);
  }
  rmSync(h.confirmedPath(home));
  assert.equal(needs(src('open')), true);
});

test('on a Mac the list of drives is refused, and a whole drive can only be private', { skip: process.platform !== 'darwin' && 'Mac only' }, () => {
  const one = (path: string, mode: string) => ({ ...withSources(), sources: [{ id: 's0', path, mode }] });
  for (const mode of ['open', 'private']) for (const p of ['/Volumes', '/Volumes/', '/volumes']) refused(one(p, mode), /is the list of drives/);
  for (const p of ['/volumes/No Such Drive', '/Volumes/No Such Drive/']) {
    refused(one(p, 'open'), /a whole drive.*can only be private/);
    assert.ok(load(one(p, 'private')));
  }
  assert.ok(load(one('/Volumes/No Such Drive/Letters', 'open')));
});
