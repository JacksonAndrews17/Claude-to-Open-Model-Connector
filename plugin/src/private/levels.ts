/**
 * Which approval level each private folder really has. The settings file can only ask for a
 * looser level; it takes effect once the person confirms it on the local page.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { APPROVAL_LEVELS, LwError } from '../contract/index.ts';
import type { ApprovalLevel, Config, Mode, NewEvent, Privacy, SourceConfig } from '../contract/index.ts';
import { folderProblem, holds, isBroad, loadConfig, spotter } from '../core/config.ts';
import { confirmSource, readConfirmed } from '../core/confirm.ts';
import { configPath, replaceFile } from '../core/home.ts';
import { readEverywhere, writeEverywhere } from './everywhere.ts';
import { looser, samePrivacy, STANDARD, strictest, tidy } from './rules.ts';

const rank = (l: ApprovalLevel) => APPROVAL_LEVELS.indexOf(l);
const stricter = (a: ApprovalLevel, b: ApprovalLevel) => rank(a) <= rank(b) ? a : b;
/** `bypass` never comes from a file. It exists only in memory, with an end time. */
const lasting = (l: ApprovalLevel): ApprovalLevel => l === 'bypass' ? 'ask_every' : l;
export const MAX_BYPASS_MINUTES = 480;
export const MAX_WORDS = 200, MAX_EVERYWHERE = 1000;

export interface FolderLevel { source: string; path: string; mode: Mode; level: ApprovalLevel; bypass_ends_at?: string; asked_for?: { mode: Mode; level: ApprovalLevel }; /** This folder's own choices. */ privacy: Privacy; privacy_file_looser: boolean; /** The id of the nearest folder this one sits inside. */ inside?: string }
export interface Levels {
  /** The level in force now. Anything unclear counts as `ask_every`. */
  of(source: string): ApprovalLevel;
  /** What Claude may see of a private folder now, with the words that come from elsewhere: those for every folder, and those of a folder around it. If the settings cannot be read, names are hidden and the last known words still are. */
  privacy(source: string): Privacy;
  /** Words hidden in every private folder. */
  everywhere(): string[];
  changeEverywhere(words: string[], o?: { confirm?: boolean }): void;
  changePrivacy(source: string, change: Partial<Privacy>, o?: { confirm?: boolean }): void;
  folders(): FolderLevel[];
  change(source: string, to: ApprovalLevel, o?: { confirm?: boolean; minutes?: number }): void;
  setMode(source: string, to: Mode, o?: { confirm?: boolean }): void;
  close(): void;
}

