/** Looks after the worker that runs the small models. Everything runs in this browser. */
import { around, offer, toLines } from '../src/lines.ts';
import { TOTAL } from '../src/files.ts';
import type { Secret } from '../../src/private/redact.ts';
import type { Mark } from '../../src/private/specialist.ts';

type Note = { id?: number; loaded?: number; done?: number; error?: string; scores?: number[][]; found?: Secret[]; marks?: Mark[]; ms?: number };
export class Stopped extends Error {}

export class Helper {
  /** How far the start has got, from 0 to 1, and whether it is the first download. */
  onload: (done: number, first: boolean) => void = () => {};
  #worker: Worker | undefined; #waits = new Map<number, { yes: (n: Note) => void; no: (e: Error) => void; step?: (done: number) => void }>(); #n = 0; #first = false;

  async kept(): Promise<boolean> { try { return localStorage.getItem('model') === 'kept' && (await caches.keys()).length > 0 } catch { return false } }
  #ask(message: object, step?: (done: number) => void): Promise<Note> {
    if (!this.#worker) {
      const w = this.#worker = new Worker('/models.js', { type: 'module' });
      w.onerror = e => this.#fail(new Error(e.message || 'The worker stopped.'));
      w.onmessage = ({ data }: MessageEvent<Note>) => {
        if (data.loaded !== undefined) this.onload(Math.min(.99, data.loaded / TOTAL), this.#first);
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
    await this.#ask({ start: true });
    try { localStorage.setItem('model', 'kept') } catch {}
  }
  /** Splits a document into lines and picks the ones that bear on what is asked. */
  async pick(asks: readonly string[], doc: string, step?: (done: number) => void): Promise<{ lines: string[]; picked: number[] }> {
    const lines = toLines(doc);
    if (!lines.length) return { lines, picked: [] };
    const { scores } = await this.#ask({ asks, texts: lines.map((_, i) => around(lines, i)) }, step);
    return { lines, picked: offer(lines, scores!) };
  }
  /** Private details the second small model finds, and everything it thought possible. The fixed rules add theirs later. */
  async find(text: string, step?: (done: number) => void): Promise<{ found: Secret[]; marks: Mark[] }> { const n = text.trim() ? await this.#ask({ text }, step) : {}; return { found: n.found ?? [], marks: n.marks ?? [] } }
  stop(): void { this.#fail(new Stopped()) }
}
