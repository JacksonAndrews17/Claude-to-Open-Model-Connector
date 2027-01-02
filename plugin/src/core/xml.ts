/** Reading XML, for Word and Excel files. Also runs in a browser, so nothing from Node is used here. */

/** Element and attribute names are kept without their namespace prefix. */
export interface El { name: string; attrs: Record<string, string>; kids: (El | string)[] }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (all, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? all);
const local = (name: string) => name.slice(name.indexOf(':') + 1);

export function xml(data: Uint8Array): El {
  const source = new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : 'utf-8', { fatal: true }).decode(data);
  const top: El = { name: '', attrs: {}, kids: [] };
  const open = [top];
  const names = [''];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/g;
  for (const [, cdata, closing, opening, attrs, selfClosing, text, stray] of source.matchAll(token)) {
    const parent = open.at(-1)!;
    // Also catches DOCTYPE, so no entity can be defined.
    if (stray) throw new Error('bad xml');
    if (cdata !== undefined) parent.kids.push(cdata);
    else if (text !== undefined) parent.kids.push(decode(text));
    else if (closing !== undefined) {
      if (open.length < 2 || names.pop() !== closing) throw new Error('bad xml');
      open.pop();
      // Newer Word features come with an older copy beside them. Keep the newer one only.
      if (parent.name === 'AlternateContent') {
        const above = open.at(-1)!;
        above.kids.pop();
        for (const k of kid(parent, 'Choice')?.kids ?? []) above.kids.push(k);
      }
    } else if (opening !== undefined) {
      const el: El = { name: local(opening), attrs: {}, kids: [] };
      for (const [, key, a, b] of attrs!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attrs[local(key!)] = decode(a ?? b!);
      parent.kids.push(el);
      if (!selfClosing) { open.push(el); names.push(opening); }
    }
  }
  if (open.length !== 1) throw new Error('cut off xml');
  return top;
}

export const elements = (e: El | undefined): El[] => e ? e.kids.filter((k): k is El => typeof k !== 'string') : [];
export const all = (e: El | undefined, name: string) => elements(e).filter(k => k.name === name);
export function kid(e: El | undefined, ...path: string[]): El | undefined {
  for (const name of path) e = elements(e).find(k => k.name === name);
  return e;
}
export const val = (e: El | undefined, ...path: string[]) => kid(e, ...path)?.attrs.val;
