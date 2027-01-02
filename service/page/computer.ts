/** The page where a person tells Claude what computer they have. Nothing leaves it before Send. Opened without a link from Claude, it makes the suggestions itself and sends nothing. */
import { APPLE_CHIPS } from '../../src/guide/fit.ts';
import type { AppleChip, Computer } from '../../src/guide/fit.ts';
import { offersFor } from '../../src/guide/offers.ts';
import { lock, matchCode, parts, SESSION } from '../src/box.ts';
import { CARD, chipName, FREE, MEMORY, SYSTEMS, write } from '../src/computer.ts';
import { facts, renderer } from './browser-facts.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pick = (id: string) => $<HTMLSelectElement>(id);
const fill = (id: string, options: (readonly [string, string])[]) => pick(id).replaceChildren(...options.map(([value, text]) => Object.assign(document.createElement('option'), { value, textContent: text })));
const notice = (text = '') => { $('notice').textContent = text; $('notice').hidden = !text };

const given = location.hash.slice(1), session = SESSION.test(given) ? given : undefined, send = $<HTMLButtonElement>('send');
const seen = facts(navigator.userAgent, (navigator as { deviceMemory?: number }).deviceMemory, renderer());

fill('system', Object.entries(SYSTEMS));
fill('chip', [['', 'I don\'t know, or an Intel chip'], ...APPLE_CHIPS.map(c => [c, chipName(c)] as const)]);
fill('memory', [['', 'Choose'], ...MEMORY.map(n => [String(n), `${n} GB`] as const)]);
fill('card', [['', 'None, or I don\'t know'], ...CARD.map(n => [String(n), `${n} GB`] as const)]);
fill('free', [['', 'Leave it out'], ...FREE.map(n => [String(n), n === FREE.at(-1) ? `${n} GB or more` : `About ${n} GB`] as const)]);
pick('system').value = seen.system;
if (seen.chip) pick('chip').value = seen.chip;
if (seen.sure && MEMORY.includes(seen.memory as 4)) pick('memory').value = String(seen.memory);
$('found').hidden = !(seen.chip || seen.card || seen.sure);
$('found').textContent = 'Some of this was filled in from what your browser says. Please check it.';

function computer(): Computer | undefined {
  const system = pick('system').value as Computer['system'], memory = Number(pick('memory').value), mac = system === 'mac';
  const chip = mac && pick('chip').value as AppleChip | '', card = !mac && Number(pick('card').value), free = Number(pick('free').value);
  return memory ? { system, memory_gb: memory, ...(chip && { chip }), ...(card && { card_gb: card }), ...(free && { free_gb: free }) } : undefined;
}
function draw() {
  const system = pick('system').value, mac = system === 'mac', c = computer();
  $('chip-row').hidden = !mac; $('card-row').hidden = mac;
  $('memory-help').textContent = `${seen.memory ? `Your browser says ${seen.sure ? 'about ' : ''}${seen.memory} GB${seen.sure ? '' : ' or more'}. ` : ''}${mac ? 'Apple menu, then About This Mac.' : system === 'windows' ? 'Settings, System, About. It is called installed RAM.' : 'Also called RAM.'}`;
  $('card-help').textContent = `${seen.card ? `Your browser names this one: ${seen.card}. ` : ''}${system === 'windows' ? 'Task Manager, Performance, GPU. It is called dedicated GPU memory.' : 'Also called VRAM.'}${seen.card ? ' The name is not sent.' : ''}`;
  $('out').textContent = c ? write(c) : 'Choose how much memory your computer has first.';
  send.disabled = !c;
}
for (const id of ['system', 'chip', 'memory', 'card', 'free']) pick(id).onchange = draw;
draw();
send.textContent = session ? 'Send to Claude' : 'Show models'; $('sheet').hidden = $('no').hidden = !session;
$('lead').textContent = session ? 'Claude can suggest a few that run on it. Fill in what you know. Nothing is sent until you press the button at the bottom.' : 'Fill in what you know, and this page suggests a few that run on it. Nothing is sent.';

/** The same list the app and Claude get, made here. */
function show(c: Computer) {
  const p = (text: string, className = '') => Object.assign(document.createElement('p'), { textContent: text, className });
  $('models').replaceChildren(...offersFor(c, () => false).filter(o => o.suggested).map(o => {
    const li = document.createElement('li'), name = document.createElement('b');
    name.textContent = o.title; li.append(name, p(o.about), p(`By ${o.maker}. ${o.gb} GB download. ${o.speed} License: ${o.license}`, 'small'));
    if (o.note || !o.room) li.append(p([o.note, !o.room && 'There isn\'t enough free space for it now.'].filter(Boolean).join(' '), 'small'));
    return li;
  }));
  $('ask').hidden = true; $('list').hidden = false; $('list-title').focus();
}
$('back').onclick = () => { $('list').hidden = true; $('ask').hidden = false; pick('system').focus() };

const api = () => `/api/text/${parts(session!).id}`;
const problem = async (r: Response) => ((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'It couldn\'t be sent. Try again.';
send.onclick = async () => {
  const c = computer();
  if (!c) return;
  if (!session) return show(c);
  notice(); send.disabled = true;
  try {
    const r = await fetch(api(), { method: 'PUT', body: await lock(session, write(c)) });
    if (!r.ok) return notice(await problem(r));
    $('ask').hidden = true; $('done').hidden = false; $('done-title').focus();
  } catch { notice('It couldn\'t be sent. Check your connection and try again.') } finally { send.disabled = false }
};
$('undo').onclick = async () => {
  try { const r = await fetch(api(), { method: 'DELETE' }); if (!r.ok) return notice(await problem(r)) } catch { return notice('It couldn\'t be taken back. Check your connection and try again.') }
  $('done').hidden = true; $('ask').hidden = false; notice('Our copy is deleted. If Claude had already collected it, Claude still has it.');
};
if (session) void matchCode(session).then(c => { for (const id of ['code', 'belongs']) { $(id).hidden = false; $(id).querySelector('b')!.textContent = c } });
else if (given) notice('This link is not complete. Ask Claude for a new one.');
addEventListener('hashchange', () => location.reload());
