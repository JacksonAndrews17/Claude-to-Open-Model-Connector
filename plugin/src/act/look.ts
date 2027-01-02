/**
 * What runs inside a page, in a world of its own that the page's scripts can't reach. It reads what a person could
 * see, numbers what can be pressed or filled, and never gives the content of a secret field.
 */
export interface SeenThing {
  n: number; role: 'link' | 'button' | 'field'; /** How it stands in the text: its number, kind and label, and then what it holds. */ wrote: [string, string]; /** What it says. */ label: string; /** All its words, also hidden ones. */ labels: string[];
  /** For a link: the whole address. Never shown to the model. */ href?: string;
  /** For a field. */ type?: string; value?: string; options?: string[]; required?: boolean; checked?: boolean;
  /** For a button: where pressing it really sends to, and if that only asks for a page. */ action?: string; asks?: boolean;
  /** Which form it belongs to. */ form: number;
}
export interface SeenForm { /** Where it says it sends to. */ action: string; /** It only asks for a page. */ asks: boolean; /** A form of the page, not just a part of it. */ real: boolean; near: string; /** Labels of secret fields in it. */ secrets: string[]; /** A file can be added here. */ files: string[]; unread: boolean }
export interface Seen { /** Another one for each page. */ doc: string; url: string; title: string; /** Text with [3] in front of what has a number. */ text: string; things: SeenThing[]; forms: SeenForm[]; password: boolean; pays: boolean; /** Parts from other sites that could not be read. */ frames: string[] }

