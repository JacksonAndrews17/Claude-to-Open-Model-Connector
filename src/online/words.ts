/** Looks at words before they leave this computer. It catches what is written plainly. A private fact put in other words gets past it. */
import type { OnlineWarning, Privacy } from '../contract/index.ts';
import { clean, createHider, patternSecrets } from '../private/redact.ts';
import type { Secret } from '../private/redact.ts';
import { hiding, STANDARD, strictest } from '../private/rules.ts';

const plain = (s: string) => { try { return decodeURIComponent(s.replaceAll('+', ' ')) } catch { return s } };
/** An address as words, so that a name inside it is seen: "x.example/?q=Ada+Quill" becomes "x example q Ada Quill". */
export const spoken = (kind: 'search' | 'page', words: string): string => clean(kind === 'page' ? plain(words.replace(/^https?:\/\//i, '')).replace(/[/?&=#_.:;,+~-]+/g, ' ') : words);

const list = (s: string) => clean(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const RUN = 4;
/** Whether four words in a row stand in the file in the same order. */
function copied(words: string, file: string): boolean {
  const w = list(words), all = ` ${list(file).join(' ')} `;
  return w.some((_, k) => k + RUN <= w.length && all.includes(` ${w.slice(k, k + RUN).join(' ')} `));
}
const coded = (t: string) => /\S{40,}/.test(t) || (t.match(/[\p{L}\p{N}+/=]{20,}/gu) ?? []).some(x => /\d/.test(x) && /\p{L}/u.test(x));

/** `found` are details found in the file and the words, and `complete` is false when some of that search did not run. */
export function lookAt(kind: 'search' | 'page', words: string, file: string, privacy: Privacy, found: { secrets: Secret[]; complete: boolean }): { warnings: OnlineWarning[]; private: string[] } {
  const said = spoken(kind, words), source = clean(file);
  const h = createHider([...found.secrets, ...patternSecrets(source)], hiding(strictest(STANDARD, privacy), source));
  h.hide(said);
  const hidden = [...new Set(h.hidden().map(x => x.value))];
  const u = kind === 'page' && URL.canParse(words) ? new URL(words) : undefined;
  return {
    private: hidden,
    warnings: [
      ...(hidden.length ? ['private_detail' as const] : []), ...(copied(said, source) ? ['from_file' as const] : []), ...(coded(kind === 'page' ? plain(words).replace(/^https?:\/\//i, '').replace(/[/?&=.-]+/g, ' ') : said) ? ['long_code' as const] : []),
      ...(u && (u.search || / /.test(plain(u.pathname))) ? ['carries_words' as const] : []), ...(found.complete ? [] : ['not_checked' as const]),
    ],
  };
}
