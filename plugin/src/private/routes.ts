/** Warnings about ways Claude might open a private folder without going through this server. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isBroad, overlaps, realish, within } from '../core/config.ts';

export interface RouteOptions { userHome?: string; platform?: NodeJS.Platform }

type Json = Record<string, unknown>;
const object = (v: unknown): Json => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Json : {};
const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];

/** `undefined` when the file is not there, `null` when it is there but cannot be checked. */
function settings(path: string): Json | null | undefined {
  try {
    const json: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    return object(json) === json ? json as Json : null;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? undefined : null;
  }
}

const expand = (path: string, home: string) => path === '~' || path.startsWith('~/') ? join(home, path.slice(2)) : path;

/** A check that cannot be made counts as `otherwise`, so that doubt leads to a warning. */
function safely(check: () => boolean, otherwise: boolean): boolean {
  try { return check(); } catch { return otherwise; }
}

/**
 * Whether one deny rule certainly stops Read of all of `root`. Only the whole-tool rule and the
 * `//absolute` and `~/home` forms count: the others depend on where Claude Code was started.
 */
export function denies(rule: string, root: string, home: string, platform: NodeJS.Platform): boolean {
  if (rule === 'Read' || rule === 'Read(*)') return true;
  const pattern = /^Read\((.*)\)$/s.exec(rule)?.[1];
  if (!pattern || !(pattern.startsWith('//') || pattern.startsWith('~/'))) return false;
  let base = pattern.replace(/(\/\*\*|\/\*|\/)+$/, '');
  if (/[*?[\]{}\\]/.test(base)) return false;
  if (base.startsWith('~')) base = expand(base, home);
  else {
    base = base.slice(1) || '/';
    if (base === '/') return true; // Everything, on every disk.
    if (platform === 'win32' || process.platform === 'win32') base = base.replace(/^\/([a-z])(?=\/|$)/i, '$1:');
  }
  return safely(() => within(base, root), false);
}

/** The exact rules to add to `permissions.deny` in the Claude Code user settings. */
export function denyRules(root: string, userHome: string = homedir()): string[] {
  const windows = /^[A-Za-z]:[\\/]/.test(root);
  if (/^[\\/]{2}/.test(root) && (root.startsWith('\\') || process.platform === 'win32')) {
    throw new Error('A deny rule cannot be written for a network folder. Move the folder to this computer.');
  }
  let path = root;
  // A Windows path can only be looked up on Windows.
  if (!windows || process.platform === 'win32') {
    try { path = realish(root); } catch { path = resolve(root); }
    try {
      const rel = relative(realish(userHome), path);
      if (rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) path = `~/${rel}`;
    } catch { /* keep the full path */ }
  }
  if (windows || process.platform === 'win32') path = path.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
  if (/[*?[\]{}\\\x00-\x1f]/.test(path) || /\s$/.test(path)) {
    throw new Error('A deny rule cannot be written safely for this folder, because a folder name in its path has one of * ? [ ] { } or \\, a line break, or a space at the end. Rename that folder, then try again.');
  }
  path = path.replace(/\/+$/, '');
  return [`Read(${path.startsWith('~') ? '' : '/'}${path}/**)`];
}

/** A rule for a whole drive or home folder would stop Claude Code working at all. */
export const BROAD_FIX = 'A rule for all of it would stop Claude Code from working, so add one for each folder inside it that matters, such as Documents.';

