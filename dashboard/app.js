// The page: draws the floor's state and wires up its controls.

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const count = n => n.toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${count(n)} ${n === 1 ? one : many}`;
const time = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const put = (id, html) => { const e = $(id); if (e && e.lastHtml !== html) e.innerHTML = e.lastHtml = html; };
const say = (id, text) => { const e = $(id); if (e && e.textContent !== text) e.textContent = text; };
const press = (id, f) => { const e = $(id); if (e) e.onclick = f; };
const local = document.querySelector('meta[name=lw-source]');
const SERVERS = ['host:local-workers', 'host:Local_Workers'];
const LEVEL_ORDER = ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'];
const STATES = { idle: 'Idle', working: 'Working', waiting: 'Waiting for approval', retrying: 'Trying again', failed: 'Could not finish', offline: 'Offline' };

let floor = createFloor(), feed = null, kind = '', every = 0, contact = null, serverTime = 0, trouble = null, filter = 'all', started = 0, scene = null, chosen = null;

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
    if (!reset && scene && !$('scene').hidden) moves.slice(-12).forEach(m => scene.move(m));
  },
  contact(ms) { if (mine === feed) { contact = ms; trouble = null; draw(); } },
  problem(p) { if (mine === feed) { trouble = p; draw(); } },
  clock() { if (mine === feed) tick(); },
});

function use(next, make, everyMs = 0) {
  feed?.stop();
  floor = createFloor(); kind = next; every = everyMs; contact = trouble = null; started = 0; chosen = null; serverTime = Date.now();
  feed = make({ batch: x => on.batch(x), contact: x => on.contact(x), problem: x => on.problem(x), clock: x => on.clock(x) });
  const on = handlers(feed);
  $('player').hidden = next === 'live';
  for (const [id, k] of [['b-live', 'live'], ['b-demo', 'demo'], ['b-file', 'file']]) $(id)?.setAttribute('aria-pressed', k === next);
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

const openDone = () => [...floor.jobs.values()].filter(j => j.mode === 'open').reduce((n, j) => n + j.done, 0);
const LIVE_JOB = ['queued', 'running', 'waiting_approval'];

/** The whole floor in two or three plain sentences. */
function summary() {
  const f = floor, busy = f.workers.filter(w => w.unit), n = f.door.waiting, out = [];
  if (f.stopped) out.push('Everything is stopped.');
  else if (f.model.online === false) out.push('The local model is offline, so work is on hold until it is back.');
  else if (busy.length) {
    const labels = [...new Set(busy.map(w => f.jobs.get(w.jobId)?.label))].filter(Boolean);
    out.push(`${plural(busy.length, 'worker is', 'workers are')} busy with ${labels.map(l => `“${l}”`).join(' and ')}.`);
  } else out.push(f.workers.length ? 'The workers have nothing to do.' : 'No workers have started yet.');
  out.push(n ? `${plural(n, 'result waits', 'results wait')} for your approval. Claude cannot see ${n === 1 ? 'it' : 'them'} yet.` : 'Nothing is waiting for you.');
  return out.join(' ');
}

const PLACES = {
  desk: ["Claude's desk", 'Claude plans the work and asks for jobs. It sees only what reaches its tray.'],
  door: ['Approval door', 'Results from private folders stop here. What passes depends on the approval level you chose for the folder.'],
  hatch: ['Open hatch', 'Results from open folders go straight to Claude, with no approval.'],
  shelf: ['Queue shelf', 'Files waiting for a free worker. Dark spines come from private folders.'],
};
function detail(id) {
  const w = floor.workers.find(x => x.id === id);
  if (PLACES[id]) return [PLACES[id][0], `<p>${PLACES[id][1]}</p>`];
  if (!w) return null;
  const name = `${roleName(w.role)} ${w.num}`, job = floor.jobs.get(w.jobId), past = floor.log.filter(l => l.text.startsWith(name + ' ')).slice(-4).reverse();
  return [name, `<p>${STATES[w.state] ?? ''}${w.unit ? `: file ${w.unit.index} of ${w.unit.of}, <span data-since="${Number(w.since)}"></span>` : ''}.</p>${job ? `<p>Job: ${esc(job.label)}. From ${job.mode === 'private' ? 'a private' : 'an open'} folder.</p>` : ''}${past.length ? `<ul>${past.map(l => `<li>${time(l.at)} ${esc(l.text)}</li>`).join('')}</ul>` : ''}`];
}
function choose(id) {
  chosen = id === chosen ? null : id;
  draw();
}

function drawLabels() {
  const f = floor, n = f.door.waiting, open = openDone();
  const list = [
    ['desk', 'Claude', f.charsToClaude ? `received ${count(f.charsToClaude)} characters` : 'nothing received yet'],
    ['door', 'Approval door', n ? `${count(n)} waiting for you` : 'nothing waiting', n ? 'call' : ''],
    ['hatch', 'Open hatch', open ? `${count(open)} finished` : 'empty'],
    ['shelf', 'Queue', f.queued ? plural(f.queued, 'file') : 'empty'],
    ...f.workers.map(w => [w.id, `${roleName(w.role)} ${w.num}`, w.unit ? `File ${w.unit.index} of ${w.unit.of}` : { waiting: 'Waits for you', failed: w.last ? `File ${w.last.index} failed` : 'Failed' }[w.state] ?? STATES[w.state] ?? '', w.state, w.state]),
  ];
  const box = $('labels'), key = list.map(l => l[0]).join();
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = list.map(() => '<button type="button"><b></b><span></span></button>').join('');
    list.forEach(([id], i) => { box.children[i].dataset.id = id; });
  }
  list.forEach(([id, title, text, cls = '', icon], i) => {
    const b = box.children[i], html = `${icon ? sign(icon) : ''}${esc(text)}`;
    b.className = cls; b.setAttribute('aria-pressed', id === chosen);
    if (b.firstChild.textContent !== title) b.firstChild.textContent = title;
    if (b.lastHtml !== html) { b.lastChild.innerHTML = b.lastHtml = html; }
  });
  placeLabels();
}
function placeLabels() {
  if (!scene || $('scene').hidden) return;
  const W = $('stage').clientWidth;
  for (const b of $('labels').children) {
    const p = scene.where(b.dataset.id), w = b.offsetWidth, h = b.offsetHeight, up = b.dataset.id in PLACES && !(b.dataset.id === 'shelf' && W < $('stage').clientHeight * 1.05);
    b.style.transform = `translate(${Math.round(Math.max(6, Math.min(W - w - 6, p.x - w / 2)))}px,${Math.round(Math.max(4, p.y - (up ? h : 0)))}px)`;
  }
  $('b-face').hidden = !scene.turned;
}

function draw() {
  const f = floor, d = f.door;
  put('f-model', f.model.name ? `<span class="lamp ${f.model.online ? 'on' : 'off'}"></span>${esc(f.model.name)}, ${f.model.online ? 'online' : 'offline'}` : 'No news yet');
  say('f-run', count(f.running)); say('f-queue', count(f.queued)); say('f-chars', count(f.charsToClaude));
  say('now', summary());
  const { asked, received, says } = f.desk;
  say('d-asked', asked ? `${asked.text} ${time(asked.at)}` : 'Nothing yet');
  say('d-got', received ? `${plural(received.chars, 'character')} from ${plural(received.items, 'result')}, ${time(received.at)}` : 'Nothing yet');
  say('d-says', says ? `“${says.text}”` : 'Nothing yet');

  $('door').classList.toggle('busy', d.waiting > 0);
  say('door-n', d.waiting ? `${count(d.waiting)} waiting for you` : 'Nothing waiting');
  put('tally', [['approved', 'approved by you'], ['edited', 'edited by you'], ['auto', 'passed automatically'], ['rejected', 'rejected'], ['expired', 'expired, not sent']]
    .filter(([k]) => d[k]).map(([k, t]) => `<li>${sign(k)}${count(d[k])} ${t}</li>`).join(''));

  if (scene && !$('scene').hidden) scene.show(f, { received: received?.items ?? 0, open: openDone() });
  else put('benches', f.workers.map(w => {
    const job = f.jobs.get(w.jobId), last = w.last;
    const what = w.unit ? `File ${w.unit.index} of ${w.unit.of}` : last ? `Last: file ${last.index} ${last.outcome === 'failed' ? 'failed' : 'done'}` : 'No file yet';
    return `<div class="bench">${workerArt(w.role, w.state).replace(/peg\d+/g, 'p' + esc(w.id))}<div class="tag ${esc(w.state)}"><span class="num">${esc(roleName(w.role))} ${w.num}</span><span class="st">${sign(w.state)}${STATES[w.state] ?? esc(w.state)}</span><span>${what}</span><small>${w.unit ? `<span data-since="${Number(w.since)}"></span>${job?.mode === 'private' ? ', private folder' : ''}` : '&nbsp;'}</small></div></div>`;
  }).join(''));
  drawLabels();

  const about = chosen && detail(chosen);
  $('pick').hidden = !about;
  if (about) put('pick', `<div class="top"><h3>${esc(about[0])}</h3><button type="button" data-close>Close</button></div>${about[1]}`);

  const jobs = [...f.jobs.values()], busy = jobs.filter(j => LIVE_JOB.includes(j.status));
  put('jobs', (busy.length ? busy : jobs.slice(-1)).map(j => {
    const parts = [`${j.done} of ${j.units} done`, j.failed && `${j.failed} failed`, j.waiting && `${j.waiting} waiting for you`, j.withheld && `${j.withheld} not sent`, j.cancelled && `${j.cancelled} cancelled`].filter(Boolean);
    const bar = [['done', j.done - j.waiting], ['waiting', j.waiting], ['failed', j.failed], ['running', j.running]];
    return `<div class="job"><p><strong>${esc(j.label)}</strong>, ${j.mode === 'private' ? 'private' : 'open'} folder</p><div class="bar" aria-hidden="true">${bar.map(([k, n]) => n > 0 ? `<i class="${k}" style="width:${n / Math.max(1, j.units) * 100}%"></i>` : '').join('')}</div><p>${LIVE_JOB.includes(j.status) ? '' : { done: 'Finished. ', failed: 'Failed. ', cancelled: 'Cancelled. ' }[j.status] ?? ''}${parts.join(', ')}</p></div>`;
  }).join('') || '<p>No jobs yet.</p>');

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

press('b-demo', demo);
press('b-file', () => $('file').click());
if ($('file')) $('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const { events, skipped } = parseLog(await file.text());
  if (!events.length) { trouble = { message: 'That file is not a Local Workers log. Choose the file called events.jsonl.' }; tick(); return; }
  replay('file', events);
  if (skipped) { trouble = { message: `${plural(skipped, 'line')} in that file could not be read and ${skipped === 1 ? 'was' : 'were'} left out.` }; tick(); }
};
press('b-play', () => { if (feed.position >= feed.length) feed.seek(0); feed.playing ? feed.pause() : feed.play(); tick(); });
$('seek').oninput = e => feed.seek(Number(e.target.value));
press('b-speed', e => { const n = { 1: 2, 2: 4, 4: 1 }[feed.speed]; feed.setSpeed(n); e.target.textContent = `${n}×`; });
press('filters', e => {
  if (!e.target.dataset.k) return;
  filter = e.target.dataset.k;
  for (const b of $('filters').children) b.setAttribute('aria-pressed', b === e.target);
  draw();
});
press('b-approve', async () => {
  let note = 'Look for the approval page in the web browser on this computer. Local Workers opens it when something needs you.';
  if (kind !== 'live') note = 'Nothing opens in a replay. On your own computer, this is where you read the exact text and choose Approve, Edit or Reject. Claude cannot press this for you.';
  else if (local?.dataset.approval) note = await fetch('/floor/open-approval', { method: 'POST' }).then(r => r.ok, () => false) ? 'The approval page is opening in your browser.' : 'The approval page could not be opened. Check that Local Workers is running.';
  say('door-note', note);
  $('door-note').hidden = false;
});
setInterval(() => { if (kind === 'live') tick(); }, 1000);


// --- The 3D view, when the page carries it and the browser can draw it. The simple view is always there.
const keep = { get() { try { return localStorage.getItem('lw-view'); } catch { return null; } }, set(v) { try { localStorage.setItem('lw-view', v); } catch { /* not kept */ } } };
const night = matchMedia('(prefers-color-scheme:dark)'), still = matchMedia('(prefers-reduced-motion:reduce)');
const isDark = () => ({ dark: true, light: false })[document.documentElement.dataset.theme] ?? night.matches;
function view(flat) {
  $('scene').hidden = $('labels').hidden = flat;
  $('benches').hidden = !flat;
  $('plan').classList.toggle('flat', flat);
  $('b-face').hidden = true;
  say('b-view', flat ? '3D view' : 'Simple view');
  if (!flat) scene.resize($('stage').clientWidth, $('stage').clientHeight);
  draw();
}
const KEY = { working: 'Reading one file now', waiting: 'Its result waits at the door', retrying: 'The first answer was no good', failed: 'This file is not done', idle: 'Nothing to do', offline: 'The local model is not running' };
const drawKey = art => put('key', Object.entries(KEY).map(([s, t]) => `<div>${art(s)}<p><strong>${STATES[s]}.</strong> ${t}</p></div>`).join(''));
if (globalThis.THREE && typeof createScene === 'function') {
  try {
    const canvas = $('scene');
    scene = createScene(canvas, { dark: isDark(), reduced: () => still.matches, onframe: placeLabels });
    if ($('key')) drawKey(s => `<img alt="" src="${scene.portrait('reader', s)}">`);
    $('view').hidden = false;
    const fit = new ResizeObserver(() => { if (!canvas.hidden) { scene.resize($('stage').clientWidth, $('stage').clientHeight); placeLabels(); } });
    fit.observe($('stage'));
    const theme = () => scene.setTheme(isDark()), watch = new MutationObserver(theme);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    night.addEventListener('change', theme);
    let grab = null, moved = 0;
    canvas.onpointerdown = e => { grab = e.clientX; moved = 0; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => {
      if (grab === null) { canvas.style.cursor = scene.pick(e.offsetX, e.offsetY) ? 'pointer' : 'grab'; return; }
      moved += Math.abs(e.clientX - grab);
      if (moved > 6) scene.turn((grab - e.clientX) * .004);
      grab = e.clientX;
    };
    canvas.onpointerup = e => { const hit = moved <= 6 && scene.pick(e.offsetX, e.offsetY); grab = null; if (hit) choose(hit); };
    canvas.onpointercancel = () => { grab = null; };
    canvas.addEventListener('webglcontextlost', () => { $('view').hidden = true; view(true); });
    press('b-view', () => { const flat = !canvas.hidden; keep.set(flat ? 'simple' : '3d'); view(flat); });
    press('b-face', () => { scene.face(); placeLabels(); });
  } catch { scene = null; }
}
if (!scene) drawKey(s => workerArt('reader', s));
view(!scene || keep.get() === 'simple');
press('labels', e => { const b = e.target.closest('button'); if (b) choose(b.dataset.id); });
press('pick', e => { if (e.target.closest('[data-close]')) { const b = [...$('labels').children].find(x => x.dataset.id === chosen); choose(chosen); b?.focus(); } });

if (local) {
  for (const e of document.querySelectorAll('[data-public]')) e.remove();
  const go = () => live(localReader(), 1000);
  $('b-live').hidden = false;
  $('b-live').onclick = go;
  go();
} else {
  demo();
  if (!$('sources')) {
    // On the landing page the run starts when a person scrolls to it.
    feed.pause(); tick();
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); feed.play(); tick(); } }, { threshold: .4 });
    seen.observe($('stage'));
  }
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
