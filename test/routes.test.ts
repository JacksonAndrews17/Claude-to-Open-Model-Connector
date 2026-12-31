import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { denyRules, otherRoutes } from '../src/private/routes.ts';

const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-routes-')));
after(() => rmSync(tmp, { recursive: true, force: true }));

const put = (path: string, body: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
};
/** The way a path is written in a rule: C:\\x becomes /c/x. */
const posix = (p: string) => p.replaceAll('\\', '/').replace(/^([a-z]):/i, (_, d: string) => `/${d.toLowerCase()}`);
let n = 0;
/** A fake user home with a private folder in it, set up safely unless told otherwise. */
function make(change: { user?: unknown; local?: unknown; desktop?: unknown; deny?: string[] } = {}) {
  const home = join(tmp, `h${n++}`);
  const root = join(home, 'My Contracts');
  mkdirSync(root, { recursive: true });
  const user = 'user' in change ? change.user : {
    permissions: { deny: change.deny ?? denyRules(root, home) },
    sandbox: { enabled: true, allowUnsandboxedCommands: false },
  };
  const desktop = join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (user !== undefined) put(join(home, '.claude', 'settings.json'), user);
  if (change.local !== undefined) put(join(home, '.claude', 'settings.local.json'), change.local);
  if (change.desktop !== undefined) put(desktop, change.desktop);
  return { home, root, desktop, run: (platform: NodeJS.Platform = 'darwin') => otherRoutes(root, { userHome: home, platform }) };
}
const servers = (mcpServers: unknown) => ({ mcpServers });
const has = (warnings: string[], ...expected: RegExp[]) => {
  assert.equal(warnings.length, expected.length, warnings.join('\n'));
  expected.forEach((e, i) => assert.match(warnings[i]!, e));
};

test('a safe setup gives no warnings', () => {
  has(make().run());
  has(make({ desktop: servers({ 'halfdoor': { command: 'node', args: ['/'] } }) }).run());
});

test('nothing set up at all', () => {
  has(make({ user: undefined }).run(), /no deny rule/, /sandbox is not turned on/);
  has(otherRoutes(join(tmp, 'no', 'such'), { userHome: join(tmp, 'nobody'), platform: 'linux' }), /deny rule/, /sandbox/);
});

test('deny rule forms', () => {
  const sandbox = { enabled: true, allowUnsandboxedCommands: false };
  const warned = (rule: string) => {
    const f = make({ user: undefined });
    put(join(f.home, '.claude', 'settings.json'),
      { sandbox, permissions: { deny: [rule.replace('ROOT', posix(f.root)).replace('HOME', posix(f.home))] } });
    return f.run('linux').length > 0;
  };
  for (const rule of ['Read', 'Read(/ROOT)', 'Read(/ROOT/**)', 'Read(/HOME/**)', 'Read(~/My Contracts)',
    'Read(~/My Contracts/*)', 'Read(~/**)', 'Read(//**)']) assert.equal(warned(rule), false, rule);
  for (const rule of ['Read(ROOT/**)', 'Read(./My Contracts/**)', 'Edit(/ROOT/**)', 'Read(/ROOT/*.pdf)',
    'Read(/ROOT/sub/**)', 'Read(~/My)', 'Read(~/*/x)', 'Bash(cat *)']) assert.equal(warned(rule), true, rule);
});

test('sandbox settings, and a deny rule only in the local file', () => {
  const f = make();
  const deny = denyRules(f.root, f.home);
  has(make({ user: { permissions: { deny: ['Read'] }, sandbox: { enabled: true } } }).run(), /outside the sandbox/);
  has(make({ local: { sandbox: { enabled: false } } }).run(), /not turned on/);
  has(make({ user: { sandbox: { enabled: true, allowUnsandboxedCommands: false } }, local: { permissions: { deny } } }).run(), /deny rule/);
  has(make().run('win32'), /does not run on Windows/);
});