function claudeCode(root: string, broad: boolean, home: string, platform: NodeJS.Platform, warnings: string[]): void {
  const read = (name: string) => {
    const json = settings(join(home, '.claude', name));
    if (json === null) warnings.push(`The Claude Code settings file ~/.claude/${name} could not be read, so it was not checked. Fix or restore it.`);
    return object(json);
  };
  const user = read('settings.json');
  // Claude Code reads this one only when started in the home folder, so it can add risk but not protection.
  const local = read('settings.local.json');

  if (!strings(object(user.permissions).deny).some(r => denies(r, root, home, platform))) {
    let fix = broad ? BROAD_FIX : 'Add it to ~/.claude/settings.json.';
    if (!broad) try { denyRules(root, home); } catch (e) { fix = (e as Error).message; }
    warnings.push(`Claude Code has no deny rule that stops it reading this private folder. ${fix}`);
  }

  const sandbox = object(user.sandbox);
  if (platform === 'win32') {
    warnings.push('The Claude Code shell sandbox does not run on Windows itself, so a script could read this folder. Run Claude Code inside WSL2 with the sandbox on, or do not use Claude Code on this computer.');
  } else if (sandbox.enabled !== true || object(local.sandbox).enabled === false) {
    warnings.push('The Claude Code shell sandbox is not turned on, so a script could read this folder despite a deny rule. Set "sandbox.enabled" to true in ~/.claude/settings.json.');
  } else if (sandbox.allowUnsandboxedCommands !== false) {
    warnings.push('Claude Code may rerun a command outside the sandbox. Set "sandbox.allowUnsandboxedCommands" to false in ~/.claude/settings.json.');
  }

  // Every folder Claude Code works in is inside a whole drive, so there is nothing to remove.
  if (broad) return;
  const added = [user, local].flatMap(s => strings(object(s.permissions).additionalDirectories));
  if (added.some(d => {
    const path = expand(d, home);
    return isAbsolute(path) && safely(() => overlaps(path, root), true);
  })) {
    warnings.push('Claude Code lists this private folder, or a folder that overlaps it, in "permissions.additionalDirectories". Remove that entry.');
  }
}

/**
 * Where Claude Desktop may keep its settings. On Windows that depends on how it was installed and
 * when, so every place reported so far is looked at.
 */
export function desktopFolders(home: string = homedir(), platform: NodeJS.Platform = process.platform, ownHome = true): string[] {
  if (platform === 'darwin') return [join(home, 'Library', 'Application Support', 'Claude')];
  if (platform !== 'win32') return [];
  const roaming = (ownHome && process.env.APPDATA) || join(home, 'AppData', 'Roaming');
  const local = (ownHome && process.env.LOCALAPPDATA) || join(home, 'AppData', 'Local');
  const inside = (dir: string) => { try { return readdirSync(dir) } catch { return [] } };
  return [
    join(roaming, 'Claude'), join(local, 'Claude-3p'), join(local, 'Claude-Data'),
    ...inside(join(local, 'Claude-Data')).map(d => join(local, 'Claude-Data', d)),
    ...inside(join(local, 'Packages')).filter(d => /claude/i.test(d)).map(d => join(local, 'Packages', d, 'LocalCache', 'Roaming', 'Claude')),
  ];
}

function claudeDesktop(dir: string, root: string, broad: boolean, home: string, warnings: string[]): void {
  const json = settings(join(dir, 'claude_desktop_config.json'));
  if (json === null) warnings.push('The Claude Desktop settings file claude_desktop_config.json could not be read, so its local servers were not checked. Fix or restore it.');

  for (const [name, value] of Object.entries(object(object(json).mcpServers))) {
    const server = object(value);
    const args = strings(server.args);
    const shown = `"${name.replace(/[\x00-\x1f"]/g, '').slice(0, 60)}"`;
    const all = [name, typeof server.command === 'string' ? server.command : '', ...args].join('\n');
    if (/desktop[-_ ]?commander/i.test(all)) {
      warnings.push(`The Claude Desktop local server ${shown} can read files anywhere on this computer. Remove it while you use private folders.`);
      continue;
    }
    if (name.toLowerCase().includes('halfdoor')) continue;
    const reaches = args.some(arg => {
      // Our own program's address is not a folder being handed over.
      if (/halfdoor[\\/].*\.[cm]?[jt]s$/.test(arg)) return false;
      const path = expand(arg.replace(/^--?[\w-]+=/, ''), home);
      // In a whole drive, a program's own file is inside it too, so only folders count.
      if (broad) return isAbsolute(path) && safely(() => statSync(path).isDirectory() && overlaps(path, root), false);
      return isAbsolute(path) && safely(() => overlaps(path, root), true);
    });
    if (reaches) {
      warnings.push(`The Claude Desktop local server ${shown} has been given a folder that overlaps this private folder. Remove that server or that folder from it.`);
    }
  }
}

export function otherRoutes(root: string, opts: RouteOptions = {}): string[] {
  const warnings: string[] = [];
  try {
    const home = opts.userHome ?? homedir();
    const platform = opts.platform ?? process.platform;
    const full = resolve(root), broad = isBroad(full) || safely(() => within(full, home), false);
    claudeCode(full, broad, home, platform, warnings);
    for (const dir of desktopFolders(home, platform, opts.userHome === undefined)) claudeDesktop(dir, full, broad, home, warnings);
  } catch {
    warnings.push('The check for other ways into this folder did not finish. Check the setup by hand.');
  }
  return [...new Set(warnings)];
}
