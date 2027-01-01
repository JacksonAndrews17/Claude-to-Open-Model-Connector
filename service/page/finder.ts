/** Runs OpenAI's privacy-filter (Apache 2.0) beside the page, so the page stays quick. Text goes in and details come out. Nothing leaves the browser. */
import { env, pipeline } from '@huggingface/transformers';

export const MODEL = 'openai/privacy-filter';
// A fixed version, so a later change to the model can't reach people untested.
const REVISION = '7ffa9a043d54d1be65afb281eddf0ffbe629385b';
const KIND: Record<string, string> = { private_person: 'name', private_address: 'address', private_email: 'email', private_phone: 'phone', private_url: 'link', private_date: 'id', account_number: 'account', secret: 'code' };
env.allowLocalModels = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('/ort/', self.location.href).href;

type Find = Awaited<ReturnType<typeof pipeline>>;
let ready: Promise<Find> | undefined;
async function load(): Promise<Find> {
  const files = new Map<string, number>();
  const options = { dtype: 'q4', revision: REVISION, progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file) return;
    files.set(p.file, p.loaded ?? 0);
    postMessage({ loaded: [...files.values()].reduce((a, b) => a + b, 0) });
  } };
  const gpu = await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null);
  if (gpu) try { const find = await pipeline('token-classification', MODEL, { ...options, device: 'webgpu' }); await find('Hello.', { aggregation_strategy: 'simple' }); postMessage({ device: 'webgpu' }); return find } catch { files.clear() }
  const find = await pipeline('token-classification', MODEL, { ...options, device: 'wasm' });
  postMessage({ device: 'wasm' });
  return find;
}

/** Pieces of a few pages, cut between lines. */
function chunks(text: string, size = 4000): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(at + size, text.length);
    if (end < text.length) { const cut = Math.max(text.lastIndexOf('\n', end), text.lastIndexOf('. ', end)); if (cut > at + size / 2) end = cut + 1 }
    out.push(text.slice(at, end)); at = end;
  }
  return out;
}

addEventListener('message', async ({ data: { id, text } }: MessageEvent<{ id: number; text: string }>) => {
  try {
    const find = await (ready ??= load()), parts = chunks(text), found: { kind: string; value: string }[] = [], start = performance.now();
    for (const [i, part] of parts.entries()) {
      for (const e of await find(part, { aggregation_strategy: 'simple' })) {
        const value = e.word.trim().replace(/^[,.;:]+|[,.;:]+$/g, ''), kind = KIND[e.entity_group];
        if (kind && value.length > 1) found.push({ kind, value });
      }
      postMessage({ id, done: (i + 1) / parts.length });
    }
    postMessage({ id, found, ms: Math.round(performance.now() - start) });
  } catch (e) { ready = undefined; postMessage({ id, error: String((e as Error)?.message ?? e).slice(0, 300) }) }
});
