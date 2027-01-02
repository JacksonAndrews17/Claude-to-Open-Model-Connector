// The demo: a small pretend run that a visitor steers. Invented files, no model and no network.
// It writes the same events as the real thing, so the floor shows it the same way.
// In a document, [[name 1|Ada]] is a detail the pretend checks hide, and ((text)) is one they miss.

const PLAY_FOLDERS = [
  { id: 'contracts', mode: 'private', level: 'ask_every' },
  { id: 'staff-notes', mode: 'private', level: 'ask_every' },
  { id: 'bills', mode: 'private', level: 'ask_every' },
  { id: 'public-guides', mode: 'open', level: null },
];
const PLAY_JOBS = {
  contracts: {
    folder: 'contracts', role: 'reader', label: 'Find contracts we can leave within 30 days',
    ask: 'Which contracts can we end with less than 30 days’ notice? Quote the clause.',
    docs: [
      { name: 'Harbor Bakery lease', text: 'This lease is between [[name 1|Ines Varga]] and Harbor Bakery for the shop at [[address 1|14 Quay Lane]]. Either side may end it by giving 14 days’ written notice. Rent is due on the first of each month.',
        answer: 'Yes, 14 days. “Either side may end it by giving 14 days’ written notice.” Landlord: [[name 1|Ines Varga]].', find: '14 days' },
      { name: 'Cleaning service', text: 'Brightfloor will clean the office twice a week. Contact [[name 1|Tomas Reed]] at [[email 1|tomas@brightfloor.example]]. The client may end this agreement with 90 days’ notice.',
        answer: 'No. It needs 90 days’ notice.' },
      { name: 'Part-time helper', text: '[[name 1|Lena Brandt]] works on Tuesdays and Thursdays. ((She is away for knee surgery until March.)) Either side may end this agreement with 10 days’ notice.',
        answer: 'Yes, 10 days. The helper ((is away for knee surgery until March)).', find: '10 days' },
      { name: 'Print supplier', text: 'Papermill Print supplies leaflets each quarter. Payments go to account [[account 1|4471 9920 18]]. Either party may end this contract with 60 days’ notice.',
        answer: 'No. It needs 60 days’ notice. Payments go to [[account 1|4471 9920 18]].' },
      { name: 'IT support', text: 'Northway IT will answer support calls on working days. The client may end this contract with 30 days’ notice, in writing.',
        answer: 'Yes, it can be ended with less than 30 days’ notice.', find: 'under 30 days', flag: 'The file does not seem to support this answer' },
      { name: 'Van hire', text: 'The hirer may return the van and end this agreement with 7 days’ notice. Hirer: [[name 1|Joel Amsel]], phone [[phone 1|555 0142]].',
        answer: 'Yes, 7 days. “The hirer may return the van and end this agreement with 7 days’ notice.”', find: '7 days' },
    ],
    end(got, missing) {
      const hits = got.filter(d => d.find);
      return `${hits.length ? `${hits.length} of the ${got.length} answers I received say yes: ${hits.map(d => `${d.alias} (${d.find})`).join(', ')}.` : 'None of the answers I received say yes.'}${missing ? ` I have no answer for ${missing === 1 ? '1 file' : `${missing} files`}, so check ${missing === 1 ? 'that one' : 'those'} yourself.` : ''}`;
    },
  },
  notes: {
    folder: 'staff-notes', role: 'summarizer', label: 'Summarize the staff meeting notes',
    ask: 'Summarize each meeting note in one sentence.',
    docs: [
      { name: 'Monday meeting', text: 'We agreed to open an hour earlier in summer. [[name 1|Rosa Lind]] will update the sign and the website by Friday.',
        answer: 'The team will open an hour earlier in summer, and [[name 1|Rosa Lind]] will update the sign and website by Friday.', find: 'open an hour earlier in summer' },
      { name: 'Budget review', text: 'Printing costs rose by 12 percent. [[name 1|Omar Hale]] will ask two other suppliers for prices. His number is [[phone 1|555 0177]].',
        answer: 'Printing costs rose 12 percent, so [[name 1|Omar Hale]] will ask two other suppliers for prices.', find: 'get new prices for printing' },
      { name: 'Rota changes', text: '[[name 1|Pia Holm]] needs lighter shifts. ((Her doctor has told her not to lift anything because of her back.)) Others will cover deliveries.',
        answer: 'One person needs lighter shifts ((on a doctor’s advice about their back)), and others will cover deliveries.', find: 'cover deliveries for one person' },
      { name: 'Scanned page', text: 'A photo of a handwritten page. There is no text in it to read.', fails: true },
      { name: 'Stock check', text: 'The storeroom count is done. We are short of paper bags and have too many candles.',
        answer: 'The storeroom is short of paper bags and has too many candles.', find: 'order paper bags' },
    ],
    end(got, missing) { return `${got.length ? `The notes come down to this: ${got.map(d => d.find).join('; ')}.` : 'I received no summaries.'}${missing ? ` ${missing === 1 ? '1 note' : `${missing} notes`} did not reach me.` : ''}`; },
  },
  guides: {
    folder: 'public-guides', role: 'sorter', label: 'Sort the public guides by topic',
    ask: 'Which topic does each guide belong to?',
    docs: [['Bus routes', 'Travel'], ['Recycling days', 'Home'], ['Library hours', 'Leisure'], ['Parking permits', 'Travel', true], ['Swimming lessons', 'Leisure'], ['Boiler safety', 'Home'], ['Cycle paths', 'Travel'], ['Street markets', 'Leisure']]
      .map(([name, topic, again]) => ({ name, text: `${name}. A leaflet anyone can pick up at the town hall.`, answer: `Topic: ${topic}.`, find: topic, again })),
    end(got) { return `The guides fall into ${['Travel', 'Home', 'Leisure'].map(t => [t, got.filter(d => d.find === t).length]).filter(x => x[1]).map(([t, n]) => `${t} (${n})`).join(', ')}.`; },
  },
};

