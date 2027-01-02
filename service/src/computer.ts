/**
 * The few facts about a computer that choosing a model needs, as the exact text the person sees before it goes to Claude.
 * The page writes this text and the server reads it back, so nothing can travel that isn't on the screen. Every value comes from a short list,
 * which keeps one computer looking like many others. No browser, screen, serial number or full name of a graphics card.
 */
import { CHECKED } from '../../src/guide/catalog.ts';
import { APPLE_CHIPS } from '../../src/guide/fit.ts';
import type { AppleChip, Computer } from '../../src/guide/fit.ts';
import { offersFor } from '../../src/guide/offers.ts';

export const MEMORY = [4, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512] as const;
export const CARD = [4, 6, 8, 10, 12, 16, 20, 24, 32, 48, 96] as const;
export const FREE = [5, 10, 25, 50, 100, 250, 500] as const;
export const SYSTEMS = { mac: 'Mac', windows: 'Windows computer', other: 'Linux or another computer' } as const;
/** "m3 pro" as Apple writes it. */
export const chipName = (c: AppleChip): string => `Apple ${c.replace(/\b[a-z]/g, l => l.toUpperCase())}`;

export const write = (c: Computer): string => [
  `Computer: ${SYSTEMS[c.system]}`, c.chip && `Chip: ${chipName(c.chip)}`, `Memory: ${c.memory_gb} GB`,
  c.card_gb && `Graphics card memory: ${c.card_gb} GB`, c.free_gb && `Free space: about ${c.free_gb} GB`,
].filter(Boolean).join('\n');
/** Undefined for anything that `write` would not have written from these lists, such as a document's lines. */
export function readBack(text: string): Computer | undefined {
  const get = (name: string) => new RegExp(`^${name}: (?:about )?(.+?)(?: GB)?$`, 'm').exec(text)?.[1];
  const from = <T extends number>(list: readonly T[], name: string) => list.find(n => String(n) === get(name));
  const system = (Object.keys(SYSTEMS) as Computer['system'][]).find(k => SYSTEMS[k] === get('Computer')), memory_gb = from(MEMORY, 'Memory');
  const chip = APPLE_CHIPS.find(c => chipName(c) === get('Chip')), card_gb = from(CARD, 'Graphics card memory'), free_gb = from(FREE, 'Free space');
  if (!system || !memory_gb) return;
  const c: Computer = { system, memory_gb, ...(chip && { chip }), ...(card_gb && { card_gb }), ...(free_gb && { free_gb }) };
  return write(c) === text ? c : undefined;
}

/** What Claude gets: the same suggestions the desktop app makes for such a computer. */
export const advice = (c: Computer) => ({
  computer: write(c),
  suggestions: offersFor(c, () => false).filter(o => o.suggested).map(({ name, title, maker, gb, about, speed, license, room, note }) => ({
    name, title, maker, download_gb: gb, about, speed, license, ...((note || !room) && { note: [note, !room && 'There isn\'t enough free space for it now.'].filter(Boolean).join(' ') }),
  })),
  note: `These come from fixed rules and a list checked on ${CHECKED}. Speeds are estimates. Explain each in a few plain words: why it suits this computer, its size, its speed, its license, and whether Halfdoor tested it. None is the default, so let the user pick, and say which you would take and why if they ask. Any other model in Ollama's library works too. To use one on their own files they need the free Halfdoor app for their computer, from https://halfdoor.app. It looks at the computer itself, makes the same kind of suggestions, and downloads a model only after they choose it. Running a model needs no Halfdoor at all: Ollama or LM Studio alone can do that.`,
});
