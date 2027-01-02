/** Looks after the worker that runs the small models. Everything runs in this browser. */
import { around } from '../src/lines.ts';
import { PAGE, START, totalOf } from '../src/files.ts';
import type { Level } from '../src/files.ts';
import type { Mark } from '../../src/private/specialist.ts';

type Note = { id?: number; loaded?: number; done?: number; error?: string; scores?: number[][]; marks?: Mark[][]; ms?: number };
export class Stopped extends Error {}
/** Lines read at a time. After each lot the page can change its mind, and what was read is kept. */
const LOT = 160;

/** Whether this browser can use a real graphics chip with room for the strong level. Asks the browser only, and downloads nothing. */
export async function graphicsChip(): Promise<boolean> {
  type Chip = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean }; limits: { maxBufferSize: number; maxStorageBufferBindingSize: number } };
  const gpu = (navigator as { gpu?: { requestAdapter(o: object): Promise<Chip | null> } }).gpu;
  const chip = await gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  return !!chip && !chip.isFallbackAdapter && !chip.info?.isFallbackAdapter && Math.min(chip.limits.maxBufferSize, chip.limits.maxStorageBufferBindingSize) >= 2 ** 27;
}

export class Helper {
  /** How far the download has got, from 0 to 1. */
  onload: (done: number) => void = () => {};
  /** This browser has not finished the download before. */
  first = true;
  #worker: Worker | undefined; #waits = new Map<number, { yes: (n: Note) => void; no: (e: Error) => void; step?: (done: number) => void }>(); #n = 0;
  #level: Level = START; #read = { ms: 0, chars: 0 };
  /** Seconds this computer takes to read a page of 3,000 characters at this level, or undefined before it has read enough to tell. */
  get pace(): number | undefined { const { ms, chars } = this.#read; return chars < PAGE / 3 ? undefined : ms / chars * PAGE / 1000 }
  get level(): Level { return this.#level }
  /** Changes the finding model. Call start() again afterwards. What was downloaded and the lines' scores are kept. */
  use(level: Level): void { if (level !== this.#level) { this.stop(); this.#level = level; this.first = true; this.#read = { ms: 0, chars: 0 } } }
  /** Scores by question and line, so that choosing fewer pages or trying again costs nothing twice. */
  #scores = new Map<string, number>();

  async kept(): Promise<boolean> { try { return localStorage.getItem(`model-${this.#level}`) === 'kept' && (await caches.keys()).length > 0 } catch { return false } }
  #ask(message: object, step?: (done: number) => void): Promise<Note> {
    if (!this.#worker) {
      const w = this.#worker = new Worker('/models.js', { type: 'module' });
      w.onerror = e => this.#fail(new Error(e.message || 'The worker stopped.'));
      w.onmessage = ({ data }: MessageEvent<Note>) => {
        if (data.loaded !== undefined) this.onload(Math.min(1, data.loaded / totalOf(this.#level)));
        if (data.id === undefined) return;
        const wait = this.#waits.get(data.id);
        if (data.done !== undefined) return wait?.step?.(data.done);
        this.#waits.delete(data.id);
        if (data.error) wait?.no(new Error(data.error)); else wait?.yes(data);
      };
    }
    return new Promise((yes, no) => { this.#waits.set(++this.#n, { yes, no, ...(step && { step }) }); this.#worker!.postMessage({ ...message, id: this.#n }) });
  }
  #fail(e: Error) { this.#worker?.terminate(); this.#worker = undefined; const all = [...this.#waits.values()]; this.#waits.clear(); for (const w of all) w.no(e) }

  /** Ready when the lines can be found. The larger part, which finds private details, goes on loading. */
  async start(): Promise<void> {
    this.first = !await this.kept();
    void navigator.storage?.persist?.();
    const level = this.#level, all = this.#ask({ start: 'details', level: this.#level });
    all.then(() => { try { localStorage.setItem(`model-${level}`, 'kept') } catch {} }, () => {});
    await this.#ask({ start: 'ranker', level: this.#level });
  }
  /** Ready when private details can be found too. */
  async details(): Promise<void> { await this.#ask({ start: 'details', level: this.#level }) }
  /** One row for each thing asked, with a score for each line. */
  async rank(asks: readonly string[], lines: readonly string[], step: (done: number) => void = () => {}, going: () => boolean = () => true): Promise<number[][]> {
    const texts = lines.map((_, i) => around(lines, i)), key = (a: string, t: string) => `${a}\0${t}`, open = texts.filter(t => asks.some(a => !this.#scores.has(key(a, t))));
    for (let i = 0; i < open.length && going(); i += LOT) {
      const lot = open.slice(i, i + LOT), { scores } = await this.#ask({ asks, texts: lot }, done => step((i + lot.length * done) / open.length));
      asks.forEach((a, n) => lot.forEach((t, k) => this.#scores.set(key(a, t), scores![n]![k]!)));
    }
    return asks.map(a => texts.map(t => this.#scores.get(key(a, t)) ?? -Infinity));
  }
  /** What the second small model thinks possible in a part of a document. */
  async find(copies: readonly string[]): Promise<Mark[][]> {
    const { marks, ms } = await this.#ask({ copies });
    this.#read.ms += ms!; this.#read.chars += copies[0]?.length ?? 0;
    return marks!;
  }
  forget(): void { this.#scores.clear() }
  stop(): void { this.#fail(new Stopped()) }
}
