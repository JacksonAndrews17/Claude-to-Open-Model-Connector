/**
 * What Halfdoor keeps on this computer, and deleting all of it. Only things Halfdoor made are deleted, by name. The person's own
 * files, documents they saved and the lines that keep Claude Code out of their folders are never touched, and models in Ollama only
 * if they ticked them.
 */
import { lstatSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PageKeeps } from './types.ts';

type Group = keyof PageKeeps['bytes'];
/** Everything Halfdoor puts in its data folder. A new file there needs a line here, and test/erase.test.ts checks that. */
const NAMES: Record<Group, RegExp> = {
  history: /^(events\.jsonl|received\.jsonl|online\.jsonl|jobs|receipts|daemon\.log|daemon\.error\.json)$/,
  results: /^kept-results$/,
  jobs: /^kept-jobs\.json$/,
  choices: /^((config|confirmed|agreed|choices|everywhere|preferences|records|scores|numbers|setup|news|search-key)\.json|form-[a-z]{1,20}\.json)$/,
  mail: /^mail-signin\.json$/,
  programs: /^(models|runtime|mac-app|window|app\.(json|ico|png))$/,
};
/** The helper takes these away itself when it ends. */
const WHILE_RUNNING = /^(daemon\.lock(\..*)?|run\.(sock|pipe))$/;
/** Half-written copies of the files above, left by a crash. */
const HALF = /^(.+?)\.[\w-]+\.tmp$/;

function groupOf(name: string): Group | undefined {
  const base = HALF.exec(name)?.[1] ?? name;
  return (Object.keys(NAMES) as Group[]).find(g => NAMES[g].test(base));
}
const list = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } };
/** Never through a link. */
function size(path: string): number {
  try {
    const s = lstatSync(path);
    return s.isDirectory() ? list(path).reduce((n, f) => n + size(join(path, f)), 0) : s.size;
  } catch { return 0 }
}

/** How much there is of each kind, and how many things in the folder Halfdoor did not make, which stay. */
export function measure(home: string): Pick<PageKeeps, 'bytes' | 'others'> {
  const bytes: PageKeeps['bytes'] = { history: 0, results: 0, jobs: 0, choices: 0, mail: 0, programs: 0 };
  let others = 0;
  for (const name of list(home)) {
    const g = groupOf(name);
    if (g) bytes[g] += size(join(home, name));
    else if (!WHILE_RUNNING.test(name) && name !== '.DS_Store') others++;
  }
  return { bytes, others };
}

/** Deletes it. Returns the kinds of which something could not be deleted. */
export function eraseFiles(home: string): Group[] {
  const failed = new Set<Group>();
  for (const name of list(home)) {
    const g = groupOf(name);
    if (!g) continue;
    try { rmSync(join(home, name), { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }) } catch { failed.add(g) }
  }
  return [...failed];
}

/** The folder itself, if nothing is in it any more. */
export function eraseFolder(home: string): void {
  if (list(home).every(f => f === '.DS_Store')) { rmSync(join(home, '.DS_Store'), { force: true }); try { rmdirSync(home) } catch { /* something is in it after all */ } }
}

/** Edge and Chrome keep their profile open until the last window is closed, and would write it again. So it goes after that. */
export async function eraseWindow(home: string, everyMs = 1000, tries = 600): Promise<void> {
  const dir = join(home, 'window'), open = () => list(dir).some(f => f === 'SingletonLock' || f === 'lockfile');
  for (let n = 0; n < tries && list(home).includes('window'); n++) {
    if (list(home).includes('daemon.lock')) return; // Halfdoor was started again, and the profile is in use.
    if (!open()) try { rmSync(dir, { recursive: true, force: true }) } catch { /* in use for a moment longer */ }
    if (list(home).includes('window')) await sleep(everyMs);
  }
  eraseFolder(home);
}
