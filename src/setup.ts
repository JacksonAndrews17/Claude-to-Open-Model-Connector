/**
 * First-time setup, so nobody has to write the settings file by hand. It only ever adds private
 * folders at the strictest level. Opening a folder up is done on the approval page.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { LwError } from './contract/index.ts';
import type { Config, WorkKind } from './contract/index.ts';
import { folderProblem, holds, loadConfig, spotter } from './core/config.ts';
import { readConfirmed } from './core/confirm.ts';
import { configPath, ensureHome, replaceFile } from './core/home.ts';
import { readAgreed, writeAgreed } from './private/agreed.ts';
import { bothWays, formPath, readForm, writeForm } from './private/form.ts';
import type { Form } from './private/form.ts';

const APPS = [['Ollama', 'http://127.0.0.1:11434/v1'], ['LM Studio', 'http://127.0.0.1:1234/v1']] as const;
/** Ollama names cloud models like this. Embedding models cannot answer questions. */
const UNUSABLE = /(:|-)cloud$|embed|rerank/i;
export const UNCHOSEN = 'no-model-chosen';

export interface Found { app: string; base_url: string; models: string[] }

/** Asks the usual model apps on this computer what they have installed. */
export async function findModels(apps: readonly (readonly [string, string])[] = APPS): Promise<Found[]> {
  const asked = await Promise.all(apps.map(async ([app, base_url]) => {
    try {
      const res = await fetch(`${base_url}/models`, { redirect: 'error', signal: AbortSignal.timeout(2000) });
      const list = (await res.json()) as { data?: { id?: unknown }[] };
      return { app, base_url, models: (list.data ?? []).map(m => m.id).filter((id): id is string => typeof id === 'string' && !UNUSABLE.test(id)) };
    } catch { return undefined }
  }));
  return asked.filter(f => f !== undefined);
}

type Draft = { model: { base_url: string; name: string } & Record<string, unknown>; sources: { id: string; path: string; mode?: string; approval_level?: string }[]; output_folder?: string } & Record<string, unknown>;

/** The file as the person wrote it, so nothing they did not set is filled in. Checked first. */
function draft(home: string): Draft | undefined {
  if (!existsSync(configPath(home))) return undefined;
  loadConfig(home);
  const d = JSON.parse(readFileSync(configPath(home), 'utf8').replace(/^\uFEFF/, '')) as Draft;
  d.sources ??= [];
  return d;
}

function save(home: string, d: Draft): Config {
  ensureHome(home);
  const path = configPath(home), before = existsSync(path) ? readFileSync(path) : undefined, temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(d, null, 2) + '\n', { mode: 0o600 });
  replaceFile(temp, path);
  try { return loadConfig(home) } catch (e) {
    if (before) writeFileSync(path, before, { mode: 0o600 }); else rmSync(path, { force: true });
    throw e;
  }
}

/**
 * Adds a private folder. Its id says nothing about it, because Claude sees ids and a folder's name can hold a client's.
 * False when it is there already. `own` adds a folder inside another one too, so it can have its own settings.
 */
function addFolder(d: Draft, home: string, path: string, own = false): string | false {
  let real: string;
  try { real = realpathSync.native(path) } catch { throw new LwError('path_blocked', 'That folder does not exist or cannot be opened.') }
  const at = spotter(), me = at(real);
  for (const s of d.sources) {
    if (s.path.startsWith('mail:')) continue;
    const o = at(s.path), covered = holds(o, me), around = holds(me, o);
    if (covered && (around || !own)) return false;
    if (covered && s.mode === 'open') throw new LwError('path_blocked', 'That folder is inside an open folder. Make the open one private first.');
  }
  const problem = folderProblem(real, home, d.output_folder);
  if (problem) throw new LwError('path_blocked', `That folder ${problem}.`);
  // A number a removed folder had is not used again while anything is still remembered about it.
  let n = 1;
  const taken = new Set([...d.sources.map(s => s.id), ...readConfirmed(home).map(c => c.source_id)]);
  while (taken.has(`private-${n}`)) n++;
  d.sources.push({ id: `private-${n}`, path: real, mode: 'private', approval_level: 'ask_every' });
  return `private-${n}`;
}

