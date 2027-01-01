/** Looks after the worker that runs the small models. Everything runs in this browser. */
import { around, choose, toLines, topRow } from '../src/lines.ts';
import type { Secret } from '../../src/private/redact.ts';

type Note = { id?: number; loaded?: number; done?: number; error?: string; scores?: number[][]; ms?: number };
export class Stopped extends Error {}
const BYTES = 24e6;

export class Helper {
  /** How far the start has got, from 0 to 1, and whether it is the first download. */
  onload: (done: number, first: boolean) => void = () => {};
  #worker: Worker | undefined; #waits = new Map<number, { yes: (n: Note) => void; no: (e: Error) => void; step?: (done: number) => void }>(); #n = 0; #first = false;

  async kept(): Promise<boolean> { try { return localStorage.getItem('model') === 'kept' && (await caches.keys()).length > 0 } catch { return false } }
  #ask(message: object, step?: (done: number) => void): Promise<Note> {
    if (!this.#worker) {
      const w = this.#worker = new Worker('/ranker.js', { type: 'module' });
      w.onerror = e => this.#fail(new Error(e.message || 'The worker stopped.'));
      w.onmessage = ({ data }: MessageEvent<Note>) => {
        if (data.loaded !== undefined) this.onload(Math.min(.99, data.loaded / BYTES), this.#first);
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

  async start(): Promise<void> {
    this.#first = !await this.kept();
    void navigator.storage?.persist?.();
    await this.#ask({ asks: ['Ready?'], texts: ['Yes.'] });
    try { localStorage.setItem('model', 'kept') } catch {}
  }
  /** Splits a document into lines and picks the ones that bear on what is asked. */
  async pick(asks: readonly string[], doc: string, step?: (done: number) => void): Promise<{ lines: string[]; picked: number[] }> {
    const lines = toLines(doc);
    if (!lines.length) return { lines, picked: [] };
    const { scores } = await this.#ask({ asks, texts: lines.map((_, i) => around(lines, i)) }, step), picked = new Set(choose(scores!));
    for (const i of [...picked]) { const top = topRow(lines, i); if (top !== undefined) picked.add(top) }
    return { lines, picked: [...picked].sort((a, b) => a - b) };
  }
  /** The small models that look for private details plug in here. Until one is chosen, only the fixed rules run. */
  async find(_text: string): Promise<Secret[]> { return [] }
  stop(): void { this.#fail(new Stopped()) }
}
