/**
 * Signing in, in the person's own browser. The company asks for the password, so Halfdoor never sees it.
 * The answer comes back to a small server on this computer that takes one reply and closes.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LwError } from '../contract/index.ts';
import type { MailApp, MailProvider, MailScope } from '../contract/index.ts';
import { PERMISSION } from './apps.ts';
import type { Hosts } from './apps.ts';
import { request, signInNeeded, unavailable } from './http.ts';

export const SIGN_IN_MS = 10 * 60_000;
export interface Tokens { access: string; /** In milliseconds. */ until: number; refresh?: string }
export interface SignedIn extends Tokens { address: string }

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) };
const text = (v: unknown) => typeof v === 'string' ? v : '';
const failed = (why: string) => new LwError('bad_input', why);
/** Shown in the browser tab afterwards. It holds nothing from the address. */
const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>body{font:18px/1.5 system-ui,sans-serif;max-width:34em;margin:15vh auto;padding:0 1em;color:#222;background:#fff}</style><h1>${title}</h1><p>${body}</p></html>`;

const listen = (s: Server, port: number, host: string) => new Promise<void>((ok, fail) => { s.once('error', fail); s.listen(port, host, () => { s.off('error', fail); ok() }) });

function tokens(json: any, now: number, old?: string): Tokens {
  const access = text(json?.access_token), refresh = text(json?.refresh_token) || old;
  if (!access) throw unavailable();
  return { access, until: now + Math.max(60, Number(json.expires_in) || 3600) * 1000, ...(refresh && { refresh }) };
}
const appFields = (app: MailApp) => ({ client_id: app.client_id, ...(app.client_secret && { client_secret: app.client_secret }) });

/** Opens the company's sign-in page and waits for the person. */
export async function signIn(o: {
  provider: MailProvider; read: MailScope['read']; app: MailApp; hosts: Hosts; hint?: string;
  openBrowser: (url: string) => void; signal: AbortSignal; now: () => number;
}): Promise<SignedIn> {
  const { provider, app, hosts } = o, permission = PERMISSION[provider][o.read];
  const state = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url');
  let answer!: (q: URLSearchParams) => void;
  const answered = new Promise<URLSearchParams>(ok => { answer = ok });
  // Google's docs ask for the number. Microsoft's registration page only takes the name.
  const name = provider === 'google' ? '127.0.0.1' : 'localhost';
  let port = 0;
  const make = () => createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    res.setHeader('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'`);
    res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('connection', 'close');
    const ours = req.method === 'GET' && url.pathname === '/' && req.headers.host === `${name}:${port}` && same(url.searchParams.get('state') ?? '', state);
    res.writeHead(ours ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    if (!ours) return void res.end(page('Nothing here', 'This page is used only while signing in to a mailbox.'));
    res.end(url.searchParams.get('code') ? page('You can close this tab', 'Go back to the Halfdoor page to choose what may be read. Nothing has been read yet.') : page('Not connected', 'You can close this tab. Nothing was connected.'), () => answer(url.searchParams));
  });
  const servers = [make()];
  try {
    await listen(servers[0]!, 0, '127.0.0.1');
    port = (servers[0]!.address() as AddressInfo).port;
    // Some computers send "localhost" to the newer kind of address first. Not having one is fine.
    if (name === 'localhost') { const six = make(); await listen(six, port, '::1').then(() => servers.push(six), () => {}) }
    const redirect = `http://${name}:${port}${provider === 'google' ? '/' : ''}`;
    o.openBrowser(`${hosts[provider].authorize}?${new URLSearchParams({
      client_id: app.client_id, response_type: 'code', redirect_uri: redirect, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
      ...(provider === 'google' ? { scope: permission, access_type: 'offline', prompt: 'consent select_account' }
        : { scope: `openid profile email offline_access ${permission}`, response_mode: 'query', prompt: 'select_account' }),
      ...(o.hint && { login_hint: o.hint }),
    })}`);

    const ended = new Promise<never>((_, fail) => {
      const stop = () => fail(failed('The sign-in was cancelled or took too long. Nothing was connected.'));
      if (o.signal.aborted) stop(); else o.signal.addEventListener('abort', stop, { once: true });
    });
    const q = await Promise.race([answered, ended]);
    const code = q.get('code');
    if (!code) {
      const admin = /AADSTS(?:90094|90095|65001|900941)|admin/i.test(`${q.get('error_subcode') ?? ''} ${q.get('error_description') ?? ''}`) || q.get('error') === 'admin_policy_enforced';
      throw failed(admin ? 'Your organization needs an administrator to approve Halfdoor before you can connect this account. Ask whoever looks after your email.' : 'The sign-in was not finished, or access was refused. Nothing was connected.');
    }
    const r = await request(hosts[provider].token, { once: true, form: { ...appFields(app), grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier } });
    if (r.status !== 200) throw failed(provider === 'google' && r.json?.error === 'invalid_client' ? 'Google did not accept this app registration. Check its client id and client secret.' : 'The sign-in could not be completed. Try again.');
    // A person can untick the permission on Google's page.
    const given = text(r.json?.scope).toLowerCase().split(' ');
    if (!given.some(s => s === permission.toLowerCase() || s === permission.toLowerCase().split('/').at(-1))) throw failed('You signed in, but did not allow Halfdoor to read mail, so nothing was connected. Try again and leave that permission ticked.');
    const t = tokens(r.json, o.now());
    return { ...t, address: await whose(provider, hosts, t.access, text(r.json?.id_token)) };
  } finally {
    for (const s of servers) { s.close(); s.closeIdleConnections() }
  }
}

async function whose(provider: MailProvider, hosts: Hosts, access: string, idToken: string): Promise<string> {
  let address = '';
  if (provider === 'google') address = text((await request(`${hosts.google.api}/profile`, { token: access })).json?.emailAddress);
  else {
    // Straight from Microsoft over an encrypted connection, so its signature adds nothing here.
    try { const c = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')); address = text(c.email) || text(c.preferred_username) } catch { /* handled below */ }
  }
  address = address.trim().toLowerCase();
  if (address.length < 3 || address.length > 320 || /\s/.test(address)) throw unavailable();
  return address;
}

/** A new short-lived pass. Throws sign_in_needed when the person has to sign in again. */
export async function renew(provider: MailProvider, app: MailApp, hosts: Hosts, refresh: string, now: () => number): Promise<Tokens> {
  const r = await request(hosts[provider].token, { form: { ...appFields(app), grant_type: 'refresh_token', refresh_token: refresh } });
  if (r.status === 400 || r.status === 401) throw signInNeeded();
  if (r.status !== 200) throw unavailable();
  return tokens(r.json, now(), refresh);
}

/** Tells Google the sign-in is over. Microsoft has no such call: there the person removes the app on their account page. */
export async function revoke(provider: MailProvider, hosts: Hosts, token: string): Promise<void> {
  if (provider === 'google') await request(hosts.google.revoke, { form: { token }, once: true }).catch(() => {});
}
