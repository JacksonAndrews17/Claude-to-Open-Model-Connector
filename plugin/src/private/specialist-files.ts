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
export const modelsDir = (home: string) => join(home, 'models');
type Size = { name: string; bytes: number };
/** Where the files are, if all of them are in this folder. */
export const present = (dir: string, files: readonly Size[]): string[] | undefined => files.every(f => { try { return statSync(join(dir, f.name)).size === f.bytes } catch { return false } }) ? files.map(f => join(dir, f.name)) : undefined;

/** The files, if all of them are here. Their bytes were checked when they were downloaded or packed. */
export function specialistFiles(home: string, bundled = BUNDLED): { model: string; words: string } | undefined {
  const found = present(bundled, FILES) ?? present(modelsDir(home), FILES);
  return found && { model: found[0]!, words: found[1]! };
}

/** `from` and `files` exist for tests. */
export const downloadSpecialist = (home: string, o: { signal?: AbortSignal; progress?: (bytes: number) => void; from?: string; files?: readonly (Size & { sha256: string })[] } = {}): Promise<void> =>
  download(modelsDir(home), (o.files ?? FILES).map(f => ({ ...f, url: (o.from ?? FROM) + f.name })), o);

/** Downloads what is missing. A file that is not exactly the expected one is never kept. */
export async function download(dir: string, files: readonly (Size & { url: string; sha256: string })[], o: { signal?: AbortSignal; progress?: (bytes: number) => void }): Promise<void> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let before = 0;
  for (const f of files) {
    const to = join(dir, f.name), part = `${to}.part`;
    if (!(existsSync(to) && statSync(to).size === f.bytes)) try {
      const res = await fetch(f.url, { signal: o.signal ?? null });
      if (!res.ok || !res.body) throw new LwError('model_error', 'The extra check could not be downloaded. Check the internet connection, then try again.');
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
