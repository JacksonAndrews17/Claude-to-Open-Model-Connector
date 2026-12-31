// The page: draws the floor's state and wires up its controls.

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const count = n => n.toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${count(n)} ${n === 1 ? one : many}`;
const time = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const put = (id, html) => { const e = $(id); if (e.lastHtml !== html) e.innerHTML = e.lastHtml = html; };
const say = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
const local = document.querySelector('meta[name=lw-source]');
const SERVERS = ['host:local-workers', 'host:Local_Workers'];
const LEVEL_ORDER = ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'];
const STATES = { idle: 'Idle', working: 'Working', waiting: 'Waiting for approval', retrying: 'Trying again', failed: 'Could not finish', offline: 'Offline' };

let floor = createFloor(), feed = null, kind = '', every = 0, contact = null, serverTime = 0, trouble = null, filter = 'all', started = 0;

/** The floor's own time: the recording's clock, or the server's. Stops when contact is lost. */
const stale = () => kind === 'live' && contact !== null && Date.now() - contact > every * 2.5 + 5000;
const now = () => kind !== 'live' ? started + (feed?.position ?? 0) : serverTime + (stale() ? 0 : Date.now() - (contact ?? Date.now()));

const handlers = mine => ({
  batch({ events, status, reset }) {
    if (mine !== feed) return;
    if (reset) floor = createFloor();
    const moves = [];
    let laid = !status;
    if (status) serverTime = Date.parse(status.server_time);
    for (const e of events) {
      // The snapshot is newer than the events up to last_seq, and older than the rest.
      if (!laid && e.seq > status.last_seq) { applyStatus(floor, status); laid = true; }
      moves.push(...reduce(floor, e));
    }
    if (!laid) applyStatus(floor, status);
    draw();
    if (!reset) moves.slice(-12).forEach(fly);
  },
  contact(ms) { if (mine === feed) { contact = ms; trouble = null; draw(); } },
  problem(p) { if (mine === feed) { trouble = p; draw(); } },
  clock() { if (mine === feed) tick(); },
});

function use(next, make, everyMs = 0) {
  feed?.stop();
  floor = createFloor(); kind = next; every = everyMs; contact = trouble = null; started = 0; serverTime = Date.now();
  feed = make({ batch: x => on.batch(x), contact: x => on.contact(x), problem: x => on.problem(x), clock: x => on.clock(x) });
  const on = handlers(feed);
  $('player').hidden = next === 'live';
  for (const [id, k] of [['b-live', 'live'], ['b-demo', 'demo'], ['b-file', 'file']]) $(id).setAttribute('aria-pressed', k === next);
  $('door-note').hidden = true;
  draw();
  return feed;
}
function replay(next, events, from = 0) {
  use(next, on => replaySource(events, on));
  started = Date.parse(events[0].ts);
  $('seek').max = feed.length;
  feed.seek(from);
  feed.start();
  tick();
}
const demo = () => replay('demo', parseLog($('demo').textContent).events, 21000);
const live = (reader, ms) => use('live', on => liveSource(reader, on, { everyMs: ms }), ms).start();

function draw() {
  const f = floor, d = f.door;
  put('f-model', f.model.name ? `<span class="lamp ${f.model.online ? 'on' : 'off'}"></span>${esc(f.model.name)}, ${f.model.online ? 'online' : 'offline'}` : 'No news yet');
  say('f-run', count(f.running)); say('f-queue', count(f.queued)); say('f-chars', count(f.charsToClaude));
  put('claude', claudeArt(f.desk.received));
  const { asked, received, says } = f.desk;
  say('d-asked', asked ? `${asked.text} ${time(asked.at)}` : 'Nothing yet');
  say('d-got', received ? `${plural(received.chars, 'character')} from ${plural(received.items, 'result')}, ${time(received.at)}` : 'Nothing yet');
  say('d-says', says ? `“${says.text}”` : 'Nothing yet');

  put('door-art', doorArt(d.waiting));
  $('door').classList.toggle('busy', d.waiting > 0);
  say('door-n', d.waiting ? `${count(d.waiting)} waiting for you` : 'Nothing waiting');
  put('tally', [['approved', 'approved by you'], ['edited', 'edited by you'], ['auto', 'passed automatically'], ['rejected', 'rejected'], ['expired', 'expired, not sent']]
    .filter(([k]) => d[k] || k === 'approved' || k === 'auto').map(([k, t]) => `<li>${sign(k)}${count(d[k])} ${t}</li>`).join(''));
  put('hatch-art', hatchArt());
  const open = [...f.jobs.values()].filter(j => j.mode === 'open').reduce((n, j) => n + j.done, 0);
  say('hatch-n', open ? `${plural(open, 'result')} finished` : 'No results yet');

  say('share', f.model.maxParallel ? `${plural(f.model.maxParallel, 'worker')} sharing one local model` : 'No workers yet');
  put('benches', f.workers.map(w => {
    const job = f.jobs.get(w.jobId), last = w.last;
    const what = w.unit ? `File ${w.unit.index} of ${w.unit.of}` : last ? `Last: file ${last.index} ${last.outcome === 'failed' ? 'failed' : 'done'}` : 'No file yet';
    return `<div class="bench" data-spot="${esc(w.id)}">${workerArt(w.role, w.state).replace(/peg\d+/g, 'p' + esc(w.id))}<div class="tag ${esc(w.state)}"><span class="num">${esc(roleName(w.role))} ${w.num}</span><span class="st">${sign(w.state)}${STATES[w.state] ?? esc(w.state)}</span><span>${what}</span><small>${w.unit ? `<span data-since="${Number(w.since)}"></span>${job?.mode === 'private' ? ', private folder' : ''}` : '&nbsp;'}</small></div></div>`;
  }).join(''));

  say('shelf-n', f.queued ? `${plural(f.queued, 'file')} waiting for a worker` : 'Empty');
  const jobs = [...f.jobs.values()], busy = jobs.filter(j => ['queued', 'running', 'waiting_approval'].includes(j.status));
  put('jobs', (busy.length ? busy : jobs.slice(-1)).map(j => {
    const ended = !busy.includes(j), parts = [`${j.done} of ${j.units} done`, j.failed && `${j.failed} failed`, j.waiting && `${j.waiting} waiting for you`, j.withheld && `${j.withheld} not sent`, j.cancelled && `${j.cancelled} cancelled`].filter(Boolean);
    return `<div class="job"><p><strong>${esc(j.label)}</strong></p>${j.queued ? `<div class="spines">${`<i class="${j.mode === 'private' ? 'private' : ''}"></i>`.repeat(Math.min(j.queued, 40))}${j.queued > 40 ? `<span>and ${count(j.queued - 40)} more</span>` : ''}</div>` : ''}<p>${ended ? { done: 'Finished. ', failed: 'Failed. ', cancelled: 'Cancelled. ' }[j.status] ?? '' : ''}${parts.join(', ')}</p></div>`;
  }).join(''));

  put('folders', [...f.sources.values()].map(s => {
    const at = LEVEL_ORDER.indexOf(s.level);
    return `<li class="${s.level === 'bypass' ? 'bypass' : ''}"><h3>${esc(s.id)}</h3><p>${s.mode === 'open' ? 'Open. Claude gets results directly.' : `Private. ${s.level ? esc(levelName(s.level)) : 'Approval level not known yet'}.`}</p>${s.mode === 'private' && at >= 0 ? `<div class="pips" role="img" aria-label="Level ${at + 1} of 5, where 1 is the strictest">${LEVEL_ORDER.map((_, i) => `<i class="${i <= at ? 'on' : ''}"></i>`).join('')}</div><p>Level ${at + 1} of 5${at ? '' : ', the strictest'}</p>` : ''}</li>`;
  }).join('') || '<li>No folders in use yet.</li>');

  const rows = f.log.filter(l => filter === 'all' || l.kind === filter || (filter === 'claude' && l.kind === 'door')).slice(-200).reverse();
  put('list', rows.map(l => `<li><time>${time(l.at)}</time>${sign(l.kind)}<span>${esc(l.text)}</span></li>`).join('') || '<li>Nothing here yet.</li>');
  tick();
}

/** Everything that depends on the clock. */
function tick() {
  const t = now(), old = stale(), alerts = [];
  for (const e of document.querySelectorAll('[data-since]')) e.textContent = `${duration(Math.max(0, t - e.dataset.since))} on this file`;
  for (const s of floor.sources.values()) if (s.level === 'bypass') {
    const left = s.bypassEndsAt === null ? '' : s.bypassEndsAt > t ? ` ${duration(s.bypassEndsAt - t)} left.` : ' The time is up, waiting for the server to confirm.';
    alerts.push(`<div class="band alert"><p>Checks are off for the folder ${esc(s.id)}. Its results go to Claude without your review.${left}</p></div>`);
  }
  if (floor.stopped) alerts.push('<div class="band alert plain"><p>Everything is stopped. No job will run until you start the floor again.</p></div>');
  if (trouble || old) alerts.push(`<div class="band alert plain"><p>${esc(trouble?.message ?? 'No news from Local Workers.')} ${contact ? `This is the floor as it was ${duration(Date.now() - contact)} ago.` : ''}${trouble?.retrying ? ' Trying again.' : ''}</p></div>`);
  put('alerts', alerts.join(''));
  $('plan').classList.toggle('stale', old || (!!trouble && kind === 'live'));

  if (kind === 'live') {
    const quiet = floor.lastEventAt === null ? 'No events yet.' : `Last event ${duration(t - floor.lastEventAt)} ago.`;
    say('what', contact === null ? (trouble ? 'Not connected to Local Workers.' : 'Connecting to Local Workers on this computer.') : trouble || old ? 'Not connected right now.' : `Live from this computer. Updated ${duration(Date.now() - contact)} ago. ${quiet}`);
    return;
  }
  say('what', kind === 'demo' ? 'This is a demo. The files, folders and model are invented.' : 'Playing a saved log from your computer.');
  if (!feed?.length) return;
  const done = feed.position >= feed.length, s = Math.floor(feed.position / 1000), all = Math.floor(feed.length / 1000), mm = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  $('seek').value = feed.position;
  $('seek').setAttribute('aria-valuetext', `${duration(feed.position)} of ${duration(feed.length)}`);
  say('clock', `${mm(s)} of ${mm(all)}`);
  say('b-play', done ? 'Play again' : feed.playing ? 'Pause' : 'Play');
}

/** One sheet of paper crossing the floor, because one event said so. */
function fly({ kind: k, from, to }) {
  if (from === to || document.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const spot = n => document.querySelector(`[data-spot="${CSS.escape(n === 'bin' ? (k === 'failed' ? from : 'door') : n)}"]`)?.getBoundingClientRect();
  const a = spot(from), b = spot(to), o = $('fly').getBoundingClientRect();
  if (!a || !b) return;
  const at = (r, dy = 0) => `translate(${r.left - o.left + r.width / 2 - 17}px,${r.top - o.top + Math.min(r.height / 2, 90) - 20 + dy}px)`;
  const box = document.createElement('div');
  box.innerHTML = paperArt(k);
  const p = box.firstChild;
  $('fly').append(p);
  const drop = to === 'bin';
  p.animate([{ transform: at(a) }, { transform: at(b, drop ? 50 : 0), opacity: 1, offset: .85 }, { transform: at(b, drop ? 60 : 0), opacity: 0 }], { duration: drop ? 900 : 1100, easing: 'cubic-bezier(.45,0,.25,1)' }).onfinish = () => p.remove();
}

$('b-demo').onclick = demo;
$('b-file').onclick = () => $('file').click();
$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const { events, skipped } = parseLog(await file.text());
  if (!events.length) { trouble = { message: 'That file is not a Local Workers log. Choose the file called events.jsonl.' }; tick(); return; }
  replay('file', events);
  if (skipped) { trouble = { message: `${plural(skipped, 'line')} in that file could not be read and ${skipped === 1 ? 'was' : 'were'} left out.` }; tick(); }
};
$('b-play').onclick = () => { if (feed.position >= feed.length) feed.seek(0); feed.playing ? feed.pause() : feed.play(); tick(); };
$('seek').oninput = e => feed.seek(Number(e.target.value));
$('b-speed').onclick = e => { const n = { 1: 2, 2: 4, 4: 1 }[feed.speed]; feed.setSpeed(n); e.target.textContent = `${n}×`; };
$('filters').onclick = e => {
  if (!e.target.dataset.k) return;
  filter = e.target.dataset.k;
  for (const b of $('filters').children) b.setAttribute('aria-pressed', b === e.target);
  draw();
};
$('b-approve').onclick = async () => {
  let note = 'Look for the approval page in the web browser on this computer. Local Workers opens it when something needs you.';
  if (kind !== 'live') note = 'Nothing opens in a replay. On your own computer, this is where you read the exact text and choose Approve, Edit or Reject. Claude cannot press this for you.';
  else if (local?.dataset.approval) note = await fetch('/floor/open-approval', { method: 'POST' }).then(r => r.ok, () => false) ? 'The approval page is opening in your browser.' : 'The approval page could not be opened. Check that Local Workers is running.';
  say('door-note', note);
  $('door-note').hidden = false;
};
setInterval(() => { if (kind === 'live') tick(); }, 1000);

put('key', Object.entries({ working: 'Reading one file now', waiting: 'Its result waits at the door', retrying: 'The first answer was no good', failed: 'This file is not done', idle: 'Nothing to do', offline: 'The local model is not running' })
  .map(([s, t]) => `<div>${workerArt('reader', s)}<p><strong>${STATES[s]}.</strong> ${t}</p></div>`).join(''));

if (local) {
  for (const e of document.querySelectorAll('[data-public]')) e.remove();
  const go = () => live(localReader(), 1000);
  $('b-live').hidden = false;
  $('b-live').onclick = go;
  go();
} else {
  demo();
  // Only the page's owner, inside the Claude app, gets a connection. Everyone else keeps the demo.
  window.claude?.use?.('mcp').then(mcp => {
    if (!mcp) return;
    $('b-live').hidden = false;
    $('b-live').onclick = async () => {
      let reader;
      for (const name of SERVERS) {
        reader = claudeReader(mcp, name);
        try { await reader.status(); break; } catch (e) { if (e.code !== 'server_not_connected') break; }
      }
      live(reader, 30000);
    };
  }, () => {});
}
