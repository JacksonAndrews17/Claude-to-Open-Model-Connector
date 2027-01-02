// Runs the card: draws it, keeps it fresh while there is news, and wires its buttons.

const at = id => document.getElementById(id);
const TEXT = { review: 'Review', floor: 'Open Halfdoor', room: 'Show controls', tell: 'Tell Claude to continue', practice: CARD_SAYS.practice, folder: CARD_SAYS.folder };
const FAST = 2500, SLOW = 10000, QUIET_AFTER = 10 * 60000;
/** Filled in by Halfdoor each time it hands out this page. It keeps other callers out. It doesn't prove that a person pressed. */
const KEY = '%HALFDOOR_KEY%';
let room = null, asking = false, big = false, wide = false, drawnRoom = '', askedFor = false, modes = [], pressing = false;
let jobId = null, timer = null, busy = false, seen = true, ended = false, can = {}, since = 0, drawn = '', told = false, fails = 0, known = false;

const host = hostLink(window, {
  'tool-input': p => { jobId ??= pick(p.arguments); },
  'tool-result': p => {
    // Some versions of the Claude app pass only the text on.
    let r = p.structuredContent;
    if (!r) try { r = JSON.parse(p.content.find(c => c.type === 'text').text); } catch { r = {}; }
    if (r.shown === 'chat') askedFor = true;
    jobId ??= pick(r);
    if (Array.isArray(r.jobs) && r.model) show(r);
    look();
  },
  'tool-cancelled': () => { at('line').textContent = 'This was cancelled before it started.'; },
  'host-context-changed': dress,
  end() { ended = true; clearTimeout(timer); },
});
const pick = o => typeof o?.job_id === 'string' ? o.job_id : null;

function dress(c) {
  if (c.availableDisplayModes) modes = c.availableDisplayModes;
  if (c.displayMode) { wide = c.displayMode === 'fullscreen'; document.documentElement.classList.toggle('big', wide); }
  if (c.theme) document.documentElement.dataset.theme = c.theme;
  for (const [k, v] of Object.entries(c.styles?.variables ?? {})) if (/^--[\w-]+$/.test(k) && typeof v === 'string') document.documentElement.style.setProperty(k, v);
  const s = c.safeAreaInsets;
  if (s) for (const side of ['top', 'right', 'bottom', 'left']) at('card').style[`padding-${side}`] = `${16 + (Number(s[side]) || 0)}px`;
}

function picture(w) {
  const stop = (art, n, text, cls = '') => `<div class="${cls}">${art}<b>${n.toLocaleString('en-US')}</b><span>${text}</span></div>`;
  const crew = `<p class="crew">${(w.workers.length ? w.workers : [null]).map(r => workerArt(r, r ? 'working' : w.asleep ? 'offline' : 'idle')).join('')}</p>`;
  return stop(PICTURES.stack, w.files, 'to read') + stop(crew, w.reading, 'being read') + stop(PICTURES.door, w.waiting, 'waiting for you', w.waiting ? 'call' : '') + stop(PICTURES.desk, w.sent, 'for Claude');
}

function show(status, unread = null) {
  known = true;
  const v = cardView(status, wide || askedFor ? null : jobId, told ? 0 : unread), key = JSON.stringify([v, !room, big, wide]);
  at('way').classList.remove('old');
  if (key !== drawn) {
    drawn = key;
    at('title').textContent = v.title;
    at('line').textContent = v.line;
    at('way').hidden = !v.way;
    if (v.way) at('way').innerHTML = picture(v.way);
    const shown = room && (big || wide || askedFor);
    const acts = v.acts.map(a => a === 'floor' && room ? 'room' : a).filter(a => a === 'room' ? !shown : a === 'review' || a === 'floor' ? can.serverTools : can.message);
    at('acts').hidden = !acts.length;
    const had = at('acts').contains(document.activeElement) && document.activeElement.dataset.act;
    at('acts').replaceChildren(...acts.map((a, i) => Object.assign(document.createElement('button'), { type: 'button', textContent: TEXT[a], className: a === 'review' && v.way.waiting ? 'hot' : i ? '' : a === 'floor' ? '' : 'main' })));
    acts.forEach((a, i) => { at('acts').children[i].dataset.act = a; });
    if (had) at('acts').querySelector(`[data-act=${had}]`)?.focus();
    since = Date.now();
  }
  drawRoom();
  return v;
}

