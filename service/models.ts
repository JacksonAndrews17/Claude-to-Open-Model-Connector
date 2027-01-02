/**
 * Gets the model files the page needs into build/online-models and checks them: node models.ts
 * The one that finds lines and the word list are used as published. The finding models are made by scripts/finder and kept
 * with our releases. If they are already in build/finder, they are taken from there.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILES } from './build.ts';
import { ALL, RANKER, WORDS } from './src/files.ts';

const LINES = 'https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/', made = fileURLToPath(new URL('../build/finder/', import.meta.url));
const from: Record<string, string> = { [RANKER.ranker.name]: `${LINES}onnx/model_quantized.onnx`, [RANKER.rankerWords.name]: `${LINES}tokenizer.json`, [WORDS.name]: 'https://huggingface.co/jhu-clsp/ettin-encoder-32m/resolve/1b8ba06455dd44f80fc9c1ca9e22806157a57379/tokenizer.json' };
const OURS = 'https://github.com/JacksonAndrews17/Halfdoor/releases/download/finding-models-1/';
mkdirSync(FILES, { recursive: true });
for (const f of ALL) {
  const to = join(FILES, f.name), good = (b: Uint8Array) => b.length === f.bytes && createHash('sha256').update(b).digest('hex') === f.sha256, near = join(made, f.name);
  if (existsSync(to) && good(readFileSync(to))) { console.log(`${f.name} is ready`); continue }
  const at = from[f.name] ?? (existsSync(near) ? undefined : `${OURS}${f.name}`), res = at && await fetch(at);
  if (res && !res.ok) throw new Error(`${f.name} could not be downloaded from ${at}.`);
  const data = res ? new Uint8Array(await res.arrayBuffer()) : readFileSync(near);
  if (!good(data)) throw new Error(`${f.name} is not the tested file.`);
  writeFileSync(to, data); console.log(`${f.name} is ready`);
}
