/**
 * The larger model that can answer in the browser, so that nothing has to go to Claude. This is only its shape: until the
 * model is in, no computer is offered it.
 */
export type Why = 'phone' | 'browser' | 'graphics' | 'memory' | 'space';
export const CHAT = { name: 'Gemma 4 E2B', maker: 'Google', license: 'Apache 2.0', bytes: 2_400_000_000, from: 'huggingface.co' };
export const canAnswer = async (): Promise<{ ok: true } | { ok: false; why: Why }> => ({ ok: false, why: 'browser' });
export const kept = async (): Promise<boolean> => false;
export const forget = async (): Promise<void> => {};
export const load = async (_onProgress: (done: number, total: number) => void, _signal: AbortSignal): Promise<void> => { throw new Error('download') };
export const unload = (): void => {};
/** `picks` are the numbers of the lines the small model chose. `partial` means that only the parts around them were read. */
export const answer = async (_: { question: string; text: string; picks: readonly number[] }, _onText: (text: string) => void, _signal: AbortSignal): Promise<{ text: string; partial: boolean; seconds: number }> => { throw new Error('stopped') };
