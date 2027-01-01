/** `halfdoor doctor`: checks the setup and says what to do. Reads other apps' settings, changes nothing. */
import { command } from './command.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LwError } from './contract/index.ts';
import type { Config } from './contract/index.ts';
import type { ModelClient, ReadySource } from './core/api.ts';
import { loadConfig } from './core/config.ts';
import { configPath } from './core/home.ts';
import { createModelClient } from './core/model.ts';
import { createSources } from './core/sources.ts';
import type { Scans } from './core/sources.ts';
import { BROAD_FIX, denies, denyRules, desktopFolders } from './private/routes.ts';

type Level = 'OK' | 'PROBLEM' | 'WARNING' | 'NOTE';
type Say = (level: Level, text: string) => void;

const why = (e: unknown) => e instanceof LwError ? e.message : 'Something unexpected went wrong.';
/** A whole drive can take minutes to look through. */
const LOOK_MS = 10_000;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;

export async function runDoctor(home: string): Promise<number> {
  let failed = false;
  const say: Say = (level, text) => {
    failed ||= level === 'PROBLEM';
    process.stdout.write(`${level.padEnd(8)} ${text}\n`);
  };

  let config: Config | undefined;
  try {
    config = loadConfig(home);
    say('OK', `Settings file: ${configPath(home)}`);
  } catch (e) {
    say('PROBLEM', `Settings file (${configPath(home)}): ${why(e)} The folder and model checks were skipped.`);
  }
  const folders = config ? await checkFolders(config, home, say) : [];
  if (config) await checkModel(config, say);
  if (folders.some(f => f.mode === 'private')) say('NOTE', 'Approval page: opens by itself when private text is waiting. To open it now, run: ' + command('review'));
  checkClaude(folders, say);
  return failed ? 1 : 0;
}

async function checkFolders(config: Config, home: string, say: Say): Promise<ReadySource[]> {
  const scans: Scans = new Map(), sources = createSources(config, home, scans);
  const all = sources.all();
  if (!all.length) say('WARNING', 'No folders are set up. Add one under "sources" in the settings file.');
  for (const s of all) {
    if (s.kind === 'mail') {
      say(s.not_ready_reason === 'needs_confirmation' ? 'PROBLEM' : 'NOTE', `Mailbox "${s.id}": ${s.not_ready_reason === 'needs_confirmation' ? 'choose what may be read in it' : 'its sign-in is shown'} on the approval page. To open it, run: ${command('review')}`);
      continue;
    }
    const name = `Folder "${s.id}" (${s.root})`;
    let files: string;
    try { const l = await sources.list(s.id, LOOK_MS); files = `${l.files.length.toLocaleString('en')}${l.counting || l.cut ? ' or more' : ''} readable files` }
    catch {
      say('PROBLEM', `${name}: cannot be used. Check that it exists, that your account can open it, and that it is not inside the Halfdoor data folder.`);
      continue;
    }
    if (s.not_ready_reason === 'needs_confirmation') say('PROBLEM', `${name}: needs your confirmation. Do that on the approval page, or run: ${command(`confirm ${s.id}`)}`);
    else if (!s.ready) say('PROBLEM', `${name}: is in a place Halfdoor will not read. Choose a different folder.`);
    else if (s.mode === 'private') say('OK', `${name}: ready and private, ${files}.${s.broad ? ' You pick the files for each job.' : ''} Claude gets only what its approval level releases.`);
    else say('OK', `${name}: ready, ${files}.`);
  }
  for (const x of scans.values()) x.cancelled = true;
  return all;
}

