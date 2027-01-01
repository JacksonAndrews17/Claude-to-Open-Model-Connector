import { fromLink, lock, matchCode, MAX_CHARS, parts } from '../src/box.ts';
import { fillBack, gather, GROUPS, pieces, prepare, result } from '../src/details.ts';
import type { Group, Piece } from '../src/details.ts';
import type { Secret } from '../../src/private/redact.ts';
import { read, Say } from './files.ts';
import { Helper, Stopped } from './helper.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id), box = (id: string) => $<HTMLTextAreaElement>(id);
function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SCREENS = ['start', 'cannot', 'work', 'review', 'done'] as const;

/** From the link Claude gave. Without it the page still works, and the person copies the answer instead. */
const link = fromLink(location.hash), session = link?.session;
/** About 5 pages at a time. More in one go makes a small model miss things. */
const PART = 12_000, MOST_PARTS = 12;
const helper = new Helper();
let docs: string[] = [], text = '', list: Piece[] = [], found: Secret[] = [], sent: Piece[] = [], run = 0;
let groups = new Set<Group>(['names', 'contact', 'numbers', 'health']), words: string[] = [], shown = new Set<string>();

function notice(message = '') { $('notice').textContent = message; $('notice').hidden = !message; if (message) $('notice').scrollIntoView({ block: 'nearest' }) }
function screen(name: typeof SCREENS[number]) {
  for (const s of SCREENS) $(s).hidden = s !== name;
  notice(); scrollTo(0, 0);
  if (name !== 'start') $(`${name}-title`).focus();
}

// ---------- Opening and reading ----------
const label = (i: number) => docs.length > 1 ? `Document ${i + 1}` : 'your document';
function split(doc: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < doc.length;) {
    let end = Math.min(at + PART, doc.length);
    if (end < doc.length) { const cut = Math.max(doc.lastIndexOf('\n\n', end), doc.lastIndexOf('\n', end)); if (cut > at + PART / 2) end = cut + 1 }
    out.push(doc.slice(at, end)); at = end;
  }
  return out;
}
async function openFiles(files: readonly File[]) {
  if (!files.length) return;
  notice(); button('choose').disabled = true;
  try {
    const all: string[] = [];
    for (const f of files) all.push(await read(f));
    await answer(all);
  } catch (e) { notice(e instanceof Say ? e.message : "That file couldn't be read.") } finally { button('choose').disabled = false; $<HTMLInputElement>('files').value = '' }
}
async function answer(raw: string[]) {
  const question = box('question').value.trim();
  if (question.length < 3) { notice('Write what you want to know first.'); box('question').focus(); return }
  docs = raw.map(d => prepare(d).trim()).filter(Boolean);
  const work = docs.flatMap((d, i) => split(d).map((t, n, all) => ({ i, n, of: all.length, t })));
  if (!work.length) return notice('There is no text in that.');
  if (work.length > MOST_PARTS) return notice('That is too much for a browser. Open fewer pages, or use Halfdoor for your computer, which reads whole folders.');
  const mine = ++run, bar = $<HTMLProgressElement>('bar'), state = (title: string, words: string, value: number) => { if (mine === run) { if ($('work-title').textContent !== title) $('work-title').textContent = title; $('work-text').textContent = words; bar.value = value } };
  screen('work'); state('Getting ready', 'Starting the model in your browser.', 0);
  helper.onload = (done, first) => state(first ? 'Downloading the model' : 'Getting ready', first ? `${Math.round(done * 100)}% of 1.5 GB. Your browser keeps it, so this happens once. Keep this page open.` : 'Starting the model in your browser.', done * 100);
  try {
    const out: string[] = []; let cut = false;
    await helper.start();
    for (const [k, w] of work.entries()) {
      state('Reading', `The model in your browser is reading ${label(w.i)}${w.of > 1 ? `, part ${w.n + 1} of ${w.of}` : ''}. Nothing has been sent.`, 100 * (k + .3) / work.length);
      const a = await helper.ask(question, w.t); cut ||= a.cut;
      if (mine !== run) return;
      if (work.length === 1) out.push(a.text);
      // Names of files can be private too, so Claude gets numbers.
      else if (!/^nothing found\.?$/i.test(a.text)) out.push(`${docs.length > 1 ? `Document ${w.i + 1}` : ''}${docs.length > 1 && w.of > 1 ? ', ' : ''}${w.of > 1 ? `${docs.length > 1 ? 'part' : 'Part'} ${w.n + 1}` : ''}:\n${a.text}`);
    }
    state('Hiding private details', 'Looking for names, contact details and other things to hide.', 95);
    found = docs.flatMap(gather);
    for (const d of docs) found.push(...await helper.find(d));
    if (mine !== run) return;
    text = prepare(out.join('\n\n') || 'Nothing found.').trim(); shown = new Set();
    $('asked').textContent = question; $('source').textContent = docs.map((d, i) => docs.length > 1 ? `Document ${i + 1}\n\n${d}` : d).join('\n\n\n');
    edit(false); screen('review'); draw();
    if (cut) notice('The answer got too long and was cut off. Ask for less, or split the document.');
  } catch (e) {
    if (mine !== run || e instanceof Stopped) return;
    console.warn(e); cannot(e instanceof Error && e.message === 'no-gpu');
  }
}
function cannot(gpu: boolean) {
  $('cannot-text').textContent = gpu ? 'It needs a recent Chrome, Edge or Safari on a computer with working graphics. Your document was not sent anywhere.' : 'It stopped, most likely because there was not enough free memory. Closing other tabs can help. Your document was not sent anywhere.';
  screen('cannot');
}

