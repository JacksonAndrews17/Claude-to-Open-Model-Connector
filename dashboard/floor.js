// Dashboard state: events and floor_status snapshots in, plain data out. No DOM, no imports.

const ROLES = { reader: 'Reader', sorter: 'Sorter', summarizer: 'Summarizer' };
const LEVELS = {
  ask_every: 'Asks every time', ask_per_job: 'Asks once per job', ask_if_flagged: 'Asks if flagged',
  auto: 'Releases automatically', bypass: 'No checks',
};
const ERRORS = {
  model_offline: 'the local model was not running', model_timeout: 'the local model took too long',
  model_error: 'the local model reported a problem', cloud_model_refused: 'the model runs somewhere you have not agreed to, so it was not used',
  bad_format: 'the answer was not in the right format', unreadable_file: 'the file could not be read',
  unsupported_type: 'this type of file is not supported', too_large: 'the file is too large',
  sign_in_needed: 'the mailbox needs you to sign in again', mail_unavailable: 'the mail service did not answer',
  path_blocked: 'the file is outside the allowed folder', still_searching: 'the files were still being searched', unknown_source: 'that folder is not set up',
  unknown_job: 'that job does not exist', unknown_role: 'that worker role does not exist',
  bad_schema: 'the requested answer layout was not valid', bad_input: 'the request was not valid',
  nothing_to_do: 'there were no files to work on', needs_confirmation: 'the folder still needs your confirmation',
  private_mode_unavailable: 'private folders are not available yet', floor_stopped: 'all work is stopped',
  withheld: 'the reason is kept on this computer', cancelled: 'it was cancelled', server_restarted: 'the local server restarted',
  config_invalid: 'the settings file has a mistake', internal: 'something went wrong inside the server',
};
const ASKED = {
  list_sources: 'Claude asked for the list of folders.', start_job: 'Claude asked to start a job.',
  check_job: 'Claude checked on a job.', cancel_job: 'Claude asked to cancel a job.',
  get_receipt: 'Claude asked for a receipt.',
};
const ENDS = { 'job.done': 'done', 'job.failed': 'failed', 'job.cancelled': 'cancelled' };

