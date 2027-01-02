/**
 * Where the larger model comes from, and the address its maker's site passes the download on to. Named down to the
 * folder, so the page can't reach the rest of that site. After a redirect a browser only looks at the host.
 */
const CHAT = 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/ https://us.aws.cdn.hf.co';
const csp = (models: string) => `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data:; connect-src 'self'${models && ` ${models}`} ${CHAT}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
/** For a page whose model files are on another address of ours. */
export const policy = (models: string): Record<string, string> => ({ 'content-security-policy': csp(models) });
/** Sent with every page. The browser itself then refuses to send the document anywhere but this site, and this site only takes locked text. */
export const HEADERS: Record<string, string> = {
  ...policy(''),
  // Both are needed before a browser lets a page use several processor cores.
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'strict-transport-security': 'max-age=63072000',
};
