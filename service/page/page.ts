import { fromLink, lock, matchCode, MAX_CHARS, parts } from '../src/box.ts';
import { aboutHealth, fillBack, gather, GROUPS, pieces, prepare, result } from '../src/details.ts';
import { doubts, inPlace } from '../src/doubts.ts';
import type { Doubt } from '../src/doubts.ts';
import { join, NOTHING } from '../src/lines.ts';
import type { Group, Piece } from '../src/details.ts';
import type { Secret } from '../../src/private/redact.ts';
import type { Mark } from '../../src/private/specialist.ts';
import { TOTAL } from '../src/files.ts';
import { read, Say } from './files.ts';
import { Helper, Stopped } from './helper.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id), box = (id: string) => $<HTMLTextAreaElement>(id);
function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const SEND = fromLink(location.hash) ? 'Send to Claude' : 'Copy these lines';
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SCREENS = ['start', 'cannot', 'work', 'review', 'done'] as const;

/** From the link Claude gave. Without it the page still works, and the person copies the answer instead. */
const link = fromLink(location.hash), session = link?.session;
/** About 60 pages. More would keep a small laptop busy for minutes. */
const MOST = 180_000;
const helper = new Helper(), MB = Math.round(TOTAL / 1e6);
/** Each document as its lines, and which of them go to Claude. */
let docs: { lines: string[]; picked: Set<number> }[] = [], text = '', list: Piece[] = [], found: Secret[] = [], sent: Piece[] = [], run = 0;
let healthy = false;
/** The documents as one text, what the small model thought possible in it, and what the person is asked about. Nothing counts as answered until they tap. */
let whole = '', marks: Mark[] = [], asking: Doubt[] = [];
const answers = new Map<string, 'hide' | 'keep'>();
/**
 * The person can skip these questions for one document, or turn them off in this browser. Both take one yes on this page.
 * Nothing in Claude's link can do either.
 */
let skipped = false, ask = true;
try { ask = localStorage.getItem('halfdoor-ask') !== 'off' } catch { /* This browser keeps nothing, so the page asks. */ }
const unanswered = () => asking.filter(d => !answers.has(d.text)), open = () => skipped ? 0 : unanswered().length;
let groups = new Set<Group>(['names', 'contact', 'numbers', 'health']), words: string[] = [], shown = new Set<string>();

function notice(message = '') { $('notice').textContent = message; $('notice').hidden = !message; if (message) $('notice').scrollIntoView({ block: 'nearest' }) }
function screen(name: typeof SCREENS[number]) {
  for (const s of SCREENS) $(s).hidden = s !== name;
  notice(); scrollTo(0, 0);
  if (name !== 'start') $(`${name}-title`).focus();
}

// ---------- Opening and reading ----------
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
  const clean = raw.map(d => prepare(d).trim()).filter(Boolean), size = clean.reduce((n, d) => n + d.length, 0);
  if (!size) return notice('There is no text in that. If it is a scan, Halfdoor for your computer can read it.');
  if (size > MOST) return notice('That is too much for a browser. Open fewer pages, or use Halfdoor for your computer, which reads whole folders.');
  const mine = ++run, bar = $<HTMLProgressElement>('bar'), state = (title: string, words: string, value: number) => { if (mine === run) { if ($('work-title').textContent !== title) $('work-title').textContent = title; $('work-text').textContent = words; bar.value = value } };
  // What Claude wants to find counts only while its question is unchanged.
  const asks = [question, ...(link && question === link.question ? link.look : [])];
  screen('work'); state('Getting ready', 'Starting in your browser.', 0);
  helper.onload = (done, first) => state(first ? 'Setting up your browser' : 'Getting ready', first ? `${Math.round(done * 100)}% of ${MB} MB. Your browser keeps it, so this happens once.` : 'Starting in your browser.', done * 100);
  try {
    await helper.start();
    let before = 0;
    const next: typeof docs = [], secrets: Secret[] = [], low: Mark[] = [];
    let all = '';
    for (const d of clean) {
      const at = (part: number) => 100 * (before + d.length * part) / size;
      const { lines, picked } = await helper.pick(asks, d, done => state('Finding the lines that matter', 'Your document stays in this browser.', at(.4 * done)));
      const more = await helper.find(d, done => state('Hiding private details', 'Your document stays in this browser.', at(.4 + .6 * done)));
      if (mine !== run) return;
      next.push({ lines, picked: new Set(picked) }); secrets.push(...gather(d), ...more.found); low.push(...more.marks.map(m => ({ ...m, start: m.start + all.length, end: m.end + all.length }))); all += `${d}\n\n`; before += d.length;
    }
    docs = next; found = secrets; whole = all; marks = low; answers.clear(); skipped = false; healthy = aboutHealth(asks); shown = new Set();
    $('asked').textContent = question;
    screen('review'); choice(); draw();
  } catch (e) {
    if (mine !== run || e instanceof Stopped) return;
    console.warn(e); cannot(e instanceof Error ? e.message : '');
  }
}
function cannot(why: string) {
  $('cannot-text').textContent = why === 'download' ? 'Part of Halfdoor could not be downloaded. Check your connection and try again. Your document was not sent anywhere.' : why === 'wrong-file' ? 'A downloaded part was not the one we tested, so this page refused it. Try again later. Your document was not sent anywhere.' : 'It stopped, most likely because there was not enough free memory. Closing other tabs can help. Your document was not sent anywhere.';
  screen('cannot');
}

