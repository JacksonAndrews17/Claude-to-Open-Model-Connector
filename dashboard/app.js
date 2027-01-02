// The page: draws the floor's state and wires up its controls.

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const folderName = id => esc(folderWords(id));
const count = n => n.toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${count(n)} ${n === 1 ? one : many}`;
const time = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const put = (id, html) => { const e = $(id); if (e && e.lastHtml !== html) e.innerHTML = e.lastHtml = html; };
const say = (id, text) => { const e = $(id); if (e && e.textContent !== text) e.textContent = text; };
const press = (id, f) => { const e = $(id); if (e) e.onclick = f; };
const local = document.querySelector('meta[name=lw-source]');
/** On the app's Home screen only the scene is shown. Around it the app has its own menu, buttons and words. */
const atHome = !!local && window.parent !== window && new URLSearchParams(location.search).get('in') === 'home';
// What the person chose under Settings. The app gives it in the address, because this frame can't keep anything.
const wants = new URLSearchParams(atHome ? location.search : '');
if (['dark', 'light'].includes(wants.get('look'))) document.documentElement.dataset.theme = wants.get('look');
let told = false;
const tell = what => window.parent.postMessage({ halfdoor: 1, ...what }, '*');
// The button that connects this page to the person's own Halfdoor inside the Claude app. Off until someone has seen it work there.
const LIVE_BUTTON = false;
const SERVERS = ['host:halfdoor', 'host:Halfdoor'];
const LEVEL_ORDER = ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'];
const STATES = { idle: 'Idle', working: 'Working', waiting: 'Waiting for you', retrying: 'Trying again', failed: 'Could not finish', offline: 'Offline' };

let floor = createFloor(), feed = null, kind = '', every = 0, contact = null, serverTime = 0, trouble = null, filter = 'all', started = 0, scene = null;
/** What the person clicked, such as 'door', 'worker-2', 'folder:contracts', 'job:job_1' or 'file:job_1/u3'. */
/** True when this page has seen the log from its first line, so it can say what never happened. */
let whole = false;
let chosen = null, link = null, sure = null, editing = null, lesson = null, note = '', waitingBefore = 0, tried = new Set();

/** The floor's own time: the recording's clock, or the server's. Stops when contact is lost. */
const stale = () => kind === 'live' && contact !== null && Date.now() - contact > every * 2.5 + 5000;
const now = () => kind !== 'live' ? started + (feed?.position ?? 0) : serverTime + (stale() ? 0 : Date.now() - (contact ?? Date.now()));

const handlers = mine => ({
  batch({ events, status, reset }) {
    if (mine !== feed) return;
    if (reset) { floor = createFloor(); whole = !events.length ? !status?.last_seq : events[0].seq === 1; }
    let laid = !status;
    if (status) serverTime = Date.parse(status.server_time);
    for (const e of events) {
      // The snapshot is newer than the events up to last_seq, and older than the rest.
      if (!laid && e.seq > status.last_seq) { applyStatus(floor, status); laid = true; }
      reduce(floor, e);
    }
    if (!laid) applyStatus(floor, status);
    if (atHome && !told) { told = true; (scene?.first ?? Promise.resolve()).then(() => requestAnimationFrame(() => requestAnimationFrame(() => tell({ ready: scene ? '3d' : 'simple' })))); }
    draw(reset);
  },
  contact(ms) { if (mine === feed) { contact = ms; trouble = null; draw(); } },
  problem(p) { if (mine === feed) { trouble = p; draw(); } },
  clock() { if (mine === feed) tick(); },
});

function use(next, make, everyMs = 0) {
  feed?.stop();
  floor = createFloor(); kind = next; every = everyMs; contact = trouble = null; started = 0; chosen = sure = editing = lesson = null; note = ''; waitingBefore = 0; tried = new Set(); link = null; serverTime = Date.now();
  feed = make({ batch: x => on.batch(x), contact: x => on.contact(x), problem: x => on.problem(x), clock: x => on.clock(x) });
  const on = handlers(feed);
  $('player').hidden = next !== 'file';
  $('b-pause').hidden = next !== 'play';
  for (const [id, k] of [['b-live', 'live'], ['b-demo', 'play'], ['b-file', 'file']]) $(id)?.setAttribute('aria-pressed', k === next);
  draw(true);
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
const demo = () => { const at = Date.now(); use('play', on => playSource(on, { startedAt: at })); started = at; feed.start(); };
const live = (reader, ms, history) => { use('live', on => liveSource(reader, on, { everyMs: ms, history }), ms); link = reader; feed.start(); };

const LIVE_JOB = ['queued', 'running', 'waiting_approval'];
const active = () => [...floor.jobs.values()].filter(j => LIVE_JOB.includes(j.status));
const jobOf = f => floor.jobs.get(f.jobId);
const filesOf = id => [...floor.files.values()].filter(f => f.jobId === id).sort((a, b) => a.index - b.index);
const waitingFiles = () => [...floor.files.values()].filter(f => f.state === 'waiting').sort(byFile);
/** Files on the floor: those of jobs under way, of the last job, and of what is chosen. */
function shown() {
  const jobs = [...floor.jobs.values()], ids = new Set([...active(), ...jobs.slice(-1)].map(j => j.id));
  for (const f of floor.files.values()) if (f.state === 'waiting') ids.add(f.jobId);
  const pick = /^(?:job|file):(job_\d+)/.exec(chosen ?? '')?.[1];
  if (pick) ids.add(pick);
  return [...floor.files.values()].filter(f => ids.has(f.jobId));
}
const workerName = w => `${roleName(w.role)} ${w.num}`;
const FILE = {
  queued: ['In its folder, waiting for a worker', 'queued'], reading: ['A worker is reading it', 'working'], retrying: ['A worker is trying again', 'retrying'],
  checking: ['Read, and now being checked', 'work'], passing: ['Read, and on its way to Claude', 'work'], waiting: ['Waiting for you', 'waiting'],
  approved: ['You sent it', 'approved'], edited: ['You edited it, then sent it', 'edited'], auto: ['Sent without asking you', 'auto'], sent: ['Sent to Claude', 'auto'],
  rejected: ['You didn’t send it. Claude did not get it', 'rejected'], expired: ['It expired before you decided. Claude did not get it', 'expired'],
  failed: ['It could not be read', 'failed'], cancelled: ['Cancelled. Claude did not get it', 'offline'],
};
const STEP = { queued: 'Put in line', reading: 'Reading started', retrying: 'First answer was no good, trying again', checking: 'Read, then checked for private details', passing: 'Read' };
const tile = f => `<button type="button" class="tile ${f.state}" data-go="file:${esc(f.key)}" aria-pressed="${chosen === `file:${f.key}`}" aria-label="File ${f.index}. ${FILE[f.state][0]}"><b>${f.index}</b>${sign(FILE[f.state][1])}</button>`;
const tiles = (list, most = 60) => list.length ? `<div class="tiles">${list.slice(0, most).map(tile).join('')}${list.length > most ? `<span>and ${count(list.length - most)} more</span>` : ''}</div>` : '';
const go = (id, text, cls = '') => `<button type="button" class="${cls}" data-go="${esc(id)}">${text}</button>`;
const act = (what, text, cls = '', of = '') => `<button type="button" class="${cls}" data-do="${what}" data-of="${esc(of)}">${text}</button>`;
const pageNote = 'Only you can send answers or change these settings, and only in the Halfdoor app.';
const canOpen = () => kind === 'live' && link?.openApproval && (!local || local.dataset.approval);
/** `show` is what the review window opens on. */
const openButton = (text, show = '', hot = false) => canOpen() ? `<div>${act('page', text, hot ? 'main hot' : 'main', show)}</div>` : '';

/** The whole floor in one or two plain sentences. */
function summary() {
  const f = floor, busy = f.workers.filter(w => w.unit), n = f.door.waiting;
  if (f.stopped) return 'Everything is stopped.';
  if (f.paused) return 'Work is paused.';
  if (f.model.online === false) return unchosen(f.model.name) ? 'No model chosen yet. Say “Set up Halfdoor” to Claude.' : 'Your model is not answering, so work is on hold until it is back.';
  const work = busy.length ? `${plural(busy.length, 'worker is', 'workers are')} reading${f.queued ? `, and ${plural(f.queued, 'file waits', 'files wait')} in line` : ''}.` : f.workers.length ? 'The workers have nothing to do.' : 'No workers have started yet.';
  return `${work} ${n ? '' : 'Nothing waits for you.'}`;
}
function jobCard(j) {
  const mine = filesOf(j.id), bits = [`${j.done + j.failed} of ${j.units} read`, j.waiting && `${j.waiting} waiting for you`, j.failed && `${j.failed} failed`, j.withheld && `${j.withheld} not sent`, j.cancelled && `${j.cancelled} cancelled`].filter(Boolean);
  const end = { done: 'Finished. ', failed: 'Failed. ', cancelled: 'Cancelled. ' }[j.status] ?? '';
  return `<article class="job">${go(`job:${j.id}`, esc(j.label), 'title')}<p class="soft">${end}${bits.join(', ')}</p>${tiles(mine, 24)}</article>`;
}
const ASKS = () => `<div class="asks">${Object.entries(PLAY_JOBS).map(([k, j]) => { const open = PLAY_FOLDERS.find(f => f.id === j.folder).mode === 'open'; return act('ask', `<b>${esc(j.label)}</b><span>${plural(j.docs.length, 'file')} in ${open ? 'an open' : 'a private'} folder</span>`, 'ask', k); }).join('')}${stepsGoing() ? '' : act('plan', `<b>${PLAY_STEPS.label}</b><span>${plural(PLAY_STEPS.docs.length, 'file')} in a private folder. A bigger job, with steps</span>`, 'ask')}</div>`;
const stepsGoing = () => kind === 'play' && ['to_start', 'running'].includes(feed.steps?.state);
/** The way back to the job with steps, from anywhere. */
const stepsCard = () => kind !== 'play' || !feed.steps ? '' : `<article class="job">${go('steps', PLAY_STEPS.label, 'title')}<p class="soft">${{ to_start: 'Ready to start.', running: `${feed.steps.done} of ${feed.steps.docs.length} files done. Claude can’t see this.`, stopped: 'Stopped.', done: feed.steps.saved ? 'Saved.' : 'Finished. Not saved yet.' }[feed.steps.state]}</p></article>`;

/** What the demo suggests doing next. */
function coach() {
  if (kind !== 'play' || !floor.jobs.size) return '';
  if (chosen?.startsWith('steps')) return '';
  const n = floor.door.waiting, last = [...floor.jobs.values()].at(-1), answer = feed.job(last.id)?.answer;
  const text = n ? (chosen === 'door' || chosen?.startsWith('file:') ? '' : 'A result is at the door. Click the door to decide what Claude gets.')
    : answer ? (tried.has('desk') || chosen === 'door' ? '' : 'Claude has what it needs. Click Claude to see every word it received.')
      : !chosen && !tried.size ? 'Click a worker or a numbered sheet to see what is happening to it.' : '';
  return text ? `<p class="coach">${sign('working')}<span>${text}</span></p>` : '';
}
function answerCard(j) {
  const a = kind === 'play' ? feed.job(j.id)?.answer : null;
  if (!a) return '';
  const named = j.mode === 'private' ? feed.job(j.id).got.filter(g => g.alias !== g.name && a.includes(g.alias)) : [];
  return `<div class="answer"><h3>Claude's answer</h3><p>${esc(a)}</p>${named.length ? `<p class="soft">Claude does not know the real names. You do: ${named.map(g => `${esc(g.alias)} is ${esc(g.name)}`).join(', ')}.</p>` : ''}</div>`;
}

