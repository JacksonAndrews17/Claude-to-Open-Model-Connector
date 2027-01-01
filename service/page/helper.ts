/** Looks after the two workers: one reads and answers, one finds private details. Both run in this browser. */
import type { Secret } from '../../src/private/redact.ts';

type Note = { id?: number; loaded?: number; device?: string; error?: string; answer?: string; cut?: boolean; found?: Secret[]; ms?: number };
export class Stopped extends Error {}
const BYTES = 1.4e9;

export class Helper {
  /** How far the start has got, from 0 to 1, and whether it is the first download. */
  onload: (done: number, first: boolean) => void = () => {};
  #reader: Worker | undefined; #waits = new Map<number, { yes: (n: Note) => void; no: (e: Error) => void }>(); #n = 0; #first = false;

  async canRun(): Promise<boolean> {
    try { return !!await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter() } catch { return false }
  }
  async kept(): Promise<boolean> { try { return localStorage.getItem('model') === 'kept' && (await caches.keys()).length > 0 } catch { return false } }

  #ask(message: object): Promise<Note> {
    if (!this.#reader) {
      const w = this.#reader = new Worker('/reader.js', { type: 'module' });
      w.onerror = e => this.#fail(new Error(e.message || 'The worker stopped.'));
      w.onmessage = ({ data }: MessageEvent<Note>) => {
        if (data.loaded !== undefined) this.onload(Math.min(.99, data.loaded / BYTES), this.#first);
        if (data.id === undefined) return;
        const wait = this.#waits.get(data.id); this.#waits.delete(data.id);
        if (data.error) wait?.no(new Error(data.error)); else wait?.yes(data);
      };
    }
    return new Promise((yes, no) => { this.#waits.set(++this.#n, { yes, no }); this.#reader!.postMessage({ ...message, id: this.#n }) });
  }
  #fail(e: Error) { this.#reader?.terminate(); this.#reader = undefined; const all = [...this.#waits.values()]; this.#waits.clear(); for (const w of all) w.no(e) }

  async start(): Promise<void> {
    this.#first = !await this.kept();
    void navigator.storage?.persist?.();
    await this.#ask({ question: 'Reply with OK.', text: 'OK', max: 2 });
    try { localStorage.setItem('model', 'kept') } catch {}
  }
  async ask(question: string, text: string): Promise<{ text: string; cut: boolean }> { const r = await this.#ask({ question, text }); return { text: r.answer ?? '', cut: !!r.cut } }
  /** The small models that look for private details plug in here. Until one is chosen, only the fixed rules run. */
  async find(_text: string): Promise<Secret[]> { return [] }
  stop(): void { this.#fail(new Stopped()) }
}
