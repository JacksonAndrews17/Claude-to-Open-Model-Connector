/**
 * Step 4 of setup: stops Claude Code opening private folders itself, by adding to its own settings
 * file. Only ever adds protection. Anything in the file that it does not understand, it leaves alone and says so.
 */
import { copyFileSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { LwError } from '../contract/index.ts';
import { isBroad, within } from '../core/config.ts';
import { replaceFile } from '../core/home.ts';
import { denies, denyRules } from '../private/routes.ts';

export interface BlockOptions { userHome?: string; platform?: NodeJS.Platform }
export interface BlockPlan {
  /** Whether Claude Code seems to be used on this computer. */
  found: boolean;
  /** Rules still to be added. */
  rules: string[];
  /** Folders already covered. */
  covered: number;
  /** Folders that can't have a rule, and why. */
  cannot: { path: string; why: string }[];
  sandbox: 'on' | 'off' | 'unavailable';
  /** The settings file can't be changed safely. */
  problem?: string;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const file = (home: string) => join(home, '.claude', 'settings.json');
const DAMAGED = 'The Claude Code settings file (settings.json in the .claude folder) has something in it that Halfdoor can\'t read, so nothing was changed. Fix it, or follow the written guide.';

function read(path: string): Json {
  let text: string;
  try { text = readFileSync(path, 'utf8') } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new LwError('config_invalid', DAMAGED);
  }
  if (!text.trim()) return {};
  let json: unknown;
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { throw new LwError('config_invalid', DAMAGED) }
  const s = json as { permissions?: { deny?: unknown }; sandbox?: unknown };
  if (!isObject(json) || (s.permissions !== undefined && !isObject(s.permissions)) || (s.sandbox !== undefined && !isObject(s.sandbox))
    || (s.permissions?.deny !== undefined && !Array.isArray(s.permissions.deny))) throw new LwError('config_invalid', DAMAGED);
  return json;
}

export function planBlock(roots: string[], o: BlockOptions = {}): BlockPlan {
  const home = o.userHome ?? homedir(), platform = o.platform ?? process.platform;
  let found = false;
  try { found = statSync(join(home, '.claude')).isDirectory() } catch { /* not used here */ }
  const plan: BlockPlan = { found, rules: [], covered: 0, cannot: [], sandbox: platform === 'win32' ? 'unavailable' : 'off' };
  let settings: Json = {};
  try { settings = read(file(home)) } catch (e) { plan.problem = (e as Error).message }
  const deny = (settings.permissions as { deny?: unknown[] } | undefined)?.deny ?? [];
  const sandbox = settings.sandbox as Json | undefined;
  if (platform !== 'win32' && sandbox?.enabled === true && sandbox.allowUnsandboxedCommands === false) plan.sandbox = 'on';
  for (const root of roots) {
    if (deny.some(r => typeof r === 'string' && denies(r, root, home, platform))) { plan.covered++; continue }
    let whole = true;
    try { whole = within(root, home) || isBroad(root) } catch { /* can't tell, so no rule */ }
    if (whole) {
      plan.cannot.push({ path: root, why: 'This is a whole home folder, drive or computer. A rule for all of it would stop Claude Code from working, so Halfdoor doesn\'t add one. Go back a step and also add the folders inside it that matter most. Each one then gets its own rule here. Or don\'t use Claude Code on this computer.' });
      continue;
    }
    try { plan.rules.push(...denyRules(root, home)) } catch (e) { plan.cannot.push({ path: root, why: (e as Error).message }) }
  }
  plan.rules = [...new Set(plan.rules)];
  return plan;
}

/** Adds the missing rules, and the sandbox if asked. Keeps a copy of the file as it was just before. */
export function applyBlock(roots: string[], sandbox: boolean, o: BlockOptions = {}): void {
  const home = o.userHome ?? homedir(), plan = planBlock(roots, o);
  if (plan.problem) throw new LwError('config_invalid', plan.problem);
  const addSandbox = sandbox && plan.sandbox === 'off';
  if (!plan.rules.length && !addSandbox) return;
  let path = file(home), mode = 0o600, exists = false;
  // Some people keep this file elsewhere and link to it. The link has to stay a link.
  try { path = realpathSync.native(path); mode = statSync(path).mode & 0o777; exists = true } catch { /* new file */ }
  const s = read(path) as { permissions?: { deny?: unknown[] }; sandbox?: Json };
  if (plan.rules.length) s.permissions = { ...s.permissions, deny: [...s.permissions?.deny ?? [], ...plan.rules] };
  if (addSandbox) s.sandbox = { ...s.sandbox, enabled: true, allowUnsandboxedCommands: false };
  const temp = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    if (exists) copyFileSync(path, `${path}.before-halfdoor`);
    writeFileSync(temp, JSON.stringify(s, null, 2) + '\n', { mode });
    replaceFile(temp, path);
  } catch {
    throw new LwError('config_invalid', 'The Claude Code settings file could not be saved. Check that your account can change it, or follow the written guide.');
  } finally { rmSync(temp, { force: true }) }
}
