// Where the floor's events come from. Inlined into the page, so: no imports.

export function parseLog(text) {
  const events = [];
  let skipped = 0;
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let e = null;
    try { e = JSON.parse(line); } catch { /* counted below */ }
    if (e && Number.isFinite(e.seq) && typeof e.ts === 'string' && typeof e.type === 'string') events.push(e);
    else skipped++;
  }
  events.sort((a, b) => a.seq - b.seq);
  return { events, skipped };
}

const lwTimers = t => ({
  now: t?.now ?? (() => Date.now()),
  setTimeout: t?.setTimeout ?? ((f, ms) => setTimeout(f, ms)),
  clearTimeout: t?.clearTimeout ?? (id => clearTimeout(id)),
});

export function replaySource(events, on, clock) {
  const t = lwTimers(clock);
  const first = Date.parse(events[0]?.ts);
  let last = 0;
  // A timestamp that steps backwards is played at the time of the event before it.
  const at = events.map(e => (last = Math.max(last, Date.parse(e.ts) - first || 0)));
  const length = last;
  let base = 0, anchor = 0, speed = 1, playing = false, sent = 0, timer = null;

  const position = () => playing ? Math.min(length, base + (t.now() - anchor) * speed) : base;
  const mark = pos => { base = pos; anchor = t.now(); };
  const due = pos => { let n = 0; while (n < at.length && at[n] <= pos) n++; return n; };
  const cancel = () => { if (timer !== null) t.clearTimeout(timer); timer = null; };
  const schedule = () => {
    cancel();
    if (!playing) return;
    const next = sent < at.length ? (at[sent] - position()) / speed : 250;
    timer = t.setTimeout(tick, Math.max(1, Math.ceil(Math.min(250, next))));
  };
  function tick() {
    timer = null;
    const pos = position(), n = due(pos);
    mark(pos);
    if (pos >= length) playing = false;
    if (n > sent) {
      const batch = events.slice(sent, n);
      sent = n;
      on.batch({ events: batch, status: null, reset: false });
    }
    on.clock?.(pos);
    schedule();
  }
  function seek(ms) {
    const pos = Math.max(0, Math.min(length, Number(ms) || 0));
    mark(pos);
    if (pos >= length) playing = false;
    sent = due(pos);
    on.batch({ events: events.slice(0, sent), status: null, reset: true });
    on.clock?.(pos);
    schedule();
  }
  function play() {
    if (playing || (base >= length && sent >= events.length)) return;
    playing = true;
    anchor = t.now();
    schedule();
  }
  function pause() {
    base = position();
    playing = false;
    cancel();
  }
  return {
    kind: 'replay',
    start() { seek(position()); play(); },
    stop: pause,
    play, pause, seek,
    setSpeed(n) {
      if (!(n > 0)) return;
      mark(position());
      speed = n;
      schedule();
    },
    get playing() { return playing; },
    get position() { return position(); },
    get length() { return length; },
    get speed() { return speed; },
  };
}

export function liveSource(read, on, { everyMs = 2000, history = 400, timers } = {}) {
  const t = lwTimers(timers);
  let seen = null, running = false, busy = false, again = false, run = 0;
  let timer = null, fails = 0, halted = null, notBefore = 0;
  const hidden = () => typeof document !== 'undefined' && document.hidden;
  const cancel = () => { if (timer !== null) t.clearTimeout(timer); timer = null; };
  const later = ms => { cancel(); timer = t.setTimeout(() => { timer = null; poll(); }, ms); };

  async function once() {
    const status = await read.status();
    const reset = seen === null || status.last_seq < seen;
    let after = reset ? Math.max(0, status.last_seq - history) : seen;
    const events = [];
    for (let more = true; more;) {
      const page = await read.events(after, 500);
      events.push(...page.events);
      after = page.events.at(-1)?.seq ?? after;
      more = page.more && page.events.length > 0;
    }
    return { events, status, reset, after };
  }

  async function poll() {
    if (!running || hidden()) return;
    if (busy) { again = true; return; }
    const wait = notBefore - t.now();
    if (wait > 0) return later(wait);
    cancel();
    busy = true;
    const mine = run;
    let got, error;
    try { got = await once(); } catch (e) { error = e ?? {}; }
    busy = false;
    const repeat = again;
    again = false;
    if (!running) return;
    if (mine !== run) return poll();
    if (error) {
      fails++;
      halted = error.retry === false ? (error.onReturn ? 'return' : 'ask') : null;
      const asked = error.retryAfterMs > 0 ? error.retryAfterMs : 0;
      notBefore = asked ? t.now() + asked : 0;
      if (!halted) later(Math.max(asked, Math.min(30000, everyMs * 2 ** fails)));
      on.problem?.({ message: error.plain ?? 'Could not reach Halfdoor.', retrying: !halted });
    } else {
      fails = 0;
      halted = null;
      seen = got.after;
      later(everyMs);
      on.batch({ events: got.events, status: got.status, reset: got.reset });
      on.contact?.(t.now());
      if (repeat) poll();
    }
  }

  const seeing = () => {
    if (hidden()) cancel();
    else if (halted !== 'ask') poll();
  };
  return {
    kind: 'live',
    start() {
      if (running) return;
      running = true;
      halted = null;
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', seeing);
      poll();
    },
    stop() {
      running = false;
      run++;
      cancel();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', seeing);
    },
    refresh() { halted = null; return poll(); },
  };
}

