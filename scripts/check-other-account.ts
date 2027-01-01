/**
 * Windows only, and only on a throwaway machine such as a GitHub runner: it creates a second account
 * and tries, from there, to read Halfdoor's data folder and to talk to its helper.
 *   node scripts/check-other-account.ts
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from '../src/daemon/client.ts';
import { socketPathFor, VERSION } from '../src/daemon/paths.ts';

assert.ok(process.platform === 'win32' && process.env.GITHUB_ACTIONS, 'This makes a new account, so it runs only on GitHub.');
// Outside any profile folder, where Windows lets every account read by default.
const base = 'C:\\halfdoor-check', home = join(base, 'data'), said = join(base, 'said.json'), attack = join(base, 'attack.mjs');
mkdirSync(home, { recursive: true });
writeFileSync(join(base, 'open.txt'), 'readable');
writeFileSync(join(home, 'config.json'), JSON.stringify({ model: { base_url: 'http://127.0.0.1:1/v1', name: 'none' } }));
writeFileSync(said, '');
execFileSync('icacls', [said, '/grant', '*S-1-1-0:F'], { stdio: 'ignore' });

const client = createClient({ home, version: VERSION });
await client.ensure();
const pipe = socketPathFor(home);
const mine = await new Promise<{ pid: number }>((done, fail) => { request({ socketPath: pipe, path: '/health', agent: false }, r => { let t = ''; r.on('data', d => { t += d }).on('end', () => done(JSON.parse(t))) }).on('error', fail).end() });

// The other account is even told the pipe's name.
writeFileSync(attack, `
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { userInfo } from 'node:os';
const tried = f => { try { f(); return 'allowed' } catch (e) { return e.code } };
const home = ${JSON.stringify(home)};
const r = { who: userInfo().username, control: tried(() => readFileSync(${JSON.stringify(join(base, 'open.txt'))})),
  list: tried(() => readdirSync(home)), settings: tried(() => readFileSync(home + '\\\\config.json')), pipe_name: tried(() => readFileSync(home + '\\\\run.pipe')), write: tried(() => writeFileSync(home + '\\\\x', '')) };
r.helper = await new Promise(done => { request({ socketPath: ${JSON.stringify(pipe)}, path: '/health', agent: false, timeout: 5000 }, () => done('answered')).on('timeout', () => done('timeout')).on('error', e => done(e.code)).end() });
writeFileSync(${JSON.stringify(said)}, JSON.stringify(r));
process.exit(0);
`);
const user = 'hdother', password = `Aa1!${randomBytes(12).toString('hex')}`.slice(0, 14);
execFileSync('net', ['user', user, password, '/add'], { stdio: 'ignore' });
try {
  const env: NodeJS.ProcessEnv = { ...process.env, HD_PASSWORD: password };
  delete env.PSModulePath; // Set by the newer PowerShell that starts this step, and it breaks the built-in one.
  execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'
$c = New-Object System.Management.Automation.PSCredential('${user}', (ConvertTo-SecureString $env:HD_PASSWORD -AsPlainText -Force))
Start-Process -FilePath '${process.execPath}' -ArgumentList '${attack}' -WorkingDirectory '${base}' -Credential $c -WindowStyle Hidden`], { env, stdio: 'inherit', timeout: 150_000 }); // The first sign-in makes the account's profile, which took over 45 s on a slow machine.
  for (let i = 0; i < 60 && !readFileSync(said, 'utf8').endsWith('}'); i++) await sleep(250);
  const r = JSON.parse(readFileSync(said, 'utf8'));
  console.log(r);
  assert.equal(r.who, user); assert.equal(r.control, 'allowed', 'the check itself works');
  for (const k of ['list', 'settings', 'pipe_name', 'write', 'helper']) assert.match(r[k], /^(EPERM|EACCES)$/, k);
  console.log('Another account could not read the data folder or reach the helper.');
} finally {
  execFileSync('net', ['user', user, '/delete'], { stdio: 'ignore' });
  process.kill(mine.pid);
}
await sleep(500);
rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
