/**
 * What this computer is made of, as far as it matters for choosing a model: Apple's chip, or the memory of a separate graphics card.
 * It runs only the system's own tools at fixed places, sends nothing anywhere, and reads no names or serial numbers. Anything it can't find out is left out.
 */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { APPLE_CHIPS } from './fit.ts';
import type { AppleChip, Computer } from './fit.ts';

export type Parts = Pick<Computer, 'chip' | 'card_gb'>;
const GB = 1024 ** 3;
/** Graphics built into a processor report a little memory of their own. They are no faster than the processor's memory. */
const LEAST_CARD = 3.5;

/** "Apple M3 Pro". A chip newer than our list counts as the newest plain one we know of its kind. */
export function appleChip(model: string): AppleChip | undefined {
  const m = /^Apple M(\d+)(?: (Pro|Max|Ultra))?\b/.exec(model);
  if (!m) return undefined;
  const kind = m[2] ? ` ${m[2].toLowerCase()}` : '', same = APPLE_CHIPS.filter(c => c.replace(/^m\d+/, '') === kind);
  return same.find(c => c === `m${m[1]}${kind}`) ?? same.findLast(c => Number(c.slice(1).split(' ')[0]) < Number(m[1]));
}
/** Lines of whole megabytes, from nvidia-smi. Models can use one card, so the largest counts. */
export const nvidia = (out: string): number | undefined => largest(out.split('\n').map(l => /^\s*(\d+)\s*$/.exec(l)).map(m => m ? Number(m[1]) / 1024 : 0));
/** Windows keeps each card's memory in the registry as a number such as 0x200000000. The better-known AdapterRAM stops at 4 GB. */
export const registry = (out: string): number | undefined => largest([...out.matchAll(/qwMemorySize\s+REG_QWORD\s+(0x[0-9a-f]+)/gi)].map(m => Number(m[1]) / GB));
const largest = (gb: number[]) => { const n = Math.max(0, ...gb.filter(Number.isFinite)); return n >= LEAST_CARD ? Math.round(n) : undefined };

/** What it printed, also when it ended with an error: the registry tool does so after one key it may not read. */
const run = (file: string, args: string[]) => new Promise<string>(ok => { execFile(file, args, { timeout: 4000, encoding: 'utf8', windowsHide: true, maxBuffer: 2 ** 20 }, (_e, out) => { ok(out ?? '') }).on('error', () => { ok('') }) });

const SMI = ['--query-gpu=memory.total', '--format=csv,noheader,nounits'];
export async function readHardware(platform: NodeJS.Platform = process.platform): Promise<Parts> {
  if (platform === 'darwin') { const chip = appleChip(cpus()[0]?.model ?? ''); return chip ? { chip } : {} }
  let gb: number | undefined;
  if (platform === 'win32') {
    const system = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
    gb = nvidia(await run(join(system, 'nvidia-smi.exe'), SMI))
      ?? registry(await run(join(system, 'reg.exe'), ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}', '/s', '/v', 'HardwareInformation.qwMemorySize']));
  } else if (platform === 'linux') {
    gb = nvidia(await run('/usr/bin/nvidia-smi', SMI));
    if (gb === undefined) try {
      const dir = '/sys/class/drm';
      gb = largest(readdirSync(dir).filter(d => /^card\d+$/.test(d)).map(d => { try { return Number(readFileSync(join(dir, d, 'device/mem_info_vram_total'), 'utf8')) / GB } catch { return 0 } }));
    } catch { /* not known */ }
  }
  return gb === undefined ? {} : { card_gb: gb };
}
