// Runs the card: draws it, keeps it fresh while there is news, and wires its buttons.

const at = id => document.getElementById(id);
const TEXT = { review: 'Review', floor: 'Open live view', tell: 'Tell Claude to continue', practice: CARD_SAYS.practice, folder: CARD_SAYS.folder };
const FAST = 2500, SLOW = 10000, QUIET_AFTER = 10 * 60000;
let jobId = null, timer = null, busy = false, seen = true, ended = false, can = {}, since = 0, drawn = '', told = false, fails = 0, known = false;

const host = hostLink(window, {
  'tool-input': p => { jobId ??= pick(p.arguments); },
  'tool-result': p => {
    const r = p.structuredContent ?? {};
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
  if (c.theme) document.documentElement.dataset.theme = c.theme;
  for (const [k, v] of Object.entries(c.styles?.variables ?? {})) if (/^--[\w-]+$/.test(k) && typeof v === 'string') document.documentElement.style.setProperty(k, v);
  const s = c.safeAreaInsets;
  if (s) for (const side of ['top', 'right', 'bottom', 'left']) at('card').style[`padding-${side}`] = `${16 + (Number(s[side]) || 0)}px`;
}

const STACK = '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M12 14h30l8 8v32H12z" fill="#b8cdd8"/><path d="M8 8h30l8 8v34H8z" fill="#fff"/><path d="M38 8v8h8z" fill="#b8cdd8"/><path d="M15 24h22M15 31h24M15 38h18" stroke="#7b8d98" stroke-width="3"/></svg>';
const DOOR = '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M10 58V24a20 20 0 0 1 40 0v34z" fill="#fff"/><path d="M15 31v-7a15 15 0 0 1 30 0v7z" fill="#ffd23f"/><path d="M15 34h30v24H15z" fill="#12222c"/><circle cx="39" cy="44" r="2.500" fill="#ffd23f"/></svg>';
const DESK = '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M6 8h48v34H30L18 54V42H6z" fill="#fff"/><path d="M15 20h30M15 29h22" stroke="#1d6f94" stroke-width="4"/></svg>';
function picture(w) {
  const stop = (art, n, text, cls = '') => `<div class="${cls}">${art}<b>${n.toLocaleString('en-US')}</b><span>${text}</span></div>`;
  const crew = `<p class="crew">${(w.workers.length ? w.workers : [null]).map(r => workerArt(r, r ? 'working' : w.asleep ? 'offline' : 'idle')).join('')}</p>`;
  return stop(STACK, w.files, 'to read') + stop(crew, w.reading, 'being read') + stop(DOOR, w.waiting, 'waiting for you', w.waiting ? 'call' : '') + stop(DESK, w.sent, 'for Claude');
}

function show(status, unread = null) {
  known = true;
  const v = cardView(status, jobId, told ? 0 : unread), key = JSON.stringify(v);
  at('way').classList.remove('old');
  if (key !== drawn) {
    drawn = key;
    at('title').textContent = v.title;
    at('line').textContent = v.line;
    at('way').hidden = !v.way;
    if (v.way) at('way').innerHTML = picture(v.way);
    const acts = v.acts.filter(a => a === 'review' || a === 'floor' ? can.serverTools : can.message);
    at('acts').hidden = !acts.length;
    const had = at('acts').contains(document.activeElement) && document.activeElement.dataset.act;
    at('acts').replaceChildren(...acts.map((a, i) => Object.assign(document.createElement('button'), { type: 'button', textContent: TEXT[a], className: a === 'review' && v.way.waiting ? 'hot' : i ? '' : a === 'floor' ? '' : 'main' })));
    acts.forEach((a, i) => { at('acts').children[i].dataset.act = a; });
    if (had) at('acts').querySelector(`[data-act=${had}]`)?.focus();
    since = Date.now();
  }
  return v;
}

async function look() {
  clearTimeout(timer);
  if (busy || ended || !seen || document.hidden || !can.serverTools) return;
  busy = true;
  let next = 0;
  try {
    const status = await host.tool('floor_status');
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
    if (v.live) next = Date.now() - since > QUIET_AFTER ? SLOW * 3 : status.jobs.some(j => ['queued', 'running'].includes(j.status)) ? FAST : SLOW / 2;
  } catch {
    fails++;
    if (known) { at('way').classList.add('old'); say('No news from Halfdoor right now. The picture may be out of date.'); }
    next = fails < 6 ? Math.min(60000, FAST * 2 ** fails) : 0;
  }
  busy = false;
  if (!fails && at('note').dataset.by === 'news') say('');
  if (next && !ended) timer = setTimeout(look, next);
}
function say(text, by = 'news') { at('note').textContent = text; at('note').hidden = !text; at('note').dataset.by = by; }

const PRESS = {
  review: async () => { await host.tool('open_page', { page: 'approval' }); say('The review window is open on your screen.', 'press'); },
  floor: async () => { await host.tool('open_page', { page: 'dashboard' }); say('The live view is open on your screen.', 'press'); },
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
    say({ review: 'The review window did not open. Ask Claude: “Open the Halfdoor review window.”', floor: 'The live view did not open. Ask Claude: “Show me the Halfdoor live view.”', tell: 'That did not send. Type to Claude: “Carry on.”' }[act] ?? `That did not send. Type it to Claude: “${CARD_SAYS[act]}”`, 'press');
  }
  b.disabled = false;
  look();
});

const size = () => host.tell('ui/notifications/size-changed', { height: Math.ceil(at('card').getBoundingClientRect().height) });
host.ask('ui/initialize', { appInfo: { name: 'Halfdoor', version: '1' }, appCapabilities: { availableDisplayModes: ['inline'] }, protocolVersion: '2026-01-26' }).then(r => {
  can = r.hostCapabilities ?? {};
  dress(r.hostContext ?? {});
  host.tell('ui/notifications/initialized');
  new ResizeObserver(size).observe(at('card'));
  drawn = '';
  if (known || jobId) look();
}, () => {});
document.addEventListener('visibilitychange', look);
new IntersectionObserver(es => { seen = es.at(-1).isIntersecting; if (seen) look(); }).observe(at('card'));
