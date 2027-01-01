import { lock, matchCode, MAX_CHARS, parts, SESSION } from '../src/box.ts';
import { fillBack, GROUPS, pieces, prepare, result } from '../src/details.ts';
import type { Group, Piece } from '../src/details.ts';
import type { Secret } from '../../src/private/redact.ts';
import { read, Say } from './files.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id), box = (id: string) => $<HTMLTextAreaElement>(id);
function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** From the link Claude gave. Without it the page still works, and the person copies the text instead. */
const session = SESSION.test(location.hash.slice(1)) ? location.hash.slice(1) : undefined;
const MODEL_BYTES = 945e6;
let text = '', list: Piece[] = [], found: Secret[] = [], sent: Piece[] = [], run = 0;
let groups = new Set<Group>(['names', 'contact', 'numbers']), words: string[] = [], shown = new Set<string>();

function notice(message = '') { $('notice').textContent = message; $('notice').hidden = !message; if (message) $('notice').scrollIntoView({ block: 'nearest' }) }
function screen(name: 'start' | 'review' | 'done') {
  for (const s of ['start', 'review', 'done']) $(s).hidden = s !== name;
  notice(); scrollTo(0, 0);
  if (name !== 'start') $(`${name}-title`).focus();
}

function draw() {
  const at = $('text').scrollTop;
  list = pieces(text, { groups, words, shown, found });
  $('text').replaceChildren(...list.map(p => {
    if (p.key) return make('button', { type: 'button', className: p.hidden ? 'label' : 'seen', title: p.hidden ? `Hidden: ${p.text}. Tap to show it to Claude.` : 'Claude will see this. Tap to hide it.', onclick: () => { if (shown.has(p.key!)) shown.delete(p.key!); else shown.add(p.key!); draw() } }, p.hidden ? p.label! : p.text);
    if (p.maybe) return make('button', { type: 'button', className: 'maybe', title: 'Might be private. Tap to hide it.', onclick: () => hide(p.text) }, p.text);
    return document.createTextNode(p.text);
  }));
  $('text').scrollTop = at;
  const hidden = new Set(list.filter(p => p.hidden).map(p => p.label)).size, maybe = new Set(list.filter(p => p.maybe).map(p => p.text)).size, seen = new Set(list.filter(p => p.key && !p.hidden).map(p => p.key)).size;
  $('tally').textContent = `${count(hidden, 'detail')} hidden.${maybe ? ` ${count(maybe, 'underlined word')} to check.` : ''}${seen ? ` ${count(seen, 'detail')} you chose to show.` : ''}`;
  $('groups').replaceChildren(...(Object.keys(GROUPS) as Group[]).map(g => make('label', { className: 'switch' }, make('input', { type: 'checkbox', checked: groups.has(g), onchange: () => { if (groups.has(g)) groups.delete(g); else groups.add(g); draw() } }), GROUPS[g])));
  $('words').replaceChildren(...words.map(w => make('li', {}, make('button', { type: 'button', title: 'Stop hiding this', ariaLabel: `Stop hiding ${w}`, onclick: () => { words = words.filter(x => x !== w); draw() } }, `${w} ×`))));
  const size = result(list).length, long = size > MAX_CHARS;
  button('send').disabled = long && !!session;
  if (long && session) notice(`This is ${Math.round(size / 1000)} thousand characters, and one send can carry ${MAX_CHARS / 1000} thousand. Open a shorter part, or use Halfdoor for your computer.`);
}
function hide(what: string) { const w = what.trim().replace(/\s+/g, ' '); if (w && !words.includes(w)) words.push(w); draw() }

function open(raw: string) {
  text = prepare(raw).trim(); found = []; shown = new Set();
  if (!text) return notice('There is no text in that.');
  screen('review'); draw();
  void helper(false);
}
async function openFiles(files: readonly File[]) {
  if (!files.length) return;
  notice(); button('choose').disabled = true;
  try {
    const all: string[] = [];
    for (const f of files) all.push(await read(f));
    // File names can be private too, so Claude gets numbers.
    open(all.length === 1 ? all[0]! : all.map((t, i) => `--- Document ${i + 1} ---\n${t}`).join('\n\n'));
  } catch (e) { notice(e instanceof Say ? e.message : "That file couldn't be read.") } finally { button('choose').disabled = false; $<HTMLInputElement>('files').value = '' }
}