export function createLevels(o: { home: string; emit: (e: NewEvent) => void; now?: () => Date; onChange?: (source: string) => void }): Levels {
  const { home, emit, now = () => new Date() } = o;
  const lastPrivacy = new Map<string, Privacy>();
  const bypass = new Map<string, { root: string; ends: number; timer: NodeJS.Timeout }>();

  /** Words in the settings file count at once. They are then remembered, so a later edit cannot quietly drop them. */
  function everywhere(config?: Config): string[] {
    const agreed = readEverywhere(home);
    if (!config) return agreed;
    const all = tidy({ ...STANDARD, words: [...agreed, ...config.words_everywhere] }).words;
    if (all.length !== agreed.length) writeEverywhere(home, all);
    return all;
  }

  function look(src: SourceConfig, config: Config = loadConfig(home), at = spotter(), everyone = everywhere(config)) {
    // Folders around this one, the nearest first.
    const around = config.sources.filter(o => o.id !== src.id && o.mode === 'private' && holds(at(o.path), at(src.path)))
      .sort((a, b) => at(b.path).real.length - at(a.path).real.length);
    const own = lookAlone(src, around.length > 0);
    const known = readConfirmed(home), outer = around.flatMap(o => [...o.privacy?.words ?? [], ...known.find(c => c.source_id === o.id && c.real_path === at(o.path).real)?.privacy?.words ?? []]);
    const effective = tidy({ ...own.privacy, words: [...own.privacy.words, ...outer, ...everyone] });
    lastPrivacy.set(src.id, effective);
    return { ...own, effective, ...(around[0] && { inside: around[0].id }) };
  }

  /** `remember` writes down even an untouched folder, so that taking it out of the settings file cannot put its files under the rules of the folder around it. */
  function lookAlone(src: SourceConfig, remember: boolean) {
    let root: string | undefined;
    try { root = realpathSync.native(src.path) } catch { /* not there now: nothing is confirmed for it */ }
    // The path counts too: giving a folder a new id in the settings file must not lose the words.
    const known = readConfirmed(home).filter(x => x.source_id === src.id || x.real_path === (root ?? src.path));
    const c = root === undefined ? undefined : known.find(x => x.source_id === src.id && x.real_path === root);
    const asked = src.approval_level, agreed: ApprovalLevel = c?.mode === 'private' ? lasting(c.approval_level) : 'ask_every';
    const base = stricter(lasting(asked), agreed);
    // An open folder made private, or one that moved or is missing, starts from the standard choices but keeps the person's own words.
    const agreedTo = c?.mode === 'private' ? c.privacy ?? STANDARD : known.reduce((p, x) => strictest(p, x.privacy ?? STANDARD), STANDARD);
    const wanted = src.privacy ?? STANDARD, privacy = strictest(wanted, agreedTo);
    // A stricter setting in the file is taken at once and for good, so a later edit cannot quietly undo it.
    if (root && src.mode === 'private' && (c ? c.mode === 'open' || rank(base) < rank(c.approval_level) || !samePrivacy(privacy, agreedTo) : remember || !samePrivacy(privacy, STANDARD))) {
      confirmSource(home, { ...src, approval_level: base, privacy }, root, now());
      if (c?.mode === 'open') emit({ type: 'gate.mode_changed', actor: { kind: 'server' }, source_id: src.id, mode: 'private' });
    }
    return { root, base, openAgreed: c?.mode === 'open', privacy, fileLooser: looser(privacy, wanted) };
  }

  function end(source: string, base: ApprovalLevel, actor: 'person' | 'server') {
    const b = bypass.get(source);
    if (!b) return;
    clearTimeout(b.timer); bypass.delete(source);
    emit({ type: 'gate.level_changed', actor: { kind: actor }, source_id: source, from: 'bypass', to: base });
  }

  /** The bypass on this folder, if it is still running and still about this same folder on disk. */
  function active(src: SourceConfig, root: string | undefined, base: ApprovalLevel) {
    const b = bypass.get(src.id);
    if (b && (src.mode !== 'private' || b.root !== root || now().getTime() >= b.ends)) { end(src.id, base, 'server'); return undefined }
    return b;
  }

  const find = (id: string) => {
    const s = loadConfig(home).sources.find(x => x.id === id);
    if (!s) throw new LwError('unknown_source', 'There is no folder with that name in the settings.');
    return s;
  };

  function save(id: string, change: Partial<SourceConfig>) { rewrite(raw => { Object.assign(raw.sources.find(s => s.id === id)!, change) }) }
  function rewrite(edit: (raw: { sources: SourceConfig[]; words_everywhere?: string[] }) => void) {
    const path = configPath(home), raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as Parameters<typeof edit>[0];
    edit(raw);
    const tmp = `${path}.${randomUUID()}.tmp`;
    try { writeFileSync(tmp, JSON.stringify(raw, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); replaceFile(tmp, path) }
    finally { rmSync(tmp, { force: true }) }
  }

  const view = (src: SourceConfig, ...shared: [Config?, ReturnType<typeof spotter>?, string[]?]): FolderLevel => {
    const { root, base, openAgreed, privacy, fileLooser, inside } = look(src, ...shared), b = active(src, root, base);
    const base_ = { source: src.id, path: src.path, privacy, privacy_file_looser: src.mode === 'private' && fileLooser, ...(inside && { inside }) };
    if (src.mode === 'open') return openAgreed ? { ...base_, mode: 'open', level: base } : { ...base_, mode: 'private', level: 'ask_every', asked_for: { mode: 'open', level: src.approval_level } };
    return {
      ...base_, mode: 'private', level: b ? 'bypass' : base, ...(b && { bypass_ends_at: new Date(b.ends).toISOString() }),
      // `bypass` in the file is ignored outright, so there is nothing to confirm.
      ...(rank(lasting(src.approval_level)) > rank(base) && { asked_for: { mode: 'private' as const, level: src.approval_level } }),
    };
  };

  return {
    of(id) { try { return view(find(id)).level } catch { return 'ask_every' } },
    privacy(id) {
      try { return look(find(id)).effective } catch { return strictest({ ...STANDARD, words: everywhere() }, lastPrivacy.get(id) ?? STANDARD) }
    },
    everywhere() { try { return everywhere(loadConfig(home)) } catch { return everywhere() } },
    changeEverywhere(words, { confirm = false } = {}) {
      const config = loadConfig(home), from = { ...STANDARD, words: everywhere(config) }, to = tidy({ ...STANDARD, words });
      if (to.words.length > MAX_EVERYWHERE) throw new LwError('bad_input', `You can hide up to ${MAX_EVERYWHERE} words in every folder.`);
      if (samePrivacy(from, to)) return;
      if (looser(from, to) && confirm !== true) throw new LwError('needs_confirmation', 'This shows Claude more, so it needs your confirmation.');
      rewrite(raw => { raw.words_everywhere = to.words });
      writeEverywhere(home, to.words);
      for (const s of config.sources) if (s.mode === 'private') {
        emit({ type: 'gate.privacy_changed', actor: { kind: 'person' }, source_id: s.id, setting: 'hide' });
        o.onChange?.(s.id);
      }
    },
    changePrivacy(id, change, { confirm = false } = {}) {
      const src = find(id), { root, base, privacy: from } = look(src);
      if (src.mode !== 'private') throw new LwError('bad_input', 'This folder is open, so these settings do nothing. Make it private first.');
      if (!root) throw new LwError('path_blocked', 'This folder could not be found on this computer.');
      const to = tidy({ ...from, ...change });
      if (to.words.length > Math.max(MAX_WORDS, from.words.length)) throw new LwError('bad_input', `You can hide up to ${MAX_WORDS} of your own words.`);
      if (samePrivacy(from, to)) return;
      if (looser(from, to) && confirm !== true) throw new LwError('needs_confirmation', 'This shows Claude more, so it needs your confirmation.');
      // Written before it is agreed: until both are done, the stricter of the two is in force.
      save(id, { privacy: to });
      confirmSource(home, { ...src, approval_level: base, privacy: to }, root, now(), { dropWords: true });
      const same = { folder_name: from.folder_name === to.folder_name, file_names: from.file_names === to.file_names, hide: samePrivacy({ ...from, folder_name: to.folder_name, file_names: to.file_names }, to) };
      for (const setting of ['folder_name', 'file_names', 'hide'] as const) if (!same[setting]) emit({ type: 'gate.privacy_changed', actor: { kind: 'person' }, source_id: id, setting });
      o.onChange?.(id);
    },
    folders() { const config = loadConfig(home), at = spotter(), every = everywhere(config); return config.sources.map(s => view(s, config, at, every)) },

    change(id, to, { confirm = false, minutes } = {}) {
      const src = find(id), { root, base, privacy } = look(src);
      if (src.mode !== 'private') throw new LwError('bad_input', 'This folder is open, so it has no approval level. Make it private first.');
      if (!root) throw new LwError('path_blocked', 'This folder could not be found on this computer.');
      const from = active(src, root, base) ? 'bypass' as const : base;
      // Compared with the lasting level too: going from a short bypass to `auto` is stricter now but looser afterwards.
      if (rank(to) > rank(base) && confirm !== true) throw new LwError('needs_confirmation', 'This level checks less, so it needs your confirmation.');
      if (to === 'bypass') {
        if (isBroad(root)) throw new LwError('bad_input', 'Bypass is for a folder of invented files, so it cannot be used on a whole home folder, drive or computer.');
        const m = minutes ?? loadConfig(home).approval.bypass_minutes;
        if (!Number.isInteger(m) || m < 1 || m > MAX_BYPASS_MINUTES) throw new LwError('bad_input', 'Choose between 1 minute and 8 hours.');
        clearTimeout(bypass.get(id)?.timer);
        const ends = now().getTime() + m * 60_000;
        const timer = setTimeout(() => end(id, base, 'server'), m * 60_000);
        timer.unref();
        bypass.set(id, { root, ends, timer });
        emit({ type: 'gate.level_changed', actor: { kind: 'person' }, source_id: id, from, to, ends_at: new Date(ends).toISOString() });
      } else {
        // Confirmed first when stricter, written first when looser: a crash in between leaves the stricter one.
        const agree = () => confirmSource(home, { ...src, approval_level: to, privacy }, root, now()), write = () => save(id, { approval_level: to });
        if (rank(to) > rank(base)) { write(); agree() } else { agree(); write() }
        const b = bypass.get(id);
        if (b) { clearTimeout(b.timer); bypass.delete(id) }
        if (from !== to) emit({ type: 'gate.level_changed', actor: { kind: 'person' }, source_id: id, from, to });
      }
      o.onChange?.(id);
    },

    setMode(id, to, { confirm = false } = {}) {
      const src = find(id), { root, base, openAgreed, privacy } = look(src);
      if (!root) throw new LwError('path_blocked', 'This folder could not be found on this computer.');
      if (to === 'open') {
        if (src.mode === 'open' && openAgreed) return;
        const config = loadConfig(home), at = spotter(), problem = folderProblem(src.path, home, config.output_folder, 'open');
        if (problem) throw new LwError('bad_input', `This folder cannot be open, because it ${problem}.`);
        if (config.sources.some(x => x.id !== id && holds(at(src.path), at(x.path)))) throw new LwError('bad_input', 'Another of your folders is inside this one, so this one has to stay private.');
        if (confirm !== true) throw new LwError('needs_confirmation', 'An open folder sends full results and real file names to Claude, so it needs your confirmation.');
        end(id, base, 'person');
        const kept = strictest(STANDARD, privacy);
        save(id, { mode: 'open', approval_level: 'ask_every', privacy: kept });
        confirmSource(home, { ...src, mode: 'open', approval_level: 'ask_every', privacy: kept }, root, now());
        emit({ type: 'gate.mode_changed', actor: { kind: 'person' }, source_id: id, mode: 'open' });
      } else {
        if (src.mode === 'private') return;
        const kept = strictest(STANDARD, privacy);
        confirmSource(home, { ...src, mode: 'private', approval_level: 'ask_every', privacy: kept }, root, now());
        save(id, { mode: 'private', approval_level: 'ask_every', privacy: kept });
        // Turning down an open folder that nobody had agreed to changes nothing: it was private all along.
        if (openAgreed) emit({ type: 'gate.mode_changed', actor: { kind: 'person' }, source_id: id, mode: 'private' });
      }
      o.onChange?.(id);
    },
    close() { for (const b of bypass.values()) clearTimeout(b.timer); bypass.clear() },
  };
}