/** For the approval page: all of these folders, or none if one can't be used. Returns the new ids. */
export function addFolders(home: string, paths: string[]): string[] {
  const d = draft(home);
  if (!d) throw new LwError('config_invalid', 'Halfdoor is not set up yet.');
  const ids = paths.flatMap(p => addFolder(d, home, p, true) || []);
  if (ids.length) save(home, d);
  return ids;
}
export function removeFolder(home: string, id: string): void {
  const d = draft(home);
  if (!d) return;
  d.sources = d.sources.filter(s => s.id !== id);
  save(home, d);
}

/** Enough settings for the helper to start, so the setup page can open on a new computer. */
export function starter(home: string): void {
  if (!existsSync(configPath(home))) save(home, { model: { base_url: APPS[0][1], name: UNCHOSEN }, sources: [] });
}

/* For the setup page. Each keeps everything else in the file as it is. */

export function chooseModel(home: string, base_url: string, name: string): void {
  const d = draft(home)!, { context_tokens, ...rest } = d.model;
  // A size written for another model may not fit this one.
  // Choosing one here ends the use of another computer.
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(base_url)) { delete rest.allow_local_network; if (readAgreed(home).other) writeAgreed(home, { other: undefined }) }
  // Other models for single kinds of steps are in the same app, and the main one is no second one.
  const team = d.model.base_url === base_url ? Object.entries((rest.team ?? {}) as Record<string, string>).filter(([, m]) => m !== name) : [];
  delete rest.team;
  save(home, { ...d, model: { ...rest, ...(team.length && { team: Object.fromEntries(team) }), ...(d.model.name === name && context_tokens !== undefined && { context_tokens }), base_url, name } });
}

/** Gives kinds of steps to another model in the same app, or back to the main one. */
export function chooseTeam(home: string, kinds: readonly WorkKind[], name: string | undefined): void {
  const d = draft(home)!, { team: had, ...rest } = d.model, team: Record<string, string> = { ...had as object };
  for (const k of kinds) if (name === undefined || name === d.model.name) delete team[k]; else team[k] = name;
  save(home, { ...d, model: { ...rest, ...(Object.keys(team).length && { team }) } } as Draft);
}

export function addPractice(home: string, id: string, path: string): void {
  const d = draft(home)!, real = realpathSync.native(path);
  if (d.sources.some(s => s.id === id && s.path === real)) return;
  const sources = d.sources.filter(s => s.id !== id);
  // Inside a private folder is fine: the inner one keeps its own settings.
  const at = spotter(), me = at(real);
  if (sources.some(s => { const o = at(s.path); return holds(me, o) || (s.mode === 'open' && holds(o, me)) })) throw new LwError('path_blocked', 'One of your open folders already includes the practice folder, so the practice can\'t run as private. You can skip this step.');
  save(home, { ...d, sources: [...sources, { id, path: real, mode: 'private', approval_level: 'ask_every' }] });
}

function parse(args: string[]): { name: string; form: Omit<Form, 'added' | 'ask'> } {
  const form = { folders: [] as string[], model: '', output: '' };
  let name = 'app';
  let into = '';
  for (const a of args) {
    if (['--form', '--folder', '--model', '--output'].includes(a)) into = a;
    // An empty field can arrive as nothing, or as its own unfilled placeholder.
    else if (!a.trim() || a.includes('${')) continue;
    else if (into === '--form') { if (/^[a-z]{1,20}$/.test(a)) name = a }
    else if (into === '--folder') form.folders.push(a);
    else if (into === '--model') form.model = a.trim();
    else if (into === '--output') form.output = a;
  }
  form.folders = [...new Set(form.folders.filter(isAbsolute))];
  if (!isAbsolute(form.output)) form.output = '';
  return { name, form };
}

/**
 * Carries the form in the Claude app over to the settings file. A folder taken out of the form is
 * taken out of the settings, but only if the form put it there and still holds another one. Each app has its own form,
 * and one must not undo the other.
 */
