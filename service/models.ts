/**
 * Gets the two model files the page needs into build/online-models and checks them. The one that finds lines is used as
 * published. The one that finds private details is made by scripts/specialist-model.py, which has to run first.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILES } from './build.ts';
import { MODELS } from './src/files.ts';

const RANKER = 'https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/', made = fileURLToPath(new URL('../build/specialist/', import.meta.url));
const from = { ranker: `${RANKER}onnx/model_quantized.onnx`, rankerWords: `${RANKER}tokenizer.json`, details: join(made, 'details.onnx'), detailsWords: join(made, 'tokenizer.json') };
mkdirSync(FILES, { recursive: true });
for (const [key, f] of Object.entries(MODELS)) {
  const to = join(FILES, f.name), good = (b: Uint8Array) => b.length === f.bytes && createHash('sha256').update(b).digest('hex') === f.sha256, at = from[key as keyof typeof from];
  if (existsSync(to) && good(readFileSync(to))) { console.log(`${f.name} is ready`); continue }
  if (!at.startsWith('https:') && !existsSync(at)) throw new Error('Run python scripts/specialist-model.py in the folder above first.');
  const data = at.startsWith('https:') ? new Uint8Array(await (await fetch(at)).arrayBuffer()) : readFileSync(at);
  if (!good(data)) throw new Error(`${f.name} is not the tested file.`);
  writeFileSync(to, data); console.log(`${f.name} is ready`);
}