/**
 * A job with steps, as on the app's Jobs screen. The full job stays with the person: Claude and the room hear
 * nothing of it. Two of the pretend answers are wrong, one with a warning and one without.
 */
export const PLAY_STEPS = {
  folder: 'bills', label: 'Turn the bills into one table', ask: 'Turn the bills in my private folder into one table, and check that each total adds up.', trial: 3,
  steps: [['Copy who each bill is from, when it is due and its total', 'model'], ['Copy the amounts that make up each total', 'model'], ['Check that the parts come to the total', 'halfdoor']],
  docs: [
    { name: 'Water bill', text: '[[organization 1|Clearbrook Water]]. Bill for January. Supply 42.00. Waste water 31.50. Total 73.50. Please pay by 12 February. Customer [[account 1|7714 2208]].', from: 'Clearbrook Water', due: '12 February', total: '73.50' },
    { name: 'Window cleaning', text: '[[organization 2|Brightpane]]. Shop front 25.00. Upstairs 15.00. Total 40.00. Please pay by 20 February.', from: 'Brightpane', due: '20 February', total: '40.00' },
    { name: 'Phone and internet', text: '[[organization 3|Larkline]]. Line 18.00. Internet 29.00. Total 47.00. Please pay by 15 February. Account [[account 2|0093 5581]].', from: 'Larkline', due: '15 February', total: '47.00' },
    { name: 'Electricity', text: '[[organization 4|Hollin Power]]. Standing charge 16.20. Used 113.40. Total 129.60. Please pay by 24 February.', from: 'Hollin Power', due: '24 February', total: '192.60', right: ['total', '129.60'], warn: 'The parts come to 129.60, not 192.60' },
    { name: 'Waste collection', text: '[[organization 5|Tidy Cart]]. Bill date 3 February. Two collections 36.00. Extra bags 8.00. Total 44.00. Please pay by 3 March.', from: 'Tidy Cart', due: '3 February', total: '44.00', right: ['due', '3 March'] },
    { name: 'Insurance', text: '[[organization 6|Fernhill Insurance]]. Monthly premium 58.00. Fee 2.00. Total 60.00. Please pay by 28 February.', from: 'Fernhill Insurance', due: '28 February', total: '60.00' },
  ],
};
/** The trial is an ordinary job on a few files, so its answers stop at the door. */
const PLAY_TRIAL = {
  folder: PLAY_STEPS.folder, role: 'reader', label: 'Trial of the bills table', ask: PLAY_STEPS.ask,
  docs: PLAY_STEPS.docs.slice(0, PLAY_STEPS.trial).map((d, i) => ({ name: d.name, text: d.text, answer: `From [[organization ${i + 1}|${d.from}]]. Due ${d.due}. Total ${d.total}.`, find: d.total })),
  end(got) { return got.length ? `I read the ${got.length === 1 ? 'answer' : `${got.length} answers`} you sent. The steps work as planned. You can start the full job in Halfdoor.` : 'I received no answers, so I can’t tell if the steps work. You can still start the full job in Halfdoor.'; },
};

