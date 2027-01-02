/**
 * Picks the level for a computer and a document, unless the person chose one. Both levels missed about as much in the
 * newest test, so this trades speed against how many ordinary words are hidden. The page always says what was picked and why.
 */
import { LEVELS, PAGE, SLOW } from './files.ts';
import type { Level } from './files.ts';

export interface Machine {
  phone: boolean;
  /** As the browser reports them. Some browsers report neither. */
  cores?: number; memory?: number;
  /** Seconds that Standard took for a page on this computer before. */
  pace?: number;
}
/** From this many seconds on, a document is long for this computer. */
export const LONG = 60;
export function choose({ phone, cores, memory, pace }: Machine, chars = 0): { level: Level; why: string } {
  const light = (why: string) => ({ level: 'light' as const, why });
  if (phone) return light('because this is a phone or tablet');
  if (pace !== undefined && pace > SLOW) return light('because Standard was slow on this computer before');
  if (pace === undefined && ((memory !== undefined && memory <= 4) || (cores !== undefined && cores <= 2))) return light('because this looks like a light computer');
  // The page uses up to four cores, and a first guess is better too slow than too quick.
  const guess = pace ?? LEVELS.standard.seconds / Math.min(2, Math.max(1, (cores ?? 4) / 4));
  if (chars / PAGE * guess > LONG) return light('because this document is long');
  return { level: 'standard', why: 'because this computer is quick enough for it' };
}
export function machine(n: { userAgent: string; maxTouchPoints?: number; hardwareConcurrency?: number; deviceMemory?: number }, pace?: number): Machine {
  // An iPad says it is a Mac, but a Mac has no touch screen.
  const phone = /Android|iPhone|iPad|Mobile/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && (n.maxTouchPoints ?? 0) > 1);
  return { phone, ...(n.hardwareConcurrency && { cores: n.hardwareConcurrency }), ...(n.deviceMemory && { memory: n.deviceMemory }), ...(pace && { pace }) };
}