const safe = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const press = (act, text, id = '', cls = '') => `<button type="button" data-press="${act}" data-id="${safe(id)}" class="${cls}"${id ? ` aria-label="${safe(text + ': ' + (names.get(id) ?? ''))}"` : ''}>${text}</button>`;
const names = new Map();
function drawRoom() {
  const on = room && (big || wide || askedFor);
  at('room').hidden = !on;
  if (!on) return;
  const v = roomView(room), part = (title, rows) => rows.length ? `<section><h2>${title}</h2>${rows.join('')}</section>` : '';
  for (const j of [...v.jobs, ...v.yours]) names.set(j.id, j.label);
  for (const k of v.again) names.set(k.id, k.title);
  const row = (name, text, buttons, bar) => `<div class="job${buttons.split('<button').length > 3 ? ' many' : ''}"><b>${safe(name)}</b><p>${text}</p><div class="two">${buttons}</div>${bar === undefined ? '' : `<div class="bar" role="progressbar" aria-label="${safe(name)}" aria-valuenow="${bar}" aria-valuemin="0" aria-valuemax="100"><i style="width:${bar}%"></i></div>`}</div>`;
  const html = `<div class="foot">${asking ? `<div class="ask"><p>Stop everything? Work that isn’t finished is called off, and answers that wait are not sent.</p><div>${press('keep', 'Keep going')}${press('stop_all', 'Yes, stop everything', '', 'stop')}</div></div>`
      : v.stopped ? v.mayStart ? press('resume', 'Let work start again', '', 'main') + press('open', 'Open Halfdoor') : press('resume', 'Start again in Halfdoor', '', 'main')
        : (v.paused ? press('go_on', v.mayStart ? 'Go on' : 'Go on in Halfdoor', '', room.floor.jobs.some(j => j.progress.waiting_approval) ? '' : 'main') : v.busy ? press('pause', 'Pause') : '') + (v.paused && !v.mayStart ? '' : press('open', 'Open Halfdoor')) + (v.busy || v.paused ? press('ask_stop', 'Stop everything', '', 'stop') : '')}</div>`
    + part('Jobs', v.jobs.map(j => row(j.label, j.text, j.on && !v.stopped ? press('stop_job', 'Stop', j.id, 'stop') : '', j.on ? j.share : undefined)))
    + part('Private jobs that stay with you', v.yours.map(j => row(j.label, j.text, (j.start ? press('start_mine', 'Start', j.id) : '') + (j.stop ? press('stop_mine', 'Stop', j.id, 'stop') : '') + press('open_job', 'Open', j.id))))
    + (can.message ? part('Do again', v.again.map(k => row(k.title, 'A job you kept.', press('again', 'Ask Claude', k.id)))) : '')
    + part('What Claude has received', [row(v.received, room.floor.chars_to_claude ? 'Every word is listed in Halfdoor.' : 'You will see the amount here.', room.floor.chars_to_claude ? press('open_received', 'See it') : '')]);
  if (html === drawnRoom) return;
  drawnRoom = html;
  const was = at('room').contains(document.activeElement) ? [document.activeElement.dataset.press, document.activeElement.dataset.id] : null;
  at('room').innerHTML = html;
  if (was) ([...at('room').querySelectorAll('button')].find(b => b.dataset.press === was[0] && b.dataset.id === was[1]) ?? at('room').querySelector('.ask button, .foot button'))?.focus();
}

async function look() {
  clearTimeout(timer);
  if (busy || ended || !seen || document.hidden || !can.serverTools) return;
  busy = true;
  let next = 0;
  try {
    let status;
    try { room = await host.tool('view_state', { key: KEY }); status = room.floor; }
    catch { room = null; status = await host.tool('floor_status'); }
    const job = status.jobs.find(j => j.job_id === jobId);
    let unread = null;
    if (job?.status === 'done') {
      const p = job.progress, ready = p.done - p.withheld, events = [];
      for (let after = Math.max(0, status.last_seq - 2000), more = true; more;) {
        const page = await host.tool('floor_events', { after, limit: 500 });
        events.push(...page.events);
        after = page.events.at(-1)?.seq ?? after;
        more = page.more && page.events.length > 0;
      }
      unread = cardUnread(events, jobId, ready);
    }
    const v = show(status, unread);
    fails = 0;
    if (v.live || (room && (big || wide || askedFor))) next = Date.now() - since > QUIET_AFTER ? SLOW * 3 : status.jobs.some(j => ['queued', 'running'].includes(j.status)) ? FAST : SLOW / 2;
  } catch {
    fails++;
    if (known) { at('way').classList.add('old'); room = null; drawRoom(); say('Halfdoor isn’t answering right now, so this may be out of date. It starts again by itself the next time Claude uses it.'); }
    next = fails < 6 ? Math.min(60000, FAST * 2 ** fails) : 0;
  }
  busy = false;
  if (!fails && at('note').dataset.by === 'news') say('');
  if (next && !ended) timer = setTimeout(look, next);
}
function say(text, by = 'news') { at('note').textContent = text; at('note').hidden = !text; at('note').dataset.by = by; }

