/** The little of transformers.js that the workers use, so the types can be checked without installing it. */
declare module '@huggingface/transformers' {
  interface Found { entity_group: string; word: string; score: number }
  export interface Progress { status: string; file?: string; loaded?: number; total?: number }
  interface Options { dtype: string; device: string; revision: string; progress_callback?: (p: Progress) => void }
  interface Tensor { dims: number[]; slice(...at: unknown[]): Tensor; [n: number]: Tensor }
  export function pipeline(task: 'token-classification', model: string, options: Options): Promise<(text: string, options: { aggregation_strategy: 'simple' }) => Promise<Found[]>>;
  export const AutoTokenizer: { from_pretrained(model: string, options: { revision: string }): Promise<{ apply_chat_template(messages: { role: string; content: string }[], options: object): { input_ids: Tensor } & Record<string, Tensor>; decode(ids: Tensor, options: object): string }> };
  export const AutoModelForCausalLM: { from_pretrained(model: string, options: Options): Promise<{ generate(options: object): Promise<Tensor> }> };
  export class InterruptableStoppingCriteria { interrupt(): void; reset(): void }
  export const env: { allowLocalModels: boolean; useWasmCache: boolean; backends: { onnx: { wasm: { wasmPaths: string; numThreads?: number } } } };
}
