/** The dashboard over HTTP on 127.0.0.1. It can open the approval page and stop work. It can never release or loosen anything. */
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { TOOLS } from '../contract/tools.ts';
import type { LocalCore } from '../core/api.ts';
import { JobId } from '../contract/common.ts';

/** The 3D page when it was shipped, otherwise the light one. */
const PAGES = ['halfdoor-floor-3d.html', 'halfdoor-floor.html'].map(f => new URL(`../../dashboard/${f}`, import.meta.url));
const ROUTES: Record<string, 'GET' | 'POST'> = {
  '/floor': 'GET', '/floor/status': 'GET', '/floor/events': 'GET', '/floor/open-approval': 'POST',
  '/floor/cancel': 'POST', '/floor/stop': 'POST',
};
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
/** The floor as the app's Home shows it: in a sandbox with no address of its own, where it can fetch nothing. The app hands it its counts. */
const FRAMED = (app: string) => "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; "
  + `frame-ancestors ${app}; base-uri 'none'; form-action 'none'`;
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; "
  + "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export function floorRoutes(o: {
  core: Pick<LocalCore, 'floorStatus' | 'floorEvents' | 'cancelForPerson' | 'stopEverything'>;
  /** `show` is what the page shows first. The page checks it and ignores anything it does not know. */
  openApproval?: (show?: string) => void | Promise<void>;
  /** Another page file, for tests. */
  page?: string;
}): (req: IncomingMessage, res: ServerResponse) => boolean {
  const send = (res: ServerResponse, status: number, body?: string, type = 'application/json', extra = {}) => {
    res.writeHead(status, { ...HEADERS, ...extra, ...(body === undefined ? {} : { 'Content-Type': `${type}; charset=utf-8` }) });
    res.end(body);
  };
  const fail = (res: ServerResponse, status: number, code: string, extra = {}) =>
    send(res, status, JSON.stringify({ error: { code } }), 'application/json', extra);

  async function handle(req: IncomingMessage, res: ServerResponse, path: string, query: string) {
    const { host, origin } = req.headers;
    const port = req.socket.localPort;
    if (!port || (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)) return fail(res, 403, 'forbidden');
    if ((origin !== undefined || req.method === 'POST') && origin !== `http://${host}`) return fail(res, 403, 'forbidden');
    const method = ROUTES[path]!;
    if (req.method !== method) return fail(res, 405, 'method_not_allowed', { Allow: method });

    if (path === '/floor') {
      const framed = new URLSearchParams(query).get('in') === 'home';
      const meta = `<meta name="lw-source" content="local"${o.openApproval ? ' data-approval="1"' : ''}>`;
      const html = await (o.page ? readFile(o.page, 'utf8') : readFile(PAGES[0]!, 'utf8').catch(() => readFile(PAGES[1]!, 'utf8')));
      return send(res, 200, html.replace(/<head(\s[^>]*)?>/i, head => head + meta), 'text/html', framed ? { 'Content-Security-Policy': FRAMED(`http://127.0.0.1:${port}`), 'X-Frame-Options': 'SAMEORIGIN' } : { 'Content-Security-Policy': CSP });
    }
    if (path === '/floor/status') return send(res, 200, JSON.stringify(await o.core.floorStatus()));
    if (path === '/floor/events') {
      const raw = Object.fromEntries([...new URLSearchParams(query)]
        .map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v]));
      const input = TOOLS.floor_events.input.safeParse(raw);
      if (!input.success) return fail(res, 400, 'bad_input');
      return send(res, 200, JSON.stringify(await o.core.floorEvents(input.data)));
    }
    if (path === '/floor/stop') { await o.core.stopEverything(); return send(res, 204); }
    if (path === '/floor/cancel') {
      const id = JobId.safeParse(new URLSearchParams(query).get('job'));
      if (!id.success) return fail(res, 400, 'bad_input');
      try { o.core.cancelForPerson(id.data); } catch { return fail(res, 404, 'unknown_job'); }
      return send(res, 204);
    }
    if (!o.openApproval) return fail(res, 404, 'not_found');
    await o.openApproval(new URLSearchParams(query).get('show') ?? undefined);
    send(res, 204);
  }

  return (req, res) => {
    const url = req.url ?? '';
    const q = url.indexOf('?');
    const path = q < 0 ? url : url.slice(0, q);
    if (!Object.hasOwn(ROUTES, path)) return false;
    handle(req, res, path, q < 0 ? '' : url.slice(q + 1)).catch(() => {
      if (res.headersSent) res.destroy(); else fail(res, 500, 'internal');
    });
    return true;
  };
}