async function checkModel(config: Config, say: Say): Promise<void> {
  const { name, base_url, max_parallel, timeout_seconds } = config.model;
  let listed: string[];
  try {
    const res = await fetch(`${base_url.replace(/\/+$/, '')}/models`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error();
    listed = ((await res.json()) as { data?: { id: string }[] }).data?.map(m => m.id) ?? [];
    say('OK', `Model app: answering at ${base_url}`);
  } catch {
    say('PROBLEM', `Model app: nothing usable is answering at ${base_url}. Open your model app (such as Ollama), or correct "model.base_url" in the settings.`);
    return;
  }
  if (!listed.includes(name) && !listed.includes(`${name}:latest`)) {
    say('PROBLEM', `Model: "${name}" is not installed. Install it in your model app, or change "model.name". Installed: ${listed.join(', ') || 'none'}.`);
    return;
  }
  say('OK', `Model: "${name}" is installed.`);

  const model = createModelClient(config);
  try {
    await model.probe();
    say('OK', 'Not a cloud model: it runs on your own equipment.');
  } catch (e) {
    say('PROBLEM', `Cloud check: ${why(e)}`);
    return;
  }

  try {
    const started = performance.now();
    const reply = await ask(model, 'Reply with the single word: ready', timeout_seconds);
    if (!reply.trim()) throw new LwError('model_error', 'The reply was empty.');
    say('OK', `Test reply: "${reply.trim().slice(0, 40)}" after ${seconds(performance.now() - started)}.`);
  } catch (e) {
    say('PROBLEM', `Test reply: ${why(e)} Try the model in your model app.`);
    return;
  }

  // Asked after the test reply, because some apps only know the size once the model is loaded.
  const { context_tokens } = await model.probe();
  const assumed = config.model.context_tokens === undefined && context_tokens === 4096;
  say(context_tokens < 4096 ? 'WARNING' : 'OK', `Context size: ${context_tokens} tokens per request${config.model.context_tokens ? ' (from your settings)' : ''}.` +
    (assumed ? ' This may be a fallback guess. If your model app is set differently, set "model.context_tokens".' : ''));

  if (max_parallel === 1) {
    say('NOTE', 'Requests at once: your settings allow 1, so there was nothing to measure.');
    return;
  }
  try {
    const timed = async (n: number) => {
      const started = performance.now();
      await Promise.all(Array.from({ length: n }, () => ask(model, 'Count from 1 to 30.', timeout_seconds)));
      return performance.now() - started;
    };
    const one = await timed(1), many = await timed(max_parallel);
    const atOnce = Math.min(max_parallel, Math.max(1, max_parallel * one / many));
    const measured = `Requests at once: 1 request took ${seconds(one)}, ${max_parallel} together took ${seconds(many)}, ${atOnce.toFixed(1)} times the work in the same time.`;
    if (atOnce >= 1.15) say('OK', measured);
    else say('WARNING', `${measured} Running ${max_parallel} at once does not help here. Raise the parallel request setting in your model app, or set "model.max_parallel" to 1.`);
  } catch (e) {
    say('PROBLEM', `Requests at once: ${why(e)} Lower "model.max_parallel" in the settings.`);
  }
}

const ask = async (model: ModelClient, user: string, timeout: number) =>
  (await model.chat({ system: 'Follow the instruction. Be brief.', user, max_tokens: 100, signal: AbortSignal.timeout(timeout * 1000) })).text;

const readJson = (path: string): any => {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return undefined }
};

function checkClaude(folders: ReadySource[], say: Say): void {
  const settings = readJson(join(homedir(), '.claude', 'settings.json'));
  const rules: unknown = settings?.permissions?.deny;
  const secret = folders.filter(f => f.mode === 'private' && f.kind === 'folder');
  if (secret.length && process.platform === 'win32') {
    say('WARNING', 'Claude Code can run commands, and a command can open files that a "deny" rule only hides from its Read tool. Its sandbox does not run on Windows itself. Run Claude Code inside WSL2 with the sandbox on, or do not use it on this computer.');
  } else if (secret.length && settings?.sandbox?.enabled !== true) {
    say('WARNING', 'Claude Code can run commands, and a command can open files that a "deny" rule only hides from its Read tool. Turn on its sandbox too: type /sandbox in Claude Code.');
  }
  for (const s of secret) {
    if (Array.isArray(rules) && rules.some(r => typeof r === 'string' && denies(r, s.root, homedir(), process.platform))) continue;
    let fix = BROAD_FIX;
    if (!s.broad) try { fix = `In ~/.claude/settings.json, add ${denyRules(s.root).map(r => JSON.stringify(r)).join(', ')} to the "deny" list under "permissions".` } catch (e) { fix = (e as Error).message }
    say('WARNING', `Claude Code can still open the private folder "${s.id}" by itself. ${fix}`);
  }

  const installed = desktopFolders().flatMap(d => {
    const extensions = join(d, 'Claude Extensions');
    try { return readdirSync(extensions).map(e => join(extensions, e)) } catch { return [] }
  });
  for (const dir of installed) {
    const m = readJson(join(dir, 'manifest.json'));
    const names = `${m?.name} ${m?.display_name}`.toLowerCase();
    if (!/filesystem|desktop.commander/.test(names)) continue;
    say('WARNING', `The Claude Desktop extension "${m.display_name ?? m.name}" can read your files directly, without Halfdoor. Turn it off in Claude Desktop under Settings, Extensions, if that is not what you want.`);
  }
}
