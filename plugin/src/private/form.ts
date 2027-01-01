/**
 * The form in a Claude app can come back empty, for example after an update. The folders chosen there then stay, with
 * everything the person chose for them, but Claude can't start anything in them until the person says what they want.
 */
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../core/config.ts';

/** What one form said last time, and which folders it put in the settings. `ask`: it came back empty since. */
export interface Form { folders: string[]; model: string; output: string; added: string[]; ask?: true }
export const formPath = (home: string, name: string) => join(home, `form-${name}.json`);
export const readForm = (path: string): Form | undefined => {
  try { return { folders: [], model: '', output: '', added: [], ...JSON.parse(readFileSync(path, 'utf8')) } } catch { return undefined }
};
export const writeForm = (path: string, form: Form): void => writeFileSync(path, JSON.stringify(form, null, 2) + '\n', { mode: 0o600 });
/** A path as written and as it really is, because the settings may hold either. */
export const bothWays = (p: string): string[] => { try { return [p, realpathSync.native(p)] } catch { return [p] } };

function asking(home: string): { path: string; form: Form }[] {
  let names: string[];
  try { names = readdirSync(home).filter(n => /^form-[a-z]{1,20}\.json$/.test(n)) } catch { return [] }
  return names.map(n => join(home, n)).flatMap(path => { const form = readForm(path); return form?.ask ? [{ path, form }] : [] });
}
/** The sources the person has to decide about. */
export function goneFromForm(home: string): string[] {
  const list = asking(home);
  if (!list.length) return [];
  const paths = new Set(list.flatMap(a => a.form.added.flatMap(bothWays)));
  return loadConfig(home).sources.filter(s => paths.has(s.path)).map(s => s.id);
}
/** The person decided. From now on the form has no say over these folders. */
export function settleForm(home: string): void {
  for (const { path, form } of asking(home)) writeForm(path, { ...form, folders: [], added: [], ask: undefined });
}