const SAY = ['Practice with the made-up letters', 'Use Halfdoor to tell me what each letter in my folder asks for'];
let copied = '';
function home() {
  const f = floor, n = f.door.waiting, jobs = [...f.jobs.values()], now = active(), list = now.length ? now : jobs.slice(-1);
  if (kind === 'play' && !jobs.length && feed.steps) return ['Your jobs', `${stepsCard()}${f.stopped ? act('resume', 'Let work start again', 'main') : `<h3>Try another request</h3>${ASKS()}`}`];
  if (kind === 'play' && !jobs.length) return ['You are in charge here', `<p>Pretend you asked Claude for help with some files. Local workers read them, and Claude only sees what you allow. Results from a private folder wait for you. Everything here is invented, and nothing leaves this page.</p><h3>What should Claude do?</h3>${ASKS()}`];
  if (kind === 'live' && contact !== null && !jobs.length && !f.stopped) return ['Ready when you are', `<p>You work in the chat with Claude. When it starts a job, you can watch it here.</p><h3>Try saying this to Claude</h3>${SAY.map(t => act('copy', `<b>${esc(t)}</b><span>${copied === t ? 'Copied. Paste it into the chat.' : 'Copy'}</span>`, 'ask', t)).join('')}`];
  const says = f.desk.says, finished = !n && !now.length && !f.stopped && jobs.at(-1)?.status === 'done';
  return [n ? `${plural(n, 'result waits', 'results wait')} for you` : f.stopped ? 'Everything is stopped' : now.length ? (f.paused ? 'Paused' : f.model.online === false ? 'On hold' : 'Working') : jobs.length ? ({ cancelled: 'Cancelled', failed: 'The job failed' }[jobs.at(-1).status] ?? 'All done') : 'Nothing is running',
    `${n ? `<p>Claude cannot see ${n === 1 ? 'it' : 'them'} until you decide.</p>${openButton('Review', 'tab:waiting', true) || go('door', kind === 'play' ? 'Review now' : 'See what waits', 'main hot')}` : ''}<p>${kind === 'live' && finished ? 'Go back to Claude to see the answer.' : summary()}</p>
    ${f.stopped && kind === 'play' ? act('resume', 'Let work start again', 'main') : ''}${!now.length && jobs.length ? answerCard(jobs.at(-1)) : ''}
    ${stepsCard()}${list.map(jobCard).join('')}${says && !(kind === 'play' && (!now.length || says.at < Math.min(...filesOf(jobs.at(-1).id).map(x => x.steps[0]?.at ?? 0)))) ? `<p class="soft">Claude says: “${esc(says.text)}”</p>` : ''}
    ${kind === 'play' && !now.length && !f.stopped ? `<h3>Try another request</h3>${ASKS()}` : ''}`];
}

const marked = (parts, hide, out) => parts.map(p => {
  if (p.kind !== 'hidden') return esc(p.text);
  const hid = playHides(p, hide);
  return out ? (hid ? `<mark class="hid">[${esc(p.label)}]</mark>` : esc(p.text)) : hid ? `<mark class="own">${esc(p.text)}</mark>` : esc(p.text);
}).join('');
/** One result to decide on. Demo only: the real place for this is the review window. */
function review(f) {
  const u = feed.file(f.key), hide = feed.privacy(jobOf(f).source).hide, j = jobOf(f);
  if (editing === f.key) return `<div class="paper out"><h3><label for="edit">Change what Claude will receive</label></h3><textarea id="edit" rows="5">${esc(u.sends)}</textarea></div><div class="row">${act('save', 'Send my version', 'main', f.key)}${act('unedit', 'Go back')}</div>`;
  const late = jobOf(f).level === 'ask_per_job' && j.running + j.queued > 0;
  return `<div class="paper out"><h3>Send this answer to Claude?</h3><p class="soft">Claude will receive exactly this.</p><p>${esc(u.sends).replace(/\[(?:name|organization|address|email|phone|account) \d+\]/g, m => `<mark class="hid">${m}</mark>`)}</p></div>
    <div class="paper"><h3>Your file: ${esc(u.doc.name)}</h3><p>${marked(playParts(u.doc.text), hide)}</p>${playParts(u.doc.text).some(p => p.kind === 'hidden' && playHides(p, hide)) ? '<p class="soft"><mark class="own">Marked</mark> details were found and are kept from Claude.</p>' : ''}</div>
    ${u.flags.length ? `<ul class="flags">${u.flags.map(x => `<li>${sign('problem')}${esc(x)}</li>`).join('')}</ul>` : `<p class="soft">The checks see no problem in what Claude will receive. They miss things, so read it yourself before you send it.</p>`}
    ${late ? '<p>This folder asks once per job. You can decide when every file has been read.</p>' : `<div class="row decide">${act('reject', 'Don’t send', 'no', f.key)}${act('edit', 'Edit', '', f.key)}${act('approve', 'Send to Claude', 'yes', f.key)}</div>`}`;
}
/** After a decision, says plainly if the checks had missed something. */
function learn(f, how, text) {
  const missed = playParts(feed.file(f.key).doc.answer).filter(p => p.kind === 'missed').map(p => p.text), out = missed.filter(m => (text ?? '').includes(m));
  const did = { approved: 'Sent. Claude gets it now.', edited: 'Your version is on its way to Claude.', rejected: 'Not sent. Claude is told only that a result was held back.' }[how];
  if (!missed.length) return [did, ''];
  return out.length ? [`${did} The checks had missed a private detail, and it went with it: “${out[0]}”. On real files, reading it yourself is what catches this.`, 'bad'] : [`${did} Good catch: the checks had missed “${missed[0]}”.`, 'good'];
}
const lessonCard = () => lesson ? `<p class="lesson ${lesson[1]}" role="status">${esc(lesson[0])}</p>` : '';

