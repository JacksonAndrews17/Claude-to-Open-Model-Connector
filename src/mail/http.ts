/** Requests to the mail services. Error messages never include an address, a token or any part of a reply. */
import { setTimeout as sleep } from 'node:timers/promises';
import { LwError } from '../contract/index.ts';

export const MAX_REPLY_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 20_000, TRIES = 3, LONGEST_WAIT_MS = 8_000;

export const unavailable = () => new LwError('mail_unavailable', 'The mail service did not answer as expected. Check your internet connection and try again.');
export const signInNeeded = () => new LwError('sign_in_needed', 'This mailbox needs you to sign in again.');

async function capped(res: Response): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const p of res.body ?? []) {
    size += p.length;
    if (size > MAX_REPLY_BYTES) throw new LwError('too_large', 'A message is too large to read.');
    parts.push(p);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { return undefined }
}

export interface Reply { status: number; json: any }

/** One request. A busy service is asked again a little later, except for a sign-in code, which works only once. */
export async function request(url: string, o: { token?: string; form?: Record<string, string>; headers?: Record<string, string>; once?: boolean; signal?: AbortSignal } = {}): Promise<Reply> {
  for (let n = 1; ; n++) {
    let res: Response | undefined, wait = 500 * n;
    try {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      res = await fetch(url, {
        method: o.form ? 'POST' : 'GET', redirect: 'error', signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
        headers: { accept: 'application/json', ...(o.token && { authorization: `Bearer ${o.token}` }), ...o.headers },
        ...(o.form && { body: new URLSearchParams(o.form) }),
      });
      if (res.status !== 429 && res.status < 500) return { status: res.status, json: await capped(res) };
      const asked = Number(res.headers.get('retry-after'));
      if (asked > 0) wait = asked * 1000;
      await res.body?.cancel();
    } catch (e) {
      if (e instanceof LwError) throw e;
    }
    if (n >= TRIES || o.once || wait > LONGEST_WAIT_MS || o.signal?.aborted) throw unavailable();
    await sleep(wait);
  }
}
