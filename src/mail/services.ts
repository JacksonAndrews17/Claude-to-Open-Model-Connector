/** What differs between Gmail and Outlook. Both only ever read: no request here can change, send or delete anything. */
import { LwError } from '../contract/index.ts';
import type { MailScope } from '../contract/index.ts';
import type { Hosts } from './apps.ts';
import { unavailable } from './http.ts';
import { decode, headerText, htmlText, line, people, tidy } from './text.ts';
import type { Head, Person } from './text.ts';

/** Reads one address of the mail service, with the person's sign-in. */
export type Get = (url: string, headers?: Record<string, string>) => Promise<any>;
export interface MailFolder { id: string; name: string }
export interface Service {
  folders(get: Get): Promise<MailFolder[]>;
  /** Messages of one folder that arrived since then, newest first, a few at a time. */
  heads(get: Get, scope: MailScope, folder: string, since: number): AsyncGenerator<Head[]>;
  /** The message's own text. Attachments are not fetched on their own. */
  body(get: Get, id: string): Promise<string>;
}

const list = (v: unknown): any[] => Array.isArray(v) ? v : [];
const text = (v: unknown): string => typeof v === 'string' ? v : '';
const id = (v: unknown): string => { const s = text(v); if (!s) throw unavailable(); return s };

const SHOWN: Record<string, string> = { INBOX: 'Inbox', SENT: 'Sent', STARRED: 'Starred', IMPORTANT: 'Important' };
const AT_ONCE = 8, NEXT = 24;

export function google(hosts: Hosts['google']): Service {
  const at = (path: string, q: Record<string, string> = {}) => `${hosts.api}/${path}?${new URLSearchParams(q)}`;
  async function head(get: Get, m: string): Promise<Head> {
    const url = at(`messages/${encodeURIComponent(m)}`, { format: 'metadata' }) + ['From', 'To', 'Cc', 'Bcc', 'Subject'].map(h => `&metadataHeaders=${h}`).join('');
    const r = await get(url), headers = list(r?.payload?.headers);
    const all = (name: string) => headers.filter(h => text(h?.name).toLowerCase() === name).map(h => headerText(text(h.value)));
    // Names are decoded after splitting, so a comma hidden in an encoded name cannot invent a person.
    const who = (name: string): Person[] => headers.filter(h => text(h?.name).toLowerCase() === name).flatMap(h => people(text(h.value))).map(p => ({ name: line(headerText(p.name), 200), address: p.address }));
    return { id: m, at: Number(r?.internalDate) || 0, from: who('from'), to: who('to'), cc: who('cc'), bcc: who('bcc'), subject: line(all('subject')[0]) };
  }
  return {
    async folders(get) {
      return list((await get(at('labels')))?.labels).flatMap(l => {
        const name = l?.type === 'user' ? line(l.name, 200) : SHOWN[text(l?.id)];
        return name ? [{ id: id(l.id), name }] : [];
      });
    },
    async *heads(get, scope, folder, since) {
      const who = scope.only.flatMap(a => [`from:${a}`, `to:${a}`, `cc:${a}`]).join(' ');
      let page = '';
      do {
        const r = await get(at('messages', {
          labelIds: folder, maxResults: '100', ...(page && { pageToken: page }),
          // Gmail refuses a search with the smaller permission, so there the dates and people are checked afterwards only.
          ...(scope.read === 'full' && { q: `after:${Math.floor(since / 1000)}${who && who.length < 1500 ? ` {${who}}` : ''}` }),
        }));
        const ids = list(r?.messages).map(m => id(m?.id));
        for (let i = 0; i < ids.length; i += NEXT) {
          const some = ids.slice(i, i + NEXT), got: Head[] = [];
          let n = 0;
          await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (n < some.length) { const k = n++; got[k] = await head(get, some[k]!) } }));
          yield got;
        }
        page = text(r?.nextPageToken);
      } while (page);
    },
    async body(get, m) {
      const r = await get(at(`messages/${encodeURIComponent(m)}`, { format: 'full' }));
      let plain = '', html = '', seen = 0;
      const walk = (p: any, depth: number) => {
        if (!p || depth > 20 || ++seen > 500 || text(p.filename)) return;
        const type = text(p.mimeType).toLowerCase(), data = text(p.body?.data);
        if (data && (type === 'text/plain' || type === 'text/html')) {
          const said = list(p.headers).find(h => text(h?.name).toLowerCase() === 'content-type'), charset = /charset="?([\w-]{1,40})/i.exec(text(said?.value))?.[1];
          const t = decode(Buffer.from(data, 'base64url'), charset);
          if (type === 'text/plain') plain += `${t}\n`; else html += t;
        }
        for (const c of list(p.parts)) walk(c, depth + 1);
      };
      walk(r?.payload, 0);
      return plain.trim() ? tidy(plain) : htmlText(html);
    },
  };
}

// Message ids that stay the same when a message is moved.
const SAME_ID = 'IdType="ImmutableId"';

export function microsoft(hosts: Hosts['microsoft']): Service {
  const at = (path: string, q: Record<string, string>) => `${hosts.api}/${path}?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
  /** The next page's address comes from the reply, so it must still be Microsoft's, or the sign-in could be sent elsewhere. */
  const next = (r: any): string => {
    const url = text(r?.['@odata.nextLink']);
    if (url && new URL(url).origin !== new URL(hosts.api).origin) throw unavailable();
    return url;
  };
  const one = (p: any): Person[] => { const e = p?.emailAddress, address = line(e?.address, 320).toLowerCase(); return address ? [{ name: line(e?.name, 200), address }] : [] };
  const many = (v: unknown) => list(v).flatMap(one);
  return {
    async folders(get) {
      const out: MailFolder[] = [];
      const walk = async (path: string, before: string, depth: number) => {
        for (let url = at(path, { $select: 'id,displayName,childFolderCount', $top: '100' }); url && out.length < 500;) {
          const r = await get(url, { prefer: SAME_ID });
          for (const f of list(r?.value)) {
            const name = `${before}${line(f?.displayName, 100)}`.slice(0, 200);
            out.push({ id: id(f?.id), name });
            if (f.childFolderCount > 0 && depth < 4) await walk(`mailFolders/${encodeURIComponent(f.id)}/childFolders`, `${name} / `, depth + 1);
          }
          url = next(r);
        }
      };
      await walk('mailFolders', '', 0);
      return out;
    },
    async *heads(get, _scope, folder, since) {
      let url = at(`mailFolders/${encodeURIComponent(folder)}/messages`, {
        $select: 'id,subject,from,toRecipients,ccRecipients,bccRecipients,receivedDateTime',
        $filter: `receivedDateTime ge ${new Date(since).toISOString()}`, $orderby: 'receivedDateTime desc', $top: '50',
      });
      while (url) {
        const r = await get(url, { prefer: SAME_ID });
        yield list(r?.value).map((m): Head => ({
          id: id(m?.id), at: Date.parse(text(m.receivedDateTime)) || 0, from: one(m.from), to: many(m.toRecipients), cc: many(m.ccRecipients), bcc: many(m.bccRecipients), subject: line(m.subject),
        }));
        url = next(r);
      }
    },
    async body(get, m) {
      const r = await get(at(`messages/${encodeURIComponent(m)}`, { $select: 'body' }), { prefer: `${SAME_ID}, outlook.body-content-type="text"` });
      const b = r?.body;
      if (typeof b?.content !== 'string') throw new LwError('unreadable_file', 'A message could not be read.');
      return b.contentType === 'html' ? htmlText(b.content) : tidy(b.content);
    },
  };
}
