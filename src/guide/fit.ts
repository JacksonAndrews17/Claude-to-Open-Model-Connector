/**
 * Which models suit a computer. Plain rules over the list in catalog.ts, the same for the desktop app and Halfdoor online, so nothing here may need Node.
 * Everything it gives is advice. A person can pick any of them, or any other model.
 */
import { MODELS, tested } from './catalog.ts';
import type { Model } from './catalog.ts';

export const APPLE_CHIPS = ['m1', 'm1 pro', 'm1 max', 'm1 ultra', 'm2', 'm2 pro', 'm2 max', 'm2 ultra', 'm3', 'm3 pro', 'm3 max', 'm3 ultra', 'm4', 'm4 pro', 'm4 max', 'm5', 'm5 pro', 'm5 max', 'm5 ultra', 'm6'] as const;
export type AppleChip = typeof APPLE_CHIPS[number];
export interface Computer {
  system: 'mac' | 'windows' | 'other'; memory_gb: number;
  /** A Mac with Apple's own chip. Left out on other computers and when it isn't known. */
  chip?: AppleChip;
  /** Memory of a separate graphics card, in GB. */
  card_gb?: number;
  free_gb?: number;
}
export type Fit = 'comfortable' | 'tight' | 'too_large';
export type Pace = 'quick' | 'steady' | 'slow';
export interface Judged { model: Model; fit: Fit; /** On the graphics card, or in the computer's own memory. */ on: 'card' | 'memory'; words: number; pace: Pace; room: boolean }
export interface Suggestion extends Judged { role: 'match' | 'stronger' | 'patient' | 'other' | 'faster' | 'smallest'; why: string }

/** GB a second that each chip can read from memory, which is what limits writing speed. From Apple, with the lower figure where a chip has two. */
const READS: Record<AppleChip, number> = { m1: 68, 'm1 pro': 200, 'm1 max': 400, 'm1 ultra': 800, m2: 100, 'm2 pro': 200, 'm2 max': 400, 'm2 ultra': 800, m3: 100, 'm3 pro': 150, 'm3 max': 300, 'm3 ultra': 800, m4: 120, 'm4 pro': 273, 'm4 max': 410, m5: 153, 'm5 pro': 307, 'm5 max': 460, 'm5 ultra': 1200, m6: 153 };
/** For a graphics card only its memory is known, so this is the slow end of common cards with that much. */
const cardReads = (gb: number) => gb >= 30 ? 570 : gb >= 20 ? 450 : gb >= 9 ? 280 : gb >= 7.5 ? 220 : 150;
/** Two ordinary memory modules in a PC. */
const PC_READS = 50;
/** The share of that speed seen in practice: 10 computers in the table at llamaperf.com/best/local-llm, read 2027-01-01, gave 0.69 to 0.83. */
const SHARE = 0.7;
/** A model that uses part of itself at a time still reads about twice that part. Same table: 3 to 5 times as quick as a full one of its size. */
const PART_COST = 2.2;
const WORDS_PER_TOKEN = 0.75;

const applesOwn = (c: Computer) => c.system === 'mac' && c.chip !== undefined;
/** Besides its download size, a model needs room for what it is reading, and the extra privacy check takes about 1 GB. The three we measured took 2.4 to 4.4 GB more than their size. */
export const needs = (m: Model): number => m.used ?? m.gb * 1.05 + 3;
/** Left for the system, Claude and a browser. */
const others = (gb: number) => Math.min(7, gb * 0.45);
/** A Mac lets models use about two thirds of its memory, or three quarters from about 40 GB. */
const most = (c: Computer) => c.memory_gb * (applesOwn(c) ? (c.memory_gb > 36 ? 0.75 : 0.67) : 0.8);

export function judge(model: Model, c: Computer): Judged {
  const onCard = c.card_gb !== undefined && model.gb + 1 <= c.card_gb - 0.5;
  const need = needs(model);
  const fit: Fit = onCard ? (model.gb + 1 <= c.card_gb! * 0.95 ? 'comfortable' : 'tight')
    : need <= Math.min(c.memory_gb - others(c.memory_gb), most(c)) ? 'comfortable' : need <= most(c) ? 'tight' : 'too_large';
  const reads = onCard ? cardReads(c.card_gb!) : applesOwn(c) ? READS[c.chip!] : PC_READS;
  const size = model.part ? Math.min(model.gb, model.part[0] / model.part[1] * model.gb * PART_COST) : model.gb;
  const words = SHARE * reads / size * WORDS_PER_TOKEN;
  return { model, fit, on: onCard ? 'card' : 'memory', words, pace: words >= 15 ? 'quick' : words >= 5 ? 'steady' : 'slow', room: c.free_gb === undefined || c.free_gb >= model.gb + 2 };
}

