/**
 * Hands a finished text to the person's own mail app, as a new message without a receiver. The person adds who it is
 * for and presses Send there. Halfdoor never sends mail. Only the person's page can ask for it, and Claude isn't told.
 */
import { LwError } from '../contract/index.ts';

/** Windows cuts off or refuses longer addresses. Elsewhere this stays well under what a program can be started with. */
export const MOST = (platform: string) => platform === 'win32' ? 2_000 : 30_000;
/** Everything but plain letters and numbers is encoded, so text can't add a receiver, a copy or an attachment. */
const coded = (s: string) => encodeURIComponent(s.replace(/\p{Surrogate}/gu, '\ufffd')).replace(/[!'()*~]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function mailAddress(subject: string, text: string, platform: string = process.platform): string {
  const body = text.replace(/\r\n?|[\u2028\u2029]/g, '\n').trim();
  if (!body) throw new LwError('bad_input', 'There is no text to put in a message.');
  const url = `mailto:?subject=${coded(subject.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim().slice(0, 200))}&body=${coded(body.replaceAll('\n', '\r\n'))}`;
  if (url.length > MOST(platform)) throw new LwError('too_large', 'This text is too long to hand to a mail app. Copy it and paste it into a new message instead.');
  return url;
}