// ---------- The helper: a model that looks for details, in a worker ----------
let worker: Worker | undefined;
type Note = { id?: number; loaded?: number; device?: string; done?: number; found?: Secret[]; ms?: number; error?: string };
const kept = async () => { try { return localStorage.getItem('helper') === 'kept' && (await caches.keys()).length > 0 } catch { return false } };
async function helper(asked: boolean) {
  if (!asked && !worker && !await kept()) return;
  const mine = ++run, bar = $<HTMLProgressElement>('helper-bar');
  const state = (words: string, value?: number, go = '') => { $('helper-text').textContent = words; bar.hidden = value === undefined; if (value !== undefined) bar.value = value; button('helper-go').hidden = !go; if (go) button('helper-go').textContent = go };
  state('Starting the helper. You can carry on meanwhile.', 0);
  worker ??= new Worker('/finder.js', { type: 'module' });
  const broken = () => { worker?.terminate(); worker = undefined; state("The helper couldn't run in this browser. It needs about 3 GB of free memory and a good connection the first time. The quick check still works, so read the text with extra care.", undefined, 'Try again') };
  worker.onerror = broken;
  worker.onmessage = ({ data: m }: MessageEvent<Note>) => {
    if (m.loaded !== undefined) state(`Getting the helper ready: ${Math.min(99, Math.round(100 * m.loaded / MODEL_BYTES))}% of 0.9 GB. You can carry on meanwhile.`, 100 * m.loaded / MODEL_BYTES);
    if (m.device) document.body.dataset.device = m.device;
    if (m.id !== mine) return;
    if (m.error) { console.warn(m.error); return broken() }
    if (m.done !== undefined) state('Looking for names and other details.', 100 * m.done);
    if (m.found) {
      try { localStorage.setItem('helper', 'kept') } catch {}
      found = m.found; if (m.ms) document.body.dataset.ms = String(m.ms);
      const before = new Set(list.filter(p => p.hidden).map(p => p.key)).size; draw();
      const more = new Set(list.filter(p => p.hidden).map(p => p.key)).size - before;
      state(`The helper has read it all. ${more > 0 ? `It hid ${count(more, 'more detail')}.` : 'It found nothing more to hide.'} It can still miss things.`);
    }
  };
  worker.postMessage({ id: mine, text });
}

// ---------- Sending ----------
const api = () => `/api/text/${parts(session!).id}`;
const problem = async (r: Response) => ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "It couldn't be sent. Try again.";
async function send() {
  const out = result(list);
  button('send').disabled = true;
  try {
    if (session) {
      const r = await fetch(api(), { method: 'PUT', body: await lock(session, out) });
      if (!r.ok) return notice(await problem(r));
      $('done-title').textContent = "Done. Go back to Claude and say it's sent.";
      $('done-text').textContent = 'Claude can collect it for 10 minutes. After that our copy is deleted.';
    } else {
      await navigator.clipboard.writeText(out);
      $('done-title').textContent = 'Copied. Paste it into your chat with Claude.';
      $('done-text').textContent = 'Nothing was sent from this page.';
    }
    sent = list; $('undo').hidden = !session; screen('done'); fill();
  } catch { notice(session ? "It couldn't be sent. Check your connection and try again." : "It couldn't be copied. Select the text and copy it yourself.") } finally { button('send').disabled = false }
}
async function undo() {
  try { const r = await fetch(api(), { method: 'DELETE' }); if (!r.ok) return notice(await problem(r)) } catch { return notice("It couldn't be taken back. Check your connection and try again.") }
  screen('review'); notice('Our copy is deleted. If Claude had already collected the text, Claude still has it.');
}
function fill() {
  const answer = box('answer').value, { text: out, missing } = fillBack(answer, sent);
  $('filled').hidden = !answer.trim(); $('filled-text').textContent = out;
  $('filled-note').textContent = missing.length ? `Not in your document, so left as they are: ${missing.join(', ')}` : '';
}

// ---------- Wiring ----------
button('choose').onclick = () => $('files').click();
$<HTMLInputElement>('files').onchange = e => void openFiles([...(e.target as HTMLInputElement).files ?? []]);
const drop = $('drop');
addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') });
addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over') });
addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (!$('start').hidden) void openFiles([...e.dataTransfer?.files ?? []]) });
box('paste').oninput = () => { button('use-paste').disabled = !box('paste').value.trim() };
button('use-paste').onclick = () => open(box('paste').value);
button('helper-go').onclick = () => void helper(true);
$('add').onsubmit = e => { e.preventDefault(); hide($<HTMLInputElement>('word').value); $<HTMLInputElement>('word').value = '' };
button('back').onclick = () => { run++; text = ''; list = []; words = []; screen('start') };
button('send').onclick = () => void send();
button('undo').onclick = () => void undo();
button('again').onclick = () => { box('paste').value = ''; button('use-paste').disabled = true; words = []; screen('start') };
box('answer').oninput = fill;
button('copy').onclick = async () => { await navigator.clipboard.writeText($('filled-text').textContent ?? ''); button('copy').textContent = 'Copied'; setTimeout(() => { button('copy').textContent = 'Copy' }, 1500) };

// Selecting any text offers to hide it.
const pick = make('button', { type: 'button', id: 'pick', className: 'main', hidden: true }, 'Hide this');
document.body.append(pick);
let picked = '';
pick.onpointerdown = e => e.preventDefault();
pick.onclick = () => { getSelection()?.removeAllRanges(); pick.hidden = true; hide(picked) };
document.addEventListener('selectionchange', () => {
  const s = getSelection(), ok = s && !s.isCollapsed && s.rangeCount && $('text').contains(s.getRangeAt(0).commonAncestorContainer);
  picked = ok ? s.toString().trim() : '';
  pick.hidden = !picked || picked.length > 200 || /\[\p{L}+ \d+\]/u.test(picked);
  if (!pick.hidden) { const r = s!.getRangeAt(0).getBoundingClientRect(); pick.style.left = `${Math.max(8, Math.min(innerWidth - 130, r.left))}px`; pick.style.top = `${Math.min(innerHeight - 56, r.bottom + 8)}px` }
});

if (session) void matchCode(session).then(c => { for (const id of ['code', 'belongs']) { $(id).hidden = false; $(id).querySelector('b')!.textContent = c } });
else { button('send').textContent = 'Copy the text'; if (location.hash.length > 1) notice('This link is not complete. Ask Claude for a new one, or hide details here and copy the text yourself.') }
addEventListener('hashchange', () => location.reload());
