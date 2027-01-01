/**
 * Locks and unlocks the text on its way from the page to Claude. Works in browsers and in Node.
 * A session is `<id>.<key>`. The server makes both, keeps neither, and stores only locked text under the id.
 * The link given to the person holds the session after a #, which browsers never send to a server.
 */
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const utf8 = new TextEncoder();

export const SESSION = /^[\w-]{16}-[0-9a-z]{6,9}-[\w-]{22}\.[\w-]{43}$/;
export const ID = /^([\w-]{16})-([0-9a-z]{6,9})-([\w-]{22})$/;
/** How long a link works, and how long locked text is kept after it is sent. */
export const LINK_MINUTES = 60, KEEP_MINUTES = 10;
/** The most text one link can carry. An answer is short, so this is far more than one needs and too little for a whole file of any size. */
export const MAX_CHARS = 12_000;
/** What Claude asks goes in the link too, after the session: the question, and the separate things to look for. */
export const MAX_QUESTION = 1000, MAX_LOOK = 6, MAX_THING = 160;
export const toLink = (session: string, question: string, look: readonly string[] = []): string => `#${session}~${b64(utf8.encode(JSON.stringify([question, ...look])))}`;
export function fromLink(hash: string): { session: string; question: string; look: string[] } | undefined {
  const [session = '', asked = ''] = hash.replace(/^#/, '').split('~');
  try {
    const [question, ...look] = (JSON.parse(new TextDecoder().decode(bytes(asked))) as unknown[]).map(String);
    return SESSION.test(session) && question ? { session, question: question.slice(0, MAX_QUESTION), look: look.slice(0, MAX_LOOK).map(l => l.slice(0, MAX_THING)) } : undefined;
  } catch { return undefined }
}

async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(body))).slice(0, 16));
}
/** Signed, so that only links this server made can store anything. Nothing about them is saved. */
export async function newSession(secret: string, now = Date.now()): Promise<string> {
  const body = `${b64(random(12))}-${Math.floor(now / 1000 + LINK_MINUTES * 60).toString(36)}`;
  return `${body}-${await sign(secret, body)}.${b64(random(32))}`;
}
export async function validId(secret: string, id: string, now = Date.now()): Promise<'ok' | 'expired' | 'bad'> {
  const m = ID.exec(id);
  if (!m) return 'bad';
  const want = await sign(secret, `${m[1]}-${m[2]}`);
  let diff = want.length ^ m[3]!.length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[3]!.charCodeAt(i);
  return diff ? 'bad' : parseInt(m[2]!, 36) * 1000 < now ? 'expired' : 'ok';
}
export const parts = (session: string): { id: string; key: string } => { const [id, key] = session.split('.'); return { id: id!, key: key! } };

const aes = (key: string, use: 'encrypt' | 'decrypt') => crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [use]);
export async function lock(session: string, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const { id, key } = parts(session), iv = random(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(id) }, await aes(key, 'encrypt'), utf8.encode(text)));
  const out = new Uint8Array(12 + data.length);
  out.set(iv); out.set(data, 12);
  return out;
}
/** Throws if the key is wrong or the data was changed. */
export async function unlock(session: string, data: Uint8Array<ArrayBuffer>): Promise<string> {
  const { id, key } = parts(session);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData: utf8.encode(id) }, await aes(key, 'decrypt'), data.slice(12)));
}
/** Four digits shown in the chat and on the page, so the person can see that the two belong together. */
export async function matchCode(session: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(`code ${session}`)));
  return String(((h[0]! << 16) | (h[1]! << 8) | h[2]!) % 10000).padStart(4, '0');
}
