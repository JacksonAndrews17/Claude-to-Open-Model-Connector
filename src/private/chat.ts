/**
 * The person's private chat with the model on this computer. Nothing here can send, approve, add a
 * folder or change a setting: this file only has functions that read. It can suggest, and the page
 * turns a suggestion into a button for the person. Claude has no tool for it, no event tells of it,
 * and what was said stays in memory until the person clears it or Halfdoor ends.
 */
import { LwError } from '../contract/index.ts';
import type { Find } from '../contract/index.ts';
import { Find as FindSchema } from '../contract/tools.ts';
import type { ModelClient, ReadySource, Sources } from '../core/api.ts';
import { best, startSearch, typedText } from '../core/find.ts';
import type { Hit } from '../core/find.ts';
import { budget, split, tokens } from '../core/split.ts';
import { askFile, changeAnswer, piecesToDrop, readPrompt, readWish, searchWords, sortAsk, talk } from './chat-model.ts';
import type { Ask, KindOfAsk } from './chat-model.ts';
import type { Desk } from './desk.ts';
import { clean, KINDS, locate, patternSecrets } from './redact.ts';
import { searchBoth } from './specialist-host.ts';
import type { Specialist } from './specialist-host.ts';
import type { Secret } from './redact.ts';
import { labelWord } from './types.ts';
import type { ChatFound, ChatReply, ChatState, ChatTurn, PageItem } from './types.ts';
import { MAX_WISHES, readWishes, tidyWish, writeWishes } from './wishes.ts';
import type { Wish } from './wishes.ts';

export const MAX_ASK_CHARS = 2000;
const MOST_TURNS = 60, MOST_FILES = 5, MOST_PIECES = 3, SEARCH_MS = 30_000, MOST_BEFORE = 6;

export interface ChatRequest {
  text: string;
  /** The answer on screen. */ about?: { key: string; hash: string };
  /** Look only in this folder. */ source?: string;
  /** What a ready-made button asks for, so the model needn't work it out. */ as?: KindOfAsk;
}
export interface Chat {
  /** Starts on it and returns at once. What comes of it shows up in `state`. */
  ask(r: ChatRequest): void;
  state(): ChatState;
  stop(): void;
  clear(): void;
  wishes(): Wish[];
  /** Saves the whole list. The model is asked first which private details a new one holds. */
  setWishes(list: string[]): Promise<void>;
  readonly running: boolean;
}

const LABEL = /\[(?:[a-z]+ \d+|hidden)\]/g;
const flat = (s: string) => clean(s).toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim();
const SKIP = new Set('the and for are was were how much many what when where which who whose why does did has have had can could should would with from into that this these those there their they them then than about tell show find give please any all our your mine his her its not you'.split(' '));

/** A flat list answer, or undefined if its form is anything else. */
function flatList(text: string): Record<string, string | number | boolean | null>[] | undefined {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every(y => y === null || typeof y !== 'object')) ? v as Record<string, string | number | boolean | null>[] : undefined;
  } catch { return undefined }
}
function shapeOf(list: Record<string, unknown>[]): object {
  const keys = [...new Set(list.flatMap(x => Object.keys(x)))];
  const type = (k: string) => [...new Set([...list.map(x => typeof x[k]).filter(t => t === 'number' || t === 'boolean'), 'string', 'null'])];
  return { type: 'array', maxItems: list.length, items: { type: 'object', additionalProperties: false, required: keys, properties: Object.fromEntries(keys.map(k => [k, { type: type(k) }])) } };
}
/** Takes pieces out. A whole sentence goes, and part of one leaves a mark, so that nobody reads the rest as complete. */
export function drop(text: string, pieces: string[]): string {
  let out = text;
  for (const p of [...pieces].sort((a, b) => b.length - a.length)) {
    if (!p.replace(LABEL, '').trim() && !/^\[/.test(p)) continue;
    for (let at = out.indexOf(p); at >= 0;) {
      const end = at + p.length, labels = [...out.matchAll(LABEL)].map(m => ({ s: m.index, e: m.index + m[0].length }));
      // Never cuts through a label.
      if (labels.some(l => (at > l.s && at < l.e) || (end > l.s && end < l.e))) { at = out.indexOf(p, at + 1); continue }
      const before = out.slice(0, at), after = out.slice(end);
      const starts = /(?:^|[.!?]\s+|\n\s*)$/.test(before), ends = /[.!?]$/.test(p) ? /^(?:\s|$)/.test(after) : /^\s*(?:[.!?](?:\s|$)|$|\n)/.test(after);
      if (starts && ends) { out = (before + after.replace(/^[ \t]*[.!?]?[ \t]*/, '')).trimEnd(); at = out.indexOf(p, at) }
      else { out = `${before}[hidden]${after}`; at = out.indexOf(p, at + 8) }
    }
  }
  return out;
}
/** Names and numbers that a suggestion has and the answer did not. */
export function added(was: string, now: string): string[] {
  const old = flat(was);
  return [...new Set((now.replace(LABEL, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}.,'\u2019-]*/gu) ?? []).map(w => w.replace(/[.,'\u2019-]+$/, ''))
    .filter((w, i, all) => /\d/.test(w) || (/^\p{Lu}/u.test(w) && i > 0 && !/^(?:I|The|A|An|It|They|This|Either|Both|He|She|We|In|On|No|There)$/.test(w) && all.length > 1)).filter(w => !old.includes(flat(w))))].slice(0, 8);
}

