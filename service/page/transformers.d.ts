/** The little of transformers.js that the worker uses, so the types can be checked without installing it. */
declare module '@huggingface/transformers' {
  interface Found { entity_group: string; word: string; score: number }
  interface Progress { status: string; file?: string; loaded?: number; total?: number }
  export function pipeline(task: 'token-classification', model: string, options: { dtype: string; device: string; revision: string; progress_callback?: (p: Progress) => void }): Promise<(text: string, options: { aggregation_strategy: 'simple' }) => Promise<Found[]>>;
  export const env: { allowLocalModels: boolean; useWasmCache: boolean; backends: { onnx: { wasm: { wasmPaths: string; numThreads?: number } } } };
}
