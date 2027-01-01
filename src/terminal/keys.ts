/** What each key does, and what changes when new answers arrive. Pure, so that the rules about approving can be tested without a terminal. */
import type { Frame, Item, Mode } from './layout.ts';

/** A key held down, or pressed twice, must not decide about the answer that comes next. */
export const SETTLE_MS = 400;
export type Key = 'a' | 'r' | 'n' | 'p' | 'c' | 'h' | 'w' | 'q' | 'space' | 'up' | 'down' | 'back';
export type Todo = 'approve' | 'reject' | 'source' | 'window' | 'quit';

export interface Ui {
  items: Item[]; /** The answer on screen. Kept as an object, so that what is approved is exactly what was drawn. */ item?: Item;
  mode: Mode; at: number; seen: boolean; notice: string; /** When this answer came up. */ since: number; /** A decision is on its way. */ busy: boolean;
}
export const begin = (): Ui => ({ items: [], mode: 'answer', at: 0, seen: false, notice: '', since: 0, busy: false });
const show = (ui: Ui, item: Item | undefined, now: number, notice = ''): Ui => ({ ...ui, item, mode: 'answer', at: 0, seen: false, since: now, notice });
const alike = (a: Item, b: Item) => a.hash === b.hash && a.text === b.text && a.file === b.file && a.part === b.part && a.expires_at === b.expires_at
  && JSON.stringify([a.flags, a.hidden, a.left_visible]) === JSON.stringify([b.flags, b.hidden, b.left_visible]);

/** News from the program. The answer on screen stays there while it waits. If it changed, it has to be read again. */
export function arrived(ui: Ui, fresh: Item[], now: number): Ui {
  const was = ui.item, items = was ? fresh.map(i => i.key === was.key && alike(i, was) ? was : i) : fresh;
  const next = { ...ui, items };
  if (!was) return fresh.length ? show(next, items[0], now) : next;
  const still = items.find(i => i.key === was.key);
  if (still === was) return next;
  if (still) return still.hash === was.hash && still.text === was.text ? { ...next, item: still } : show(next, still, now, 'This answer just changed. Read it again before you decide.');
  // The next one in line after the one that went, or the first.
  const later = ui.items.slice(ui.items.findIndex(i => i.key === was.key) + 1).map(i => i.key);
  return show(next, items.find(i => later.includes(i.key)) ?? items[0], now, ui.notice);
}

/** Call it once a frame is on screen. */
export const shown = (ui: Ui, f: Frame): Ui => ({ ...ui, at: f.at, seen: ui.seen || f.end });

export function press(ui: Ui, key: Key, now: number, f: Frame): { ui: Ui; todo?: Todo } {
  if (key === 'q') return { ui, todo: 'quit' };
  if (key === 'w') return { ui: { ...ui, notice: 'The Halfdoor window is opening. You can edit there, and this list keeps up by itself.' }, todo: 'window' };
  const i = ui.item;
  if (!i || ui.busy || now - ui.since < SETTLE_MS) return { ui };
  const calm = { ...ui, notice: '' }, say = (notice: string) => ({ ui: { ...ui, notice } });
  const where = ui.items.findIndex(x => x.key === i.key);
  const turn = (mode: Mode): Ui => ({ ...calm, mode: ui.mode === mode ? 'answer' : mode, at: 0 });
  switch (key) {
    case 'space': return { ui: { ...calm, at: Math.min(f.last, f.at + Math.max(1, f.page - 1)) } }; // One line stays, to keep the place.
    case 'down': return { ui: { ...calm, at: Math.min(f.last, f.at + 1) } };
    case 'up': return { ui: { ...calm, at: Math.max(0, f.at - 1) } };
    case 'back': return { ui: { ...calm, at: Math.max(0, f.at - Math.max(1, f.page - 1)) } };
    case 'n': case 'p': {
      const to = ui.items[where + (key === 'n' ? 1 : -1)];
      return to ? { ui: show(ui, to, now) } : say(key === 'n' ? 'This is the last one.' : 'This is the first one.');
    }
    case 'h': return { ui: turn('hidden') };
    case 'c': return ui.mode === 'compare' ? { ui: turn('compare') } : { ui: turn('compare'), todo: 'source' };
    case 'r': return { ui: { ...calm, busy: true }, todo: 'reject' };
    case 'a':
      if (ui.mode !== 'answer') return say('Go back to the answer first, so you see what you approve.');
      if (!ui.seen) return say('Read to the end first. Press space.');
      return { ui: { ...calm, busy: true }, todo: 'approve' };
  }
}

const SEQUENCES: Record<string, Key> = {
  ' ': 'space', '\x1b[A': 'up', '\x1bOA': 'up', '\x1b[B': 'down', '\x1bOB': 'down', '\x1b[6~': 'space', '\x1b[5~': 'back', '\x1b[C': 'n', '\x1bOC': 'n', '\x1b[D': 'p', '\x1bOD': 'p', '\x03': 'q', '\x04': 'q',
};
/** One key press, as the terminal sends it. Pasted text is no key press, so an "a" in it approves nothing. */
export function keyOf(data: string): Key | undefined {
  if (data.includes('\x03')) return 'q';
  const own = Object.hasOwn(SEQUENCES, data) ? SEQUENCES[data] : undefined;
  return own ?? (/^[arnpchwq]$/i.test(data) ? data.toLowerCase() as Key : undefined);
}