/** A marked-up text in parts: {text, kind: 'plain' | 'hidden' | 'missed', label}. */
export function playParts(marked) {
  return String(marked).split(/(\[\[[^\]]+\]\]|\(\([^)]+\)\))/).filter(Boolean).map(s => {
    if (s.startsWith('[[')) { const [label, text] = s.slice(2, -2).split('|'); return { kind: 'hidden', label, text }; }
    return s.startsWith('((') ? { kind: 'missed', text: s.slice(2, -2) } : { kind: 'plain', text: s };
  });
}
const PLAY_KIND = { name: 'people', address: 'contact', email: 'contact', phone: 'contact', account: 'numbers', organization: 'organisations' };
const playHides = (part, hide) => part.kind === 'hidden' && hide.includes(PLAY_KIND[part.label.split(' ')[0]]);
/** What would leave the computer: hidden details become [name 1]. */
export const playSends = (marked, hide = Object.values(PLAY_KIND)) => playParts(marked).map(p => playHides(p, hide) ? `[${p.label}]` : p.text).join('');

export function playSource(on, { clock, startedAt = Date.now() } = {}) {
  const t = lwTimers(clock);
  const privacy = Object.fromEntries(PLAY_FOLDERS.filter(f => f.mode === 'private').map(f => [f.id, { file_names: 'hidden', hide: ['people', 'organisations', 'contact', 'numbers', 'health'] }]));
  const levels = Object.fromEntries(PLAY_FOLDERS.map(f => [f.id, f.level]));
  const given = Object.fromEntries(PLAY_FOLDERS.map(f => [f.id, new Set()]));
  const namesIn = id => [...Object.values(PLAY_JOBS), PLAY_STEPS].filter(k => k.folder === id).flatMap(k => k.docs.map(d => d.name));
  const jobs = new Map(), items = new Map(), tasks = [];
  const workers = [1, 2, 3].map(n => ({ id: `worker-${n}`, busy: null }));
  let seq = 0, playing = false, base = 0, anchor = 0, timer = null, jobCount = 0, itemCount = 0, stopped = false, out = [], steps = null, moved = false;

  const position = () => playing ? base + t.now() - anchor : base;
  const claude = { kind: 'claude', id: 'claude-desktop' }, server = { kind: 'server' }, person = { kind: 'person' };
  const say = (type, more) => out.push({ v: 1, seq: ++seq, ts: new Date(startedAt + position()).toISOString(), type, ...more });
  const flush = () => { if (!out.length && !moved) return; moved = false; const events = out; out = []; on.batch({ events, status: null, reset: false }); };
  const later = (ms, job, f) => tasks.push({ at: position() + ms, job, f });
  const plan = () => {
    if (timer !== null) t.clearTimeout(timer);
    timer = null;
    if (!playing || !tasks.length) return;
    timer = t.setTimeout(tick, Math.max(1, Math.min(...tasks.map(x => x.at)) - position()));
  };
  function tick() {
    timer = null;
    const pos = position(), due = tasks.filter(x => x.at <= pos).sort((a, b) => a.at - b.at);
    for (const x of due) { tasks.splice(tasks.indexOf(x), 1); x.f(); }
    settle();
  }
  const settle = () => { flush(); on.clock?.(position()); plan(); };

  const info = (j, u) => ({ job_id: j.id, mode: j.mode, unit: { id: u.id, index: u.index, of: j.units.length } });
  const actor = (j, w) => ({ kind: 'local', id: w.id, role: j.kind.role, model: 'pretend-model' });
  function hand() {
    for (const w of workers) {
      if (w.busy) continue;
      const j = [...jobs.values()].find(x => x.queue.length);
      if (!j) return;
      const u = w.busy = j.queue.shift(), ms = 3600 + (u.index * 1370 + w.id.charCodeAt(7) * 610) % 3000, chars_in = u.doc.text.length;
      say('unit.started', { ...info(j, u), actor: actor(j, w), metrics: { chars_in } });
      if (u.doc.again) later(ms, j, () => say('unit.retried', { ...info(j, u), actor: actor(j, w), error_code: 'bad_format' }));
      later(u.doc.again ? ms * 1.8 : ms, j, () => {
        w.busy = null;
        if (u.doc.fails) { j.failed++; say('unit.failed', { ...info(j, u), actor: actor(j, w), error_code: 'withheld', metrics: {} }); }
        else {
          j.done++;
          const open = j.mode === 'open', chars_out = u.doc.answer.length;
          say('unit.done', { ...info(j, u), actor: actor(j, w), metrics: open ? { chars_in, chars_out, ms: Math.round(ms) } : { chars_in } });
          open ? release(j, u, u.doc.answer) : later(500, j, () => gate(j, u));
        }
        hand(); finish(j);
      });
    }
  }
  function gate(j, u) {
    const level = levels[j.folder], id = `item_${++itemCount}`, { hide, file_names } = privacy[j.folder], sends = playSends(u.doc.answer, hide), details = playParts(u.doc.answer).filter(p => p.kind === 'hidden');
    if (file_names === 'shown') u.alias = u.doc.name;
    const flags = [u.doc.flag, details.some(p => playHides(p, hide)) && 'Private details were found and hidden', details.some(p => !playHides(p, hide)) && 'A detail you chose to leave visible'].filter(Boolean);
    items.set(u.key, Object.assign(u, { item: { id, unit_id: u.id }, flags, sends, waiting: true }));
    if (level === 'auto' || (level === 'ask_if_flagged' && !flags.length)) {
      u.waiting = false;
      say('gate.auto_released', { job_id: j.id, mode: j.mode, item: { ...u.item, chars: sends.length }, actor: server, approval_level: level });
      release(j, u, sends);
    } else say('gate.waiting', { job_id: j.id, mode: j.mode, item: u.item, actor: server });
    finish(j);
  }
  /** A released answer reaches Claude a moment later. */
  function release(j, u, text) {
    u.sent = text;
    j.coming++;
    later(1300, null, () => {
      j.coming--;
      j.got.push({ ...u.doc, alias: u.alias, text });
      say('claude.called', { actor: claude, tool: 'check_job', job_id: j.id });
      say('claude.received', { actor: claude, tool: 'check_job', job_id: j.id, mode: j.mode, items: 1, chars: text.length });
      finish(j);
    });
  }
  function finish(j) {
    if (j.ended || j.coming || j.done + j.failed < j.units.length || j.units.some(u => u.waiting || (!u.doc.fails && !u.sent && !u.held))) return;
    j.ended = true;
    say('job.done', { job_id: j.id, mode: j.mode, actor: server, totals: { done: j.done, failed: j.failed, cancelled: 0 } });
    later(900, null, () => { j.answer = j.kind.end(j.got, j.units.length - j.got.length); say('claude.step', { actor: claude, text: j.answer.slice(0, 240), job_id: j.id }); });
  }
  function halt(j) {
    if (j.ended) return;
    j.ended = true;
    for (let i = tasks.length; i--;) if (tasks[i].job === j) tasks.splice(i, 1);
    for (const w of workers) if (j.units.includes(w.busy)) w.busy = null;
    j.queue = [];
    for (const u of j.units) u.waiting = false;
    say('job.cancelled', { job_id: j.id, mode: j.mode, actor: person, totals: { done: j.done, failed: j.failed, cancelled: j.units.length - j.done - j.failed } });
  }
  /** As in the real tool, the list comes first and holds the names of files in every folder that shows them. */
  function listed() {
    say('claude.called', { actor: claude, tool: 'list_sources' });
    for (const x of PLAY_FOLDERS) if (x.mode === 'open' || privacy[x.id].file_names === 'shown') for (const n of namesIn(x.id)) given[x.id].add(n);
  }
  function begin(kind, name) {
    const f = PLAY_FOLDERS.find(x => x.id === kind.folder), id = `job_${++jobCount}`;
    const units = kind.docs.map((doc, i) => ({ id: `u${i + 1}`, key: `${id}/u${i + 1}`, index: i + 1, doc, alias: f.mode === 'open' ? doc.name : `file_${String(i + 1).padStart(3, '0')}` }));
    const j = { id, name, kind, folder: f.id, mode: f.mode, units, queue: [...units], done: 0, failed: 0, coming: 0, got: [], ended: false, answer: null };
    jobs.set(id, j);
    for (const u of units) items.set(u.key, u);
    listed();
    say('claude.called', { actor: claude, tool: 'start_job', job_id: id });
    say('job.queued', { job_id: id, mode: f.mode, actor: claude, source_id: f.id, role: kind.role, label: kind.label, units: units.length, skipped: 0, ...(f.mode === 'private' && { approval_level: levels[f.id] }) });
    for (const u of units) say('unit.queued', { ...info(j, u), actor: server });
    later(900, j, () => { say('job.started', { job_id: id, mode: f.mode, actor: server }); hand(); });
    return id;
  }
  function haltSteps() {
    for (let i = tasks.length; i--;) if (tasks[i].job === steps) tasks.splice(i, 1);
    if (steps?.state === 'running') { steps.state = 'stopped'; moved = true; }
  }
  /** The full job: one pretend file after the other, with nothing said to Claude or the log. */
  function step() {
    moved = true;
    if (++steps.done === steps.docs.length) { steps.state = 'done'; return; }
    later(1100, steps, step);
  }
  const act = f => (...a) => { const r = f(...a); settle(); return r; };

  return {
    kind: 'play',
    start: act(() => {
      anchor = t.now(); playing = true;
      on.batch({ events: [], reset: true, status: {
        server_time: new Date(startedAt).toISOString(), last_seq: 0, stopped: false, paused: false, model: { name: 'pretend-model', online: true, max_parallel: 3 },
        running: 0, queued: 0, chars_to_claude: 0, workers: workers.map(w => ({ id: w.id, state: 'idle', since: new Date(startedAt).toISOString() })), jobs: [],
        sources: PLAY_FOLDERS.map(f => ({ source: f.id, mode: f.mode, ...(f.level && { approval_level: f.level }) })),
      } });
    }),
    stop() { base = position(); playing = false; plan(); },
    pause: act(() => { base = position(); playing = false; }),
    play: act(() => { if (!playing) { anchor = t.now(); playing = true; } }),
    /** Claude asks for one of PLAY_JOBS. */
    ask: act(name => begin(PLAY_JOBS[name], name)),
    /** The visitor's decision: 'approved', 'edited' with new text, or 'rejected'. */
    decide: act((key, how, text) => {
      const u = items.get(key), j = jobs.get(key.split('/')[0]);
      if (!u?.waiting || j.ended) return false;
      u.waiting = false;
      if (how === 'rejected') { u.held = true; say('gate.rejected', { job_id: j.id, mode: j.mode, item: u.item, actor: person }); }
      else {
        const sends = how === 'edited' ? text : u.sends;
        say(`gate.${how}`, { job_id: j.id, mode: j.mode, item: { ...u.item, chars: sends.length }, actor: person });
        release(j, u, sends);
      }
      finish(j);
      return true;
    }),
    /** Claude plans PLAY_STEPS, which then waits for the visitor. */
    plan: act(() => {
      if (steps?.state === 'running') return;
      listed();
      say('claude.called', { actor: claude, tool: 'start_job' });
      steps = { state: 'to_start', done: 0, trial: null, saved: false, docs: PLAY_STEPS.docs.map(d => ({ ...d, edited: false })) };
    }),
    tryFirst: act(() => { steps.trial = begin(PLAY_TRIAL, 'trial'); return steps.trial; }),
    startSteps: act(() => {
      if (steps?.state !== 'to_start' || stopped) return;
      steps.state = 'running';
      say('job.with_person', { job_id: `job_${++jobCount}`, mode: 'private', actor: person, source_id: PLAY_STEPS.folder, label: PLAY_STEPS.label });
      later(1100, steps, step);
    }),
    stopSteps: act(haltSteps),
    changeStep: act((n, values) => { const d = steps.docs[n]; for (const k of ['due', 'total']) if (values[k] !== d[k]) { d[k] = values[k]; d.edited = true; } if (d.edited) { d.warn = null; steps.saved = false; } }),
    saveSteps: act(() => { steps.saved = true; }),
    get steps() { return steps; },
    cancel: act(id => { const j = jobs.get(id); if (j) { halt(j); hand(); } }),
    stopAll: act(() => { if (!stopped) { stopped = true; say('floor.stopped', { actor: person }); for (const j of jobs.values()) halt(j); haltSteps(); } }),
    resume: act(() => { if (stopped) { stopped = false; say('floor.resumed', { actor: person }); } }),
    setLevel: act((id, to) => { const from = levels[id]; if (from !== to) { levels[id] = to; say('gate.level_changed', { actor: person, source_id: id, from, to }); } }),
    /** Changes 'file_names' or one kind of detail to hide. Counts for later results only. */
    setPrivacy: act((id, what, shown) => {
      const p = privacy[id];
      if (what === 'file_names') p.file_names = shown ? 'shown' : 'hidden';
      else p.hide = shown ? p.hide.filter(k => k !== what) : [...new Set([...p.hide, what])];
      say('gate.privacy_changed', { actor: person, source_id: id, setting: what === 'file_names' ? what : 'hide' });
    }),
    privacy: id => privacy[id],
    /** The file names Claude has from a folder, also after they are hidden again. */
    names: id => [...new Set([...given[id], ...[...jobs.values()].filter(j => j.folder === id).flatMap(j => j.got.filter(g => g.alias === g.name).map(g => g.name))])],
    /** The file behind a key, which only the demo can show. */
    file: key => items.get(key),
    job: id => jobs.get(id),
    get playing() { return playing; },
    get position() { return position(); },
  };
}