function doorView() {
  const list = waitingFiles(), n = floor.door.waiting, d = floor.door, did = [['approved', 'sent by you'], ['edited', 'edited by you'], ['auto', 'sent without asking you'], ['rejected', 'not sent'], ['expired', 'expired, not sent']].filter(([k]) => d[k]);
  const tally = did.length ? `<ul class="tally">${did.map(([k, t]) => `<li>${sign(k)}${count(d[k])} ${t}</li>`).join('')}</ul>` : '';
  if (!n) return ['Nothing waits for you', `${lessonCard()}<p>Results from private folders stop at this door, so you can read them before Claude does.</p>${tally}${stepsGoing() && !feed.steps.done ? `<h3>Ready for the full job?</h3>${stepsCard()}` : ''}${kind === 'play' && floor.charsToClaude ? go('desk', 'See what Claude received', 'main') : ''}`];
  if (kind === 'play') return [n === 1 ? 'Review this result' : `Review ${count(n)} results`, `${lessonCard()}${n > 1 ? tiles(list) : ''}<h3 class="sub" tabindex="-1">File ${list[0].index} of ${list[0].of}</h3>${review(list[0])}`];
  return [`${plural(n, 'result waits', 'results wait')} for you`, `<p>Claude cannot see ${n === 1 ? 'it' : 'them'} until you decide. ${pageNote}</p>${openButton('Review', 'tab:waiting', true)}${kind === 'file' ? '<p class="soft">This is a saved log, so there is nothing to decide now.</p>' : canOpen() ? '' : '<p>Ask Claude: “Open the Halfdoor review window.”</p>'}${tiles(list)}${tally}`];
}
function fileView(key) {
  const f = floor.files.get(key);
  if (!f) return null;
  const j = jobOf(f), u = kind === 'play' ? feed.file(key) : null, all = filesOf(f.jobId), i = all.indexOf(f), shut = j.mode === 'private';
  const names = u && shut ? `<dl class="names"><div><dt>You see</dt><dd>${esc(u.doc.name)}</dd></div><div><dt>Claude sees</dt><dd>${esc(u.alias)}</dd></div></dl>` : u ? `<p>${esc(u.doc.name)}</p>` : '';
  const who = s => { const w = floor.workers.find(x => x.id === s.who); return s.state === 'reading' && w?.role ? `${workerName(w)} started reading` : STEP[s.state] ?? FILE[s.state][0]; };
  const steps = f.steps.map(s => `<li class="${s.state}">${sign(FILE[s.state][1])}<span>${esc(who(s))}</span><time>${time(s.at)}</time></li>`).join('') + (f.got && f.at === 'desk' ? `<li>${sign('claude')}<span>Claude collected it</span><time>${time(f.got)}</time></li>` : '');
  const sent = u?.sent !== undefined && f.at === 'desk' ? `<div class="paper out"><h3>Claude received</h3><p>${esc(u.sent)}</p></div>` : '';
  return [`File ${f.index} of ${f.of}`, `<div class="row">${all[i - 1] ? go(`file:${all[i - 1].key}`, 'Previous') : ''}${all[i + 1] ? go(`file:${all[i + 1].key}`, 'Next') : ''}${go(`job:${f.jobId}`, 'Whole job')}</div>${lessonCard()}${names}<p class="state ${f.state}">${sign(FILE[f.state][1])}${FILE[f.state][0]}${f.state === 'failed' ? `. ${f.code === 'withheld' ? (kind === 'play' ? 'It is a photo with no text. Claude is told only that it failed.' : 'You can see the reason in the Halfdoor app.') : `The reason: ${esc(plainError(f.code))}.`}` : ''}${f.at === 'worker' && f.startedAt ? `, for <span data-since="${Number(f.startedAt)}"></span>` : ''}</p>
    ${f.state === 'waiting' ? (u ? review(f) : `<p>${pageNote}</p>${openButton('Review', f.itemId ? `item:${f.jobId}/${f.itemId}` : `job:${f.jobId}`)}`) : ''}${sent}
    <h3>Its way so far</h3><ol class="steps2">${steps}</ol>`];
}
function jobView(id) {
  const j = floor.jobs.get(id);
  if (!j) return null;
  const mine = filesOf(id), on = LIVE_JOB.includes(j.status), can = on && (kind === 'play' || link?.cancel), groups = [['waiting', 'Waiting for you'], ['worker', 'Being read'], ['folder', 'In line'], ['desk', 'With Claude'], ['bin', 'Not sent to Claude']];
  const of = k => mine.filter(f => k === 'waiting' ? f.state === 'waiting' : k === 'desk' ? ['desk', 'hatch'].includes(f.at) || f.state === 'checking' : k === 'bin' ? f.at === 'bin' || f.state === 'cancelled' : f.at === k);
  return [esc(j.label), `<p>${{ done: 'Finished.', failed: 'It failed.', cancelled: 'It was cancelled.', waiting_approval: 'Every file has been read. It waits for you.' }[j.status] ?? `${j.done + j.failed} of ${j.units} files read.`} From the ${j.mode === 'private' ? 'private' : 'open'} folder ${go(`folder:${j.source}`, folderName(j.source), 'text')}.</p>
    ${kind === 'play' ? `<p class="soft">Claude asked: “${esc(feed.job(id).kind.ask)}”</p>` : ''}${answerCard(j)}
    ${groups.map(([k, t]) => { const l = of(k); return l.length ? `<h3>${t}: ${l.length}</h3>${tiles(l)}` : ''; }).join('')}${mine.length < j.units ? `<p class="soft">${plural(j.units - mine.length, 'file is', 'files are')} from before this page's history, so only the counts are known.</p>` : ''}
    ${!can ? (on && kind === 'live' ? '<p class="soft">To stop only this job, ask Claude to cancel it.</p>' : '') : sure === id ? `<div class="sure"><p>Cancel this job? Files that are not finished will not be read, and results that wait are dropped.</p><div class="row">${act('cancel', 'Yes, cancel it', 'stop', id)}${act('unsure', 'Keep going')}</div></div>` : act('ask-cancel', 'Cancel this job', '', id)}`];
}
function workerView(id) {
  const w = floor.workers.find(x => x.id === id);
  if (!w) return null;
  const f = w.unit && floor.files.get(`${w.jobId}/${w.unit.id}`), j = floor.jobs.get(w.jobId), past = [...floor.files.values()].filter(x => x.workerId === id && x !== f && x.at !== 'folder').sort((a, b) => b.order - a.order);
  return [w.role ? workerName(w) : `Worker ${w.num}`, `<p class="state ${w.state}">${sign(w.state)}${{ idle: 'Free. Nothing to read right now', offline: 'The local model is not running', waiting: 'Free. Its last result waits for you' }[w.state] ?? STATES[w.state]}${w.unit ? `: file ${w.unit.index} of ${w.unit.of}, for <span data-since="${Number(w.since)}"></span>` : ''}</p>
    ${j ? `<p>Job: ${go(`job:${j.id}`, esc(j.label), 'text')}</p>` : ''}${f ? go(`file:${f.key}`, 'Follow this file', 'main') : w.state === 'failed' && past[0]?.state === 'failed' ? go(`file:${past[0].key}`, 'See why', 'main') : ''}
    ${past.length ? `<h3>Files it has read</h3>${tiles(past, 24)}` : ''}<p class="soft">A worker is one place in the line. All of them share the one model.</p>`];
}
const HIDE = { people: 'Names of people', organisations: 'Names of companies and organizations', contact: 'Addresses, emails, phone numbers and links', numbers: 'Account, ID and reference numbers, and dates of birth', health: 'Health details', dates: 'Dates', amounts: 'Amounts of money' };
const LEVEL_TEXT = {
  ask_every: ['Read every answer', 'Each one waits for you.'], ask_per_job: ['Read each job once, as one list', 'You read a whole job in one go.'],
  ask_if_flagged: ['Ask me only when something looks private', 'The other answers go to Claude unread. The checks miss things.'], auto: ['Don’t ask me', 'Nothing waits for you. The checks miss things.'], bypass: ['Protection paused', 'Nothing is hidden, checked or held.'],
};
function folderView(id) {
  const s = floor.sources.get(id);
  if (!s) return null;
  const jobs = [...floor.jobs.values()].filter(j => j.source === id).reverse(), mine = jobs.length ? `<h3>Jobs from this folder</h3>${jobs.slice(0, 5).map(jobCard).join('')}` : '';
  const askFor = id === PLAY_STEPS.folder && kind === 'play' ? (feed.steps ? stepsCard() : floor.stopped ? '' : act('plan', `Run “${PLAY_STEPS.label}”`, 'main')) : kind === 'play' && !active().some(j => j.source === id) && !floor.stopped ? (([k, j]) => act('ask', `Run “${esc(j.label)}”`, 'main', k))(Object.entries(PLAY_JOBS).find(([, j]) => j.folder === id)) : '';
  if (s.mode === 'open') return [folderName(id), `<p class="state">${sign('auto')}Open folder</p><p>Claude sees the real file names and gets every result directly. Use open folders only for files anyone may read.</p>${askFor}${mine}`];
  const p = kind === 'play' ? feed.privacy(id) : s.privacy, at = s.level && LEVEL_TEXT[s.level];
  const levels = kind === 'play' ? `<fieldset><legend>When should it ask you?</legend>${['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto'].map(l => `<label class="opt"><input type="radio" name="level" value="${l}" data-of="${esc(id)}"${l === s.level ? ' checked' : ''}><span><b>${LEVEL_TEXT[l][0]}</b> ${LEVEL_TEXT[l][1]}</span></label>`).join('')}</fieldset>` : `<h3>When it asks you</h3><p>${at ? `<b>${at[0]}.</b> ${at[1]}` : 'Not known yet.'}</p>`;
  const list = !p ? '' : kind === 'play' ? `<fieldset><legend>What Claude can see: tick what to hide</legend>${[['file_names', 'File names', p.file_names === 'hidden'], ...['people', 'organisations', 'contact', 'numbers', 'health'].map(k => [k, HIDE[k], p.hide.includes(k)])].map(([k, t, on]) => `<label class="opt"><input type="checkbox" name="hide" value="${k}" data-of="${esc(id)}"${on ? ' checked' : ''}><span>${t}</span></label>`).join('')}<p class="soft">Hiding misses things, and most often health details.</p></fieldset>`
    : `<h3>What Claude can see</h3><ul class="hides">${[['This folder’s name', p.folder_name !== 'shown'], ['File names', p.file_names !== 'shown'], ...Object.entries(HIDE).map(([k, t]) => [t, p.hide.includes(k)])].map(([t, on]) => `<li>${sign(on ? 'door' : 'idle')}<span>${t}: <b>${on ? 'hidden' : 'shown'}</b></span></li>`).join('')}</ul><p class="soft">Hiding misses things.</p>`;
  return [folderName(id), `<p class="state">${sign('door')}Private folder</p>${kind === 'play' ? `<p>Change a setting, then run a job to see what difference it makes. In the Halfdoor app you change these under Folders.</p>${askFor}` : `<p>${pageNote}</p>`}${levels}${list}${kind === 'play' ? '' : openButton('Change these settings', `folder:${id}`)}${mine}`];
}
/** What Claude has, in a few words. Says "nothing" only when that is certain. */
function deskText() {
  const f = floor, got = [...f.files.values()].filter(x => x.got && x.at === 'desk').length, has = [];
  if (got) has.push(plural(got, 'result')); else if (f.charsToClaude) has.push(`${count(f.charsToClaude)} characters`);
  if (kind === 'play' ? [...f.sources.keys()].some(id => feed.names(id).length) : namesGiven(f).some(s => s.names === 'given' || s.names === 'had')) has.push('file names');
  const ready = [...f.files.values()].filter(x => !x.got && x.at === 'desk').length; // Sent, and Claude has not asked for them yet.
  if (!has.length && ready) return `can collect ${plural(ready, 'result')}`;
  return has.length ? `has ${has.join(' and ')}` : whole && !f.desk.asked ? 'has nothing yet' : 'has no results yet';
}
function namesCard() {
  const link = s => go(`folder:${s.id}`, folderName(s.id), 'text');
  if (kind === 'play') {
    const list = [...floor.sources.values()].map(s => [s, feed.names(s.id)]);
    if (!floor.desk.listed) return '';
    return `<h3>File names it has</h3><ul class="got">${list.map(([s, n]) => `<li>${link(s)}<p>${n.length ? n.map(esc).join(', ') : 'None. It knows only how many files there are and their type.'}</p></li>`).join('')}</ul>`;
  }
  const list = namesGiven(floor);
  if (!list.length) return whole && !floor.desk.asked ? '' : '<p class="soft">This page has not seen Claude ask for the list of folders.</p>';
  const say = { given: 'Claude has the names of files in it.', had: 'File names are hidden now, but Claude got them while the folder was open.', hidden: 'File names are hidden. Claude knows only how many files there are and their types.', unknown: 'Whether Claude has file names depends on this folder’s setting at the time.' };
  return `<h3>File names it has</h3><ul class="got">${list.map(s => `<li>${link(s)}<p>${say[s.names]}${s.folder ? ' It also has the folder’s real name.' : ''}</p></li>`).join('')}</ul>
    <p class="soft">This goes by your settings now. If a private folder showed its names earlier, Claude may still have them. The names are not listed here, because other programs on this computer can read this page.${list.some(s => s.names === 'given' && floor.sources.get(s.id).mode === 'private') ? ' For private folders, The Halfdoor app lists them under History.' : ''}</p>`;
}
function deskView() {
  const f = floor, got = [...f.files.values()].filter(x => x.got).sort((a, b) => b.got - a.got), { asked, says } = f.desk;
  const each = kind === 'play' ? got.slice(0, 40).map(x => { const u = feed.file(x.key); return `<li>${go(`file:${x.key}`, esc(u.alias), 'text')}<p>${esc(u.sent)}</p></li>`; }).join('') : '';
  const last = [...f.jobs.values()].at(-1);
  return ['What Claude received', `<p><b class="num">${count(f.charsToClaude)}</b> characters of results${got.length ? `, from ${plural(got.length, 'file')}` : ''}. ${f.charsToClaude ? 'It did not get the files themselves.' : whole && !asked ? 'Nothing has reached Claude yet.' : 'No results have reached Claude yet.'}</p>
    ${last ? answerCard(last) : ''}${each ? `<h3>Every word, newest first</h3><ul class="got">${each}</ul>` : tiles(got)}${namesCard()}${kind === 'live' && (got.length || namesGiven(f).some(s => s.names === 'given' && f.sources.get(s.id).mode === 'private')) ? `<p class="soft">The exact text of the results is in the Halfdoor app, under History.</p>${openButton('See the exact text', 'tab:received')}` : ''}
    ${asked ? `<p class="soft">Last request: ${esc(asked.text)} ${time(asked.at)}</p>` : ''}${says && kind !== 'play' ? `<p class="soft">Claude says: “${esc(says.text)}”</p>` : ''}<p class="soft">This shows only what passed through Halfdoor. Anything typed into the chat reaches Claude too.</p>`];
}
// --- The job with steps: the demo's small copy of the app's Jobs screen.
const WHO = { model: 'Model on your computer', halfdoor: 'Halfdoor' };
const jobsNote = '<p class="soft">In the Halfdoor app, this is the Jobs screen.</p>';
function stepsView(at) {
  const j = feed.steps;
  if (kind !== 'play' || !j) return null;
  const files = plural(j.docs.length, 'file'), trial = j.trial && floor.jobs.get(j.trial), trying = trial && LIVE_JOB.includes(trial.status), n = floor.door.waiting;
  if (at && j.state === 'done') return stepsAnswer(j, Number(at));
  if (j.state === 'to_start') return [PLAY_STEPS.label, `<p>${trying ? 'The trial comes first.' : 'Ready to start. This is what will happen.'}</p>
    ${trying ? `<div class="answer"><h3>${n ? `${plural(n, 'answer waits', 'answers wait')} for you` : `Trying ${PLAY_STEPS.trial} files`}</h3><p>${n ? 'Claude gets an answer from the trial only if you send it.' : 'Watch the room. The answers stop at the door.'}</p>${n ? go('door', 'Review', 'main hot') : ''}</div>` : trial ? answerCard(trial) : ''}
    <dl class="names"><div><dt>Reads</dt><dd>${files} in Bills</dd></div><div><dt>You get</dt><dd>A table, to check and save as a new file</dd></div><div><dt>Claude sees</dt><dd>Nothing from the full job. It isn’t told how it goes either.</dd></div></dl>
    <h3>The steps</h3><ol class="plan">${PLAY_STEPS.steps.map(([t, who]) => `<li><span>${t}</span><span class="by ${who}">${WHO[who]}</span></li>`).join('')}</ol>
    ${trying ? '' : `<div class="row decide">${trial ? '' : act('try', `Try ${PLAY_STEPS.trial} files first`)}${act('start', `Start with all ${j.docs.length}`, 'yes')}</div>`}${jobsNote}`];
  if (j.state === 'running') return [PLAY_STEPS.label, `<div class="bar" role="progressbar" aria-label="How far it is" aria-valuemin="0" aria-valuemax="${j.docs.length}" aria-valuenow="${j.done}"><i style="width:${Math.round(100 * j.done / j.docs.length)}%"></i></div>
    <p><strong>${j.done} of ${files}.</strong> Claude can’t see any of this.</p><p class="soft">The room stays still, because this job reports only to you.</p>${act('halt', 'Stop this job', 'stop')}${jobsNote}`];
  if (j.state === 'stopped') return ['Stopped', `<p>“${PLAY_STEPS.label}” was stopped. Nothing was saved and your files are as they were.</p>${floor.stopped ? '' : act('plan', 'Plan it again', 'main')}${jobsNote}`];
  const bad = j.docs.filter(d => d.warn).length, missed = j.docs.filter(d => d.right && d[d.right[0]] !== d.right[1]);
  const saved = !j.saved ? '' : `<p class="lesson ${missed.length ? 'bad' : 'good'}" role="status">${missed.length ? `Saved as a new spreadsheet, with ${missed.length === 1 ? 'a mistake' : 'mistakes'} in it: ${missed.map(d => `${esc(d.name)} should say ${esc(d.right[1])}`).join(', and ')}. ${missed.some(d => !d.warn) ? 'No warning doesn’t mean an answer is right.' : 'The warning was about this.'}` : 'Saved as a new spreadsheet, and every line is right. Good checking.'} In this demo no file is really made.</p>`;
  return ['Your table is ready', `<p>Claude hasn’t seen it. ${bad ? '1 answer needs a look, and the others can still be wrong.' : 'The checks found nothing, but an answer can still be wrong.'} Click a line to see it beside your file.</p>${saved}
    <div class="sheet"><table><thead><tr><th scope="col">Bill</th><th scope="col">Due</th><th scope="col" class="n">Total</th></tr></thead><tbody>${[...j.docs.keys()].sort((a, b) => !!j.docs[b].warn - !!j.docs[a].warn).map(i => { const d = j.docs[i]; return `<tr${d.warn ? ' class="doubt"' : ''}><th scope="row">${go(`steps:${i + 1}`, esc(d.from), 'text')}${d.warn ? `<span>${sign('problem')}${d.warn}</span>` : d.edited ? '<span>Changed by you</span>' : ''}</th><td>${esc(d.due)}</td><td class="n">${esc(d.total)}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="row">${act('keep', j.saved ? 'Save again' : 'Save as a spreadsheet', 'main')}</div>${jobsNote}`];
}
/** One line of the table beside its file, where the visitor can put it right. */
function stepsAnswer(j, n) {
  const d = j.docs[n - 1];
  if (!d) return null;
  return [d.name, `${go('steps', 'Back to the table')}${d.warn ? `<p class="lesson bad">${d.warn}.</p>` : ''}
    <div class="paper"><h3>Your file</h3><p>${playParts(d.text).map(p => esc(p.text)).join('')}</p></div>
    <div class="paper out"><h3>The answer</h3><div class="fix"><label for="fix-due">Due</label><input id="fix-due" value="${esc(d.due)}" autocomplete="off"><label for="fix-total">Total</label><input id="fix-total" value="${esc(d.total)}" inputmode="decimal" autocomplete="off"></div></div>
    <div class="row">${act('fix', 'Keep my change', 'main', n)}</div><p class="soft">You see the real names here, because this stays on your computer.</p>`];
}
function binView() {
  const list = [...floor.files.values()].filter(f => f.at === 'bin').sort((a, b) => b.order - a.order);
  return ['Not sent to Claude', `<p>${list.length ? 'These results stayed on this computer. Click one to see why.' : 'Results you don’t send, and files that fail, end up here. It is empty.'}</p>${tiles(list)}`];
}
function hatchView() {
  return ['Open folders', `<p>Results from open folders pass straight through here to Claude, without a review.</p>${tiles([...floor.files.values()].filter(f => f.state === 'sent' || f.state === 'passing'))}`];
}
function viewOf(id) {
  if (!id) return home();
  const [k, ...rest] = id.split(':'), of = rest.join(':');
  return ({ door: doorView, desk: deskView, bin: binView, hatch: hatchView, file: () => fileView(of), job: () => jobView(of), folder: () => folderView(of), steps: () => stepsView(of) }[k] ?? (() => workerView(id)))();
}

/** Where a click on Home leads in the app. Workers and files get a short note in the scene instead. */
function leads(id) {
  if (/^(?:folder|job):/.test(id)) return id;
  if (id === 'door' || (id.startsWith('file:') && floor.files.get(id.slice(5))?.state === 'waiting')) return 'tab:waiting';
  return PLACES.includes(id) ? 'tab:received' : null;
}
function homeNote(id) {
  const f = id.startsWith('file:') ? floor.files.get(id.slice(5)) : null, w = f ? null : floor.workers.find(x => x.id === id), j = floor.jobs.get(f?.jobId ?? w?.jobId);
  if (!f && !w) return null;
  const line = f ? `${sign(FILE[f.state][1])}${FILE[f.state][0]}${f.state === 'failed' && f.code !== 'withheld' ? `: ${esc(plainError(f.code))}` : ''}.`
    : w.unit ? `${sign(w.state)}Reading file ${w.unit.index} of ${w.unit.of}.` : `${sign(w.state)}${w.state === 'offline' ? 'Your model is not answering.' : w.state === 'waiting' ? 'Free. Its last answer waits for you.' : 'Free. Nothing to read right now.'}`;
  return [f ? `File ${f.index} of ${f.of}` : w.role ? workerName(w) : `Worker ${w.num}`, `<p class="state">${line}</p>${j && (f || w.unit) ? go(`job:${j.id}`, esc(j.label), 'text') : ''}`];
}

/** Shows something in the panel and marks it in the scene. Nothing chosen shows everything. */
function choose(id, { focus = false } = {}) {
  id ||= null;
  const to = atHome && id && leads(id);
  if (to) return tell({ open: to });
  if (id !== chosen) { lesson = null; sure = editing = null; note = ''; }
  chosen = id;
  if (id) tried.add(id.split(':')[0]);
  draw();
  $('panel').scrollTop = 0;
  say('news', $('panel').querySelector('h2')?.textContent ?? '');
  if (focus) ($('panel').querySelector('.sub') ?? $('panel')).focus({ preventScroll: true });
  if (id) bring();
}
/** Brings the top of the panel into view when it is off the screen or, on a phone where it is below the scene, too low to use. */
function bring() {
  if (atHome) return;
  const { top } = $('panel').getBoundingClientRect();
  const narrow = innerWidth <= 900;
  if (top < 0 || (narrow && top > innerHeight * .4)) scrollBy({ top: top - (narrow ? innerHeight * .24 : 90), behavior: still.matches ? 'auto' : 'smooth' });
}
/** True while a button in the panel is held down. A redraw then would lose the click. */
let held = false;
function drawPanel() {
  if (held) return;
  let got = atHome ? chosen && homeNote(chosen) : viewOf(chosen);
  if (atHome) $('panel').hidden = !got;
  if (!got) { chosen = null; if (atHome) return; got = home(); }
  const e = $('panel'), html = `<div class="ptop"><h2>${got[0]}</h2>${chosen ? go('', 'Close', 'close') : ''}</div>${atHome ? '' : coach()}${got[1]}${note ? `<p class="lesson" role="status">${esc(note)}</p>` : ''}`;
  if (e.lastHtml === html) return;
  // A redraw keeps the keyboard where it was, and never touches text being typed.
  const at = document.activeElement, inside = e.contains(at) && at !== e, key = inside && ['data-go', 'data-do', 'data-of', 'value', 'id'].map(a => at.getAttribute(a)).join('|');
  const typed = inside && at.id === 'edit' ? [at.value, at.selectionStart] : null;
  e.innerHTML = e.lastHtml = html;
  if (!inside) return;
  const same = [...e.querySelectorAll('button,input,textarea')].find(x => ['data-go', 'data-do', 'data-of', 'value', 'id'].map(a => x.getAttribute(a)).join('|') === key);
  if (typed && same) { same.value = typed[0]; same.selectionStart = same.selectionEnd = typed[1]; }
  (same ?? e).focus({ preventScroll: true });
}

const PLACES = ['desk', 'door', 'hatch', 'bin'];
function drawLabels() {
  const f = floor, n = f.door.waiting, bin = [...f.files.values()].filter(x => x.at === 'bin').length;
  const list = [
    ...[...f.sources.values()].slice(0, 6).map(s => { const q = [...f.files.values()].filter(x => x.at === 'folder' && jobOf(x)?.source === s.id).length; return [`folder:${s.id}`, folderName(s.id), s.level === 'bypass' ? 'Checks are off' : q ? `${plural(q, 'file')} in line` : s.mode === 'private' ? 'Private' : 'Open', `${s.mode}${s.level === 'bypass' ? ' call' : ''}`, s.mode === 'private' ? 'door' : 'auto']; }),
    ...f.workers.map(w => [w.id, w.role ? workerName(w) : `Worker ${w.num}`, w.unit ? `File ${w.unit.index}` : { failed: !active().length ? 'Free' : w.last ? `File ${w.last.index} failed` : 'Failed', waiting: 'Free', idle: 'Free' }[w.state] ?? STATES[w.state] ?? '', w.state, w.unit || w.state === 'failed' || w.state === 'offline' ? w.state : '']),
    ['door', n ? `${count(n)} for you` : 'Review door', n ? 'Review' : 'Nothing waits', n ? 'call' : '', n ? 'waiting' : ''],
    ['bin', 'Not sent', bin ? count(bin) : 'Empty'], ['hatch', 'Open folders', 'No review'],
    ['desk', 'Claude', deskText()],
  ].filter(l => !atHome || (f.jobs.size && !(l[0] === 'door' && !n) && !(l[0] === 'bin' && !bin) && l[0] !== 'hatch' && !['idle', 'waiting'].includes(l[3])));
  const box = $('labels'), key = list.map(l => l[0]).join();
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = list.map(() => '<button type="button"><b></b><span></span></button>').join('');
    list.forEach(([id], i) => { box.children[i].dataset.go = id; });
  }
  list.forEach(([id, title, text, cls = '', icon], i) => {
    const b = box.children[i], html = `${icon ? sign(icon) : ''}${esc(text)}`;
    b.className = cls; b.setAttribute('aria-pressed', id === chosen);
    if (b.firstChild.textContent !== title) b.firstChild.textContent = title;
    if (b.lastHtml !== html) { b.lastChild.innerHTML = b.lastHtml = html; }
  });
  placeLabels();
}
let tipFor = null;
function placeLabels() {
  if (!scene || $('scene').hidden) return;
  const W = $('stage').clientWidth, H = $('stage').clientHeight;
  for (const b of $('labels').children) {
    const id = b.dataset.go, p = scene.where(id), w = b.offsetWidth, h = b.offsetHeight, up = PLACES.includes(id);
    if (!p) { b.style.visibility = 'hidden'; continue; }
    const off = p.x < -20 || p.x > W + 20 || p.y < -10 || p.y > H + 30;
    b.style.visibility = off ? 'hidden' : '';
    b.style.transform = `translate(${Math.round(Math.max(4, Math.min(W - w - 4, p.x - w / 2)))}px,${Math.round(Math.max(4, Math.min(H - h - 4, p.y - (up ? h : 0))))}px)`;
  }
  const t = $('tip'), p = tipFor && scene.where(tipFor);
  t.hidden = !p;
  if (p) t.style.transform = `translate(${Math.round(Math.max(4, Math.min(W - t.offsetWidth - 4, p.x - t.offsetWidth / 2)))}px,${Math.round(Math.max(4, p.y - t.offsetHeight - 8))}px)`;
  $('b-face').hidden = !scene.turned && (atHome || !chosen);
}
function hover(id) {
  scene.hover(id);
  const f = id?.startsWith('file:') && floor.files.get(id.slice(5));
  tipFor = f ? id : null;
  if (f) say('tip', `File ${f.index}. ${FILE[f.state][0]}`);
  placeLabels();
}

/** The simple view on Home: the four stops a file passes, as in the chat card. */
function drawWay(list) {
  const busy = floor.workers.filter(w => w.unit), n = floor.door.waiting, jobs = floor.jobs.size, at = p => list.filter(f => f.at === p).length, source = (active()[0] ?? [...floor.jobs.values()].at(-1))?.source;
  const stop = (id, picture, count_, label, cls = '') => `<button type="button" class="${cls}" ${id ? `data-go="${esc(id)}"` : 'disabled'}><span class="pic">${picture}</span>${jobs ? `<b>${count(count_)}</b><span>${label}</span>` : `<span class="sr">${label}</span>`}</button>`;
  put('board', stop(source ? `folder:${source}` : '', PICTURES.stack, at('folder'), 'to read')
    + stop(busy[0]?.id ?? '', (busy.length ? busy.slice(0, 3) : [{ id: 'free', role: 'reader', state: floor.model.online === false ? 'offline' : 'idle' }]).map(w => workerArt(w.role, w.state).replace(/peg\d+/g, 'h' + esc(w.id))).join(''), busy.length, 'being read', 'crew')
    + stop(n ? 'door' : '', PICTURES.door, n, 'waiting for you', n ? 'call' : '') + stop(jobs ? 'desk' : '', PICTURES.desk, at('desk'), 'for Claude'));
}

/** The simple view: the same floor as four columns. */
function drawBoard(list) {
  if (atHome) return drawWay(list);
  const f = floor, col = (title, body) => `<section><h2>${title}</h2>${body}</section>`, at = p => list.filter(x => x.at === p);
  put('board', col('Folders', [...f.sources.values()].map(s => `<div class="slot">${go(`folder:${s.id}`, `${sign(s.mode === 'private' ? 'door' : 'auto')}${folderName(s.id)}`)}${tiles(at('folder').filter(x => jobOf(x)?.source === s.id), 12)}</div>`).join(''))
    + col('Workers', f.workers.map(w => `<div class="slot who">${workerArt(w.role, w.state).replace(/peg\d+/g, 'p' + esc(w.id))}<div>${go(w.id, `${esc(w.role ? workerName(w) : `Worker ${w.num}`)}`)}${tiles(at('worker').filter(x => x.workerId === w.id))}</div></div>`).join(''))
    + col('Door', `<div class="slot">${go('door', `${sign('waiting')}${f.door.waiting ? `${count(f.door.waiting)} for you` : 'Nothing waits'}`, f.door.waiting ? 'hot main' : '')}${tiles(at('door'), 12)}</div><div class="slot">${go('hatch', `${sign('auto')}Open folders`)}${tiles(at('hatch'), 12)}</div><div class="slot">${go('bin', `${sign('rejected')}Not sent${at('bin').length ? `: ${at('bin').length}` : ''}`)}${tiles(at('bin'), 12)}</div>`)
    + col('Claude', `<div class="slot">${go('desk', `${sign('claude')}Claude ${deskText()}`)}${tiles(at('desk'), 24)}</div>`));
}

function draw(jump = false) {
  const f = floor, n = f.door.waiting, list = shown();
  const fresh = kind === 'play' && !f.jobs.size;
  $('app').classList.toggle('fresh', fresh);
  $('b-pause').hidden = kind !== 'play' || (fresh && feed.steps?.state !== 'running');
  if (n > waitingBefore && kind !== 'file') say('news', `${plural(n, 'result waits', 'results wait')} for you.`);
  waitingBefore = n;
  drawPanel();
  if (scene && !$('scene').hidden) {
    scene.show(f, list, jump === true);
    const [k, of] = chosen?.split(/:(.*)/) ?? [];
    scene.choose(k === 'job' ? null : k === 'steps' ? `folder:${PLAY_STEPS.folder}` : chosen, k === 'file' ? [of] : k === 'job' ? filesOf(of).map(x => x.key) : k === 'door' ? waitingFiles().slice(0, kind === 'play' ? 1 : 99).map(x => x.key) : []);
  } else drawBoard(list);
  drawLabels();
  const canStop = kind === 'play' || (kind === 'live' && link?.stopAll);
  $('b-stop').hidden = !canStop || f.stopped || !(active().length || (kind === 'play' && feed.steps?.state === 'running'));
  if ($('list')) {
    const rows = f.log.filter(l => filter === 'all' || l.kind === filter || (filter === 'claude' && l.kind === 'door')).slice(-200).reverse();
    put('list', rows.map(l => `<li><time>${time(l.at)}</time>${sign(l.kind)}<span>${esc(l.text)}</span></li>`).join('') || '<li>Nothing here yet.</li>');
  }
  tick();
}

/** Everything that depends on the clock. */
function tick() {
  const t = now(), old = stale(), alerts = [];
  for (const e of document.querySelectorAll('[data-since]')) { const s = duration(Math.max(0, t - e.dataset.since)); if (e.textContent !== s) e.textContent = s; }
  for (const s of floor.sources.values()) if (s.level === 'bypass') {
    const left = s.bypassEndsAt === null ? '' : s.bypassEndsAt > t ? ` ${duration(s.bypassEndsAt - t)} left.` : ' The time is up, waiting for the server to confirm.';
    alerts.push(`<div class="band alert"><p>Checks are off for the folder ${folderName(s.id)}. Its results go to Claude without your review.${left}</p></div>`);
  }
  if (sure === 'all') alerts.push(`<div class="band alert plain"><p>Stop everything? Every job is cancelled, and nothing that waits is sent.</p><div class="row">${act('stop', 'Yes, stop everything')}${act('unsure', 'Keep going')}</div></div>`);
  if (floor.paused) alerts.push(`<div class="band alert plain"><p>Work is paused. Files being read now are finished, and no others are started.</p>${canOpen() ? act('page', 'Open the Halfdoor app') : ''}</div>`);
  if (floor.stopped) alerts.push(`<div class="band alert plain"><p>Everything is stopped. ${kind === 'live' ? 'To start again, open the Halfdoor app.' : 'No job runs until you let work start again.'}</p>${kind === 'play' ? act('resume', 'Start again') : canOpen() ? act('page', 'Open the Halfdoor app') : ''}</div>`);
  if (trouble || old) alerts.push(`<div class="band alert plain"><p>${esc(trouble?.message ?? 'No news from Halfdoor.')} ${contact ? `This is how it was ${duration(Date.now() - contact)} ago.` : ''}${trouble?.retrying ? ' Trying again.' : ''}</p></div>`);
  put('alerts', alerts.join(''));
  $('plan').classList.toggle('stale', old || (!!trouble && kind === 'live'));

  const m = floor.model, model = m.name ? ` Local model: ${m.name}, ${m.online ? 'online' : 'offline'}.` : '';
  if (kind === 'live') return say('what', contact === null ? (trouble ? 'Not connected to Halfdoor.' : 'Connecting to Halfdoor on this computer.') : trouble || old ? 'Not connected right now.' : `Live from your computer${Date.now() - contact < 10000 ? '' : `, updated ${duration(Date.now() - contact)} ago`}.`);
  if (kind === 'play') { say('what', 'Demo. The files, the model and Claude are all pretend.'); return say('b-pause', feed?.playing === false ? 'Continue' : 'Pause'); }
  say('what', `Playing a saved log from your computer.${model}`);
  if (!feed?.length) return;
  const done = feed.position >= feed.length, s = Math.floor(feed.position / 1000), all = Math.floor(feed.length / 1000), mm = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  $('seek').value = feed.position;
  $('seek').setAttribute('aria-valuetext', `${duration(feed.position)} of ${duration(feed.length)}`);
  say('clock', `${mm(s)} of ${mm(all)}`);
  say('b-play', done ? 'Play again' : feed.playing ? 'Pause' : 'Play');
}

/** After a decision at the door, the next result comes up. A file being followed stays in view. */
function decide(key, how, text) {
  const f = floor.files.get(key), sends = how === 'rejected' ? null : text ?? feed.file(key).sends;
  editing = null;
  if (feed.decide(key, how, text)) {
    lesson = learn(f, how, sends);
    if (waitingFiles().length) chosen = 'door';
  }
  held = false;
  draw();
  // From here Tab reaches the buttons, and nothing is approved by a second press of the same key.
  ($('panel').querySelector('.sub') ?? $('panel')).focus({ preventScroll: true });
  bring();
}
const DO = {
  ask(k) { const id = feed.ask(k); choose(null); say('news', `Claude asked for a new job: ${floor.jobs.get(id).label}.`); if (innerWidth <= 900) $('app').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); },
  plan() { feed.plan(); choose('steps'); say('news', 'Claude planned a job. It waits for you to start it.'); },
  try() { feed.tryFirst(); draw(); say('news', 'The trial has started.'); if (innerWidth <= 900) $('app').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); },
  start() { feed.startSteps(); draw(); say('news', 'Started.'); $('panel').focus({ preventScroll: true }); bring(); },
  halt() { feed.stopSteps(); draw(); $('panel').focus({ preventScroll: true }); },
  fix(n) { feed.changeStep(n - 1, { due: $('fix-due').value.trim(), total: $('fix-total').value.trim() }); choose('steps', { focus: true }); },
  keep() { feed.saveSteps(); draw(); },
  approve: k => decide(k, 'approved'), reject: k => decide(k, 'rejected'),
  edit(k) { editing = k; draw(); $('edit')?.focus(); }, unedit() { editing = null; draw(); $('panel').focus({ preventScroll: true }); },
  save(k) { const text = $('edit').value.trim(); if (text) decide(k, 'edited', text); },
  'ask-cancel'(id) { sure = id; draw(); }, 'ask-stop'() { sure = 'all'; draw(); }, unsure() { sure = null; draw(); },
  async cancel(id) { sure = null; if (kind === 'play') feed.cancel(id); else note = await link.cancel(id) ? 'Cancelled.' : 'That did not work. Check that Halfdoor is running.'; draw(); if (kind === 'live') feed.refresh(); },
  async stop() { sure = null; if (kind === 'play') feed.stopAll(); else if (!await link.stopAll()) note = 'That did not work. Open the review window to stop everything.'; draw(); if (kind === 'live') feed.refresh(); },
  resume() { feed.resume(); draw(); },
  async copy(text) { try { await navigator.clipboard.writeText(text); copied = text; say('news', 'Copied. Paste it into the chat.'); } catch { note = 'Copying did not work here. Type it into the chat.'; } draw(); },
  async page(show) { note = 'The review window is opening.'; draw(); if (!await link.openApproval(show)) note = 'The review window did not open. Check that Halfdoor is running, or ask Claude to open it.'; draw(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-go],[data-do]');
  if (!b) return;
  held = false;
  if (b.dataset.do) DO[b.dataset.do]?.(b.dataset.of);
  else choose(b.dataset.go === chosen && $('labels').contains(b) ? null : b.dataset.go, { focus: $('panel').contains(b) || e.detail === 0 });
});
$('panel').addEventListener('change', e => {
  const { name, value, checked, dataset } = e.target;
  if (name === 'level') feed.setLevel(dataset.of, value);
  if (name === 'hide') feed.setPrivacy(dataset.of, value, !checked);
  draw();
});
$('panel').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.fix input')) e.target.closest('.paper').nextElementSibling.querySelector('button').click(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && chosen && !editing) choose(null); });
$('panel').addEventListener('pointerdown', () => { held = true; });
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { if (held) setTimeout(() => { held = false; drawPanel(); }, 0); });
press('b-stop', DO['ask-stop']);
press('b-pause', () => { feed.playing ? feed.pause() : feed.play(); draw(); });
press('b-demo', demo);
press('b-file', () => $('file').click());
if ($('file')) $('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const { events, skipped } = parseLog(await file.text());
  if (!events.length) { trouble = { message: 'That file is not a Halfdoor log. Choose the file called events.jsonl.' }; tick(); return; }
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
setInterval(() => { if (kind === 'live' || kind === 'play') tick(); }, 1000);

// --- The 3D view, when the page carries it and the browser can draw it. The simple view is always there.
const past = { get() { try { return localStorage.getItem('halfdoor-live'); } catch { return null; } }, set(v) { try { localStorage.setItem('halfdoor-live', v); } catch { /* not kept */ } } };
const keep = { get() { try { return localStorage.getItem('lw-view'); } catch { return null; } }, set(v) { try { localStorage.setItem('lw-view', v); } catch { /* not kept */ } } };
const night = matchMedia('(prefers-color-scheme:dark)'), still = matchMedia('(prefers-reduced-motion:reduce)');
const isDark = () => ({ dark: true, light: false })[document.documentElement.dataset.theme] ?? night.matches;
function view(flat) {
  $('scene').hidden = $('labels').hidden = flat;
  $('board').hidden = !flat;
  $('app').classList.toggle('flat', flat);
  $('b-face').hidden = true;
  say('b-view', flat ? '3D view' : 'Simple view');
  if (!flat) scene.resize($('stage').clientWidth, $('stage').clientHeight);
  draw(true);
}
const KEY = { working: 'Reading one file now', waiting: 'Its result waits at the door', retrying: 'The first answer was no good', failed: 'This file is not done', idle: 'Nothing to do', offline: 'The local model is not running' };
const drawKey = art => put('key', Object.entries(KEY).map(([s, t]) => `<div>${art(s)}<p><strong>${STATES[s]}.</strong> ${t}</p></div>`).join(''));
if (globalThis.THREE && typeof createScene === 'function' && wants.get('view') !== 'simple') {
  try {
    const canvas = $('scene');
    scene = createScene(canvas, { dark: isDark(), reduced: () => still.matches, onframe: placeLabels, zooms: !atHome });
    if ($('key') && !atHome) drawKey(s => `<img alt="" src="${scene.portrait('reader', s)}">`);
    $('b-view').hidden = false;
    const fit = new ResizeObserver(() => { if (!canvas.hidden) { scene.resize($('stage').clientWidth, $('stage').clientHeight); placeLabels(); } });
    fit.observe($('stage'));
    const theme = () => scene.setTheme(isDark()), watch = new MutationObserver(theme);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    night.addEventListener('change', theme);
    let grab = null, moved = 0;
    canvas.onpointerdown = e => { grab = e.clientX; moved = 0; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => {
      if (grab === null) { const id = scene.pick(e.offsetX, e.offsetY); canvas.style.cursor = id ? 'pointer' : 'grab'; hover(id); return; }
      moved += Math.abs(e.clientX - grab);
      if (moved > 6) scene.turn((grab - e.clientX) * .004);
      grab = e.clientX;
    };
    canvas.onpointerup = e => { const click = moved <= 6, hit = click && scene.pick(e.offsetX, e.offsetY); grab = null; if (click) choose(hit === chosen ? null : hit); };
    canvas.onpointercancel = () => { grab = null; };
    canvas.onpointerleave = () => hover(null);
    for (const type of ['pointerover', 'focusin']) $('labels').addEventListener(type, e => hover(e.target.closest('button')?.dataset.go ?? null));
    for (const type of ['pointerleave', 'focusout']) $('labels').addEventListener(type, () => hover(null));
    canvas.addEventListener('webglcontextlost', () => { $('b-view').hidden = true; view(true); if (atHome) tell({ ready: 'simple' }); });
    press('b-view', () => { const flat = !canvas.hidden; keep.set(flat ? 'simple' : '3d'); view(flat); });
    press('b-face', () => { scene.face(); choose(null); });
    document.fonts?.ready.then(() => scene.wake());
  } catch { scene = null; }
}
if (!scene) drawKey(s => workerArt('reader', s));
view(!scene || keep.get() === 'simple');

if (atHome) {
  for (const e of [...document.body.children]) if (e.tagName !== 'MAIN' && e.tagName !== 'SCRIPT') e.hidden = true;
  document.body.classList.add('own', 'home');
  live(frameReader(window), 1000, 5000);
} else if (local) {
  for (const e of document.querySelectorAll('[data-public]')) e.remove();
  // The person's own floor shows their work and nothing else. The guide is folded away below it.
  document.body.classList.add('own');
  // The Halfdoor app opens this page as its own window.
  if (new URLSearchParams(location.search).get('in') === 'app') document.title = 'Live view';
  $('guide').open = false;
  document.querySelector('.head').append($('what'), $('b-view').parentElement);
  live(localReader(), 1000, 5000);
} else {
  demo();
  // Only the page's owner, inside the Claude app, gets a connection. Everyone else keeps the demo.
  if (LIVE_BUTTON && $('b-live')) window.claude?.use?.('mcp').then(mcp => {
    if (!mcp) return;
    $('b-live').hidden = $('b-demo').hidden = false;
    const connect = async () => {
      let reader;
      for (const name of SERVERS) {
        reader = claudeReader(mcp, name);
        try { await reader.status(); past.set('1'); break; } catch (e) { if (e.code !== 'server_not_connected') break; }
      }
      live(reader, 30000);
    };
    $('b-live').onclick = connect;
    $('b-demo').addEventListener('click', () => past.set(''));
    // Someone who chose their own floor last time gets it again. Nobody is asked for access just by opening the page.
    if (past.get()) connect();
  }, () => {});
}