// ---------- Checking ----------
function draw() {
  list = pieces(text, { groups, words, shown, found });
  $('text').replaceChildren(...list.map(p => {
    if (p.key) return make('button', { type: 'button', className: p.hidden ? 'label' : 'seen', title: p.hidden ? `Hidden: ${p.text}. Tap to show it to Claude.` : 'Claude will see this. Tap to hide it.', onclick: () => { if (shown.has(p.key!)) shown.delete(p.key!); else shown.add(p.key!); draw() } }, p.hidden ? p.label! : p.text);
    if (p.maybe) return make('button', { type: 'button', className: 'maybe', title: 'Might be private. Tap to hide it.', onclick: () => hide(p.text) }, p.text);
    return document.createTextNode(p.text);
  }));
  const hidden = new Set(list.filter(p => p.hidden).map(p => p.label)).size, maybe = new Set(list.filter(p => p.maybe).map(p => p.text)).size;
  $('tally').textContent = `${hidden ? `${count(hidden, 'detail')} hidden. Tap a label to show it.` : 'Nothing is hidden.'}${maybe ? ` Tap an underlined word to hide it.` : ''} Select any words to hide them.`;
  $('groups').replaceChildren(...(Object.keys(GROUPS) as Group[]).map(g => make('label', { className: 'switch' }, make('input', { type: 'checkbox', checked: groups.has(g), onchange: () => { if (groups.has(g)) groups.delete(g); else groups.add(g); draw() } }), GROUPS[g])));
  $('words').replaceChildren(...words.map(w => make('li', {}, make('button', { type: 'button', title: 'Stop hiding this', ariaLabel: `Stop hiding ${w}`, onclick: () => { words = words.filter(x => x !== w); draw() } }, `${w} ×`))));
}
function hide(what: string) { const w = what.trim().replace(/\s+/g, ' '); if (w && !words.includes(w)) words.push(w); draw() }
function edit(on: boolean) { $('editing').hidden = !on; $('text').hidden = on; button('edit').hidden = on; button('send').disabled = on; if (on) { box('draft').value = text; box('draft').focus() } }

// ---------- Sending ----------
const api = () => `/api/text/${parts(session!).id}`;
const problem = async (r: Response) => ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "It couldn't be sent. Try again.";
async function send() {
  const out = result(list);
  if (!out.trim()) return notice('There is nothing to send.');
  if (session && out.length > MAX_CHARS) return notice('That answer is too long to send. Press Edit and make it shorter.');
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
  screen('review'); notice('Our copy is deleted. If Claude had already collected the answer, Claude still has it.');
}
function fill() {
  const reply = box('answer').value, { text: out, missing } = fillBack(reply, sent);
  $('filled').hidden = !reply.trim(); $('filled-text').textContent = out;
  $('filled-note').textContent = missing.length ? `Not in your answer, so left as they are: ${missing.join(', ')}` : '';
}
function reset() { run++; docs = []; text = ''; list = []; found = []; words = []; shown = new Set(); box('paste').value = ''; button('use-paste').disabled = true; $('source').textContent = ''; screen('start') }

// ---------- Wiring ----------
button('choose').onclick = () => $('files').click();
$<HTMLInputElement>('files').onchange = e => void openFiles([...(e.target as HTMLInputElement).files ?? []]);
const drop = $('drop');
addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') });
addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over') });
addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (!$('start').hidden) void openFiles([...e.dataTransfer?.files ?? []]) });
box('paste').oninput = () => { button('use-paste').disabled = !box('paste').value.trim() };
button('use-paste').onclick = () => void answer([box('paste').value]);
button('stop').onclick = () => { helper.stop(); reset() };
button('retry').onclick = () => reset();
button('edit').onclick = () => edit(true);
button('save').onclick = () => { text = prepare(box('draft').value).trim(); edit(false); draw() };
$('add').onsubmit = e => { e.preventDefault(); hide($<HTMLInputElement>('word').value); $<HTMLInputElement>('word').value = '' };
button('back').onclick = reset;
button('send').onclick = () => void send();
button('undo').onclick = () => void undo();
button('again').onclick = reset;
box('answer').oninput = fill;
button('copy').onclick = async () => { await navigator.clipboard.writeText($('filled-text').textContent ?? ''); button('copy').textContent = 'Copied'; setTimeout(() => { button('copy').textContent = 'Copy' }, 1500) };

// Selecting any words in the answer offers to hide them.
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

if (link) { box('question').value = link.question; void matchCode(link.session).then(c => { for (const id of ['code', 'belongs']) { $(id).hidden = false; $(id).querySelector('b')!.textContent = c } }) }
else {
  button('send').textContent = 'Copy the answer'; document.querySelector('label[for=question]')!.textContent = 'What do you want to know?';
  if (location.hash.length > 1) notice('This link is not complete. Ask Claude for a new one, or carry on here and copy the answer yourself.');
}
void helper.canRun().then(ok => { if (!ok) cannot(true) });
void helper.kept().then(yes => { $('first').hidden = yes });
addEventListener('hashchange', () => location.reload());