const SCRIPT = () => {
  const W = globalThis as any, T = W.__hd ??= { doc: Math.random().toString(36).slice(2), ids: new WeakMap(), byId: new Map(), next: 1 };
  const SECRET = /pass.?(?:word|code|phrase)|\botp\b|one.?time|\b2fa\b|\bcvv\b|\bcvc\b|card.?(?:number|no\b)|security.?(?:code|number)|\bpin\b|verification.?code|\biban\b.*secret|kennwort|passwort|mot de passe|contraseña|senha|wachtwoord/i;
  const AUTO = /one-time-code|current-password|new-password|\bcc-/i, PAY = /stripe|paypal|braintree|adyen|checkout\.com|squareup|square\.site|klarna|worldpay|mollie|razorpay|pay\.google|applepay|recurly|paddle/i;
  const tidy = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const shown = (el: any) => {
    if (!el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    const r = el.getBoundingClientRect(), x = r.left + scrollX, y = r.top + scrollY;
    if (getComputedStyle(el).display === 'contents') return true;
    return (r.width > 1 && r.height > 1 || el.scrollWidth > 1 && el.scrollHeight > 1 && getComputedStyle(el).overflow === 'visible') && x + Math.max(r.width, el.scrollWidth) > 0 && y + Math.max(r.height, el.scrollHeight) > 0 && parseFloat(getComputedStyle(el).fontSize) >= 5;
  };
  const byIds = (el: any, a: string) => (el.getAttribute(a) ?? '').split(/\s+/).map((i: string) => i && el.getRootNode().getElementById?.(i)?.textContent).filter(Boolean).join(' ');
  const idOf = (el: any) => { let n = T.ids.get(el); if (!n) { T.ids.set(el, n = T.next++); T.byId.set(n, new WeakRef(el)) } return n };
  const forms: any[] = [], formEls: any[] = [], things: any[] = [], frames: string[] = [];
  let out = '', password = false, pays = false;
  const region = (el: any) => {
    const f = el.form ?? el.closest?.('form');
    if (f) return f;
    const d = el.closest?.('dialog,[role=dialog],[role=alertdialog]');
    if (d) return d;
    let r = el.parentElement ?? el;
    for (let k = 0; k < 6 && r.parentElement && r.parentElement !== document.body && !(r.innerText?.length > 200 && r.querySelector('input,textarea,select,[contenteditable]')) && (r.parentElement.innerText?.length ?? 0) < 3000; k++) r = r.parentElement;
    return r;
  };
  const formOf = (el: any) => {
    const r = region(el); let i = formEls.indexOf(r);
    if (i < 0) { i = formEls.push(r) - 1; let action = location.href; if (r.tagName === 'FORM') try { action = new URL(r.getAttribute('action') || location.href, location.href).href } catch { action = 'unknown:' } forms.push({ action, asks: r.tagName === 'FORM' && r.method !== 'post', real: r.tagName === 'FORM', near: tidy(r.innerText).slice(0, 6000), secrets: [], files: [], unread: false }) }
    return i;
  };
  const named = (el: any) => tidy(el.getAttribute('aria-label') || byIds(el, 'aria-labelledby') || [...el.labels ?? []].map((l: any) => l.innerText).join(' ') || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '').slice(0, 300);
  const words = (el: any) => [el.tagName === 'INPUT' ? el.value || el.alt || el.type : el.innerText, el.getAttribute('aria-label'), byIds(el, 'aria-labelledby'), el.getAttribute('title'), ...[...el.querySelectorAll?.('img[alt],svg[aria-label],svg title') ?? []].map((i: any) => i.getAttribute?.('alt') || i.getAttribute?.('aria-label') || i.textContent)].map(tidy).filter(Boolean).map(s => s.slice(0, 200));
  const flat = (s: string) => s.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n');
  const add = (el: any, role: string, label: string, more: object) => { const t = { n: idOf(el), role, label, labels: [label], form: formOf(el), ...more }; things.push(t); return t };
  /** Puts a thing into the text, and keeps how it stands there, so what is really one can be told from text that looks like one. */
  const put = (t: any, kind: string, says: string, holds = '') => { const head = `[${t.n}] ${kind} "${says}"`; t.wrote = [flat(head), flat(holds).trimEnd()]; out += ` ${head}${holds} ` };
  /** A button can send its form to another place, and in another way, than the form says. */
  const sends = (el: any) => {
    const f = el.form;
    if (!f || !/^(?:submit|image)$/.test(el.type)) return {};
    let action: string | undefined; if (el.hasAttribute('formaction')) try { action = new URL(el.getAttribute('formaction') || location.href, location.href).href } catch { action = 'unknown:' }
    return { ...(action !== undefined && { action }), ...(el.hasAttribute('formmethod') && { asks: el.formMethod !== 'post' }) };
  };
  const BLOCK = /^(?:P|DIV|LI|TR|H[1-6]|SECTION|ARTICLE|HEADER|FOOTER|NAV|MAIN|FORM|TABLE|UL|OL|BR|HR|FIELDSET|DT|DD|LABEL|ASIDE|BLOCKQUOTE|PRE)$/;
  function walk(node: any): void {
    if (out.length > 200_000 || things.length > 1500) return;
    if (node.nodeType === 3) { const s = node.data.replace(/\s+/g, ' '); if (s.trim() && node.parentElement && shown(node.parentElement)) out += s; return }
    if (node.nodeType !== 1) return;
    const el = node, tag = el.tagName;
    if (/^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD)$/.test(tag)) return;
    if (/^(?:IFRAME|FRAME|OBJECT|EMBED)$/.test(tag)) {
      let host = ''; try { host = new URL(el.src || el.data || 'about:blank', location.href).hostname } catch { /* none */ }
      if (PAY.test(el.src ?? '')) pays = true;
      if (shown(el) && el.getBoundingClientRect().width > 40 && el.getBoundingClientRect().height > 20) { frames.push(host || 'this page'); const f = el.closest('form,dialog,[role=dialog]'); if (f) forms[formOf(el)].unread = true; out += `\n(a part from ${host || 'this page'} that can't be read)\n` }
      return;
    }
    const role = el.getAttribute('role') ?? '', type = (el.getAttribute('type') ?? '').toLowerCase();
    const isButton = tag === 'BUTTON' || (tag === 'INPUT' && /^(?:submit|button|image|reset)$/.test(type)) || role === 'button' || tag === 'SUMMARY' || (tag === 'A' && !/^https?:/.test(el.href ?? '')) || (tag === 'A' && (el.getAttribute('href') ?? '').startsWith('#') && el.hasAttribute('onclick'));
    const rich = el.isContentEditable && !el.parentElement?.isContentEditable, isField = !isButton && (/^(?:INPUT|TEXTAREA|SELECT)$/.test(tag) || rich || role === 'textbox');
    if (BLOCK.test(tag)) out += '\n';
    if (isField && type !== 'hidden') {
      const hints = [type, el.name, el.id, named(el), el.getAttribute('placeholder')].join(' '), secret = type === 'password' || AUTO.test(el.getAttribute('autocomplete') ?? '') || SECRET.test(hints);
      const box = type === 'checkbox' || type === 'radio', see = shown(el) || (box && [...el.labels ?? []].some(shown));
      if (/\bcc-|card.?(?:number|no\b)|\bcv[vc]\b/i.test(`${el.getAttribute('autocomplete')} ${hints}`)) pays = true;
      if (see) {
        const label = named(el) || (box ? tidy(el.parentElement?.innerText).slice(0, 300) : ''), f = forms[formOf(el)];
        if (type === 'password') password = true;
        if (secret) { f.secrets.push(label || 'A secret'); out += ` (${label || 'a secret field'}: only the person fills this in) ` }
        else if (type === 'file') { f.files.push(label || 'A file'); out += ` (${label || 'a file'}: only the person can add this) ` }
        else {
          const kind = rich ? 'rich' : tag === 'SELECT' ? 'select' : tag === 'TEXTAREA' ? 'long' : type || 'text', options = tag === 'SELECT' ? [...el.options].slice(0, 80).map((o: any) => tidy(o.label || o.text)) : undefined;
          const value = box ? '' : tag === 'SELECT' ? tidy(el.selectedOptions[0]?.label) : rich ? el.innerText.trim() : el.value;
          const t = add(el, 'field', label, { type: kind, value: String(value ?? '').slice(0, 5000), required: !!el.required, ...(options && { options }), ...(box && { checked: !!el.checked }) });
          put(t, kind === 'rich' || kind === 'long' ? 'text box' : kind, label, `${box ? (el.checked ? ' (ticked)' : ' (not ticked)') : value ? ` = "${String(value).slice(0, 200)}"` : ''}${options ? ` choices: ${options.slice(0, 40).join(' | ')}` : ''}${el.required ? ' (needed)' : ''}`);
        }
      }
      return;
    }
    if (isButton) { if (shown(el)) { const all = words(el), t = add(el, 'button', all[0] ?? '', { labels: all.length ? all : [''], ...sends(el), ...(el.disabled && { type: 'off' }) }); put(t, 'button', all[0] ?? 'no words on it', el.disabled ? ' (off)' : '') } return }
    if (tag === 'A') { if (shown(el) || [...el.children].some(shown)) { const all = words(el), t = add(el, 'link', (all[0] ?? '').slice(0, 200), { href: el.href }); put(t, 'link', (all[0] ?? 'picture').slice(0, 200)) } return }
    if (tag === 'IMG') { const alt = tidy(el.alt); if (alt && shown(el)) out += ` (picture: ${alt.slice(0, 200)}) `; return }
    for (const c of (el.shadowRoot ?? el).childNodes) walk(c);
    if (tag === 'SLOT') for (const c of el.assignedNodes()) walk(c);
    if (BLOCK.test(tag)) out += '\n'; else if (/^T[DH]$/.test(tag)) out += ' | ';
  }
  if (document.body) walk(document.body);
  return { doc: T.doc as string, url: location.href, title: tidy(document.title).slice(0, 300), text: flat(out).trim(), things, forms, password, pays, frames };
};
export const LOOK = `(${SCRIPT})()`;

