/**
 * Runs the small model that finds the lines a question is about: ms-marco-MiniLM-L6-v2 (Apache 2.0), 23 MB. It gives
 * each line a number and writes nothing, so it can't change a word. It runs on the processor, so it needs no graphics
 * card. Nothing leaves the browser.
 */
import { AutoModelForSequenceClassification, AutoTokenizer, env } from '@huggingface/transformers';
import type { Progress } from '@huggingface/transformers';

// A fixed version, so a later change to the model can't reach people untested.
const MODEL = 'Xenova/ms-marco-MiniLM-L-6-v2', REVISION = 'a09144355adeed5f58c8ed011d209bf8ee5a1fec', BATCH = 8;
env.allowLocalModels = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('/ort/', self.location.href).href;

async function load() {
  const files = new Map<string, number>();
  const progress_callback = (p: Progress) => { if (p.status === 'progress' && p.file) { files.set(p.file, p.loaded ?? 0); postMessage({ loaded: [...files.values()].reduce((a, b) => a + b, 0) }) } };
  const [words, model] = await Promise.all([AutoTokenizer.from_pretrained(MODEL, { revision: REVISION }), AutoModelForSequenceClassification.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', revision: REVISION, progress_callback })]);
  return { words, model };
}
let ready: ReturnType<typeof load> | undefined;

addEventListener('message', async ({ data: { id, asks, texts } }: MessageEvent<{ id: number; asks: string[]; texts: string[] }>) => {
  try {
    const { words, model } = await (ready ??= load()), start = performance.now(), scores: number[][] = [];
    // Lines of about the same length together, so that short ones don't wait for long ones.
    const order = texts.map((_, i) => i).sort((a, b) => texts[a]!.length - texts[b]!.length);
    for (const [n, ask] of asks.entries()) {
      const row = new Array<number>(texts.length);
      for (let i = 0; i < order.length; i += BATCH) {
        const some = order.slice(i, i + BATCH), { logits } = await model(words(some.map(() => ask), { text_pair: some.map(j => texts[j]!), padding: true, truncation: true }));
        for (const [k, j] of some.entries()) row[j] = logits.data[k]!;
        postMessage({ id, done: (n + Math.min(1, (i + BATCH) / order.length)) / asks.length });
      }
      scores.push(row);
    }
    postMessage({ id, scores, ms: Math.round(performance.now() - start) });
  } catch (e) { ready = undefined; postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