const lwError = (plain, extra) => Object.assign(new Error(plain), { plain }, extra);
const lwAway = 'Cannot reach Halfdoor on this computer.';

export function localReader(base = '') {
  const get = async path => {
    try {
      const res = await fetch(base + path, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return await res.json();
    } catch { /* same message as a bad answer */ }
    throw lwError(lwAway);
  };
  /** True when the server did it. */
  const post = path => fetch(base + path, { method: 'POST', signal: AbortSignal.timeout(10000) }).then(r => r.ok, () => false);
  return {
    status: () => get('/floor/status'),
    events: (after, limit) => get(`/floor/events?after=${after}&limit=${limit}`),
    openApproval: show => post(`/floor/open-approval${show ? `?show=${encodeURIComponent(show)}` : ''}`),
    cancel: job => post(`/floor/cancel?job=${encodeURIComponent(job)}`),
    stopAll: () => post('/floor/stop'),
  };
}

/** For the Home screen of the Halfdoor app, which shows this page in a closed-off frame. The frame cannot fetch, so it asks the app. */
export function frameReader(win) {
  const waiting = new Map();
  let last = 0;
  win.addEventListener('message', e => {
    if (e.source !== win.parent || e.data?.halfdoor !== 1 || !waiting.has(e.data.id)) return;
    const { done, fail, timer } = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    clearTimeout(timer);
    if (e.data.failed || !e.data.data) fail(lwError(lwAway)); else done(e.data.data);
  });
  const ask = what => new Promise((done, fail) => {
    const id = ++last;
    waiting.set(id, { done, fail, timer: setTimeout(() => { waiting.delete(id); fail(lwError(lwAway)); }, 10000) });
    win.parent.postMessage({ halfdoor: 1, id, ...what }, '*');
  });
  return { status: () => ask({ read: 'status' }), events: (after, limit) => ask({ read: 'events', after, limit }) };
}

export function claudeReader(mcp, server) {
  const refused = 'You chose not to let this page show your live view.';
  const plain = e => {
    const extra = { code: e?.code, retryAfterMs: e?.retryAfterMs };
    switch (e?.code) {
      case 'server_not_connected':
        return lwError('Halfdoor is not connected on this computer. Open the Claude desktop app and check it is installed.',
          { ...extra, retry: false, onReturn: true });
      case 'consent_required': case 'approval_required': case 'not_in_manifest': case 'cancelled':
        return lwError(refused, { ...extra, retry: false });
      case 'blocked_by_policy': case 'not_granted': case 'capability_disabled': case 'capability_removed': case 'held_export':
        return lwError('Your live view is not available here.', { ...extra, retry: false });
      case 'rate_limited':
        return lwError('Too many requests just now. Waiting before the next one.', extra);
      default:
        return lwError('Could not reach Halfdoor.', extra);
    }
  };
  const call = async (tool, args) => {
    try {
      const result = await mcp.callTool(server, tool, args, { cache: false });
      if (result.isError) throw result;
      if (result.payload && typeof result.payload === 'object') return result.payload;
      return JSON.parse(result.content.find(c => c.type === 'text').text);
    } catch (e) { throw plain(e); }
  };
  return {
    status: () => call('floor_status', {}),
    events: (after, limit) => call('floor_events', { after, limit }),
    openApproval: () => call('open_page', { page: 'approval' }).then(() => true, () => false),
  };
}
