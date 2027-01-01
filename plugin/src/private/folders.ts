/** Adding and removing folders on the approval page. Claude can open the system's folder chooser (src/guide/chat.ts), and the person picks. */
import { readdir, realpath, stat } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { LwError } from '../contract/index.ts';
import type { NewEvent } from '../contract/index.ts';
import { holds, isBroad, loadConfig, spotter } from '../core/config.ts';
import { forgetSource } from '../core/confirm.ts';
import { looksSecret } from '../core/protected.ts';
import { addFolders, removeFolder } from '../setup.ts';
import { startLevel } from './agreed.ts';
import type { Levels } from './levels.ts';
import type { PageBrowse, PagePlace } from './types.ts';

const MOST_SHOWN = 1_000;

export interface Folders {
  places(): Promise<PagePlace[]>;
  browse(path?: string): Promise<PageBrowse>;
  /** All of them or none. Returns how many were new. */
  add(paths: string[], o?: { confirm?: boolean }): number;
  remove(source: string, o?: { confirm?: boolean }): void;
  include(source: string, path: string, o?: { confirm?: boolean }): void;
}

/** A drive that is asleep or a network drive that is gone can take very long to answer. */
const soon = <T>(p: Promise<T>): Promise<T | undefined> => Promise.race([p.catch(() => undefined), new Promise<undefined>(ok => { setTimeout(ok, 1_000, undefined).unref() })]);

async function drives(): Promise<{ label: string; path: string }[]> {
  if (process.platform === 'win32') {
    const all = await Promise.all([...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map(async l => ({ l, ok: await soon(stat(`${l}:\\`)) })));
    return all.filter(d => d.ok).map(d => ({ label: `Drive ${d.l}:`, path: `${d.l}:\\` }));
  }
  if (process.platform !== 'darwin') return [];
  const names = await soon(readdir('/Volumes', { withFileTypes: true })) ?? [];
  // The startup disk is a link here, to /.
  return names.filter(n => n.isDirectory() && !n.name.startsWith('.')).map(n => ({ label: `Drive \u201c${n.name}\u201d`, path: join('/Volumes', n.name) }));
}

export function createFolders(o: { home: string; levels: Levels; emit: (e: NewEvent) => void; /** Settings changed. `removed` is the id of a folder that is gone. */ onChange: (removed?: string) => void }): Folders {
  const { home, levels, emit, onChange } = o;
  const current = () => { try { return loadConfig(home).sources } catch { return [] } };
  /** Whether this very folder is already in the settings. */
  const added = () => { const at = spotter(), have = current().filter(s => !s.mail).map(s => at(s.path)); return (p: string) => { try { const x = at(p); return have.some(h => holds(h, x) && holds(x, h)) } catch { return false } } };

  return {
    async places() {
      const user = homedir(), has = added();
      const usual = [['Documents', 'Documents'], ['Desktop', 'Desktop'], ['Downloads', 'Downloads'], ['OneDrive', 'OneDrive']].map(([label, dir]) => ({ label: label!, path: join(user, dir!) }));
      const found = (await Promise.all(usual.map(async u => (await soon(stat(u.path)))?.isDirectory() ? u : undefined))).filter(u => u !== undefined);
      const disks = await drives();
      const all = process.platform === 'win32' ? disks.map(d => d.path) : ['/'];
      return [
        ...found.map(u => ({ label: u.label, paths: [u.path], broad: false, added: has(u.path) })),
        { label: 'Everything in your home folder', paths: [user], broad: true, added: has(user) },
        ...disks.map(d => ({ label: d.label, paths: [d.path], broad: true, added: has(d.path) })),
        { label: 'This whole computer', paths: all, broad: true, added: all.length > 0 && all.every(has) },
      ];
    },

    async browse(path = homedir()) {
      if (!isAbsolute(path)) throw new LwError('bad_input', 'That is not a full folder path.');
      let real: string, entries;
      try { real = await realpath(path); entries = await readdir(real, { withFileTypes: true }) } catch { throw new LwError('path_blocked', 'That folder could not be opened. Your computer may not allow Halfdoor to look there.') }
      const has = added();
      const dirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$') && e.name.toLowerCase() !== 'node_modules' && !looksSecret(e.name, true)).map(e => e.name).sort((a, b) => a.localeCompare(b));
      return {
        path: real, ...(dirname(real) !== real && { parent: dirname(real) }),
        folders: dirs.slice(0, MOST_SHOWN).map(name => ({ name, path: join(real, name), added: has(join(real, name)) })), more: Math.max(0, dirs.length - MOST_SHOWN),
      };
    },

    add(paths, { confirm = false } = {}) {
      let broad = false;
      for (const p of paths) {
        if (!isAbsolute(p)) throw new LwError('bad_input', 'That is not a full folder path.');
        try { broad ||= isBroad(realpathSync.native(p)) } catch { throw new LwError('path_blocked', `The folder "${basename(p)}" does not exist or cannot be opened.`) }
      }
      if (broad && confirm !== true) throw new LwError('needs_confirmation', 'This gives the local model a whole home folder, drive or computer, so it needs your confirmation.');
      const ids = addFolders(home, paths);
      levels.folders();
      // A whole drive or home folder always starts with every answer read.
      const start = startLevel(home);
      if (!broad && start !== 'ask_every') for (const id of ids) levels.change(id, start, { confirm: true });
      for (const source_id of ids) emit({ type: 'folder.added', actor: { kind: 'person' }, source_id });
      if (ids.length) onChange();
      return ids.length;
    },

    remove(source, { confirm = false } = {}) {
      const s = current().find(x => x.id === source);
      if (!s) throw new LwError('unknown_source', 'There is no folder with that name in the settings.');
      if (s.mail) throw new LwError('bad_input', 'Disconnect a mailbox to remove it.');
      if (confirm !== true) throw new LwError('needs_confirmation', 'Removing a folder also forgets its settings and its words, so it needs your confirmation.');
      let real = s.path;
      try { real = realpathSync.native(s.path) } catch { /* gone from the disk */ }
      removeFolder(home, source);
      forgetSource(home, { source_id: source, real_path: real });
      emit({ type: 'folder.removed', actor: { kind: 'person' }, source_id: source });
      onChange(source);
    },

    include(source, path, { confirm = false } = {}) {
      const s = current().find(x => x.id === source), at = spotter();
      if (!s || s.mail || !holds(at(s.path), at(path))) throw new LwError('bad_input', 'That folder is not inside this one.');
      if (confirm !== true) throw new LwError('needs_confirmation', 'This puts the folder under the settings of the one around it, so it needs your confirmation.');
      forgetSource(home, { real_path: path });
      emit({ type: 'folder.added', actor: { kind: 'person' }, source_id: source });
      onChange();
    },
  };
}