/** Gets one field ready to be typed in, or sets it. Answers 'type' when the text has to be typed. */
const SET = (n: number, value: string) => {
  const el = (globalThis as any).__hd?.byId.get(n)?.deref();
  if (!el?.isConnected) return 'gone';
  el.scrollIntoView({ block: 'center' });
  const say = () => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) };
  if (el.tagName === 'SELECT') {
    const o = [...el.options].find((x: any) => (x.label || x.text).replace(/\s+/g, ' ').trim() === value);
    if (!o) return 'no_choice';
    el.value = (o as any).value; (o as any).selected = true; say(); return 'set';
  }
  if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked !== (value === 'yes')) el.click(); return el.checked === (value === 'yes') ? 'set' : 'gone' }
  if (/^(?:date|time|month|week|datetime-local|color|range)$/.test(el.type)) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value); say(); return el.value ? 'set' : 'no_choice' }
  el.focus();
  if (el.select && el.tagName !== 'DIV') el.select(); else { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection()!; s.removeAllRanges(); s.addRange(r) }
  return (el.getRootNode() as any).activeElement === el || el.contains((el.getRootNode() as any).activeElement) ? 'type' : 'gone';
};
export const setField = (n: number, value: string): string => `(${SET})(${Number(n)}, ${JSON.stringify(value)})`;

/** The middle of a thing on the screen, if nothing lies over it. */
const WHERE = (n: number) => {
  const el = (globalThis as any).__hd?.byId.get(n)?.deref();
  if (!el?.isConnected) return 'gone';
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  let top: any = document.elementFromPoint(x, y);
  while (top?.shadowRoot) { const t = top.shadowRoot.elementFromPoint(x, y); if (!t || t === top) break; top = t }
  for (let t = top; t; t = t.parentNode ?? t.host) if (t === el) return { x, y };
  return 'covered';
};
export const whereIsIt = (n: number): string => `(${WHERE})(${Number(n)})`;