test('additional directories', () => {
  for (const dir of ['~', '~/My Contracts', '~/My Contracts/sub']) {
    has(make({ local: { permissions: { additionalDirectories: [dir] } } }).run(), /additionalDirectories/);
  }
  has(make({ local: { permissions: { additionalDirectories: ['~/Other'] } } }).run());
});

test('Claude Desktop servers', () => {
  const f = make({
    desktop: servers({
      files: { command: 'npx', args: ['-y', 'server-filesystem', '~/My Contracts'], env: { TOKEN: 'sk-hidden' } },
      parent: { command: 'x', args: ['--root=~'] },
      elsewhere: { command: 'x', args: ['~/Other', '--flag', 'relative'] },
      dc: { command: 'npx', args: ['-y', '@wonderwhy-er/desktop-commander@latest'] },
      mine: { command: 'node', args: ['/opt/node_modules/halfdoor/dist/cli.js'] },
      'halfdoor': { command: 'node', args: ['~'] },
    }),
  });
  const warnings = f.run();
  has(warnings, /"files"/, /"parent"/, /"dc".*anywhere/);
  assert.ok(!warnings.join().includes('sk-hidden') && !warnings.join().includes(tmp));
  has(f.run('linux'));
});

test('a folder named like ours does not hide another server', () => {
  const home = join(tmp, 'named');
  const root = join(home, 'halfdoor');
  mkdirSync(root, { recursive: true });
  put(join(home, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json'),
    servers({ files: { command: 'x', args: [root] } }));
  assert.match(otherRoutes(root, { userHome: home, platform: 'win32' }).join('\n'), /"files"/);
});

test('files that cannot be checked are reported', () => {
  for (const body of ['{ "secret": "sk-hidden",', '[]', 'null']) {
    const f = make({ user: body, local: body, desktop: body });
    const warnings = f.run();
    has(warnings, /settings\.json could not/, /settings\.local\.json could not/, /deny rule/, /sandbox/, /claude_desktop_config\.json could not/);
    assert.ok(!warnings.join().includes('sk-hidden'));
  }
  const f = make();
  mkdirSync(f.desktop, { recursive: true });
  has(f.run(), /claude_desktop_config\.json could not/);
});

test('symlinks', () => {
  const f = make();
  symlinkSync(f.root, join(f.home, 'shortcut'));
  // A rule written through a link covers the folder, and so does a root given as a link.
  put(join(f.home, '.claude', 'settings.json'),
    { permissions: { deny: ['Read(~/shortcut/**)'] }, sandbox: { enabled: true, allowUnsandboxedCommands: false } });
  has(f.run());
  has(otherRoutes(join(f.home, 'shortcut'), { userHome: f.home, platform: 'linux' }));
  assert.deepEqual(denyRules(join(f.home, 'shortcut'), f.home), ['Read(~/My Contracts/**)']);
  put(join(f.home, '.claude', 'settings.local.json'), { permissions: { additionalDirectories: ['~/shortcut'] } });
  put(f.desktop, servers({ files: { command: 'x', args: [join(f.home, 'shortcut')] } }));
  has(f.run(), /additionalDirectories/, /"files"/);
});

test('deny rule text', () => {
  assert.deepEqual(denyRules('/nowhere/a b (2)/', '/home-x'), [`Read(/${posix(resolve('/nowhere/a b (2)'))}/**)`]);
  assert.deepEqual(denyRules('C:\\Client Files\\x', '/home-x'), ['Read(//c/Client Files/x/**)']);
  for (const bad of ['/a/[old]', '/a/what?', '/a/*', '/a/{b}', '/a/b ', '/a/b\nc', '\\\\server\\share']) {
    assert.throws(() => denyRules(bad, '/home-x'), /deny rule cannot/, bad);
  }
  has(otherRoutes('/a/[old]', { userHome: join(tmp, 'nobody'), platform: 'linux' }), /Rename that folder/, /sandbox/);
});
