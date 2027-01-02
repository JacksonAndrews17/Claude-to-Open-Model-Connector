/**
 * Starting choices for what to hide, by kind of paperwork. A preset only ever adds hiding: it never
 * shows more, removes a word or changes a review level. It is a starting point, not legal compliance.
 */
import type { DetailGroup, Privacy, TaskField } from '../contract/index.ts';
import { HIDDEN_BY_DEFAULT, LwError } from '../contract/index.ts';
import type { Levels } from './levels.ts';
import { strictest } from './rules.ts';

export interface Preset {
  id: TaskField; title: string;
  /** Kinds of detail to hide. Both names are always hidden too. */
  hide: readonly DetailGroup[];
  /** Why these kinds, in one or two sentences for the person. */
  why: string;
  /** Own words worth adding. Only the person knows them. */
  words: string;
}

/** Shown wherever presets are offered. */
export const PRESET_NOTE = 'A preset is a starting point. It does not make a folder comply with any law or professional rule, and hiding still misses things.';

export const PRESETS: readonly Preset[] = [
  {
    id: 'law', title: 'Law', hide: [...HIDDEN_BY_DEFAULT, 'amounts'],
    why: 'Hides amounts too, because a settlement or price can point to one case. Dates stay visible so Claude can work with deadlines.',
    words: 'clients, the other side, matter names, and a judge or place that would give the case away',
  },
  {
    id: 'accounting', title: 'Accounting', hide: HIDDEN_BY_DEFAULT,
    why: 'Keeps dates and amounts visible, because most accounting work is about them.',
    words: 'client businesses, trading names, owners, staff and the banks they use',
  },
  {
    id: 'health', title: 'Health', hide: [...HIDDEN_BY_DEFAULT, 'dates'],
    why: 'Hides dates too, because an appointment or admission date can point to one person. Tasks about dates will return labels instead.',
    words: 'patients and their nicknames, relatives, carers, clinics and rare conditions',
  },
  {
    id: 'home', title: 'Home paperwork', hide: HIDDEN_BY_DEFAULT,
    why: 'Keeps dates and amounts visible, so Claude can help with bills and renewals.',
    words: 'family names and nicknames, your street, schools and employers',
  },
];

/** The choices after a preset: the stricter of the two on every point, own words kept. */
export const withPreset = (now: Privacy, p: Preset): Privacy =>
  strictest(now, { ...now, folder_name: 'hidden', file_names: 'hidden', codes: 'hidden', hide: [...p.hide] });

/** Needs no confirmation, because it can only hide more. */
export function applyPreset(levels: Pick<Levels, 'privacy' | 'changePrivacy'>, source: string, id: string): void {
  const p = PRESETS.find(x => x.id === id);
  if (!p) throw new LwError('bad_input', 'There is no preset with that name.');
  const { folder_name, file_names, codes, hide } = withPreset(levels.privacy(source), p);
  levels.changePrivacy(source, { folder_name, file_names, codes, hide });
}