// ---------- Choosing lines ----------
/** The whole document, one line to a row. A tap adds a line or takes it out. */
function choice() {
  $('source').replaceChildren(...docs.flatMap((d, i) => [
    ...(docs.length > 1 ? [make('h3', {}, `Document ${i + 1}`)] : []),
    ...d.lines.map((line, n) => { const b: HTMLButtonElement = make('button', { type: 'button', className: 'line', ariaPressed: String(d.picked.has(n)), onclick: () => { if (!d.picked.delete(n)) d.picked.add(n); b.ariaPressed = String(d.picked.has(n)); draw() } }, line); return b }),
  ]));
}
/** All lines are in, so the button takes them out again. */
const full = () => docs.every(d => d.picked.size === d.lines.length);
function everyLine() {
  const all = full();
  for (const d of docs) d.picked = new Set(all ? [] : d.lines.keys());
  choice(); draw();
}
const chosen = () => docs.map((d, i) => { const t = join(d.lines, [...d.picked].sort((a, b) => a - b)); return docs.length > 1 ? `Document ${i + 1}:\n${t || NOTHING}` : t }).join('\n\n');

// ---------- Checking ----------
function draw() {
  text = docs.some(d => d.picked.size) ? chosen() : '';
  // Asked about without the answers, so that an answer can still be changed.
  asking = text && ask ? doubts(pieces(text, { groups, words, shown, found }), whole, marks, groups) : [];
  list = pieces(text, { groups, words: [...words, ...[...answers].filter(([, a]) => a === 'hide').map(([w]) => w)], shown, found });
  $('text').replaceChildren(...list.map(p => {
    if (p.key) return make('button', { type: 'button', className: p.hidden ? 'label' : 'seen', title: p.hidden ? `Hidden: ${p.text}. Tap to show it to Claude.` : 'Claude will see this. Tap to hide it.', onclick: () => { if (shown.has(p.key!)) shown.delete(p.key!); else shown.add(p.key!); draw() } }, p.hidden ? p.label! : p.text);
    if (p.maybe) return make('button', { type: 'button', className: 'maybe', title: 'Might be private. Tap to hide it.', onclick: () => hide(p.text) }, p.text);
    return document.createTextNode(p.text);
  }));
  const hidden = new Set(list.filter(p => p.hidden).map(p => p.label)).size, maybe = new Set(list.filter(p => p.maybe).map(p => p.text)).size;
  $('health').hidden = !(healthy && groups.has('health') && list.some(p => p.hidden && p.key && /^\[health /.test(p.label!)));
  questions();
  button('every').textContent = full() ? 'Take out every line' : 'Add every line';
  $('none').hidden = !!text;
  $('tally').textContent = !text ? '' : `${hidden ? `${count(hidden, 'detail')} hidden. Tap a label to show it.` : 'Nothing is hidden.'}${maybe ? ` Tap an underlined word to hide it.` : ''} Select any words to hide them.`;
  $('groups').replaceChildren(...(Object.keys(GROUPS) as Group[]).map(g => make('label', { className: 'switch' }, make('input', { type: 'checkbox', checked: groups.has(g), onchange: () => { if (groups.has(g)) groups.delete(g); else groups.add(g); draw() } }), GROUPS[g])));
  $('words').replaceChildren(...words.map(w => make('li', {}, make('button', { type: 'button', title: 'Stop hiding this', ariaLabel: `Stop hiding ${w}`, onclick: () => { words = words.filter(x => x !== w); draw() } }, `${w} ×`))));
}
/** One row for each doubtful word, with the words around it. Neither button is chosen in advance. */
function questions() {
  const sentence = result(pieces(text, { groups, words, shown, found })), left = open(), rest = unanswered().length, at = (document.activeElement as HTMLElement | null)?.dataset.ask;
  $('doubts').hidden = !asking.length;
  $('doubt-list').replaceChildren(...asking.map(d => {
    const [before, it, after] = inPlace(sentence, d.text), pick = (what: 'hide' | 'keep', words: string) => make('button', { type: 'button', ariaPressed: String(answers.get(d.text) === what), ariaLabel: `${words}: ${d.text}`, onclick: () => { answers.set(d.text, what); draw() } }, words);
    const row = make('li', {}, make('p', {}, before, make('b', {}, it), after), make('div', { className: 'row' }, pick('hide', 'Hide it'), pick('keep', 'Claude can see it')));
    row.querySelectorAll('button').forEach((b, i) => { b.dataset.ask = `${i}:${d.text}` });
    return row;
  }));
  if (at) document.querySelector<HTMLElement>(`[data-ask="${CSS.escape(at)}"]`)?.focus();
  $('doubt-left').textContent = left ? `${left} left to answer.` : rest ? `Skipped. Claude will be able to read what you didn't answer. You can still choose.` : 'All answered. You can still change them.';
  button('skip').hidden = !left;
  $<HTMLInputElement>('ask').checked = ask;
  button('send').disabled = !text || left > 0;
  button('send').textContent = left ? `Answer ${count(left, 'question')} first` : SEND;
}
/** One plain warning, naming the words. After a yes the page doesn't warn again about the same choice. */
function warn(off: boolean) {
  const words = off ? [] : unanswered().map(d => d.text);
  $('skip-title').textContent = off ? 'Stop asking about these words?' : 'Skip these questions?';
  $('skip-words').textContent = words.length ? `Claude will be able to read: ${words.join(', ')}.` : ''; $('skip-words').hidden = !words.length;
  button('skip-once').hidden = off;
  $<HTMLDialogElement>('skipping').showModal();
}
function asks(on: boolean) {
  ask = on; if (on) skipped = false;
  try { if (on) localStorage.removeItem('halfdoor-ask'); else localStorage.setItem('halfdoor-ask', 'off') } catch { /* Then it lasts until this page is closed. */ }
  draw();
}
function hide(what: string) { const w = what.trim().replace(/\s+/g, ' '); if (w && !words.includes(w)) words.push(w); draw() }

// ---------- Sending ----------
const api = () => `/api/text/${parts(session!).id}`;
const problem = async (r: Response) => ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "It couldn't be sent. Try again.";
async function send() {
  const out = result(list);
  if (open()) return notice('Choose for each word first, or skip the questions.');
  if (!out.trim()) return notice('There is nothing to send.');
  if (session && out.length > MAX_CHARS) return notice('That is too long to send. Take out some lines.');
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
  } catch { notice(session ? "It couldn't be sent. Check your connection and try again." : "It couldn't be copied. Select the text and copy it yourself.") } finally { button('send').disabled = !text || open() > 0 }
}
async function undo() {
  try { const r = await fetch(api(), { method: 'DELETE' }); if (!r.ok) return notice(await problem(r)) } catch { return notice("It couldn't be taken back. Check your connection and try again.") }
  screen('review'); notice('Our copy is deleted. If Claude had already collected it, Claude still has it.');
}
function fill() {
  const reply = box('answer').value, { text: out, missing } = fillBack(reply, sent);
  $('filled').hidden = !reply.trim(); $('filled-text').textContent = out;
  $('filled-note').textContent = missing.length ? `Not in your answer, so left as they are: ${missing.join(', ')}` : '';
}
function reset() { run++; docs = []; text = ''; list = []; found = []; words = []; whole = ''; marks = []; asking = []; answers.clear(); skipped = false; shown = new Set(); box('paste').value = ''; button('use-paste').disabled = true; $('source').replaceChildren(); screen('start') }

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
$('add').onsubmit = e => { e.preventDefault(); hide($<HTMLInputElement>('word').value); $<HTMLInputElement>('word').value = '' };
button('show-health').onclick = () => { groups.delete('health'); draw(); $('text').focus?.() };
button('every').onclick = everyLine;
const warning = $<HTMLDialogElement>('skipping');
button('skip').onclick = () => warn(false);
button('skip-back').onclick = () => warning.close();
button('skip-once').onclick = () => { skipped = true; warning.close(); draw() };
button('skip-off').onclick = () => { warning.close(); asks(false) };
$<HTMLInputElement>('ask').onchange = e => { const on = (e.target as HTMLInputElement).checked; if (on) asks(true); else { (e.target as HTMLInputElement).checked = true; warn(true) } };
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
$('review-title').textContent = 'Copy these lines for Claude?'; document.querySelector('label[for=question]')!.textContent = 'What do you want to know?';
  if (location.hash.length > 1) notice('This link is not complete. Ask Claude for a new one, or carry on here and copy the lines yourself.');
}
void helper.kept().then(yes => { $('first').hidden = yes });
addEventListener('hashchange', () => location.reload());
