  /* ---------- jobs with steps: the plan, the trial, the full run and the results ---------- */

  /**
   * One screen for a job from start to end. It shows one thing at a time: the plan, then how far it is, then
   * either the trial's answers one by one or the whole table. What the person does here stays on this computer.
   */
  const jobsPart = (function () {
    const ICON = 'M5 5h14M5 12h14M5 19h8', KEEP = 'M7 4h10v16l-5-4-5 4z';
    const WHO = { code: 'Halfdoor', claude: 'Claude', person: 'You' };
    const MARKS = { right: 'Looks right', missed_something: 'Something is missing', added_something: 'Something was added that isn\u2019t in the file', wrong_detail: 'A detail is wrong', wrong_format: 'It\u2019s written the wrong way' };
    const WRONG = Object.keys(MARKS).slice(1);
    const KIND = { copy: 'Copying details', sort: 'Sorting', judge: 'Weighing things up', write: 'Writing', check: 'Checking answers' };
    const BASIS = { guess: () => 'A first guess from its size', short_check: (n) => 'Short check on this computer, ' + n + ' made-up tasks', tested_by_us: (n) => 'Tested for Halfdoor, ' + n + ' answers', own_files: (n) => n + (n === 1 ? ' answer' : ' answers') + ' you checked' };
    const STYLE = { 'table/xlsx': ['A spreadsheet', 'Opens in Excel, Numbers and Google Sheets.'], 'table/csv': ['A plain table', 'A CSV file, for bringing into another program.'],
      'document_each/docx': ['A Word document for each', 'One new document for every answer.'], 'document_each/md': ['A text file for each, with headings', 'Markdown files.'], 'document_each/txt': ['A plain text file for each', 'Just the words.'],
      'one_document/docx': ['One Word document', 'Everything together, one after the other.'], 'one_document/md': ['One text file, with headings', 'A Markdown file.'], 'one_document/txt': ['One plain text file', 'Just the words.'] };
    const AT_ONCE = 100, TRIAL = 3, ENDED = ['done', 'failed', 'stopped'];

    let box = null, rows = null, page = null, listSig = '', pageSig = '', mine = 0;
    // What is open. `view` is empty for the screen that suits how far the job is.
    let open = null, data = null, dataSig = '', view = '', at = '', change = false, all = AT_ONCE, form = {}, picked = new Set(), saved = null, asking = '', problem = '', part = '', from = '';
    const pace = new Map();     // job id -> when it was first seen running, and how far it was
    const sources = new Map();  // piece -> its file, once read

    const list = () => state.work || [];
    const now = () => list().find((j) => j.job_id === open);
    const ended = (j) => ENDED.includes(j.state);
    const local = () => (state.other_computer ? 'Model on your other computer' : 'Model on your computer');
    const who = (h) => (h === 'local' ? local() : WHO[h]);
    const folder = (j) => nameOf(j.source);
    const isMail = (j) => state.folders.find((f) => f.source === j.source)?.kind === 'mail';
    const things = (j, n) => count(n, isMail(j) ? 'message' : 'file', isMail(j) ? 'messages' : 'files');
    /** Words that stay as they are when the rest of the screen speaks of messages. */
    const fixed = (t) => el('bdi', null, t);
    /** The results stay with the person, in an open folder too. Claude gets none of them, and they are only in memory. */
    const quiet = (j) => j.results_to === 'person';
    const outOf = (s) => { const n = Math.round(s.right * 10); return n >= 10 ? 'nearly always right' : n < 1 ? 'rarely right' : 'about ' + n + ' in 10 right'; };
    const waitingIn = (j) => (state.jobs.find((x) => x.job_id === j.job_id) || { items: [] }).items.length;

    /** `needs: 'never'` is a button that can't be pressed now. */
    function btn(label, fn, o) { const b = button(label, fn, o); if (o && o.needs === 'never') b.setAttribute('data-off', ''); return b; }

    /* ----- moving around ----- */

    function build(u) {
      box = u.panels.work; listSig = pageSig = '';
      rows = el('div'); page = el('article');
      forget();
      open = null;
    }
    function forget() { mine++; data = null; dataSig = pageSig = ''; view = at = asking = problem = part = from = ''; change = false; all = AT_ONCE; form = {}; picked = new Set(); saved = null; sources.clear(); onlinePart.forget(); }

    function openJob(id) { forget(); page.replaceChildren(); open = id; if (tab !== 'work') showTab('work'); else draw(); top(); }
    function openList() { const was = open; forget(); open = null; draw(); window.scrollTo(0, 0); const r = rows.querySelector('[data-fid="job-' + was + '"]') || rows.querySelector('h2'); if (r) { if (r.tagName === 'H2') r.tabIndex = -1; r.focus({ preventScroll: true }); } }
    function top() { window.scrollTo(0, 0); const h = page.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    function go(to, key) { if (part && (from ? to !== 'one' : !['table', 'one', 'save', 'saved'].includes(to))) { part = ''; data = null; dataSig = ''; } if (to !== 'one') from = ''; view = to; at = key || ''; asking = problem = ''; form = {}; pageSig = ''; draw(); top(); }
    function again(fid) { pageSig = ''; draw(); if (fid) page.querySelector('[data-fid="' + fid + '"]')?.focus(); }

    /** Fetched when something about the job changed, not on every look. */
    async function load(j) {
      const sig = JSON.stringify([j.state, j.failed, j.doubtful, j.rounds, j.unsaved, j.state === 'running' ? 0 : j.done, part, j.looked, j.online && j.online.choice]);
      if (sig === dataSig) return;
      dataSig = sig;
      const id = j.job_id, turn = ++mine, r = await ask('GET', '/api/work?job=' + encodeURIComponent(id) + (part && '&step=' + encodeURIComponent(part)));
      if (turn !== mine || open !== id) return;
      if (!r.data) { dataSig = ''; if (!data) { page.replaceChildren(back(), el('p', { class: 'box bad', role: 'alert' }, safe(r.error || 'This job could not be shown.'))); } return; }
      const fresh = !data;
      data = r.data;
      draw();
      if (fresh) top();
    }
    /** Sends one thing and shows what came of it. A refusal stays on the page, because its words matter. */
    async function tell(path, body, done, ms) {
      problem = '';
      const r = await act('work', path, Object.assign({ job_id: open }, body), done, ms);
      if (r) dataSig = '';
      return r;
    }

    function draw() {
      if (!box || !state) return;
      const k = open && (state.kept || []).find((x) => x.id === open), j = open && now();
      if (k) { if (tab === 'work') { arrange(box, [page]); box.classList.remove('wide'); drawKept(k); } return; }
      if (open && !j) { forget(); open = null; say('That job is not here any more.'); }
      for (const x of list()) { if (x.state !== 'running') pace.delete(x.job_id); else if (!pace.has(x.job_id)) pace.set(x.job_id, { t: Date.now(), n: x.done + x.failed }); }
      if (tab !== 'work') return;
      arrange(box, [j ? page : rows]);
      if (!j) { drawList(); return; }
      load(j);
      if (data) drawJob(j);
    }

    /* ----- the list ----- */

    function drawList() {
      const sig = JSON.stringify([list().map((j) => [j.job_id, j.title, j.state, j.files, j.done, j.failed, j.doubtful, j.unsaved, j.needs, j.online && j.online.waiting.length, Object.keys(j.marked).length]), state.folders, state.kept]);
      if (sig === listSig && rows.childElementCount) return;
      listSig = sig;
      const row = (j) => el('button', { type: 'button', class: 'line', 'data-fid': 'job-' + j.job_id, on: { click: () => openJob(j.job_id) } }, icon(ICON),
        el('span', { class: 'grow' }, el('strong', null, bdi(j.title)), el('span', { class: 'muted' }, line(j))),
        j.online && j.online.waiting.length ? el('span', { class: 'pill' }, 'May this go out?') : j.state === 'to_start' ? el('span', { class: 'pill' }, 'Ready to start') : j.trial ? (ended(j) && Object.keys(j.marked).length < j.done ? el('span', { class: 'pill' }, 'To check') : '') : j.unsaved && ended(j) ? el('span', { class: 'pill' }, 'Not saved') : '', icon(CHEVRON));
      const group = (title, js) => (js.length ? [el('h3', { class: 'day' }, title), el('div', { class: 'card lines' }, js.map(row))] : []);
      const js = list();
      swap(rows, [!js.length ? [el('h2', null, 'Jobs'), el('p', { class: 'lead' }, 'Bigger work on your files, done on this computer.'),
        el('section', { class: 'card' }, el('h3', null, 'No jobs yet'), el('p', null, 'Tell Claude what you need in your own words, such as \u201cGo through my bills and list what is due\u201d. Claude plans the steps. You check a few answers here, then let it do the rest.'))]
        : [el('h2', null, 'Jobs'), el('p', { class: 'lead' }, 'Bigger work on your files, done on this computer.'),
          group('Waiting for you', js.filter((j) => j.state === 'to_start' || (j.online && j.online.waiting.length))), group(state.model_saves === 'ask' ? 'On hold' : 'Working now', js.filter((j) => j.state === 'running' && !(j.online && j.online.waiting.length))), group('Finished', js.filter(ended))],
        (state.kept || []).length ? [el('h3', { class: 'day' }, 'Kept for next time'), el('div', { class: 'card lines' }, state.kept.map((k) => el('button', { type: 'button', class: 'line', 'data-fid': 'job-' + k.id, on: { click: () => openJob(k.id) } }, icon(KEEP), el('span', { class: 'grow' }, el('strong', null, bdi(k.title)), k.for_what ? el('span', { class: 'muted' }, bdi(k.for_what)) : null), icon(CHEVRON))))] : []]);
    }
    function line(j) {
      const what = (j.trial ? 'Trial of ' : '') + things(j, j.files) + ' in ';
      const how = j.state === 'running' ? number(j.done + j.failed) + ' of ' + number(j.files) + ' done' : j.state === 'stopped' ? 'Stopped early' : j.state === 'failed' ? 'Could not finish' : j.state === 'done' && j.doubtful ? count(j.doubtful, 'answer needs', 'answers need') + ' a look' : '';
      return [what, bdi(folder(j)), how ? ' \u00b7 ' + how : ''];
    }

    /* ----- one job ----- */

    const back = () => el('button', { type: 'button', class: 'quiet back', 'data-fid': 'list', on: { click: openList } }, '\u2190 All jobs');

    function drawJob(j) {
      // Nothing moves while the person types. It is drawn as soon as they leave the box.
      const typing = page.contains(document.activeElement) && /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'radio';
      const sig = JSON.stringify([j, view, at, change, all, asking, problem, [...picked], saved, state.stopped, !!state.other_computer, !!state.model_off, state.model_saves || null, waitingIn(j), isMail(j) && state.folders.map((f) => [f.source, f.mode]), dataSig, left0(j), onlinePart.sig(), state.limits, followed(j)]);
      if (sig === pageSig || (pageSig && typing)) return;
      // The state is a step ahead of the answers for a moment. They are on their way.
      if (data.job.state !== j.state) return;
      const first = !pageSig;
      pageSig = sig;
      const res = data.result, full = res && (res.rows.length || res.documents.length || res.failures.length || res.empty.length);
      const again = j.state === 'running' && Object.keys(j.rounds).length > 0;
      box.classList.toggle('wide', !!full && !['save', 'saved', 'note', 'keep', 'act'].includes(view) && (ended(j) || again) && !(view === '' && j.trial && !units().length));
      const kids = j.state === 'to_start' ? plan(j) : j.state === 'running' && !again ? running(j)
        : !full ? nothing(j)
        : view === 'save' ? saving(j) : view === 'saved' ? afterSave(j) : view === 'note' ? note(j) : view === 'keep' ? keeping(j) : view === 'act' ? acting(j)
        : view === 'one' || view === 'walk' ? one(j) : view === 'table' || (!j.trial && view === '') ? table(j)
        : view === 'sum' || !nextOpen(j) ? trialDone(j) : one(j, nextOpen(j));
      const had = page.contains(document.activeElement);
      const y = first ? null : window.scrollY, unfolded = new Map([...page.querySelectorAll('summary[data-fid]')].map((s) => [s.dataset.fid, s.parentElement.open]));
      const web = j.online && !['save', 'saved', 'note', 'keep', 'act'].includes(view) && j.state !== 'to_start';
      swap(page, [back(), again ? working(j) : null, web ? onlinePart.asks(j) : null, kids, web && asking !== 'remove' ? online(j) : null]);
      // One way back at a time, to the screen before this one.
      if (page.querySelector('[data-fid=up].back')) page.firstChild.remove();
      if (problem) { const p = el('p', { class: 'box bad', role: 'alert' }, safe(problem)), d = page.querySelector('.decide'); if (d) d.before(p); else page.append(p); }
      if (isMail(j) && !['save', 'saved'].includes(view)) mailReword(page);
      for (const s of page.querySelectorAll('summary[data-fid]')) if (unfolded.has(s.dataset.fid)) s.parentElement.open = unfolded.get(s.dataset.fid);
      // What had the keyboard may be gone, such as the Stop button of a job that just ended.
      if (had && !page.contains(document.activeElement)) { const h = page.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
      if (y !== null) window.scrollTo(0, y);
    }

    /* ----- the plan ----- */

    function gives(j) {
      const s = data.job.steps.find((x) => x.id === j.output), text = s && ((s.code && s.code.do === 'fill_template') || (!s.code && !s.output_schema && s.kind === 'write'));
      return text ? (s.over === 'all_together' ? 'A document' : 'A document for each file') : 'A table';
    }
    /** What the model may look up, and what it did. */
    const online = (j) => onlinePart.job(j, data.job, again);
    /** Claude sees how far this one is: allowed when it began, and still. */
    const followed = (j) => !!j.shows_progress && state.folders.some((f) => f.source === j.source && f.mode === 'private' && f.follow !== 'nothing');
    /** What is not saved yet would be gone after a restart. */
    const fleeting = (j) => limit('keep_results') !== 'disk' || isMail(j);
    const read1st = (j) => state.folders.some((f) => f.source === j.source && (f.level === 'ask_every' || f.level === 'ask_per_job'));
    const sees = (j) => (quiet(j) ? (followed(j) ? 'How many files are done, and none of the answers' : j.mode === 'private' ? 'Nothing from ' + (isMail(j) ? 'your mail' : 'these files') + '. It isn\u2019t told how it goes either.' : 'None of the answers from this job. The folder is open, so Claude can still ask about these files in another job.') : j.mode === 'private' ? (read1st(j) ? 'Only the answers you send' : 'Answers, checked the way you chose for this folder') : 'The answers, because this is an open folder');

    function plan(j) {
      const steps = data.job.steps, can = steps.some((s) => s.can.length > 1);
      const scored = [...new Map(steps.filter((s) => s.score && s.can.includes('local')).map((s) => [s.kind, s.score])).values()];
      return [
        el('h2', null, bdi(j.title)), el('p', { class: 'lead' }, 'Ready to start. This is what will happen.'),
        el('section', { class: 'card' },
          el('dl', { class: 'facts jobs-facts' }, el('dt', null, 'Reads'), el('dd', null, things(j, j.files) + ' in ', bdi(folder(j))),
            el('dt', null, 'You get'), el('dd', null, gives(j) + ', to check and save as new files'), el('dt', null, 'Claude sees'), el('dd', null, sees(j)), j.online ? [el('dt', null, 'Goes online'), el('dd', null, onlinePart.line(j))] : null,
            quiet(j) && fleeting(j) ? [el('dt', null, 'Remember'), el('dd', null, 'Save the results when it is done. Restarting the computer before that loses them.')] : null)),
        el('section', { class: 'card' }, el('div', { class: 'item-head' }, el('h3', null, steps.length === 1 ? 'The work' : 'The steps'),
          can ? btn(change ? 'Done' : 'Change who does what', () => { change = !change; again('change'); }, { class: 'quiet', fid: 'change', needs: '' }) : null),
        el('ol', { class: 'jobs-steps' }, steps.map((s) => step(j, s)))),
        j.online ? online(j) : null,
        scored.length ? el('details', { class: 'card jobs-scores' }, el('summary', { 'data-fid': 'scores' }, 'How good is my model at this?'),
          el('p', { class: 'muted' }, 'The mark is the best estimate. The wider the band, the less sure it is. These are suggestions, and you can give your model any of this work.'), scored.map(meter)) : null,
        asking === 'remove' ? removing(j) : null,
        el('div', { class: 'decide jobs-go' }, asking === 'remove' ? el('span') : btn('Remove\u2026', () => { asking = 'remove'; again('back'); }, { fid: 'remove', class: 'no' }),
          j.files > TRIAL ? btn('Try ' + TRIAL + ' files first', () => runAgain(TRIAL), { fid: 'try', needs: 'release' }) : el('span'),
          btn(j.files === 1 ? 'Start' : 'Start with all ' + number(j.files), async () => { if (await tell('/api/work-start', {}, 'Started.', 60000)) top(); }, { class: 'primary', fid: 'start', needs: 'release' }))];
    }

    function step(j, s) {
      const warn = s.who !== 'local' || !s.score ? '' : s.score.suggestion === 'better_elsewhere' ? 'Your model often gets this kind of work wrong. Check every one.' : s.score.suggestion === 'not_tried' ? 'Your model hasn\u2019t been tried on this kind of work. Check these with care.' : '';
      const say = s.who === 'local' ? (s.score && s.score.suggestion !== 'not_tried' ? 'Likely ' + outOf(s.score) + (s.score.suggestion === 'check_more' ? ', so check some of them' : '') : '') + (s.model ? (s.score && s.score.suggestion !== 'not_tried' ? '. ' : '') + 'Another of your models does this' + (change ? ': ' + plain(s.model) : '') : '')
        : s.who === 'code' ? (s.says ? safe(s.says) + ' ' : '') + 'Worked out by fixed rules, not by a model' : s.who === 'person' ? 'For you to do at the end, with the results in front of you'
        : j.mode === 'private' ? 'Claude works only from what you choose to send' : 'Claude does this from the answers';
      const id = 'who-' + s.id;
      const pick = change && s.can.length > 1 ? el('select', { id, 'data-fid': id, on: { change: async (e) => { const to = e.target.value; e.target.blur(); await tell('/api/work-assign', { step: s.id, who: to }, 'Changed.'); } } },
        s.can.map((h) => { const o = el('option', { value: h }, (h === 'local' ? 'Your model' : who(h)) + (h === s.suggested ? ' (suggested)' : '')); o.selected = h === s.who; return o; })) : null;
      return el('li', null, el('div', { class: 'grow' }, el('strong', null, bdi(s.title)), say ? el('span', { class: 'muted' }, say) : null, warn ? el('span', { class: 'jobs-warn' }, '\u26a0 ' + warn) : null,
        change && s.instruction ? el('details', { class: 'small' }, el('summary', { 'data-fid': 'told-' + s.id }, 'What the model is told'), el('p', { class: 'jobs-told' }, safe(s.instruction))) : null),
      pick ? el('div', { class: 'jobs-pick' }, el('label', { for: id, class: 'sr' }, 'Who does this: ' + plain(s.title)), pick) : el('span', { class: 'jobs-who by-' + s.who }, who(s.who)));
    }

    function meter(s) {
      const pc = (n) => Math.round(n * 100) + '%', known = s.suggestion !== 'not_tried', bar = el('span', { class: 'jobs-band' }, el('i'), el('b'));
      bar.firstChild.style.left = pc(s.low); bar.firstChild.style.width = pc(s.high - s.low); bar.lastChild.style.left = pc(s.right);
      const lo = Math.round(s.low * 10), hi = Math.round(s.high * 10);
      return el('div', { class: 'jobs-meter' }, el('div', null, el('strong', null, KIND[s.kind]), el('span', { class: 'muted' }, BASIS[s.basis](s.tasks)), s.note ? el('span', { class: 'muted' }, s.note) : null), el('span', { 'aria-hidden': 'true' }, bar),
        el('span', null, known ? outOf(s).replace(/^./, (c) => c.toUpperCase()) : 'Not sure yet', known && hi > lo ? el('span', { class: 'muted' }, 'Could be ' + lo + ' to ' + hi) : null));
    }

    async function runAgain(files) {
      const r = await tell('/api/work-again', { files }, files === 'all' ? 'Started.' : 'Trial started.', 60000);
      if (r) { await poll(); openJob(r.job_id); }
    }

    /* ----- while it works ----- */

    function left0(j) {
      const p = pace.get(j.job_id), n = p ? j.done + j.failed - p.n : 0;
      if (j.state !== 'running' || n < 3) return '';
      const m = (j.files - j.done - j.failed) * (Date.now() - p.t) / n / 60000;
      return m < 1 ? 'Less than a minute left' : m < 90 ? 'About ' + Math.ceil(m) + (Math.ceil(m) === 1 ? ' minute' : ' minutes') + ' left' : 'About ' + Math.round(m / 60) + ' hours left';
    }
    function bar(j) {
      const n = j.done + j.failed, b = el('div', { class: 'jobs-bar', role: 'progressbar', 'aria-label': 'How far it is', 'aria-valuemin': '0', 'aria-valuemax': String(j.files), 'aria-valuenow': String(n) }, el('i'));
      b.firstChild.style.width = Math.round(100 * n / Math.max(1, j.files)) + '%';
      return b;
    }
    const working = (j) => el('div', { class: 'box jobs-again', role: 'status' }, el('strong', null, 'Doing some again'), ' You can look around meanwhile. Changing and saving wait until it is done. ', btn('Stop', () => tell('/api/work-stop', {}, 'Stopped.'), { class: 'quiet stop', fid: 'stop' }));

    function running(j) {
      return [
        el('h2', null, bdi(j.title)),
        el('p', { class: 'lead' }, j.online && j.online.waiting.length ? 'Waiting for you before something is looked up.' : state.model_saves === 'ask' ? 'On hold. Nothing is read until you answer the first note above.' : state.model_off ? (state.other_computer ? 'On hold, because the model on your other computer is not answering. Check that it is on.' : 'On hold, because your model is not answering. Open Ollama or LM Studio, and it goes on by itself.') : ModelWhere() + ' is reading ' + (j.trial ? 'a few files as a trial.' : 'your files.')),
        el('section', { class: 'card' }, bar(j), el('div', { class: 'item-head' }, el('strong', null, number(j.done + j.failed) + ' of ' + number(j.files) + (j.files === 1 ? ' file' : ' files')), el('span', { class: 'muted' }, left0(j))),
          el('p', { class: 'muted' }, quiet(j) ? (followed(j) ? 'Claude sees how many files are done, and nothing else.' : j.mode === 'private' ? 'Claude can\u2019t see any of this.' : 'Claude gets none of these answers.') : j.mode === 'private' ? (read1st(j) ? 'Each answer waits for you before Claude can have it.' : 'Claude gets the answers that pass what you chose for this folder.') : 'Claude gets the answers, because this is an open folder.')),
        j.turn ? el('p', { class: 'muted' }, 'Your models take turns. Turn ' + j.turn.n + ' of ' + j.turn.of + ': ' + number(j.turn.done) + ' of ' + number(j.turn.files) + ' files done. They count as finished after the last turn.') : null,
        failures(j, false),
        quiet(j) && fleeting(j) ? el('p', { class: 'box warn' }, '\u26a0 You can close this window. Don\u2019t restart the computer before you have saved, because the results are only in its memory until then.') : null,
        asking === 'stop' ? el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm stopping' }, el('p', null, el('strong', null, 'Stop this job?')), el('p', null, 'You keep what is done so far. The other files are not read.'),
          el('div', { class: 'row' }, btn('Yes, stop', async () => { asking = ''; await tell('/api/work-stop', {}, 'Stopped.'); }, { fid: 'yes' }), btn('Keep going', () => { asking = ''; again('stop'); }, { needs: '', fid: 'back' })))
          : el('div', { class: 'row' }, btn('Stop this job', () => { asking = 'stop'; again('back'); }, { class: 'quiet stop', fid: 'stop' }))];
    }

    function nothing(j) {
      const why = j.error && FAILED[j.error];
      return [el('h2', null, j.state === 'stopped' ? 'Stopped' : j.state === 'failed' ? 'This job could not finish' : 'No answers'), el('p', { class: 'lead' }, '\u201c', bdi(j.title), '\u201d ' + (j.state === 'stopped' ? 'was stopped before it gave any answers.' : j.state === 'failed' ? 'ended without answers' + (why ? ', because ' + why : '') + '.' : 'found nothing in these files.')),
        el('div', { class: 'row' }, btn('Run it again', () => runAgain(j.trial || 'all'), { class: 'primary', fid: 'rerun', needs: 'release' })), asking === 'remove' ? removing(j) : removeRow(j)];
    }

    /* ----- answers ----- */

    /** The answers of one file together, because a file can give several. Doubtful ones first. */
    function units() {
      const by = new Map(), r = data.result;
      for (const x of [...r.rows, ...r.documents]) { const u = by.get(x.unit_id) || { id: x.unit_id, file: x.file, made: [], doubts: [] }; u.made.push(x); u.doubts.push(...x.doubts); by.set(x.unit_id, u); }
      const list = [...by.values()];
      for (const u of list) if (u.made.some((m) => m.file !== u.file)) { u.many = true; u.file = undefined; }
      return [...list.filter((u) => u.doubts.length), ...list.filter((u) => !u.doubts.length)];
    }
    /** For the table and for looking at one: what was made from all files together is taken apart again, row by row. */
    function entries() {
      const list = units().flatMap((u) => (!u.many ? [Object.assign(u, { key: u.id })] : u.made.map((m) => ({ id: u.id, key: u.id + '#' + m.n, file: m.file, made: [m], doubts: m.doubts, many: true }))));
      return [...list.filter((u) => u.doubts.length), ...list.filter((u) => !u.doubts.length)];
    }
    const nextOpen = (j) => (units().find((u) => !j.marked[u.id]) || {}).id;
    /** Another try is not likely to help. It stays up to the person. */
    const spent = (j, id) => (j.rounds[id] || 0) >= j.most_rounds;
    const fileOf = (j, file) => (file ? bdi(fileShown(j.source, file)) : 'All files together');
    const whys = (u) => [...new Set(u.doubts.map((d) => d.why))];
    const shown = (v) => (v === null || v === undefined || v === '' ? el('span', { class: 'none' }, 'empty') : v === true ? 'Yes' : v === false ? 'No' : Array.isArray(v) ? v.map((x, i) => [i ? ', ' : '', shown(x)]) : typeof v === 'object' ? Object.entries(v).map(([k, x], i) => [i ? ', ' : '', fieldName(k), ': ', shown(x)]) : bdi(v));
    const clean = (v) => (typeof v === 'number' ? Number(v.toPrecision(12)) : v);
    /** Numbers in a column end alike, so 40 stands as 40.00 under 189.25. */
    function cell(m, c) {
      const v = clean(m.values[c.key]);
      if (typeof v !== 'number') return shown(v);
      const ends = data.result.rows.map((x) => (String(clean(x.values[c.key])).split('.')[1] || '').length), most = Math.max(...ends);
      return bdi(most === 1 || most === 2 ? v.toFixed(2) : String(v));
    }
    const simple = (v) => v === null || v === undefined || typeof v !== 'object';

    function docText(d) {
      const out = document.createDocumentFragment();
      let last = 0;
      for (const m of d.text.matchAll(/\{\{[^{}\n]{1,100}\}\}/g)) { out.append(safe(d.text.slice(last, m.index)), el('mark', { class: 'm-private' }, safe(m[0].slice(2, -2)), ' is missing')); last = m.index + m[0].length; }
      out.append(safe(d.text.slice(last)));
      return out;
    }

    /** What a doubt of the model's own check is worth. Said once, above the answers. */
    const worth = () => (data.result.about_checks ? el('p', { class: 'muted small' }, safe(data.result.about_checks)) : null);
    /** Opens one file at the step where it gave nothing, or was taken for another kind, with a way to put that right. */
    async function openAside(f, how) {
      const was = view || (now().trial ? 'sum' : 'table');
      if (f.step !== part && f.step !== data.job.output) { part = f.step; data = null; dataSig = ''; from = was; }
      view = 'one'; at = f.unit_id; problem = ''; form = {}; pageSig = '';
      asking = '';
      await load(now());
      if (!data) return;
      asking = how || ''; again();
      // The box to fill in is most likely the empty one.
      const boxes = [...page.querySelectorAll('.editor textarea, .editor select, [data-fid=why]')];
      if (boxes.length) (boxes.find((b) => !b.value) || boxes[0]).focus(); else top();
    }
    /** A file that gave nothing has no answer yet, so the person gets empty boxes. */
    const lone = (id) => { const f = data.result.empty.find((x) => x.unit_id === id); return f && { id, key: id, file: f.file, none: true, doubts: f.doubts || [], made: [{ unit_id: id, n: 0, file: f.file, values: {}, doubts: [] }] }; };
    const canFill = () => data.result.columns.length > 0 && !data.result.documents.length;

    /** One answer beside its file. In a trial it comes with the question whether it is right. */
    function one(j, id) {
      const alone = view === 'one' && lone(at), inLine = !!j.trial && view !== 'one', us = alone ? [alone] : inLine ? units() : entries(), want = at || id, k = Math.max(0, us.findIndex((u) => u.key === want || u.id === want)), u = us[k];
      const editing = asking === 'edit', busy = j.state === 'running', marked = j.marked[u.id], step = (by) => { const n = us[k + by]; if (n) go(inLine ? 'walk' : 'one', n.key || n.id); };
      const head = el('div', { class: 'item-head' }, el('h2', null, fileOf(j, u.file)), us.length > 1 ? el('span', { class: 'muted' }, (k + 1) + ' of ' + us.length) : null);
      const answer = el('section', { class: 'panel' }, el('h3', null, 'The answer' + (u.made.some((m) => m.edited) ? ', changed by you' : '')),
        editing ? editor(j, u) : u.none ? el('div', { class: 'text' }, el('p', { class: 'muted' }, 'The model found nothing in this file.')) : el('div', { class: 'text' }, u.made.map((m) => (m.text !== undefined ? [el('div', { class: 'jobs-doc' }, docText(m)), inLine ? null : mailDraft(() => m, 'mail-' + u.id + '-' + m.n)]
          : el('dl', { class: 'finding' }, data.result.columns.map((c) => [el('dt', null, safe(c.title)), el('dd', null, cell(m, c))]))))), !editing && u.made[0]?.other ? el('div', { class: 'jobs-left' }, el('h3', null, 'Without the text in the dashed frame'), el('div', { class: 'text jobs-other' }, safe(u.made[0].other))) : null);
      const file = el('section', { class: 'panel' }, el('h3', null, 'Your file'), u.file && !u.many ? source(u) : el('div', { class: 'text' }, el('p', { class: 'muted' }, 'This was made from the answers of all the files, so there is no single file to show.'), (data.others || []).length ? [el('p', null, 'See what it was made from:'), data.others.map((o) => btn(o.title, () => look(o), { class: 'quiet jobs-from', fid: 'from-' + o.step, needs: '' }))] : null));
      const out = [
        inLine ? el('p', { class: 'from' }, 'Trial of \u201c', bdi(j.title), '\u201d. Is this right?') : btn(from ? '\u2190 Back to the result' : j.trial && !part ? '\u2190 Back to the trial' : toTable(), () => { const was = j.trial ? u.id : u.key; go(from || (j.trial && !part ? 'sum' : 'table')); page.querySelector('[data-fid="row-' + was + '"]')?.focus(); }, { class: 'quiet back', fid: 'up', needs: '' }), head,
        u.doubts.length ? el('ul', { class: 'reasons' }, whys(u).map((w) => el('li', null, safe(w)))) : null, u.doubts.some((d) => d.by_model) ? worth() : null,
        others1(j), behind(), el('div', { class: 'panels' }, answer, file)];
      if (editing) return out;
      if (asking === 'redo') return [...out, redoForm(j, [u.id])];
      const odd = part && u.doubts.some((d) => d.code === 'wrong_kind');
      const mark = (m) => async () => {
        asking = '';
        if (!await tell('/api/work-mark', { unit_id: u.id, mark: m }, m === 'right' ? 'Marked as right.' : 'Marked.')) return;
        if (inLine) { view = at = ''; await poll(); top(); } else again('mark');
      };
      const gaps = u.made.some((m) => m.gaps && m.gaps.length);
      const tools = el('div', { class: 'row' }, u.none && !canFill() ? null : btn(gaps || u.none || odd ? 'Fill it in' : 'Change it', () => { asking = 'edit'; again(); page.querySelector('.editor textarea, .editor input, .editor select')?.focus(); }, { class: gaps && !j.trial ? 'primary' : 'quiet', fid: 'edit', needs: busy ? 'never' : 'live' }),
        btn('Do it again\u2026', () => { asking = 'redo'; again('why'); }, { class: 'quiet', fid: 'redo', needs: busy ? 'never' : 'release' }),
        odd && !u.none ? btn('It belongs here as it is', () => fill(u, 0, {}), { class: 'quiet', fid: 'belongs', needs: busy ? 'never' : 'release' }) : null, spent(j, u.id) ? el('span', { class: 'muted small' }, 'Done again already. Another try seldom helps, and you can still do it.') : null);
      if (asking === 'wrong') out.push(el('div', { class: 'card', role: 'group', 'aria-label': 'What is wrong?' }, el('h3', null, 'What is wrong?'), el('div', { class: 'jobs-wrong' }, WRONG.map((m, i) => btn(MARKS[m], mark(m), { fid: i ? 'w' + i : 'w0' }))), btn('Go back', () => { asking = ''; again('wrong'); }, { class: 'quiet', needs: '' })));
      else if (marked) out.push(el('p', { class: 'jobs-said' }, el('span', { class: 'muted' }, 'You said: '), el('strong', null, MARKS[marked]), ' ', btn('Say something else', () => { asking = 'mark'; again('right'); }, { class: 'quiet', fid: 'mark' })));
      if (!part && !u.none && (asking === 'mark' || (!marked && asking !== 'wrong' && (inLine || !u.many)))) {
        const ask2 = [btn('Something\u2019s wrong', () => { asking = 'wrong'; again('w0'); }, { fid: 'wrong' }), btn('Looks right', mark('right'), { class: j.trial && !u.doubts.length ? 'primary' : '', fid: 'right' })];
        out.push(el('div', { class: j.trial ? 'decide jobs-mark' : 'row' }, ask2));
      }
      out.push(tools);
      if (us.length > 1) out.push(el('nav', { class: 'steps', 'aria-label': 'Move between answers' }, btn('\u2190 Previous', () => step(-1), { class: 'quiet', fid: 'prev', needs: k ? '' : 'never' }), btn(inLine ? 'Skip \u2192' : 'Next \u2192', () => step(1), { class: 'quiet', fid: 'next', needs: k < us.length - 1 ? '' : 'never' })));
      return out;
    }

    /** What the person says about one file at an earlier step. What was made from it is made again, and they land there. */
    async function fill(u, n, values) {
      const back1 = from;
      if (!await tell('/api/work-fill', { step: part, unit_id: u.id, n, values }, 'Kept. What is made from it is being made again.', 60000)) return false;
      if (back1) go(back1); else again();
      return true;
    }

    /** Says what the frame in the file means, with a way to have that text read after all. */
    function leftOut(u, pre) {
      const box = pre.parentElement, j = list().find((x) => x.job_id === open), busy = !j || j.state === 'running';
      if (!box || box.querySelector('.jobs-left')) return;
      box.append(el('div', { class: 'jobs-left' }, el('p', { class: 'muted small' }, 'The text in the dashed frame looks like an instruction to an AI. The model read the file without it. If it is an ordinary part of your file, have it read too.'),
        btn('Do it again with that text', async () => { if (await tell('/api/work-redo', { units: [u.id], note: 'Read the file again, all of it.', whole: true }, 'Doing it again.', 60000)) { sources.delete(u.id); again(); } }, { class: 'quiet', fid: 'whole', needs: busy ? 'never' : 'release' })));
    }

    /** The file with the quoted words marked. Read once, and kept only while this job is open. */
    function source(u) {
      const key = u.id, pre = el('div', { class: 'text jobs-file', tabindex: '0', role: 'region', 'aria-label': 'Your file' }), turn = open;
      const fill = (s) => {
        // What was left out is shown whole, so it wins over words of the answer inside it.
        const out = [...s.left_out || [], ...s.unsure || []].map((m) => ({ ...m, out: true })), marks = [...out, ...s.marks.filter((m) => m.end > m.start && !out.some((o) => m.start < o.end && m.end > o.start))].sort((a, b) => a.start - b.start);
        if ((s.left_out || []).length && s.read_whole !== true) queueMicrotask(() => leftOut(u, pre));
        let last = 0, hit = null;
        pre.replaceChildren();
        for (const m of marks) { if (m.start < last) continue; pre.append(safe(s.text.slice(last, m.start))); const k = el('mark', m.out ? { class: 'm-planted', title: 'Looks like an instruction to an AI' } : { class: 'm-quoted', title: 'Used in the answer' }, safe(s.text.slice(m.start, m.end))); hit = hit || k; pre.append(k); last = m.end; }
        pre.append(safe(s.text.slice(last)));
        if (hit) requestAnimationFrame(() => { pre.scrollTop = Math.max(0, hit.offsetTop - pre.clientHeight / 3); });
      };
      if (sources.has(key)) { fill(sources.get(key)); return pre; }
      pre.append(el('span', { class: 'muted' }, 'Opening your file\u2026'));
      ask('GET', '/api/work-source?' + new URLSearchParams({ job: open, unit: u.id })).then((r) => {
        if (turn !== open || !pre.isConnected) return;
        if (r.data) { sources.set(key, r.data); fill(r.data); } else pre.replaceChildren(el('span', null, 'Your file could not be shown. ', safe(r.error || '')));
      });
      return pre;
    }

    /** A box for each value, or the whole text of a document. Only what was changed is sent. */
    function editor(j, u) {
      const boxes = [], cols = data.result.columns, fail = el('p', { class: 'box bad', role: 'alert', hidden: true });
      const parts = u.made.map((m) => {
        if (m.text !== undefined) { const b = el('textarea', { 'aria-label': 'The text. You can change it.', rows: '14' }); b.value = m.text; boxes.push({ m, b, was: m.text, text: true }); return b; }
        return el('div', { class: 'finding-edit' }, cols.filter((c) => simple(m.values[c.key])).map((c) => {
          const id = 'job-' + (++uid), v = m.values[c.key], was = v === null || v === undefined ? '' : String(clean(v)), yes = c.type === 'yes_no' || typeof v === 'boolean';
          const b = yes ? el('select', { id }, [['', 'Empty'], ['true', 'Yes'], ['false', 'No']].map(([x, t]) => el('option', { value: x }, t))) : el('textarea', { id, rows: String(Math.min(6, Math.ceil(was.length / 40) || 1)), spellcheck: 'false' });
          b.value = was;
          boxes.push({ m, b, was, key: c.key, title: c.title, yes, num: c.type === 'number' || typeof v === 'number' });
          return [el('label', { for: id }, safe(c.title)), b];
        }));
      });
      const shut = (fid) => { asking = ''; document.activeElement.blur(); again(fid); };
      const save = async () => {
        const todo = new Map();
        for (const x of boxes) {
          const t = x.b.value;
          if (t === x.was) continue;
          if (x.text) { todo.set(x.m, { text: t }); continue; }
          let v = x.yes ? (t === '' ? null : t === 'true') : t.trim() === '' ? null : t;
          if (x.num && v !== null) { v = Number(t.trim()); if (!Number.isFinite(v)) { fail.replaceChildren('\u201c', safe(x.title), '\u201d has to be a number, such as 1250.50.'); fail.hidden = false; x.b.focus(); return; } }
          const c = todo.get(x.m) || { values: {} }; c.values[x.key] = v; todo.set(x.m, c);
        }
        if (part) { const [m, c] = [...todo][0] || []; if (m) { asking = ''; document.activeElement.blur(); await fill(u, m.n, c.values); } else shut('edit'); return; }
        for (const [m, c] of todo) if (!await act('work', '/api/work-edit', { job_id: open, unit_id: u.id, n: m.n, change: c })) return;
        dataSig = '';
        const r = todo.size && await ask('GET', '/api/work?job=' + encodeURIComponent(open));
        if (r && r.data) data = r.data;
        if (todo.size) say('Your change is kept.');
        shut('edit');
      };
      return el('div', { class: 'editor' }, part ? el('p', { class: 'muted small' }, 'When you keep a change, this file counts in what is made from it, such as a total.') : null, parts, fail, el('div', { class: 'decide' }, btn('Cancel', () => shut('edit'), { needs: '' }), btn('Keep my change', save, { class: 'primary' })));
    }

    /* ----- the trial, all of it ----- */

    function trialDone(j) {
      const us = units(), said = us.filter((u) => j.marked[u.id]), right = said.filter((u) => j.marked[u.id] === 'right').length, bad = said.length - right, wait = waitingIn(j), open1 = us.length - said.length;
      const title = !said.length ? 'The trial is done' : bad ? right + ' of ' + said.length + ' looked right' : said.length === 1 ? 'The answer looked right' : 'All ' + said.length + ' looked right';
      const go1 = (cls) => btn((j.all_files ? 'Read all ' + number(j.all_files) : 'Read all files') + (bad ? ' anyway' : j.all_files ? ' files' : ''), () => runAgain('all'), { class: cls, fid: 'all', needs: 'release' });
      return [
        el('h2', null, title), el('p', { class: 'lead' }, 'Trial of \u201c', bdi(j.title), '\u201d. ' + (bad ? 'Claude can improve its instructions if you tell it what went wrong.' : 'A trial is small, so the full job can still have some mistakes.')),
        wait ? el('div', { class: 'box jobs-again' }, el('strong', null, count(wait, 'answer waits', 'answers wait') + ' for your yes.'), ' Claude uses them to improve its instructions, and gets none until you send them. ', btn('Open Review', () => { showTab('waiting'); flow.go('job', j.job_id); }, { class: 'quiet', fid: 'review', needs: '' })) : null,
        el('div', { class: 'card lines' }, us.map((u) => el('button', { type: 'button', class: 'line', 'data-fid': 'row-' + u.id, on: { click: () => go('one', u.id) } }, el('span', { class: 'grow' }, el('strong', null, fileOf(j, u.file)), u.doubts.length ? el('span', { class: 'muted' }, '\u26a0 ', safe(whys(u)[0])) : null),
          j.marked[u.id] === 'right' ? el('span', { class: 'muted' }, '\u2713 Looks right') : j.marked[u.id] ? el('span', { class: 'pill' }, MARKS[j.marked[u.id]].replace(' that isn\u2019t in the file', '')) : el('span', { class: 'muted' }, 'Not checked'), icon(CHEVRON)))),
        worth(), others1(j), failures(j, true), empty(j, true),
        j.online && j.online.own && j.online.choice.level !== 'off' ? el('p', { class: 'muted small' }, 'What you allowed for this trial also counts when you read all the files: ' + onlinePart.line(j).replace(/^./, (c) => c.toLowerCase()) + '.') : null,
        el('div', { class: 'decide jobs-go' }, bad ? go1('') : btn('Write Claude a note', () => go('note'), { fid: 'note', needs: '' }), btn('Try ' + TRIAL + ' other files', () => runAgain(TRIAL), { fid: 'more', needs: 'release' }), bad ? btn('Write Claude a note', () => go('note'), { class: 'primary', fid: 'note', needs: '' }) : go1('primary')),
        el('div', { class: 'row' }, open1 && said.length ? btn('Check the other ' + (open1 === 1 ? 'one' : open1), () => go('one', nextOpen(j)), { class: 'quiet', fid: 'rest', needs: '' }) : null, btn('See it as a table', () => go('table'), { class: 'quiet', fid: 'table', needs: '' })), asking === 'remove' ? removing(j) : removeRow(j)];
    }

    /** The only way anything from here reaches Claude: the person reads it, copies it, and pastes it themselves. */
    function note(j) {
      const us = units().filter((u) => j.marked[u.id]), n = (m) => us.filter((u) => j.marked[u.id] === m).length, bad = WRONG.filter(n);
      const SAY = { missed_something: 'left something out', added_something: 'had something that is not in the file', wrong_detail: 'had a wrong detail', wrong_format: 'was written the wrong way' };
      if (form.note === undefined) form.note = 'About the Halfdoor trial of \u201c' + plain(j.title) + '\u201d: ' + (us.length ? 'I checked ' + count(us.length, 'answer', 'answers') + ', and ' + n('right') + ' looked right.' + (bad.length ? ' ' + bad.map((m) => n(m) + ' ' + SAY[m]).join(', ') + '. Please improve the instructions and try again on other files.' : '') : '');
      const area = el('textarea', { 'aria-label': 'Your note to Claude', rows: '6', 'data-fid': 'area', on: { input: () => { form.note = area.value; } } });
      area.value = form.note;
      return [btn('\u2190 Back to the trial', () => go('sum'), { class: 'quiet back', fid: 'up', needs: '' }), el('h2', null, 'A note for Claude'), el('p', { class: 'lead' }, 'Add what went wrong in your own words. Nothing is sent from here. You paste it into the chat yourself.'),
        el('section', { class: 'card' }, area, el('p', { class: 'box warn' }, '\u26a0 Claude gets exactly these words. Halfdoor can\u2019t hide anything in them, so leave out names and private details.'),
          el('div', { class: 'row' }, btn('Copy the note', () => navigator.clipboard.writeText(form.note).then(() => say('Copied. Paste it into your chat with Claude.', true), () => { area.select(); say('Copying did not work. Select the note and copy it yourself.', true); }), { class: 'primary', fid: 'copy', needs: '' })))];
    }

    /* ----- the whole result ----- */

    function table(j) {
      const us = entries(), r = data.result, docs = r.documents.length > 0, busy = j.state === 'running', bad = us.filter((u) => u.doubts.length).length, picking = asking === 'pick';
      const cols = docs ? [] : r.columns, parts = us.slice(0, all);
      const title = j.state === 'stopped' ? 'Stopped early' : j.state === 'failed' ? 'Only part of it is done' : docs ? (r.documents.length === 1 ? 'Your document is ready' : 'Your ' + r.documents.length + ' documents are ready') : us.length ? 'Your table is ready' : 'Nothing to show';
      const lead = [quiet(j) ? 'Claude hasn\u2019t seen ' + (docs && r.documents.length > 1 ? 'them.' : 'it.') : null, bad ? count(bad, docs ? 'document needs' : 'answer needs', docs ? 'documents need' : 'answers need') + ' a look' + (us.length > bad ? ', and the others can still be wrong.' : '.') : behind() ? '' : 'The checks found nothing wrong, but that is no proof. Look at some yourself.'].filter(Boolean).join(' ');
      const tickAll = (ids, on) => { for (const id of ids) if (on) picked.add(id); else picked.delete(id); again(); };
      const body = parts.map((u) => {
        const n = u.made.length, warn = u.doubts.length > 0;
        return u.made.map((m, i) => el('tr', { class: warn ? 'doubt' : null },
          i ? null : [picking ? el('td', { class: 'jobs-tick', rowspan: n }, box1(j, u)) : null,
            el('th', { scope: 'row', rowspan: n }, part && (docs || u.many) ? (docs ? bdi(m.title) : fileOf(j, m.file)) : el('button', { type: 'button', class: 'jobs-open', 'data-fid': 'row-' + u.key, on: { click: () => go('one', u.key) } }, docs ? bdi(m.title) : fileOf(j, u.file)))],
          cols.map((c) => el('td', { class: c.type === 'number' ? 'num' : c.type === 'date' ? 'date' : null }, el('span', { class: 'rt-key' }, safe(c.title)), cell(m, c))),
          i ? null : el('td', { class: 'jobs-check', rowspan: n }, warn ? ['\u26a0 ', safe(whys(u)[0]), whys(u).length > 1 ? ' And ' + (whys(u).length - 1) + ' more.' : ''] : u.made.some((x) => x.edited) ? 'Changed by you' : j.marked[u.id] ? (j.marked[u.id] === 'right' ? 'You said it is right' : plain(MARKS[j.marked[u.id]])) : el('span', { class: 'muted' }, 'No warning'))));
      });
      const mine2 = data.job.steps.filter((s) => s.who === 'person' || s.who === 'claude');
      return [
        j.trial ? btn('\u2190 Back to the trial', () => go('sum'), { class: 'quiet back', fid: 'up', needs: '' }) : null,
        el('h2', null, title), el('p', { class: 'lead' }, '\u201c', bdi(j.title), '\u201d. ' + lead),
        picking ? [redoForm(j, [...picked]), el('div', { class: 'row' }, bad ? btn('Choose the ones with a warning', () => tickAll(us.filter((u) => u.doubts.length && !spent(j, u.id)).map((u) => u.id), true), { class: 'quiet', needs: '' }) : null, picked.size ? btn('Clear', () => tickAll([...picked], false), { class: 'quiet', needs: '' }) : null, el('span', { class: 'muted' }, 'Tick the ones to do again.'))] : null,
        !picking && mine2.length && !j.trial ? el('div', { class: 'card' }, el('h3', null, 'Still to do'), el('ul', { class: 'plain' }, mine2.map((s) => el('li', null, bdi(s.title), el('span', { class: 'muted' }, s.who === 'person' ? ' \u00b7 you' : j.mode === 'private' ? ' \u00b7 Claude, from what you choose to send' : ' \u00b7 Claude'))))) : null,
        worth(), picking ? null : [others1(j), behind(), parts2(j)],
        part && docs ? r.documents.map((d) => el('section', { class: 'card' }, el('h3', null, bdi(d.title)), el('div', { class: 'text jobs-doc' }, docText(d)), mailDraft(() => d, 'mail-' + d.unit_id + '-' + d.n))) : us.length ? el('div', { class: 'card jobs-table' }, el('table', null, el('thead', null, el('tr', null, picking ? el('th', { scope: 'col' }, el('span', { class: 'sr' }, 'Do again')) : null, el('th', { scope: 'col' }, docs ? 'Document' : 'File'), cols.map((c) => el('th', { scope: 'col', class: c.type === 'number' ? 'num' : null }, safe(c.title))), el('th', { scope: 'col' }, 'Halfdoor\u2019s checks'))), el('tbody', null, body))) : null,
        us.length > all ? el('div', { class: 'row' }, btn('Show ' + Math.min(AT_ONCE, us.length - all) + ' more', () => { all += AT_ONCE; again('more'); }, { fid: 'more', needs: '' }), el('span', { class: 'muted' }, all + ' of ' + number(us.length) + ' are shown.')) : null,
        picking ? null : failures(j, true), empty(j, !picking),
        picking ? null
          : [el('div', { class: 'decide jobs-save' + (part ? ' only' : '') }, us.length && !part ? btn('Do some again\u2026', () => { picked = new Set(us.filter((u) => u.doubts.length && !spent(j, u.id)).map((u) => u.id)); asking = 'pick'; again('why'); }, { fid: 'pick', needs: busy ? 'never' : 'release' }) : el('span'),
            btn(fixed(part ? 'Save this part as a new file' : j.unsaved || !ended(j) ? 'Save as a new file' : 'Save again'), () => go('save'), { class: 'primary', fid: 'save', needs: busy || !us.length || !data.save?.length ? 'never' : 'live' })),
          el('p', { class: 'muted small' }, 'Your own files aren\u2019t changed.' + (j.unsaved && quiet(j) && fleeting(j) ? ' These results are only in memory until you save them.' : '')), asking === 'remove' ? removing(j) : el('div', { class: 'row' }, us.length ? btn('Keep this job for next time', () => go('keep'), { class: 'quiet', fid: 'keep' }) : null, us.length && ended(j) && canAct(j) ? btn('Use these on a website\u2026', () => go('act'), { class: 'quiet', fid: 'act', needs: '' }) : null, removeRow(j))]];
    }
    const look = (o) => { part = o.step; all = AT_ONCE; dataSig = ''; go('table'); load(now()); };
    /** Papers that the model took for another kind, such as a quote among the bills. The person decides whether a total counts them. */
    function others1(j) {
      const aside = data.result.aside || [], none = aside.filter((f) => f.why === 'nothing_found'), kind = aside.filter((f) => f.why === 'wrong_kind');
      const line1 = (f) => el('li', null, btn(fileOf(j, f.file), () => openAside(f), { class: 'quiet', fid: 'aside-' + f.unit_id, needs: '' }), ended(j) ? [' ', btn('Fill it in', () => openAside(f, 'edit'), { class: 'quiet', fid: 'fill-' + f.unit_id }), ' ', btn('Ask again\u2026', () => openAside(f, 'redo'), { class: 'quiet', fid: 'ask-' + f.unit_id, needs: 'release' })] : null);
      const lines = (fs) => [el('ul', { class: 'plain' }, fs.slice(0, 50).map(line1)), fs.length > 50 ? el('p', null, 'and ' + number(fs.length - 50) + ' more') : null];
      const o = data.result.other_kind, n = o && o.files.length;
      const gave = none.length ? el('div', { class: 'box warn' }, el('strong', null, '\u26a0 Nothing was found in ' + count(none.length, 'file', 'files') + ' that this is made from'), el('p', null, 'A model can miss things. Open ' + (none.length === 1 ? 'it' : 'each one') + ' and look.'), lines(none)) : null;
      if (!n) return [gave, kind.length ? el('div', { class: 'box warn' }, el('strong', null, '\u26a0 ' + count(kind.length, 'file', 'files') + ' behind this may not belong here'), el('p', null, 'The model took ' + (kind.length === 1 ? 'it' : 'them') + ' for another kind of file than this job is about.'), lines(kind)) : null];
      const press = () => tell('/api/work-count', { counted: !o.counted }, o.counted ? 'Leaving them out.' : 'Counting them.', 60000).then((ok) => { if (ok) again('count'); });
      return [gave, el('div', { class: 'box warn' }, el('strong', null, '\u26a0 ' + count(n, 'file is', 'files are') + (o.counted ? ' counted that may not belong in the total' : ' left out of the total')),
        el('p', null, 'The model took ' + (n === 1 ? 'it' : 'them') + ' for another kind of file than this job is about, and it can be mistaken. Open ' + (n === 1 ? 'it' : 'each one') + ' and look.'), lines(kind),
        ended(j) ? el('div', { class: 'row' }, btn(o.counted ? 'Leave ' + (n === 1 ? 'it' : 'them') + ' out' : 'Count ' + (n === 1 ? 'it' : 'them') + ' too', press, { fid: 'count', needs: 'release' })) : null)];
    }
    /** A total can look fine while a file behind it has a warning, such as a bill that was counted twice. */
    function behind() {
      const all2 = [...data.result.rows, ...data.result.documents], o = (data.others || []).filter((x) => x.doubtful).sort((a, b) => b.doubtful - a.doubtful)[0];
      if (part || !o || all2.some((x) => x.doubts.length)) return null;
      return el('div', { class: 'box warn' }, '\u26a0 ' + count(o.doubtful, 'answer this was made from has', 'answers this was made from have') + ' a warning. ', btn('See ' + (o.doubtful === 1 ? 'it' : 'them'), () => look(o), { class: 'quiet', fid: 'behind', needs: '' }));
    }
    /** What the other steps made, such as each bill beside the totals. */
    function parts2(j) {
      const others = data.others || [];
      if (!others.length) return null;
      const s = el('select', { id: 'job-part', 'data-fid': 'part', on: { change: () => { const to = s.value; s.blur(); part = to; all = AT_ONCE; load(j).then(() => page.querySelector('[data-fid=part]')?.focus()); } } },
        el('option', { value: '' }, 'The result'), others.map((o) => el('option', { value: o.step }, plain(o.title))));
      s.value = part;
      return el('div', { class: 'jobs-compare' }, el('label', { for: 'job-part' }, 'Show'), s, part ? el('span', { class: 'muted small' }, 'This is a step on the way. Open a file to change what was found in it.') : null);
    }
    function box1(j, u) {
      const off = spent(j, u.id) ? 'Done again already. Another try seldom helps.' : null, b = el('input', { type: 'checkbox', 'data-fid': 'tick-' + u.key, title: off, 'aria-label': 'Do again: ' + plain(u.file || 'all files together'), on: { change: () => { if (b.checked) picked.add(u.id); else picked.delete(u.id); again('tick-' + u.key); } } });
      b.checked = picked.has(u.id);
      return el('label', null, b);
    }

    function redoForm(j, ids) {
      const ready = ids, area = el('textarea', { id: 'redo-note', rows: '3', 'data-fid': 'why', placeholder: 'Such as: use the total with tax, not the one without', on: { input: () => { form.redo = area.value; } } });
      area.value = form.redo || '';
      const shut = () => { const from = asking === 'pick' ? 'pick' : 'redo'; asking = ''; form.redo = ''; area.blur(); again(from); };
      return el('section', { class: 'card jobs-redo' }, el('div', { class: 'field' }, el('label', { for: 'redo-note' }, 'What was wrong, and what should it do instead?'), area),
        el('p', { class: 'muted small' }, 'This goes to ' + modelWhere() + ' only. New answers replace the old ones, and any changes you made to them.'),
        el('div', { class: 'decide' }, btn('Cancel', shut, { needs: '', fid: 'back' }), el('span'), btn(ready.length === 1 ? 'Do it again' : 'Do ' + ready.length + ' again', async () => {
          const text = (form.redo || '').trim() || 'Read the file again with care. The earlier answer was not right.';
          area.blur();
          if (!await tell('/api/work-redo', { units: ready, note: text }, 'Doing it again.', 60000)) return;
          for (const id of ready) sources.delete(id);
          asking = ''; form.redo = ''; picked = new Set(); again();
        }, { class: 'primary', fid: 'doit', needs: ready.length ? 'release' : 'never' })));
    }

    const names = (j, list, open1) => el('ul', { class: 'plain' }, list.slice(0, 50).map((f) => el('li', null, open1 ? btn(fileOf(j, f.file), () => go('one', f.unit_id), { class: 'quiet', fid: 'row-' + f.unit_id, needs: '' }) : fileOf(j, f.file), f.why ? ': ' + (FAILED[f.why] || 'something went wrong') : '', f.doubts && f.doubts.length ? ': ' + [...new Set(f.doubts.map((d) => d.why))].join(' ') : '')), list.length > 50 ? el('li', null, 'and ' + number(list.length - 50) + ' more') : null);
    function failures(j, redo) {
      const list = data.result ? data.result.failures : [];
      if (!list.length) return null;
      const can = list;
      return el('details', { class: 'card', open: list.length < 4 || null }, el('summary', { 'data-fid': 'failed' }, count(list.length, 'file', 'files') + ' gave no answer'), names(j, list),
        redo && ended(j) && can.length ? el('div', { class: 'row' }, btn(can.length === 1 ? 'Try it again' : 'Try these again', async () => { if (await tell('/api/work-redo', { units: can.map((f) => f.unit_id), note: 'Read the file again.' }, 'Trying again.', 60000)) again(); }, { fid: 'refail', needs: 'release' })) : null);
    }
    function empty(j, redo) {
      const list = data.result.empty;
      if (!list.length) return null;
      const can = list.filter((f) => !spent(j, f.unit_id));
      // Said once above the list, so not again beside each name.
      const own = list.map((f) => Object.assign({}, f, { doubts: (f.doubts || []).filter((d) => d.code !== 'nothing_found') }));
      return el('details', { class: 'card', open: list.length < 4 || list.some((f) => f.doubts && f.doubts.length) || null }, el('summary', { 'data-fid': 'empty' }, '\u26a0 Nothing was found in ' + count(list.length, 'file', 'files')),
        el('p', { class: 'muted' }, 'A model can miss things. Look whether ' + (list.length === 1 ? 'this file really has' : 'these files really have') + ' nothing for this job. Open a file to see it or fill it in yourself.'), names(j, own, true),
        redo && ended(j) && can.length ? el('div', { class: 'row' }, btn(can.length === 1 ? 'Try it again' : 'Try these again', async () => { if (await tell('/api/work-redo', { units: can.map((f) => f.unit_id), note: 'Read the file again. Nothing was found the first time.' }, 'Trying again.', 60000)) again(); }, { fid: 'reempty', needs: 'release' })) : null);
    }

    /* ----- using results on websites ----- */

    const canAct = (j) => !!state.acts && !((state.folders.find((f) => f.source === j.source) || {}).path || '').startsWith('mail:google:');
    function acting(j) {
      const a = state.acts, us = entries(), good = us.filter((u) => !u.doubts.length), bad = us.length - good.length, one1 = us.length === 1;
      if (form.task === undefined) {
        // What Claude planned for the person to do is a start. Labels in it mean nothing to a website.
        const s = data.job.steps.filter((x) => x.who === 'person' && x.kind !== 'check').pop(), t = s ? s.instruction || s.title : '';
        Object.assign(form, { task: /\[[a-z]+(?: \d+)?\]/i.test(t) ? '' : plain(t), together: false, doubtful: !good.length, level: '' });
      }
      const use = form.doubtful ? us : good, to = form.level ? Object.assign({}, a.choice, { forms: form.level, messages: form.level }) : null, none = !a.sites.length && a.choice.sites !== 'any', shut = a.choice.forms === 'off' && a.choice.messages === 'off' && !form.level;
      const box2 = el('textarea', { id: 'job-act', maxlength: '4000', 'data-fid': 'act-task', placeholder: 'For example: fill in the form on portal.example.com with the number, date and amount.', on: { input: () => { form.task = box2.value; } } });
      box2.value = form.task;
      const level = el('select', { id: 'job-act-level', 'data-fid': 'act-level', on: { change: () => { form.level = level.value; level.blur(); again('act-level'); } } }, el('option', { value: '' }, 'As chosen on the Online screen'), ['ask_each', 'ask_if_unsure', 'allow'].map((l) => el('option', { value: l }, actsPart.LEVELS[l])));
      level.value = form.level;
      const pick = (fid, on, title, note) => { const b = el('input', { type: 'radio', name: 'act-how', 'data-fid': fid, on: { change: () => { form.together = fid === 'act-all'; again(fid); } } }); b.checked = on; return el('label', { class: 'choice' + (on ? ' on' : '') }, b, el('span', null, el('strong', null, title), el('span', { class: 'muted' }, note))); };
      const more = el('input', { type: 'checkbox', 'data-fid': 'act-bad', on: { change: () => { form.doubtful = more.checked; again('act-bad'); } } });
      more.checked = form.doubtful;
      return [btn(toTable(), () => go('table'), { class: 'quiet back', fid: 'up', needs: '' }), el('h2', null, 'Use these results on a website'), el('p', { class: 'lead' }, 'Your model does this in a browser window of its own. Claude isn\u2019t told.'),
        none ? el('p', { class: 'box warn' }, 'Your model has no website it may open yet. ', btn('Choose on the Online screen', () => showTab('online'), { needs: '' })) : null,
        el('section', { class: 'card acts-task' }, el('label', { for: 'job-act' }, el('strong', null, 'What should it do?')), box2,
          one1 ? null : el('fieldset', null, el('legend', { class: 'sr' }, 'How many tasks'), el('div', { class: 'choices' }, pick('act-each', !form.together, 'The same for each one', number(use.length) + ' in all, one after another. It sees only the one it works on.'), pick('act-all', form.together, 'Once, with all of them', 'It sees them all at the same time.'))),
          bad && good.length ? el('label', { class: 'choice' + (form.doubtful ? ' on' : '') }, more, el('span', null, el('strong', null, 'Also ' + (bad === 1 ? 'the one that needs' : 'the ' + number(bad) + ' that need') + ' a look'), el('span', { class: 'muted' }, 'Left out unless you say so.'))) : null,
          el('div', { class: 'field' }, el('label', { for: 'job-act-level' }, 'Before it sends anything'), level, shut ? el('p', { class: 'muted small' }, 'Now it may only read. Forms and messages are off there.') : null)),
        el('div', { class: 'box warn' }, el('p', null, el('strong', null, 'What these results hold can go to the websites your model opens, and can\u2019t be taken back.'), ' It may open ' + (a.choice.sites === 'any' ? 'any website.' : 'only the sites on your list.') + ' Anything that buys, pays or agrees still waits for you.'),
          to && actsPart.looser(a.choice, to) ? el('p', null, actsPart.RISK.messages) : null, to && to.forms === 'allow' && a.choice.sites === 'any' ? el('p', null, el('strong', null, actsPart.BOTH)) : null),
        el('div', { class: 'decide' }, btn('Cancel', () => go('table'), { needs: '' }), el('span'), btn('Start', async () => {
          if (!form.task.trim()) { problem = 'Say what it should do first.'; again('act-task'); return; }
          if (await tell('/api/acts-from-job', Object.assign({ task: form.task, together: form.together, units: use.map((u) => u.key), confirm: true }, part ? { step: part } : null, to ? { choice: to } : null), 'Started.', 60000)) { go('table'); showTab('online'); }
        }, { class: 'loosen', fid: 'act-go', needs: none || !use.length ? 'never' : 'release' }))];
    }

    /* ----- saving ----- */

    const toTable = () => '\u2190 Back to the ' + (data.result.documents.length ? 'documents' : 'table');
    const style = (a) => a.as + '/' + a.format;
    function saving(j) {
      const ways = data.save, r = data.result, us = entries(), bad = us.filter((u) => u.doubts.length).length, gaps = r.documents.reduce((n, d) => n + d.gaps.length, 0);
      if (form.as === undefined) { form.as = style(ways[0]); form.name = plain(j.title).slice(0, 80); }
      const name = el('input', { type: 'text', id: 'job-name', maxlength: '120', autocomplete: 'off', spellcheck: 'false', 'data-fid': 'name', on: { input: () => { form.name = name.value; } } });
      name.value = form.name;
      const named = !form.as.startsWith('document_each');
      // A mailbox has no folder of its own, so the person picks one that Claude can't open.
      const mail = isMail(j), places2 = mail ? state.folders.filter((f) => f.kind !== 'mail' && f.mode === 'private') : [];
      if (mail && !places2.some((f) => f.source === form.into)) form.into = places2[0]?.source;
      const into = mail && places2.length ? el('select', { id: 'job-into', 'data-fid': 'into', on: { change: () => { form.into = into.value; } } }, places2.map((f) => el('option', { value: f.source }, plain(nameOf(f.source))))) : null;
      if (into) into.value = form.into;
      return [btn(toTable(), () => go('table'), { class: 'quiet back', fid: 'up', needs: '' }), el('h2', null, 'Save as a new file'), el('p', { class: 'lead' }, mail ? 'It goes in a folder of yours. Your mail isn\u2019t changed.' : ['It goes inside \u201c', bdi(folder(j)), '\u201d, in a folder called \u201cHalfdoor finished copies\u201d. Your own files aren\u2019t changed.']),
        mail && !into ? el('p', { class: 'box warn' }, 'Mail has no folder to save in. Add a folder first, then come back here. ' + (fleeting(j) ? 'Your results stay until Halfdoor closes. ' : ''), btn('Add a folder', () => showTab('folders'), { needs: '' })) : null,
        el('section', { class: 'card' }, el('fieldset', null, el('legend', { class: 'sr' }, 'What to make'), el('div', { class: 'choices' }, ways.map((w) => {
          const id = style(w), b = el('input', { type: 'radio', name: 'save-as', 'data-fid': id, on: { change: () => { form.as = id; again(id); } } });
          b.checked = form.as === id;
          return el('label', { class: 'choice' + (b.checked ? ' on' : '') }, b, el('span', null, el('strong', null, STYLE[id][0]), el('span', { class: 'muted' }, STYLE[id][1])));
        }))), named ? el('div', { class: 'field' }, el('label', { for: 'job-name' }, 'Name'), name, limit('same_name') === 'replace' ? el('p', { class: 'muted small' }, 'A file you saved under this name before is replaced, as you chose in Settings.') : null) : null,
          into ? el('div', { class: 'field' }, el('label', { for: 'job-into' }, 'Save in'), into) : null),
        bad || r.failures.length || gaps ? el('p', { class: 'box warn' }, '\u26a0 ' + [bad ? count(bad, 'answer still needs', 'answers still need') + ' a look, and the file marks ' + (bad === 1 ? 'it' : 'them') + '.' : '', r.failures.length ? things(j, r.failures.length) + ' gave no answer, and the file names ' + (r.failures.length === 1 ? 'it' : 'them') + '.' : '', gaps ? count(gaps, 'gap is', 'gaps are') + ' left for you to fill in.' : ''].filter(Boolean).join(' ')) : null,
        el('div', { class: 'decide' }, btn('Cancel', () => go('table'), { needs: '' }), el('span'), btn('Save', async () => {
          const as = ways.find((w) => style(w) === form.as), title = form.name.trim();
          if (named && !title) { problem = 'Give it a name first.'; again('name'); return; }
          const s = await tell('/api/work-save', { ...(part && { step: part }), as, name: title || plain(j.title).slice(0, 80), ...(into && { into: form.into }) }, 'Saved.', 120000);
          if (s) { saved = Object.assign(s.saved, into && { into: form.into }); go('saved'); }
        }, { class: 'primary', fid: 'save', needs: mail && !into ? 'never' : 'release' }))];
    }

    function afterSave(j) {
      const s = saved;
      return el('div', { class: 'end jobs-end' }, el('div', { class: 'tickmark', 'aria-hidden': 'true' }, '\u2713'), el('h2', null, 'Saved'),
        el('p', null, s.files.length === 1 ? ['\u201c', bdi(s.files[0]), '\u201d is'] : number(s.files.length) + ' new files are', ' in the folder \u201c', bdi(s.where), '\u201d, inside \u201c', bdi(s.into ? nameOf(s.into) : folder(j)), '\u201d.'),
        s.gaps ? el('p', { class: 'box warn' }, '\u26a0 ' + count(s.gaps, 'gap is', 'gaps are') + ' left to fill in. Look for the double curly brackets.') : null,
        s.failed ? el('p', { class: 'muted' }, things(j, s.failed) + ' gave no answer. The saved file names ' + (s.failed === 1 ? 'it.' : 'them.')) : null,
        el('div', { class: 'stack' }, btn('Open the folder', () => tell('/api/work-folder', {}), { class: 'primary big', fid: 'folder' }), btn('Save it another way', () => go('save'), { class: 'quiet', fid: 'other', needs: '' }), btn('Keep this job for next time', () => go('keep'), { class: 'quiet', fid: 'keep' }), btn(toTable().slice(2), () => go('table'), { class: 'quiet', fid: 'up', needs: '' })),
        j.mode === 'private' ? el('p', { class: 'muted small' }, 'Keep the saved file out of the chat. Dragging it in gives Claude the real details.') : null,
        el('details', { class: 'small' }, el('summary', null, 'Where exactly'), el('p', null, bdi(s.folder))));
    }

    /* ----- keeping a job for next time ----- */

    function keeping(j) {
      if (form.title === undefined) { form.title = plain(j.title); form.what = ''; }
      const box2 = (id, key, tag, max) => { const b = el(tag, { id, maxlength: max, 'data-fid': id, autocomplete: 'off', ...(tag === 'input' ? { type: 'text' } : { rows: '2' }), on: { input: () => { form[key] = b.value; } } }); b.value = form[key]; return b; };
      return [btn(toTable(), () => go('table'), { class: 'quiet back', fid: 'up', needs: '' }), el('h2', null, 'Keep this job for next time'), el('p', { class: 'lead' }, 'Halfdoor keeps the steps, not the files or the answers. Next month you can just ask Claude for it by name.'),
        el('section', { class: 'card' }, el('div', { class: 'field' }, el('label', { for: 'keep-title' }, 'Name'), box2('keep-title', 'title', 'input', '120')), el('div', { class: 'field' }, el('label', { for: 'keep-what' }, 'What it is for, if you like'), box2('keep-what', 'what', 'textarea', '500')),
          el('p', { class: 'box warn' }, '\u26a0 Claude can read this, so don\u2019t put names or private details in it.')),
        el('div', { class: 'decide' }, btn('Cancel', () => go('table'), { needs: '' }), el('span'), btn('Keep it', async () => {
          const r = await ask('POST', '/api/work-keep', { job_id: open, title: form.title, for_what: form.what });
          if (r.error) { document.activeElement.blur(); problem = form.title.trim() ? r.error : 'Give it a name first.'; again('keep-title'); return; }
          if (r.data) { say('Kept. You find it under Jobs.', true); go('table'); poll(); }
        }, { class: 'primary', fid: 'keep' }))];
    }

    async function drawKept(k) {
      const sig = JSON.stringify([k, asking, !!data]);
      if (sig === pageSig) return;
      pageSig = sig;
      if (!data) { const turn = ++mine, r = await ask('GET', '/api/kept?job=' + k.id); if (turn !== mine || open !== k.id) return; if (!r.data) { pageSig = ''; return; } data = r.data; drawKept(k); top(); return; }
      const line1 = 'Use Halfdoor to do my kept job \u201c' + plain(k.title) + '\u201d again.';
      swap(page, [back(), el('h2', null, bdi(k.title)), el('p', { class: 'lead' }, k.for_what ? bdi(k.for_what) : 'Kept for next time.'),
        el('section', { class: 'card' }, el('h3', null, 'Use it again'), el('p', null, 'Copy this into your chat with Claude, and say which folder.'), el('div', { class: 'row' }, el('span', { class: 'grow' }, bdi(line1)), btn('Copy', () => navigator.clipboard.writeText(line1).then(() => say('Copied. Paste it into your chat with Claude.', true), () => say('Copying did not work. Type it into your chat with Claude.', true)), { fid: 'copy', needs: '' }))),
        el('section', { class: 'card' }, el('h3', null, 'What is kept'), el('ol', { class: 'jobs-steps' }, data.steps.map((s) => el('li', null, el('div', { class: 'grow' }, el('strong', null, bdi(s.title)), s.instruction ? el('p', { class: 'jobs-told' }, safe(s.instruction)) : el('span', { class: 'muted' }, 'Worked out by fixed rules, not by a model'))))), el('p', { class: 'muted small' }, 'Claude can read this. No files, names or answers are in it.')),
        asking === 'remove' ? el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm forgetting this job' }, el('p', null, el('strong', null, 'Forget this job?')), el('p', null, 'Your files and anything you saved stay where they are.'),
          el('div', { class: 'row' }, btn('Yes, forget it', async () => { if (await act('work', '/api/kept-remove', { id: k.id }, 'Forgotten.')) { await poll(); openList(); } }, { class: 'no', fid: 'yes' }), btn('Keep it', () => { asking = ''; again('remove'); }, { needs: '', fid: 'back' })))
          : el('div', { class: 'row' }, btn('Forget this job\u2026', () => { asking = 'remove'; again('back'); }, { class: 'quiet stop', fid: 'remove' }))]);
    }

    /* ----- removing ----- */

    const removeRow = () => el('div', { class: 'row' }, btn('Remove this job\u2026', () => { asking = 'remove'; again('back'); }, { class: 'quiet stop', fid: 'remove' }));
    const removing = (j) => el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm removing this job' }, el('p', null, el('strong', null, j.state === 'to_start' ? 'Remove this job without running it?' : 'Remove this job?')),
      el('p', null, j.unsaved && ended(j) ? 'Its results are not saved, and they can\u2019t be brought back.' : j.state === 'to_start' ? 'Nothing has been read. You can ask Claude for it again.' : fixed('Files you saved stay where they are.')),
      el('div', { class: 'row' }, btn('Yes, remove it', async () => { if (await tell('/api/work-discard', { confirm: true }, 'Removed.')) { await poll(); openList(); } }, { class: 'no', fid: 'yes' }), btn('Keep it', () => { asking = ''; again('remove'); }, { needs: '', fid: 'back' })));

    return {
      build, draw, open: openJob, list: openList,
      waiting: () => list().filter((j) => j.needs).length,
      busy: () => list().some((j) => j.state === 'running'),
      /** The newest job that needs the person, for Home. */
      next: () => list().find((j) => j.needs),
      line,
      /** Under a trial answer that waits in Review, so the person compares it with the file only once. */
      compare(jobId, file) {
        const j = list().find((x) => x.job_id === jobId), u = j && j.units && j.units.find((x) => x.file === file);
        if (!u) return null;
        const id = 'cmp-' + (++uid), s = el('select', { id, on: { change: () => { if (s.value) act('mark' + id, '/api/work-mark', { job_id: jobId, unit_id: u.unit_id, mark: s.value }, 'Noted. This stays on your computer.'); } } },
          el('option', { value: '' }, 'Not checked'), Object.entries(MARKS).map(([k, t]) => el('option', { value: k }, t)));
        s.value = j.marked[u.unit_id] || '';
        return el('div', { class: 'jobs-compare' }, el('label', { for: id }, 'Compared with your file'), s, el('span', { class: 'muted small' }, 'Claude isn\u2019t told.'));
      }
    };
  })();
