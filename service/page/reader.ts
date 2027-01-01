/** Runs Qwen3.5 2B (Apache 2.0) beside the page. It reads the person's file and writes a short answer. Nothing leaves the browser. */
import { AutoModelForCausalLM, AutoTokenizer, env, InterruptableStoppingCriteria } from '@huggingface/transformers';
import type { Progress } from '@huggingface/transformers';
import { PROMPT } from '../src/prompt.ts';

const MODEL = 'onnx-community/Qwen3.5-2B-ONNX-OPT', REVISION = 'ed446636739bf426e73c5a00714fd8e010d36c21';
env.allowLocalModels = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('/ort/', self.location.href).href;
type Gpu = { requestAdapter(): Promise<{ features: Set<string> } | null> };

async function load() {
  const gpu = await (navigator as { gpu?: Gpu }).gpu?.requestAdapter().catch(() => null);
  if (!gpu) throw new Error('no-gpu');
  const files = new Map<string, number>(), dtype = gpu.features.has('shader-f16') ? 'q4f16' : 'q4';
  const progress_callback = (p: Progress) => { if (p.status === 'progress' && p.file) { files.set(p.file, p.loaded ?? 0); postMessage({ loaded: [...files.values()].reduce((a, b) => a + b, 0) }) } };
  const [words, model] = await Promise.all([AutoTokenizer.from_pretrained(MODEL, { revision: REVISION }), AutoModelForCausalLM.from_pretrained(MODEL, { dtype, device: 'webgpu', revision: REVISION, progress_callback })]);
  postMessage({ device: `webgpu ${dtype}` });
  return { words, model };
}
let ready: ReturnType<typeof load> | undefined;
const stop = new InterruptableStoppingCriteria();

addEventListener('message', async ({ data }: MessageEvent<{ stop: true } | { id: number; question: string; text: string; max?: number }>) => {
  if ('stop' in data) return stop.interrupt();
  const { id, question, text, max = 500 } = data;
  try {
    const { words, model } = await (ready ??= load()), start = performance.now();
    stop.reset();
    const inputs = words.apply_chat_template([{ role: 'system', content: PROMPT }, { role: 'user', content: `${question}\n\n<document>\n${text}\n</document>` }], { add_generation_prompt: true, return_dict: true, enable_thinking: false });
    const size = inputs.input_ids.dims[1]!, all = await model.generate({ ...inputs, max_new_tokens: max, do_sample: false, stopping_criteria: stop });
    const answer = words.decode(all[0]!.slice([size, null]), { skip_special_tokens: true }).replace(/<think>[\s\S]*?<\/think>/, '').trim();
    postMessage({ id, answer, cut: all.dims[1]! - size >= max, tokens: [size, all.dims[1]! - size], ms: Math.round(performance.now() - start) });
  } catch (e) { ready = undefined; postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