export async function applyForm(home: string, args: string[], find = findModels): Promise<void> {
  const { name, form } = parse(args);
  const path = formPath(home, name), { ask, ...last } = readForm(path) ?? { folders: [], model: '', output: '', added: [] };
  // Emptied is not the same as taken out: an update can empty it. Nothing is forgotten, and the person is asked.
  const emptied = !form.folders.length && last.added.length > 0;
  if (emptied) form.folders = last.folders;
  if (emptied !== !!ask) writeForm(path, { ...last, ...(emptied && { ask: true }) });
  if (!form.folders.length && !form.model && !form.output && !last.added.length) return;
  const old = draft(home);
  const d: Draft = old ?? { model: { base_url: APPS[0][1], name: UNCHOSEN }, sources: [] };
  const waiting = d.model.name === UNCHOSEN;
  if (old && !waiting && JSON.stringify([form.folders, form.model, form.output]) === JSON.stringify([last.folders, last.model, last.output])) return;

  if (waiting || (form.model && form.model !== last.model)) {
    const found = await find();
    const has = (f: Found) => form.model ? f.models.find(m => m === form.model || m === `${form.model}:latest`) : f.models[0];
    const app = found.find(has);
    if (app) d.model = { ...d.model, base_url: app.base_url, name: has(app)! };
    else if (form.model) d.model = { ...d.model, name: form.model };
  }
  if (form.output && form.output !== last.output) d.output_folder = form.output;

  const problems: string[] = [];
  const added = last.added.filter(p => form.folders.includes(p));
  const gone = last.added.filter(p => !form.folders.includes(p)).flatMap(bothWays);
  d.sources = d.sources.filter(s => !gone.includes(s.path));
  for (const p of form.folders) {
    if (last.folders.includes(p)) continue; // Already dealt with. If it is missing now, the person took it out of the file.
    try { if (addFolder(d, home, p)) added.push(p) } catch (e) { if (!(e instanceof LwError)) throw e; problems.push(e.message) }
  }
  save(home, d);
  writeForm(path, { ...form, added, ...(emptied && { ask: true }) });
  for (const p of problems) console.error(`A folder chosen in the Claude app was not added. ${p}`);
}

/** `halfdoor setup terminal`: a few questions, for a computer without a browser. */
export async function runSetup(home: string, say: (text: string) => void): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new LwError('needs_confirmation', 'Setup asks you questions, so open a terminal window and run it there yourself.');
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const old = draft(home);
    if (old) say(`You already have settings, using the model "${old.model.name}". Setup keeps them and adds to them.`);
    const found = await findModels();
    const choices = found.flatMap(f => f.models.map(m => ({ ...f, model: m })));
    let model = old?.model;
    if (!choices.length) {
      if (!model) throw new LwError('model_offline', 'No local model was found. Install Ollama or LM Studio, download a model in it, leave it open, and run setup again.');
      say('No local model is answering right now, so the model stays as it is.');
    } else {
      say('Models found on this computer:');
      choices.forEach((c, i) => say(`  ${i + 1}. ${c.model} (${c.app})`));
      const pick = (await ask.question(`Type a number and press Enter${model ? ', or just press Enter to keep the current one' : ''}: `)).trim();
      const c = choices[Number(pick || (model ? NaN : 1)) - 1];
      if (c) model = { ...old?.model, base_url: c.base_url, name: c.model };
      else if (pick || !model) throw new LwError('bad_input', 'That was not one of the numbers. Nothing was changed.');
    }
    const d: Draft = { ...old, model: model!, sources: old?.sources ?? [] };
    const typed = (await ask.question('Folder the local model may read (drag it into this window, then press Enter): ')).trim();
    if (typed) {
      const path = typed.replace(process.platform === 'win32' ? /^& (?=['"])/ : /$^/, '').replace(/^(['"])(.*)\1$/, '$2').replace(process.platform === 'win32' ? /$^/ : /\\(.)/g, '$1').replace(/^~(?=[\\/]|$)/, homedir());
      if (!isAbsolute(path)) throw new LwError('bad_input', 'That is not a full folder path. Nothing was changed.');
      if (!addFolder(d, home, path)) say('That folder is already covered by your settings.');
    }
    if (!d.output_folder) {
      const out = join(homedir(), 'Documents', 'Halfdoor output');
      if (/^y/i.test(await ask.question(`Create an output folder at ${out} for files you want marked as made with AI help? (y/n) `))) { mkdirSync(out, { recursive: true }); d.output_folder = out }
    }
    const config = save(home, d);
    say(`\nSaved. Model: ${config.model.name}. Folders: ${config.sources.map(s => `${s.id} = ${s.path} (${s.mode})`).join(', ') || 'none yet'}.`);
    say('New folders are private: you check every answer before Claude gets it.');
    say('Claude can still open the folder in other ways until you block them. Read docs/PRIVATE-FOLDERS.md next, then run the doctor command.');
  } finally { ask.close() }
}
