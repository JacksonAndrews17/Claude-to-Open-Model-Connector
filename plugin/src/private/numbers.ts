/**
 * The numbers in labels such as [name 3]. One detail keeps one number everywhere in its folder, so
 * Claude can follow it from file to file and name it in a later job. What a number stands for is
 * held in memory only. The file on disk holds nothing but how far each count has got, so that after
 * a restart no number is ever used again for something else.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { LwError } from '../contract/index.ts';
import { replaceFile } from '../core/home.ts';
import type { Secret } from './redact.ts';
import { labelWord } from './types.ts';
import type { Hidden, Kind } from './types.ts';

const BLOCK = 100;
const LABEL = /\[(?:name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden) \d+\]/g;
const Saved = z.record(z.string(), z.number().int().nonnegative());

export interface Book {
  /** `key` is the same for every way of writing one detail. */
  label(kind: Kind, key: string, value: string): string;
  /** What Claude calls a file in this folder. */
  file(rel: string): string;
  /** The file behind a name Claude knows it by, for the person's own screen. Gone after a restart. */
  realFile(alias: string): string | undefined;
  /** Claude has this text now, so it may use the labels in it. */
  sent(text: string): void;
  /** Puts the real details back into an instruction, for the local model only. Refuses a label Claude was never given. */
  fill(instruction: string): { text: string; used: (Hidden & { secret: Secret })[] };
}
export interface Numbers { of(source: string): Book; forget(source: string): void; /** Claude holds labels that would stop working if this process ended. */ readonly inUse: boolean }

export function createNumbers(home?: string): Numbers {
  const path = home && join(home, 'numbers.json');
  const next = new Map<string, number>(), reserved = new Map<string, number>();
  if (path) try {
    for (const [k, n] of Object.entries(Saved.parse(JSON.parse(readFileSync(path, 'utf8'))))) { next.set(k, n); reserved.set(k, n) }
  } catch (e) {
    // A damaged file must not lead to a number being used twice.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') for (const k of ['file', 'name', 'organisation', 'address', 'email', 'phone', 'account', 'id', 'number', 'link', 'health', 'code', 'other', 'date', 'amount', 'hidden']) next.set(k, BLOCK * randomInt(1_000, 9_000));
  }

  function take(kind: string): number {
    const n = (next.get(kind) ?? 0) + 1;
    next.set(kind, n);
    if (path && n > (reserved.get(kind) ?? 0)) {
      reserved.set(kind, n - 1 + BLOCK);
      const tmp = `${path}.${randomUUID()}.tmp`;
      try { writeFileSync(tmp, JSON.stringify(Object.fromEntries(reserved)), { mode: 0o600, flag: 'wx' }); replaceFile(tmp, path) }
      finally { rmSync(tmp, { force: true }) }
    }
    return n;
  }

  interface Entry { label: string; secret: Secret; sent: boolean }
  const books = new Map<string, { book: Book; byLabel: Map<string, Entry> }>();

  function make() {
    const byKey = new Map<string, Entry>(), byLabel = new Map<string, Entry>(), files = new Map<string, string>();
    const book: Book = {
      label(kind, key, value) {
        let e = byKey.get(key);
        if (!e) { e = { label: `[${labelWord(kind)} ${take(kind)}]`, secret: { kind, value }, sent: false }; byKey.set(key, e); byLabel.set(e.label, e) }
        return e.label;
      },
      file(rel) {
        let f = files.get(rel);
        if (!f) files.set(rel, f = `file_${String(take('file')).padStart(3, '0')}`);
        return f;
      },
      realFile: alias => [...files].find(([, f]) => f === alias)?.[0],
      sent(text) { for (const [l] of text.matchAll(LABEL)) { const e = byLabel.get(labelWord(l)); if (e) e.sent = true } },
      fill(instruction) {
        const used = new Map<string, Hidden & { secret: Secret }>();
        const text = instruction.replace(LABEL, l => {
          const e = byLabel.get(labelWord(l));
          if (!e?.sent) throw new LwError('bad_input', 'The instruction has a label such as [name 3] that cannot be looked up. Labels belong to one folder and stop working when Halfdoor restarts. Use one from a recent result of this folder, or leave the square brackets out.');
          used.set(e.label, { label: e.label, value: e.secret.value, secret: e.secret });
          return e.secret.value;
        });
        return { text, used: [...used.values()] };
      },
    };
    return { book, byLabel };
  }
  return {
    of(source) { let b = books.get(source); if (!b) books.set(source, b = make()); return b.book },
    forget(source) { books.delete(source) },
    get inUse() { return [...books.values()].some(b => [...b.byLabel.values()].some(e => e.sent)) },
  };
}