const PRESS = {
  review: async () => { await host.tool('open_page', { page: 'approval' }); say('The review window is open on your screen.', 'press'); },
  room: async () => {
    // A press lets the view move beside the chat. Where that isn't possible, the controls open right here.
    const r = modes.includes('fullscreen') ? await host.ask('ui/request-display-mode', { mode: 'fullscreen' }).catch(() => null) : null;
    if (r?.mode === 'fullscreen') wide = true; else big = true;
    document.documentElement.classList.toggle('big', wide);
  },
  floor: async () => { await host.tool('open_page', { page: 'dashboard' }); say('Halfdoor is open on your screen.', 'press'); },
};
const send = text => host.ask('ui/message', { role: 'user', content: [{ type: 'text', text }] }).then(r => { if (r?.isError) throw new Error('refused'); });
at('acts').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const act = b.dataset.act;
  b.disabled = true;
  try {
    if (PRESS[act]) await PRESS[act]();
    else {
      const text = act === 'tell' ? CARD_SAYS.done : CARD_SAYS[act];
      await send(text);
      if (act === 'tell') { told = true; b.remove(); } else say('Sent to Claude.', 'press');
    }
  } catch {
    say({ review: 'The review window did not open. Ask Claude: “Open the Halfdoor review window.”', floor: 'Halfdoor did not open. Ask Claude: “Open Halfdoor.”', tell: 'That did not send. Type to Claude: “Carry on.”' }[act] ?? `That did not send. Type it to Claude: “${CARD_SAYS[act]}”`, 'press');
  }
  b.disabled = false;
  look();
});

const SAID = { stop_job: 'Stopping that job.', stop_all: 'Everything is stopped.', resume: 'Work can start again. Ask Claude to begin a job.', pause: 'Paused. Files being read now are finished first.', go_on: 'Going on.', start_mine: 'Done. Halfdoor shows how it goes.', stop_mine: 'Done. Halfdoor shows how it goes.',
  opened: 'Halfdoor is open on your screen. Press the button there.', open: 'Halfdoor is open on your screen.', open_job: 'The job is open in Halfdoor.', open_received: 'The list is open in Halfdoor.' };
at('room').addEventListener('click', async e => {
  const b = e.target.closest('button');
  // Only a real press counts, and only one at a time.
  if (!b || !e.isTrusted || pressing) return;
  const { press: act, id } = b.dataset;
  if (act === 'ask_stop' || act === 'keep') { asking = act === 'ask_stop'; drawRoom(); return; }
  pressing = true; b.disabled = true;
  try {
    if (act === 'again') { await send(`Use Halfdoor to run my kept job “${names.get(id)}” again. Ask me which folder if that isn’t clear.`); say('Sent to Claude.', 'press'); }
    else { const { did } = await host.tool('view_press', { key: KEY, press: act, ...(id && { id }) }); asking = false; say(SAID[did === 'opened' && !act.startsWith('open') ? 'opened' : act], 'press'); }
  } catch { say('That did not work. Open Halfdoor on your computer to do it there.', 'press'); }
  pressing = false; b.disabled = false;
  look();
});

const size = () => host.tell('ui/notifications/size-changed', { height: Math.ceil(at('card').getBoundingClientRect().height) });
host.ask('ui/initialize', { appInfo: { name: 'Halfdoor', version: '1' }, appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }, protocolVersion: '2026-01-26' }).then(r => {
  can = r.hostCapabilities ?? {};
  dress(r.hostContext ?? {});
  host.tell('ui/notifications/initialized');
  new ResizeObserver(size).observe(at('card'));
  drawn = '';
  if (known || jobId) look();
}, () => {});
document.addEventListener('visibilitychange', look);
new IntersectionObserver(es => { seen = es.at(-1).isIntersecting; if (seen) look(); }).observe(at('card'));
