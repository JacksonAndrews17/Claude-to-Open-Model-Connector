/**
 * Where the small private-detail model is. The desktop download carries it. The plugin for Claude Code can't, because its files must
 * be small, so there it is fetched once from Halfdoor's own release page, after the person says yes, and checked.
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { LwError } from '../contract/common.ts';

/** Exactly these bytes, made by scripts/specialist-model.py. Anything else is refused. */
export const FILES = [
  { key: 'model', name: 'details.onnx', bytes: 83_652_716, sha256: '74ddd69e2a244f104de23b04a1629cbb77169217e028b6a4dbca88517508fb6d' },
  { key: 'words', name: 'tokenizer.json', bytes: 3_583_593, sha256: '84b3a9b18f04a0ccd03b72d9f871b7e0bec40fd7021ef50bc30a7c3693c11205' },
] as const;
export const DOWNLOAD_MB = 87;
/** A release that stays as it is. A new model gets a new one. */
const FROM = 'https://github.com/JacksonAndrews17/Halfdoor/releases/download/private-details-1/';
const BUNDLED = fileURLToPath(new URL('../../models/', import.meta.url));
const downloaded = (home: string) => join(home, 'models');

/** The files, if all of them are here. Their bytes were checked when they were downloaded or packed. */
export function specialistFiles(home: string, bundled = BUNDLED): { model: string; words: string } | undefined {
  for (const dir of [bundled, downloaded(home)]) {
    if (FILES.every(f => { try { return statSync(join(dir, f.name)).size === f.bytes } catch { return false } })) return { model: join(dir, FILES[0].name), words: join(dir, FILES[1].name) };
  }
  return undefined;
}

/** Downloads what is missing. `from` and `files` exist for tests. */
export async function downloadSpecialist(home: string, o: { signal?: AbortSignal; progress?: (bytes: number) => void; from?: string; files?: readonly { name: string; bytes: number; sha256: string }[] } = {}): Promise<void> {
  const dir = downloaded(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let before = 0;
  for (const f of o.files ?? FILES) {
    const to = join(dir, f.name), part = `${to}.part`;
    if (!(existsSync(to) && statSync(to).size === f.bytes)) try {
      const res = await fetch((o.from ?? FROM) + f.name, { signal: o.signal ?? null });
      if (!res.ok || !res.body) throw new LwError('model_error', 'The privacy check could not be downloaded. Check the internet connection, then try again.');
      const hash = createHash('sha256');
      let got = 0;
      await pipeline(Readable.fromWeb(res.body as never), async function* (chunks: AsyncIterable<Buffer>) {
        for await (const c of chunks) {
          if ((got += c.length) > f.bytes) throw new LwError('model_error', 'The download was not the expected file, so it was thrown away.');
          hash.update(c); o.progress?.(before + got); yield c;
        }
      }, createWriteStream(part, { mode: 0o600 }));
      if (got !== f.bytes || hash.digest('hex') !== f.sha256) throw new LwError('model_error', 'The download was not the expected file, so it was thrown away. Try again.');
      renameSync(part, to);
    } finally { rmSync(part, { force: true }) }
    before += f.bytes;
  }
}