export function createChat(o: {
  home: string; desk: Pick<Desk, 'jobs' | 'source' | 'reword'>; stopped: () => boolean;
  /** The settings now. Throws if the model is not on this computer, or `folder` may not go where it is. */ use: (folder?: string) => { sources: Sources; model: ModelClient };
  folderName: (s: ReadySource) => string;
  /** The chat stopped using the model, so jobs can have all of it again. */ onFree?: () => void;
  /** The small model that only finds private details. */ specialist?: Specialist;
}): Chat {
  let turns: ChatTurn[] = [], current: AbortController | undefined, doing = '', next = 1;

  const say = (reply: ChatReply) => { turns.push({ id: next++, from: 'model', ...reply }); turns = turns.slice(-MOST_TURNS) };
  const open = (about?: ChatRequest['about']): PageItem & { folder: string } | undefined => {
    if (!about) return undefined;
    for (const j of o.desk.jobs()) for (const i of j.items) if (i.key === about.key && i.hash === about.hash) return { ...i, folder: j.source };
    return undefined;
  };
  const ready = async (signal: AbortSignal, folder?: string): Promise<Ask & { sources: Sources }> => {
    const { sources, model } = o.use(folder);
    return { sources, model, signal, context: (await model.probe()).context_tokens };
  };
  /** The person's last messages, so that "and when does it end?" makes sense. */
  const before = () => turns.slice(0, -1).slice(-MOST_BEFORE);
  const earlier = () => before().filter(t => t.from === 'person').at(-1)?.text.slice(0, 300) ?? '';

  async function change(a: Ask, i: PageItem, kind: 'change' | 'leave_out', request: string): Promise<ChatReply> {
    const room = Math.min(2048, Math.floor(a.context / 3));
    if (tokens(i.text) > room - 100 || tokens(i.text) * 2 + tokens(request) > a.context - 700) return { text: 'This answer is too long for the model to rewrite. Press Edit to change it yourself.' };
    const list = i.structured ? flatList(i.text) : undefined;
    if (i.structured && !list) return { text: 'This answer has a layout the model can\u2019t change safely. Press Edit to change it yourself.' };
    let out: string;
    if (kind === 'leave_out' && !list) {
      const pieces = (await piecesToDrop(a, i.text, request, Math.min(room, 600))).filter(p => i.text.includes(p));
      if (!pieces.length) return { text: 'I didn\u2019t find that in this answer, so there is nothing to take out. Read it once more, because I can miss things.', unsure: true };
      out = drop(i.text, pieces);
    } else {
      const r = await changeAnswer(a, i.text, request, room, list && shapeOf(list));
      if (!r.can) return { text: 'I didn\u2019t make that change. I can shorten this answer, reword it or take things out, but I can\u2019t add facts to it. Try saying it another way, or press Edit to change it yourself.' };
      out = list ? Array.isArray(r.answer) ? JSON.stringify(r.answer, null, 2) : '' : typeof r.answer === 'string' ? r.answer.trim() : '';
    }
    if (!out || (list && !flatList(out) && out !== '[]')) return { text: 'Nothing would be left of this answer. If Claude shouldn\u2019t have it, press Don\u2019t send.' };
    // A label the answer never had would point Claude at someone else.
    const labels = new Set(i.text.match(LABEL));
    if ((out.match(LABEL) ?? []).some(l => l !== '[hidden]' && !labels.has(l))) return { text: 'I mixed up the hidden details, so I threw my version away. Press Edit to change it yourself.', unsure: true };
    const extra = added(i.text, out);
    // Words that are new may be private ones, so they are checked like any answer.
    const found = extra.length ? (await searchBoth(out.replace(LABEL, ' '), a, o.specialist)).secrets : [];
    out = o.desk.reword(i.key, i.hash, out, found);
    if (out === i.text) return { text: 'I didn\u2019t manage to change anything. Try saying it another way, or press Edit to change it yourself.', unsure: true };
    return {
      text: 'Here is another version. Nothing is sent until you send it.', version: { key: i.key, hash: i.hash, text: out },
      ...(extra.length && { unsure: true as const, added: extra }),
    };
  }

  async function check(a: Ask, i: PageItem): Promise<ChatReply> {
    const text = i.text, bare = text.replace(LABEL, m => ' '.repeat(m.length));
    const { secrets, complete } = await searchBoth(text, a, o.specialist);
    const details: string[] = [];
    for (const s of [...secrets, ...patternSecrets(bare)] as Secret[]) for (const at of locate(bare, s)) {
      const v = bare.slice(at.start, at.end).trim();
      if (v.length > 1 && !details.some(d => d.includes(v)) && text.includes(v)) details.push(v);
    }
    const left = i.left_visible.length > 0;
    return {
      text: details.length ? details.length === 1 ? 'One thing in this answer may be private. Press it to hide it.' : `${details.length} things in this answer may be private. Press one to hide it.`
        : complete ? 'I didn\u2019t spot anything private in this answer. I miss things, so read it yourself before you send it.' : 'I couldn\u2019t check all of this answer. Read it carefully before you send it.',
      ...(details.length && { details: details.slice(0, 20), about: { key: i.key, hash: i.hash } }), ...(left && { left_visible: i.left_visible }), unsure: true,
    };
  }

  function why(i: PageItem, question: string): ChatReply {
    const asked = question.match(/\[?\b(name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden) (\d+)\b\]?/i);
    const one = asked && i.hidden.filter(h => h.label === `[${labelWord(asked[1]!)} ${asked[2]}]`), q = flat(question);
    const named = i.hidden.filter(h => h.value.length > 2 && q.includes(flat(h.value)));
    const hidden = one?.length ? one : named.length ? named : i.hidden;
    if (!hidden.length) return { text: 'Nothing was hidden in this answer.' };
    return { text: hidden.length === 1 ? 'This is what was hidden, and why.' : 'These were hidden, and this is why.', hidden: hidden.slice(0, 30) };
  }

  async function wish(a: Ask, text: string): Promise<ChatReply> {
    const idea = await readWish(a, text), said = flat(text);
    const words = [...new Set(idea.words.map(w => w.replace(/['\u2019]s$/u, '').trim()))].filter(w => w.length > 2 && said.includes(flat(w)));
    const rule = tidyWish(idea.rule) || tidyWish(text).slice(0, 200), must = idea.must_hide && (words.length > 0 || idea.kinds.length > 0);
    return {
      text: must ? 'A preference is only a request, and the model may not follow it. To make sure Claude never gets this, hide it.' : 'I can keep this in mind for every answer from your private folders. Change the words if they aren\u2019t right.',
      wish: rule, ...(must && { hide: { words, kinds: idea.kinds } }),
      ...(idea.must_hide && !must && { text: 'A preference is only a request, and the model may not follow it. If this must stay hidden, add the exact words in Settings, in \u201cWords to always hide\u201d.' }),
    };
  }

  /** Reads the pieces of a file that are most likely to have the answer. */
  async function read(a: Ask, source: string, name: string, text: string, scanned: boolean, question: string, words: string[]): Promise<ChatFound | undefined> {
    const room = budget(a.context, readPrompt + name + question + earlier()).text - 100;
    if (room < 256) throw new LwError('too_large', 'That question is too long for this model.');
    const score = (s: string) => { const t = flat(s); return words.reduce((n, w) => n + (t.includes(flat(w)) ? 1 : 0), 0) };
    const ranges = split(text, Math.min(room, 3000)), pieces = ranges.map((r, k) => ({ k, s: text.slice(...r) })).map(p => ({ ...p, n: score(p.s) })).sort((x, y) => y.n - x.n || x.k - y.k).slice(0, MOST_PIECES);
    let weak: ChatFound | undefined;
    for (const p of pieces) {
      const r = await askFile(a, name, p.s, question, earlier());
      if (!r.found) continue;
      const sure = flat(r.quote).length > 3 && flat(p.s).includes(flat(r.quote)) && !scanned;
      const found: ChatFound = { source, file: name, answer: r.answer, ...(sure ? { quote: r.quote } : { unsure: true as const }), ...(scanned && { scanned: true as const }), ...(ranges.length > MOST_PIECES && { part: true as const }) };
      if (sure) return found;
      weak ??= found;
    }
    return weak;
  }

  async function files(a: Ask & { sources: Sources }, r: ChatRequest, i: (PageItem & { folder: string }) | undefined): Promise<ChatReply> {
    const typed = [...new Set((flat(r.text).match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !SKIP.has(w)))];
    if (i) {
      doing = 'Reading the file behind this answer';
      const found = await read(a, i.folder, i.file, o.desk.source(i.key).text, i.flags.includes('scanned'), r.text, typed);
      if (found) return { text: '', found: [found], looked: { read: 1, files: 1 } };
    }
    const places = a.sources.all().filter(s => s.ready && s.kind === 'folder' && (!r.source || s.id === r.source));
    if (!places.length) return { text: a.sources.all().some(s => s.kind === 'mail') ? 'I can look in folders, not in mailboxes yet. Add a folder first.' : 'You have no folder I can look in yet. Add one under Folders.' };
    doing = 'Working out what to look for';
    const words = [...new Set([...typed, ...(await searchWords(a, r.text, earlier())).map(w => w.slice(0, 60))])].filter(w => /[\p{L}\p{N}].*[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(w)).slice(0, 10);
    const hits: (Hit & { s: ReadySource })[] = [], until = Date.now() + SEARCH_MS;
    let total = 0, unread = 0, cut = false;
    const all: { s: ReadySource; rel: string }[] = [];
    for (const s of places) {
      if (a.signal.aborted) break;
      doing = 'Looking through your files';
      const listed = await a.sources.list(s.id, Math.max(1000, until - Date.now()));
      total += listed.files.length; cut ||= listed.counting || listed.cut;
      if (all.length <= MOST_FILES) all.push(...listed.files.filter(f => !f.away).slice(0, MOST_FILES + 1).map(f => ({ s, rel: f.rel })));
      const find: Find | undefined = FindSchema.safeParse({ words }).data;
      if (!find) continue;
      const search = startSearch({ find, files: async () => listed.files, read: rel => typedText(a.sources, s.id, rel) });
      const stop = () => search.stop();
      a.signal.addEventListener('abort', stop);
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([search.finished, new Promise<void>(ok => { timer = setTimeout(ok, Math.max(0, until - Date.now())); a.signal.addEventListener('abort', () => ok(), { once: true }) })]).finally(() => { clearTimeout(timer); a.signal.removeEventListener('abort', stop) });
      cut ||= !search.done; search.stop();
      unread += search.unread + search.away;
      for (const h of search.hits.values()) hits.push({ ...h, s });
    }
    // In a handful of files, a missed word shouldn't be the reason for "not found".
    const chosen = total <= MOST_FILES && !cut ? all : best(hits, MOST_FILES).map(h => ({ s: (h as typeof hits[number]).s, rel: h.rel }));
    const found: ChatFound[] = [];
    let n = 0, failed = 0;
    for (const { s, rel } of chosen) {
      doing = `Reading ${++n} of ${chosen.length}`;
      try {
        const t = await a.sources.readAll(s.id, rel, { signal: a.signal });
        if (!t.text.trim()) { failed++; continue }
        const f = await read(a, s.id, rel, t.text, !!t.scanned, r.text, words);
        if (f) found.push({ ...f, ...(places.length > 1 && { folder: o.folderName(s) }) });
      } catch (e) {
        if (a.signal.aborted || !(e instanceof LwError) || ['model_offline', 'cloud_model_refused'].includes(e.code)) throw e;
        failed++;
      }
    }
    return {
      text: found.length ? '' : chosen.length ? 'I didn\u2019t find the answer in the files I read. It may still be there.' : 'No file has words like the ones in your question. Try other words.',
      ...(found.length && { found }), ...(!found.length && { unsure: true as const }),
      looked: { read: chosen.length - failed, files: total, ...(hits.length > chosen.length && { matched: hits.length }), ...((unread || failed) && { unread: unread + failed }), ...(cut && { cut: true as const }) },
    };
  }

  async function reply(r: ChatRequest, signal: AbortSignal): Promise<ChatReply> {
    const i = open(r.about);
    if (r.as === 'why' && i) return why(i, r.text); // Known without the model.
    const a = await ready(signal, i?.folder), kind = r.as ?? await sortAsk(a, r.text, !!i);
    switch (kind) {
      case 'change': case 'leave_out': doing = 'Writing another version'; return i ? change(a, i, kind, r.text) : { text: 'Open the answer you mean under Review, then ask me again.' };
      case 'check': doing = 'Looking for private details'; return i ? check(a, i) : { text: 'Open the answer you mean under Review, then ask me again.' };
      case 'why': return i ? why(i, r.text) : { text: 'Open the answer you mean under Review, and I can say what was hidden in it and why.' };
      case 'always': doing = 'Putting that in plain words'; return wish(a, r.text);
      case 'files': return files(a, r, i);
      case 'button': return { text: 'I can\u2019t press buttons or change settings. Only you can, so nothing happens that you didn\u2019t choose.', screens: true };
      default: {
        doing = 'Thinking';
        const said = before().filter(t => t.text).map(t => ({ from: t.from, text: t.text.slice(0, 400) }));
        return { text: await talk(a, said, r.text, i && i.text.length < 4000 ? i.text : undefined) || 'I have no answer to that.', own_words: true };
      }
    }
  }

  return {
    get running() { return current !== undefined },
    ask(r) {
      if (o.stopped()) throw new LwError('floor_stopped', 'Everything is stopped. Press Start again first.');
      if (current) throw new LwError('bad_input', 'The model is still answering. Wait, or press Stop.');
      const text = r.text.trim(), i = open(r.about), mine = current = new AbortController();
      turns.push({ id: next++, from: 'person', text, ...(i && { file: i.file }) });
      doing = 'Thinking';
      const mayTell = () => current === mine && !mine.signal.aborted;
      reply({ ...r, text }, mine.signal).then(x => { if (mayTell()) say(x) }, (e: unknown) => {
        if (!mayTell()) return;
        if (!(e instanceof LwError)) console.error('chat failed:', (e as Error).name);
        say({ text: e instanceof LwError ? e.message : 'Something went wrong, so there is no answer. Try again.', failed: true });
      }).finally(() => { if (current === mine) { current = undefined; doing = ''; o.onFree?.() } });
    },
    state: () => ({ turns, ...(current && { doing }), wishes: readWishes(o.home).map(w => w.text) }),
    stop() {
      if (!current) return;
      current.abort(); current = undefined; doing = '';
      say({ text: 'Stopped.' });
      o.onFree?.();
    },
    clear() { current?.abort(); if (current) { current = undefined; doing = ''; o.onFree?.() } turns = [] },
    wishes: () => readWishes(o.home),
    async setWishes(list) {
      const want = list.map(tidyWish).filter((t, i, all) => t && all.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i), had = new Map(readWishes(o.home).map(w => [w.text, w]));
      if (want.length > MAX_WISHES) throw new LwError('bad_input', `You can keep up to ${MAX_WISHES} of these. Remove one first.`);
      const fresh = want.filter(t => !had.has(t));
      if (fresh.length) {
        const a = await ready(new AbortController().signal);
        for (const text of fresh) {
          const { secrets, complete } = await searchBoth(text, a, o.specialist);
          if (!complete) throw new LwError('model_error', 'The model could not check this for private details, so it was not saved. Try again.');
          had.set(text, { text, details: [...secrets, ...patternSecrets(text).map(x => ({ kind: KINDS.find(k => k === x.kind) ?? 'other' as const, value: x.value.slice(0, 200) }))].slice(0, 60) });
        }
      }
      writeWishes(o.home, want.map(t => had.get(t)!));
    },
  };
}