/** An estimate, so it is rounded roughly. */
export const roughly = (words: number): number => words >= 100 ? 100 : words >= 20 ? Math.round(words / 10) * 10 : words >= 10 ? Math.round(words / 5) * 5 : Math.max(1, Math.round(words));
export const speedText = (j: Pick<Judged, 'words' | 'pace'>): string => `${{ quick: 'Quick', steady: 'Steady', slow: 'Slow' }[j.pace]}: writes about ${roughly(j.words)}${j.words >= 100 ? ' or more' : ''} word${roughly(j.words) === 1 ? '' : 's'} a second (our estimate).`;

const WHY: Record<Suggestion['role'], string> = {
  match: 'The strongest on our list that should fit well and keep a good pace here.',
  stronger: 'Stronger, but a tight fit. Close other programs while it works.',
  patient: 'Stronger, but slow here. Better for a few files than for many.',
  other: 'About as strong, from another maker.',
  faster: 'Lighter and quicker, and likely to make more mistakes.',
  smallest: 'This computer has little memory for a model. This is one of the smallest, and it may still be slow or stop.',
};
/** Slower than this, a folder of files takes too long to be worth suggesting. */
const TOO_SLOW = 2;

/** Two to four models from at least two makers, the best match first. Fewer, or none, only if the free disk space leaves no more. */
export function suggest(c: Computer): Suggestion[] {
  const all = MODELS.map(m => judge(m, c)).filter(j => j.room);
  const can = all.filter(j => !j.model.second && j.fit !== 'too_large' && j.words >= TOO_SLOW);
  const out: Suggestion[] = [];
  const makers = () => new Set(out.map(s => s.model.maker));
  const add = (role: Suggestion['role'], from: Judged[]) => { const free = from.filter(j => !out.some(s => s.model === j.model)), j = free.find(x => !makers().has(x.model.maker)) ?? free[0]; if (j) out.push({ ...j, role, why: WHY[role] }) };
  /** Strongest first. Between equals, one we have tested, then the quicker one. */
  const strongest = (a: Judged, b: Judged) => b.model.level - a.model.level || Number(!!tested(b.model.name)) - Number(!!tested(a.model.name)) || b.words - a.words;

  const fits = can.filter(j => j.fit === 'comfortable').sort(strongest), brisk = fits.filter(j => j.pace !== 'slow'), easy = brisk.length ? brisk : fits, top = easy[0];
  const small = all.filter(j => !j.model.second).sort((a, b) => needs(a.model) - needs(b.model));
  if (!top) {
    add('smallest', small); add('smallest', small);
    return out;
  }
  add('match', [top]);
  const level = top.model.level, harder = can.filter(j => !easy.includes(j) && j.model.level > level).sort(strongest), best = harder.filter(j => j.model.level === harder[0]!.model.level);
  // Only the strongest level, so that a new maker never beats a better model.
  if (best.length) add(best[0]!.fit === 'tight' ? 'stronger' : 'patient', best.filter(j => j.fit === best[0]!.fit));
  add('other', easy.filter(j => j.model.maker !== top.model.maker && level - j.model.level <= 1));
  add('faster', easy.filter(j => j.model.level < level && level - j.model.level <= 3 && j.words >= top.words * 1.3)); // Much weaker isn't a fair swap for speed.
  if (makers().size < 2) add('faster', easy.filter(j => j.model.maker !== top.model.maker));
  // A small graphics card in a computer with little memory can hold one model and no other.
  if (makers().size < 2) add('smallest', small);
  return out;
}

/** What to say before someone downloads it here, if there is anything to say. Advice: nothing is refused. */
export function memoryNote(j: Judged, c: Computer, best: string | undefined): string | undefined {
  if (j.fit === 'comfortable') return undefined;
  const has = `This computer has ${Math.round(c.memory_gb)} GB of memory, and ${j.model.title} ${j.model.used ? `used up to ${j.model.used} GB in our tests` : `needs about ${Math.round(needs(j.model))} GB, by our estimate`}.`;
  const instead = best && best !== j.model.name ? ` ${MODELS.find(m => m.name === best)?.title ?? best} is the better choice here.` : '';
  if (j.fit === 'tight') return `${has} That leaves little for other programs, so close them while it works.${instead}`;
  return `${has} That is probably too little, so it may be very slow or stop.${instead}`;
}

/** A model's name as Ollama writes it: from its own library, from a person's page there, or from Hugging Face. Never one that runs on someone else's computer. */
export const NAME = /^(?:hf\.co\/)?(?:\w[\w.-]*\/)?\w[\w.-]*(?::\w[\w.-]*)?$/;
export const canDownload = (name: string): boolean => // A dot before the first slash is another website's address.
  name.length <= 200 && NAME.test(name) && !/[:-]cloud$/i.test(name) && !(/^[^/]*\./.test(name) && name.includes('/') && !name.startsWith('hf.co/'));