/** @param {string} role */
export function roleName(role) { return ROLES[role] ?? (role ? role[0].toUpperCase() + role.slice(1).replaceAll('-', ' ') : 'Worker'); }
/** The person's own folder names. Only the app gives them, to the floor on its Home screen. */
const FOLDER_NAMES = {};
export function nameFolders(names) { for (const [id, name] of Object.entries(names ?? {})) FOLDER_NAMES[id] = String(name); }
/** A folder's short name as people write it: client-letters becomes Client letters, and private-2 becomes Private folder 2. */
export function folderWords(id) {
  if (Object.hasOwn(FOLDER_NAMES, id)) return FOLDER_NAMES[id];
  const own = /^private-(\d+)$/.exec(id);
  if (own) return own[1] === '1' ? 'Private folder' : `Private folder ${own[1]}`;
  const t = String(id).replace(/[-_]+/g, ' ').trim();
  return (t[0] ?? '').toUpperCase() + t.slice(1);
}
/** The name Halfdoor uses until someone picks a model. */
export function unchosen(model) { return model === 'no-model-chosen'; }
export function levelName(level) { return LEVELS[level] ?? 'Unknown level'; }
/** @param {string} code */
export function plainError(code) { return ERRORS[code] ?? 'something went wrong'; }
/** @param {number} ms */
export function duration(ms) {
  if (!(ms >= 1000)) return 'under a second';
  const s = Math.round(ms / 1000), m = Math.floor(s / 60);
  if (!m) return s === 1 ? '1 second' : `${s} seconds`;
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

/** @returns an empty floor. */
export function createFloor() {
  return {
    seq: 0, lastEventAt: null, stopped: false, paused: false, model: { name: null, online: null, maxParallel: 0 },
    running: 0, queued: 0, charsToClaude: 0, workers: [], jobs: new Map(), sources: new Map(),
    desk: { app: null, asked: null, received: null, says: null, listed: null, checked: new Set(), from: new Set(), opened: new Map(), had: new Set() },
    door: { items: new Map(), waiting: 0, approved: 0, edited: 0, rejected: 0, expired: 0, auto: 0 },
    log: [],
    /** "job/unit" -> one file: {key, jobId, index, of, state, at, workerId, startedAt, got, order, steps}. `at` is where it lies: folder, worker, door, hatch, desk, bin or null. */
    files: new Map(),
  };
}

/** Time a unit took: as logged, or from start to finish in the log where private events leave it out. */
function took(event, state) {
  if (event.metrics.ms !== undefined) return event.metrics.ms;
  const from = state.files.get(`${event.job_id}/${event.unit.id}`)?.startedAt;
  const ms = Date.parse(event.ts) - from;
  return ms >= 0 ? ms : null;
}

const FILE_AT = { queued: 'folder', reading: 'worker', retrying: 'worker', checking: 'door', passing: 'hatch', waiting: 'door',
  approved: 'desk', edited: 'desk', auto: 'desk', sent: 'desk', rejected: 'bin', expired: 'bin', failed: 'bin', cancelled: null };
let fileOrder = 0;
/** Puts a file in its next state, and so in its next place. */
function putFile(state, jobId, unitId, next, more) {
  const key = `${jobId}/${unitId}`, at = state.lastEventAt;
  let f = state.files.get(key);
  if (!f) state.files.set(key, f = { key, jobId, index: num(unitId), of: 0, state: null, at: null, workerId: null, startedAt: null, got: false, order: 0, steps: [] });
  if (f.state !== next) { f.steps.push({ state: next, at, who: more?.workerId ?? f.workerId }); f.order = ++fileOrder; }
  return Object.assign(f, { state: next, at: FILE_AT[next] }, more);
}
/** Every file of a job still on its way when the job stops. */
function dropFiles(state, jobId, waitingToo) {
  for (const f of state.files.values()) if (f.jobId === jobId && (['folder', 'worker'].includes(f.at) || (waitingToo && f.at === 'door'))) putFile(state, jobId, f.key.slice(jobId.length + 1), 'cancelled');
}

const num = id => Number(/\d+$/.exec(id)?.[0] ?? 0);
const down = n => Math.max(0, n - 1);
const files = n => `${n} ${n === 1 ? 'file' : 'files'}`;
const chars = n => `${n.toLocaleString('en-US')} ${n === 1 ? 'character' : 'characters'}`;

function worker(state, id) {
  let w = state.workers.find(x => x.id === id);
  if (!w) {
    w = { id, num: num(id), role: null, state: 'idle', jobId: null, unit: null, since: state.lastEventAt, last: null };
    state.workers.push(w);
    state.workers.sort((a, b) => a.num - b.num);
  }
  return w;
}

function job(state, id, mode = null) {
  let j = state.jobs.get(id);
  if (!j) {
    j = { id, label: id, source: null, mode, role: null, level: null, status: 'running', units: 0, skipped: 0,
      queued: 0, running: 0, done: 0, failed: 0, cancelled: 0, waiting: 0, withheld: 0, retried: 0 };
    state.jobs.set(id, j);
  }
  return j;
}

function source(state, id) {
  let s = state.sources.get(id);
  if (!s) state.sources.set(id, s = { id, mode: 'private', level: null, bypassEndsAt: null, privacy: null });
  return s;
}

function setState(w, next, at) {
  if (w.state !== next) { w.state = next; w.since = at; }
}

function free(state, w, at) {
  w.jobId = w.unit = null;
  setState(w, state.model.online === false ? 'offline' : 'idle', at);
}

/** Frees every worker holding this unit, except `keep`. Returns true if anyone held it. */
function release(state, jobId, unitId, at, keep) {
  let held = false;
  for (const w of state.workers) {
    if (w.jobId !== jobId || w.unit?.id !== unitId) continue;
    held = true;
    if (w !== keep) free(state, w, at);
  }
  return held;
}

/** Frees a job's workers, forgets its queue and, if `all`, its waiting items. */
function halt(state, j, at, all) {
  for (const w of state.workers) if (w.jobId === j.id) free(state, w, at);
  j.queued = j.running = 0;
  dropFiles(state, j.id, all);
  if (!all) return;
  for (const [id, item] of state.door.items) if (item.jobId === j.id) { state.door.items.delete(id); state.door.waiting = down(state.door.waiting); }
  j.waiting = 0;
}

/** Recomputes what follows from workers and door items. */
function settle(state) {
  if (!state.door.waiting) state.door.items.clear();
  const from = new Set([...state.door.items.values()].map(i => i.workerId));
  for (const w of state.workers) if (w.state === 'idle' || w.state === 'waiting') setState(w, from.has(w.id) ? 'waiting' : 'idle', state.lastEventAt);
  const busy = state.workers.filter(w => w.unit);
  state.running = busy.length;
  state.queued = 0;
  for (const j of state.jobs.values()) {
    j.running = busy.filter(w => w.jobId === j.id).length;
    state.queued += j.queued;
    if (['done', 'failed', 'cancelled'].includes(j.status)) continue;
    if (j.waiting && !j.running && !j.queued) j.status = 'waiting_approval';
    else if (j.status === 'waiting_approval') j.status = 'running';
  }
}

/** Applies one event. Old or repeated `seq` is ignored. */
export function reduce(state, event) {
  if (event.seq <= state.seq) return;
  state.seq = event.seq;
  const at = state.lastEventAt = Date.parse(event.ts);
  const { type, job_id: jobId, actor, unit, item } = event;
  const door = state.door;
  if (actor?.kind === 'claude') state.desk.app = actor.id;

  if (type === 'job.queued') {
    Object.assign(job(state, jobId), {
      label: event.label, source: event.source_id, mode: event.mode, role: event.role, level: event.approval_level ?? null,
      status: 'queued', units: event.units, skipped: event.skipped, queued: event.units,
    });
    const s = source(state, event.source_id);
    s.mode = event.mode;
    s.level = event.approval_level ?? s.level;
  } else if (type === 'job.started') {
    job(state, jobId, event.mode).status = 'running';
  } else if (ENDS[type]) {
    const j = job(state, jobId, event.mode);
    Object.assign(j, { status: ENDS[type], ...event.totals });
    j.units = Math.max(j.units, j.done + j.failed + j.cancelled);
    halt(state, j, at, type === 'job.cancelled');
  } else if (type.startsWith('unit.') && unit) {
    const j = job(state, jobId, event.mode);
    j.units = Math.max(j.units, unit.of);
    const at1 = { index: unit.index, of: unit.of };
    if (type === 'unit.queued') putFile(state, jobId, unit.id, 'queued', at1);
    if (actor.kind === 'local') {
      const w = worker(state, actor.id);
      w.role = actor.role;
      const known = state.files.get(`${jobId}/${unit.id}`);
      if (type === 'unit.started' || type === 'unit.retried') {
        // A retried unit can come back on another worker, and that worker may still show another one.
        if (w.unit && (w.jobId !== jobId || w.unit.id !== unit.id)) job(state, w.jobId).queued++;
        if (!release(state, jobId, unit.id, at, w) && type === 'unit.started') j.queued = down(j.queued);
        Object.assign(w, { jobId, unit: { ...unit }, since: at, state: type === 'unit.started' ? 'working' : 'retrying' });
        if (type === 'unit.started') j.status = 'running'; else j.retried++;
        putFile(state, jobId, unit.id, type === 'unit.started' ? 'reading' : 'retrying', { ...at1, workerId: w.id, startedAt: type === 'unit.started' ? at : known?.startedAt ?? null });
      } else if (type === 'unit.done' || type === 'unit.failed') {
        const ok = type === 'unit.done';
        release(state, jobId, unit.id, at, w);
        if (w.jobId === jobId && w.unit?.id === unit.id) free(state, w, at);
        if (!ok && !w.unit) setState(w, 'failed', at);
        ok ? j.done++ : j.failed++;
        w.last = { outcome: ok ? 'done' : 'failed', index: unit.index, of: unit.of, ms: ok ? took(event, state) : event.metrics.ms ?? null, code: event.error_code ?? null };
        putFile(state, jobId, unit.id, !ok ? 'failed' : event.mode === 'private' ? 'checking' : 'passing', { ...at1, workerId: w.id, code: event.error_code ?? null });
      }
    }
  } else if (type === 'gate.waiting') {
    const j = job(state, jobId, event.mode), u = putFile(state, jobId, item.unit_id, 'waiting', { itemId: item.id });
    if (!door.items.has(item.id)) { door.waiting++; j.waiting++; }
    door.items.set(item.id, { id: item.id, jobId, unitId: item.unit_id, index: u.index, of: u.of || j.units, at, workerId: u.workerId });
  } else if (type === 'gate.level_changed') {
    const s = source(state, event.source_id);
    s.level = event.to;
    s.bypassEndsAt = event.to === 'bypass' && event.ends_at ? Date.parse(event.ends_at) : null;
  } else if (type === 'gate.mode_changed') {
    // The folder was open until now, since it was opened or since before this log. A list Claude asked for then held its names.
    const { opened, listed, had } = state.desk, id = event.source_id;
    if (event.mode === 'open') opened.set(id, at);
    else if (listed !== null && listed >= (opened.get(id) ?? 0)) had.add(id);
    // Either way the approval level starts again at the strictest. The next snapshot brings the privacy choices.
    Object.assign(source(state, event.source_id), { mode: event.mode, level: 'ask_every', bypassEndsAt: null, privacy: null });
  } else if (type.startsWith('gate.')) {
    const outcome = type === 'gate.auto_released' ? 'auto' : type.slice(5);
    if (!(outcome in door)) return finish(state, event);
    door[outcome]++;
    if (outcome === 'rejected' || outcome === 'expired') job(state, jobId, event.mode).withheld++;
    const known = door.items.delete(item.id);
    putFile(state, jobId, item.unit_id, outcome, { itemId: item.id });
    // An item not seen waiting still counts down when a snapshot said more were waiting.
    if (known || (outcome !== 'auto' && door.waiting > door.items.size)) {
      door.waiting = down(door.waiting);
      const j = job(state, jobId, event.mode);
      j.waiting = down(j.waiting);
    }
  } else if (type === 'claude.called') {
    state.desk.asked = { tool: event.tool, text: ASKED[event.tool] ?? 'Claude made a request.', at };
    if (event.tool === 'list_sources') state.desk.listed = at;
    if (event.tool === 'check_job' && jobId) state.desk.checked.add(jobId);
  } else if (type === 'claude.received') {
    const from = state.jobs.get(jobId)?.source;
    if (from) state.desk.from.add(from);
    if (from && event.mode === 'open') state.desk.had.add(from);
    state.charsToClaude += event.chars;
    state.desk.received = { chars: event.chars, items: event.items, at };
    // Claude collects in the order results were released.
    const ready = [...state.files.values()].filter(f => f.jobId === jobId && !f.got && (f.at === 'desk' || f.at === 'hatch')).sort((a, b) => a.order - b.order);
    for (const f of ready.slice(0, event.items)) { if (f.at === 'hatch') putFile(state, jobId, f.key.slice(jobId.length + 1), 'sent'); f.got = at; }
  } else if (type === 'claude.step') {
    state.desk.says = { text: event.text, at };
  } else if (type === 'model.online') {
    state.model = { name: event.model, online: true, maxParallel: event.max_parallel };
    state.workers = state.workers.filter(w => w.num <= event.max_parallel || w.unit);
    for (let n = 1; n <= event.max_parallel; n++) worker(state, `worker-${n}`);
    for (const w of state.workers) if (w.state === 'offline') setState(w, 'idle', at);
  } else if (type === 'model.offline') {
    state.model.name = event.model;
    state.model.online = false;
    for (const w of state.workers) if (!w.unit) setState(w, 'offline', at);
  } else if (type === 'floor.stopped' || type === 'server.started') {
    state.stopped = type === 'floor.stopped';
    if (state.stopped) state.paused = false;
    for (const j of state.jobs.values()) halt(state, j, at, true);
    for (const w of state.workers) free(state, w, at);
    door.items.clear();
    door.waiting = 0;
  } else if (type === 'floor.resumed') {
    state.stopped = state.paused = false;
  } else if (type === 'floor.paused' || type === 'floor.went_on') {
    state.paused = type === 'floor.paused';
  }
  finish(state, event);
}

function finish(state, event) {
  settle(state);
  const text = describe(event, state);
  if (text) {
    state.log.push({ seq: event.seq, at: state.lastEventAt, kind: kindOf(event), text });
    if (state.log.length > 500) state.log.shift();
  }
}

function kindOf({ type, to, totals, actor }) {
  if (['job.failed', 'unit.failed', 'unit.retried', 'model.offline'].includes(type) || (type === 'job.done' && totals.failed)
    || (type === 'gate.level_changed' && to === 'bypass')) return 'problem';
  if (type.startsWith('gate.')) return 'door';
  if (type.startsWith('claude.') || (type === 'job.queued' && actor?.kind !== 'person')) return 'claude';
  return type.startsWith('job.') || type.startsWith('unit.') ? 'work' : 'system';
}

/**
 * Overlays a floor_status snapshot, which wins for workers, jobs, sources, model and counts.
 * What only events know (last result, desk, log, door tallies) is kept.
 */
/**
 * Which folders Claude can have file names from. The log never holds names, so this goes by what Claude asked for
 * and by each folder's setting now: 'given', 'had' when the folder was open earlier and is not now, 'hidden',
 * or 'unknown' when the setting is not known.
 */
export function namesGiven(state) {
  const { listed, from, checked, had } = state.desk, jobs = [...state.jobs.values()];
  return [...state.sources.values()]
    .filter(s => listed || from.has(s.id) || had.has(s.id) || jobs.some(j => j.source === s.id && j.failed && checked.has(j.id)))
    .map(s => ({ id: s.id, names: s.mode === 'open' || s.privacy?.file_names === 'shown' ? 'given' : had.has(s.id) ? 'had' : s.privacy ? 'hidden' : 'unknown', folder: s.privacy?.folder_name === 'shown' }));
}

/** Results in the order of their files, whichever was read first. */
export const byFile = (a, b) => Number(a.jobId.slice(4)) - Number(b.jobId.slice(4)) || a.index - b.index;

export function applyStatus(state, status) {
  nameFolders(status.folder_names);
  state.stopped = status.stopped;
  state.paused = status.paused === true;
  state.model = { name: status.model.name, online: status.model.online, maxParallel: status.model.max_parallel };
  state.charsToClaude = status.chars_to_claude;
  state.workers = status.workers.map(s => {
    const old = state.workers.find(w => w.id === s.id);
    return { id: s.id, num: num(s.id), role: s.role ?? old?.role ?? null,
      state: s.state === 'idle' && old?.state === 'failed' ? 'failed' : s.state,
      jobId: s.job_id ?? null, unit: s.unit ? { ...s.unit } : null, since: Date.parse(s.since), last: old?.last ?? null };
  });
  state.jobs = new Map(status.jobs.map(s => {
    const old = state.jobs.get(s.job_id), p = s.progress;
    return [s.job_id, { id: s.job_id, label: s.label, source: s.source, mode: s.mode, role: old?.role ?? null,
      level: old?.level ?? null, status: s.status, units: p.units, skipped: old?.skipped ?? 0, queued: p.queued,
      running: p.running, done: p.done, failed: p.failed, cancelled: p.cancelled, waiting: p.waiting_approval, withheld: p.withheld, retried: old?.retried ?? 0 }];
  }));
  state.sources = new Map(status.sources.map(s => [s.source, { id: s.source, mode: s.mode, level: s.approval_level ?? null,
    bypassEndsAt: s.bypass_ends_at ? Date.parse(s.bypass_ends_at) : null, privacy: s.privacy ?? null }]));
  state.door.waiting = status.jobs.reduce((n, j) => n + j.progress.waiting_approval, 0);
  if (!state.door.waiting) state.door.items.clear();
  const from = new Set([...state.door.items.values()].map(i => i.workerId));
  for (const w of state.workers) if (w.state === 'idle' && from.has(w.id)) w.state = 'waiting';
  for (const [key, f] of state.files) if (!state.jobs.has(f.jobId)) state.files.delete(key);
  for (const w of state.workers) if (w.unit) {
    const f = state.files.get(`${w.jobId}/${w.unit.id}`);
    if (f?.at !== 'worker' || f.workerId !== w.id) putFile(state, w.jobId, w.unit.id, w.state === 'retrying' ? 'retrying' : 'reading', { index: w.unit.index, of: w.unit.of, workerId: w.id });
  }
  state.running = status.running;
  state.queued = status.queued;
}

/** @returns one plain sentence about the event, or null for noise. */
/** A button in the view inside Claude. Claude's app passed it on, so it doesn't say "you". */
const fromView = event => event.actor.from === 'view';

export function describe(event, state) {
  const { type, actor, unit, item, job_id: jobId } = event;
  const label = state.jobs.get(jobId)?.label ?? jobId;
  const who = actor?.kind === 'local' ? `${roleName(actor.role)} ${num(actor.id)}` : null;
  const file = item && `file ${state.files.get(`${jobId}/${item.unit_id}`)?.index ?? num(item.unit_id)}`;
  const t = event.totals, withheld = state.jobs.get(jobId)?.withheld;
  const tally = t && [`${files(t.done)} done`, t.failed && `${t.failed} failed`, withheld && `${withheld} not sent to Claude`,
    t.cancelled && `${t.cancelled} not done`].filter(Boolean).join(', ');
  switch (type) {
    case 'job.queued': return `${actor?.kind === 'person' ? 'You started' : 'Claude asked for'} a new job: ${event.label} (${files(event.units)}${event.skipped ? `, ${event.skipped} skipped` : ''}).`;
    case 'job.with_person': return `${actor?.kind === 'person' ? 'You started' : 'Claude asked for'} a job whose results stay with you: ${event.label}. Its progress is in the Halfdoor app only.`;
    case 'job.done': return `Job "${label}" finished: ${tally}.`;
    case 'job.failed': return `Job "${label}" failed because ${plainError(event.error_code)}: ${tally}.`;
    case 'job.cancelled': return fromView(event) ? `Job "${label}" was cancelled from the view in Claude: ${tally}.` : `${{ person: 'You', claude: 'Claude', server: 'The server' }[actor.kind]} cancelled job "${label}": ${tally}.`;
    case 'unit.started': return `${who} started file ${unit.index} of ${unit.of}.`;
    case 'unit.done': {
      const ms = took(event, state);
      return `${who} finished file ${unit.index} of ${unit.of}${ms === null ? '' : ` in ${duration(ms)}`}.`;
    }
    case 'unit.retried': return `${who} is trying file ${unit.index} again: ${plainError(event.error_code)}.`;
    case 'unit.failed': return `${who} could not finish file ${unit.index}: ${plainError(event.error_code)}.`;
    case 'gate.waiting': return `The result for ${file} is waiting for your approval.`;
    case 'gate.approved': return `You sent the result for ${file}. Claude can now read it (${chars(item.chars)}).`;
    case 'gate.edited': return `You edited the result for ${file}. Claude can now read your version (${chars(item.chars)}).`;
    case 'gate.rejected': return `You didn’t send the result for ${file} to Claude.`;
    case 'gate.expired': return `The result for ${file} expired before a decision. It was NOT sent to Claude.`;
    case 'gate.auto_released': return `Result for ${file} was released automatically.`;
    case 'gate.level_changed': {
      const name = `the folder “${folderWords(event.source_id)}”`;
      if (event.to !== 'bypass') return `Approval setting for ${name} is now: ${levelName(event.to)}.`;
      const left = event.ends_at ? ` for ${duration(Date.parse(event.ends_at) - Date.parse(event.ts))}` : '';
      return `Checks are OFF for ${name}${left}. Results go to Claude without your approval.`;
    }
    case 'gate.mode_changed': return event.mode === 'open'
      ? `You made the folder “${folderWords(event.source_id)}” open. Claude gets its results and real file names without your approval.`
      : `${event.actor.kind === 'person' ? 'You' : 'An edit to the settings file'} made the folder “${folderWords(event.source_id)}” private. New results wait for your approval.`;
    case 'gate.privacy_changed': return `You changed ${{ folder_name: 'whether Claude sees the real folder name', file_names: 'whether Claude sees the real file names' }[event.setting] ?? 'what is hidden in answers'} for the folder “${folderWords(event.source_id)}”.`;
    case 'folder.added': return `You gave the local model more to read, in the folder “${folderWords(event.source_id)}”.`;
    case 'folder.removed': return `You removed the folder “${folderWords(event.source_id)}” from Halfdoor. Your files were not touched.`;
    case 'claude.called': return event.tool === 'start_job' || event.tool === 'check_job' ? null : ASKED[event.tool] ?? 'Claude made a request.';
    case 'claude.received': return `Claude received ${chars(event.chars)} from job "${label}".`;
    case 'claude.step': return `Claude says: "${event.text}"`;
    case 'receipt.created': return `A receipt was saved for job "${label}".`;
    case 'mail.changed': return {
      connected: `You connected a mailbox. Claude knows it as "${event.source_id}".`, signed_in: `You signed in to mailbox "${event.source_id}" again.`,
      signed_out: `You signed out of mailbox "${event.source_id}". Halfdoor can no longer read it.`, reading: `You changed what Halfdoor may read in mailbox "${event.source_id}".`,
      disconnected: `You disconnected mailbox "${event.source_id}".`,
    }[event.change];
    case 'copy.waiting': return `A draft for the folder “${folderWords(event.source_id)}” is waiting for you to check it with the real details filled in.`;
    case 'copy.saved': return 'You saved a draft with the real details filled in. Claude did not get that version.';
    case 'copy.discarded': return event.actor.kind === 'person' ? 'You discarded a draft.' : 'A waiting draft was dropped after a day.';
    case 'file.stamped': return 'A copy of a file was made with a note that AI helped.';
    case 'records.deleted': return `Halfdoor deleted old records of its own${event.actor.kind === 'person' ? ', as you asked' : ', by the rule you set'}: ${event.counts.received + event.counts.results + event.counts.receipts} in all. Your files were not touched.`;
    case 'records.rule_changed': return event.mode === 'off' ? 'You chose to keep old records.'
      : `You chose to ${event.mode === 'ask' ? 'be asked about deleting' : 'automatically delete'} Halfdoor's own records older than ${event.keep_days} ${event.keep_days === 1 ? 'day' : 'days'}.`;
    case 'model.online': return `Your model is ready with ${event.max_parallel} ${event.max_parallel === 1 ? 'worker' : 'workers'}.`;
    case 'model.offline': return unchosen(event.model) ? 'No model chosen yet.' : 'Your model stopped responding.';
    case 'server.started': return 'The local server started.';
    case 'floor.stopped': return fromView(event) ? 'All work was stopped from the view in Claude.' : 'You stopped all work.';
    case 'floor.resumed': return fromView(event) ? 'Work was allowed again from the view in Claude.' : 'You let work start again.';
    case 'floor.paused': return fromView(event) ? 'Work was paused from the view in Claude.' : 'You paused all work.';
    case 'floor.went_on': return fromView(event) ? 'Work went on, from the view in Claude.' : 'You let work go on.';
    default: return null;
  }
}
