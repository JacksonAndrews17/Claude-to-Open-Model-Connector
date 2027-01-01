  /* ---------- the one-page record ---------- */

  const dayOf = (v) => new Date(v).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const option = (value, label) => el('option', { value }, plain(label));
  const field = (label, input) => el('label', null, label, input);
  const alertBox = () => el('p', { class: 'box warn', role: 'alert', hidden: true });
  function warn(box, message) { box.textContent = plain(message); box.hidden = !message; }

  // A GET for one of these sections. Returns null when it failed or no longer matters.
  async function askRecords(path, stale, failed) {
    const gen = generation;
    try {
      const data = await call('GET', path);
      return gen !== generation || stale() ? null : data;
    } catch (e) {
      if (gen !== generation || stale()) return null;
      if (e.status === 401) gate('expired'); else failed(e.status ? e.message : 'Could not reach the page\'s program. Try again.');
      return null;
    }
  }

  function recordSection() {
    const u = ui;
    const today = new Date(), before = new Date();
    before.setDate(before.getDate() - 30);
    const date = (v) => { const i = el('input', { type: 'date' }); i.value = ymd(v); return i; };
    const from = date(before), to = date(today);
    const folder = el('select', null, option('', 'All folders')), job = el('select', null, option('', 'All jobs'));
    const prepared = el('input', { type: 'text', maxlength: 100, autocomplete: 'off' });
    const note = el('input', { type: 'text', maxlength: 500, autocomplete: 'off' });
    const error = alertBox(), out = el('div');
    let seq = 0, extra = null, folderSig = '';

    // The record on screen always matches the choices above it.
    const drop = () => { seq++; extra = null; out.replaceChildren(); print.hidden = true; warn(error, ''); };
    const reset = () => { drop(); job.replaceChildren(option('', 'All jobs')); };
    const words = () => {
      if (!extra) return;
      for (const [node, label, input] of [[extra[0], 'Prepared for: ', prepared], [extra[1], 'Note: ', note]]) {
        node.replaceChildren(label, bdi(input.value.trim()));
        node.hidden = !input.value.trim();
      }
    };
    for (const i of [from, to, folder]) i.addEventListener('input', reset);
    job.addEventListener('input', drop);
    for (const i of [prepared, note]) i.addEventListener('input', words);

    const make = button('Make the record', async () => {
      drop();
      const at = (input, time) => new Date(input.value + 'T' + time);
      const a = at(from, '00:00:00.000'), b = at(to, '23:59:59.999');
      if (!(a <= b)) { warn(error, 'Choose a From date that is not after the To date.'); return; }
      const query = new URLSearchParams({ from: a.toISOString(), to: b.toISOString() });
      if (folder.value) query.set('source', folder.value);
      if (job.value) query.set('job', job.value);
      const mine = seq, jobName = job.value && job.selectedOptions[0].textContent;
      const data = await askRecords('/api/record?' + query, () => mine !== seq, (m) => warn(error, m));
      if (!data) return;
      if (!query.has('job')) job.replaceChildren(option('', 'All jobs'), ...data.jobs.map((j) => option(j.job_id, j.label || j.job_id)));
      extra = [el('p'), el('p')];
      out.replaceChildren(recordPage(data, extra, jobName));
      words();
      print.hidden = false;
      say('The record is ready below.');
    });
    const print = el('div', { class: 'row', hidden: true },
      button('Print or save as PDF', () => {
        const title = document.title;
        document.title = 'Halfdoor record ' + ymd(new Date());
        window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
        window.print();
      }, { needs: '' }),
      el('span', { class: 'muted' }, 'Read it before you share it. Job names were written by Claude and can mention other people or clients.'));

    u.fillFolders = () => {
      const sig = JSON.stringify(state.folders.map((f) => f.source));
      if (sig === folderSig) return;
      folderSig = sig;
      const chosen = folder.value;
      folder.replaceChildren(option('', 'All folders'), ...state.folders.map((f) => option(f.source, folderName(f))));
      folder.value = chosen;
      if (folder.value !== chosen) { folder.value = ''; reset(); }
    };
    u.dropRecord = drop;
    return el('details', { class: 'card section' }, el('summary', null, 'Make a one-page record to show someone'),
      el('p', { class: 'muted' }, 'A summary of what Claude received, to show a client or manager.'),
      el('div', { class: 'fields' }, field('From', from), field('To', to), field('Folder', folder), field('Job', job),
        field('Prepared for (optional)', prepared), field('Note (optional)', note)),
      el('div', { class: 'row' }, make), error, print, out);
  }

  function recordPage(d, extra, jobName) {
    const t = d.totals;
    const named = d.names && d.names.times > 0;
    const facts = (rows) => el('dl', { class: 'facts' }, rows.map(([k, v]) => [el('dt', null, k), el('dd', null, v)]));
    const kinds = {};
    for (const [marker, n] of Object.entries(d.markers)) {
      const kind = marker.replace(/^\[|\]$/g, '').replace(/ \d+$/, '');
      const name = kind === 'hidden' ? 'other words' : kind;
      kinds[name] = (kinds[name] || 0) + n;
    }
    const marked = Object.entries(kinds).filter((k) => k[1] > 0).map(([k, n]) => plain(k) + ' ' + n).join(', ');
    const columns = ['Job', 'Folder', 'Kind', 'When', 'Answers sent', 'Characters', 'Sent by you', 'Not sent'];
    const row = (cells) => el('tr', null, cells.map((c, i) => el('td', { 'data-h': columns[i] }, c)));
    const counts = (j) => [j.sent, j.chars, j.approved + j.edited, j.rejected + j.expired];
    const rows = d.jobs.slice(0, 12).map((j) => row([
      el('span', { class: 'clamp' }, bdi(j.label || j.job_id)), el('span', { class: 'clamp' }, bdi(nameOf(j.source))),
      el('span', { class: 'clamp' }, j.mode === 'open' ? 'Open: not reviewed' : LEVEL_NAME[j.level] || 'Private'), clock(j.first), ...counts(j)]));
    const more = d.jobs.slice(12);
    if (more.length) {
      const sum = more.map(counts).reduce((a, b) => a.map((n, i) => n + b[i]));
      rows.push(row([more.length === 1 ? '1 more job' : more.length + ' more jobs', '', '', '', ...sum]));
    }
    return el('article', { class: 'record' },
      el('h3', null, 'What Claude received through Halfdoor'), extra,
      facts([
        ['Period', dayOf(d.from) + ' to ' + dayOf(d.to)],
        ['Made', new Date(d.made_at).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })],
        ['Folder', d.source ? bdi(nameOf(d.source)) : 'All folders'],
        ['Job', d.job_id ? bdi(d.jobs[0]?.label || jobName || d.job_id) : 'All jobs'],
        ['Local model', d.models.length ? bdi(d.models.join(', ')) : 'Not recorded']]),
      d.jobs.length || named ? [
        t.bypassed > 0 ? el('p', { class: 'off' }, 'Released with protection off: ' + t.bypassed) : null,
        facts([
          ['Answers Claude received', t.sent + ', counting repeats'], ['Characters', t.chars],
          ['Sent by a person', t.approved], ['Edited, then sent', t.edited],
          ['Turned down or expired, so not sent', t.rejected + t.expired],
          ['Released by a rule without a person reading it', t.unseen], ['Pieces that failed', t.failed]]),
        named ? el('p', null, 'Lists of real names were shown ' + d.names.times + (d.names.times === 1 ? ' time' : ' times') + ', with ' + d.names.names + (d.names.names === 1 ? ' name' : ' names') + ' in all.') : null,
        marked ? el('p', null, 'Details replaced by a marker in the text: ' + marked) : null,
        rows.length ? el('table', null, el('thead', null, el('tr', null, columns.map((c) => el('th', { scope: 'col' }, c)))), el('tbody', null, rows)) : null
      ] : el('p', null, el('strong', null, 'Claude received nothing through Halfdoor in this period.')),
      el('h4', null, 'What this record does not say'),
      el('ul', null,
        el('li', null, 'It lists what was sent. It does not show that the text was safe to send. Hiding misses things.'),
        el('li', null, 'It covers only what went through Halfdoor, not files added to a chat or opened by Claude another way.'),
        el('li', null, 'Short status replies are not counted: progress, failures, and file names in open folders or of failed files.'),
        d.text_gone > 0 ? el('li', null, 'The exact text of ' + d.text_gone + (d.text_gone === 1 ? ' job' : ' jobs') + ' was deleted from this computer, so details replaced in it are not counted.') : null,
        d.names_gone_before ? el('li', null, 'Lists of names from before ' + dayOf(d.names_gone_before) + ' were deleted, so they are not counted.') : null));
  }

  /* ---------- deleting old records ---------- */

  const KINDS = { received: ['The exact text Claude received', 'text', 'texts'], results: ['Results from open folders', 'result', 'results'], receipts: ['Receipts', 'receipt', 'receipts'] };
  const howMany = (plan) => plan.kinds.reduce((n, k) => n + plan.counts[k], 0);
  const listed = (counts, kinds) => kinds.filter((k) => counts[k]).map((k) => counts[k] + ' ' + KINDS[k][counts[k] === 1 ? 1 : 2]).join(', ');

  function deleteSection() {
    const u = ui;
    const all = Object.keys(KINDS);
    let seq = 0, planSeq = 0, dirty = false, saved = null;
    const pick = (type, value, label, note) => {
      const input = el('input', { type, value, name: type === 'radio' ? 'delete-rule' : null });
      return { input, node: el('label', { class: 'pick' }, input, el('span', null, label, note ? el('span', { class: 'muted' }, note) : null)) };
    };
    const modes = [
      pick('radio', 'off', 'Never delete'),
      pick('radio', 'ask', 'Ask me first', 'When records get old, this page asks. Nothing goes until you say yes.'),
      pick('radio', 'auto', 'Delete automatically', 'Checked when Halfdoor starts and every hour while it runs.')];
    const kinds = all.map((k) => pick('checkbox', k, KINDS[k][0], k === 'receipts' ? 'Proof of who did what. Most people keep these.' : ''));
    const days = el('input', { id: 'keep-days', type: 'number', min: 1, max: 3650, step: 1, inputmode: 'numeric' });
    const news = el('div'), error = alertBox(), box = el('div');

    const close = () => { planSeq++; box.replaceChildren(); };
    const edited = () => { dirty = true; warn(error, ''); close(); };
    const chosen = () => kinds.filter((k) => k.input.checked).map((k) => k.input.value);
    const goodDays = () => { const n = Number(days.value); return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : null; };
    const wrong = (n, list) => (n === null ? 'Enter a whole number of days from 1 to 3650.' : list.length ? '' : 'Choose at least one kind of record.');

    async function load() {
      const mine = ++seq;
      const data = await askRecords('/api/records', () => mine !== seq, (m) => news.replaceChildren(el('p', { class: 'box bad' }, 'This could not be loaded. ', safe(m))));
      if (!data) return;
      saved = data.rule;
      if (!dirty) {
        for (const m of modes) m.input.checked = m.input.value === saved.mode;
        for (const k of kinds) k.input.checked = saved.kinds.includes(k.input.value);
        days.value = saved.keep_days;
      }
      const last = data.last;
      news.replaceChildren(...[
        data.broken ? el('p', { class: 'box bad' }, '\u26a0 Warning: the saved rule could not be read, so nothing is deleted until you choose again and press Save.') : null,
        last ? el('p', { class: 'muted' }, 'Last deleted: ' + clock(last.ts) + ', ' + (last.by === 'person' ? 'by you' : 'automatically') + ': ' + (listed(last.counts, all) || 'nothing') + '.') : null].filter(Boolean));
    }

    async function send(path, body, done) {
      if (!await act('records', path, body, done)) return false;
      u.dropRecord();
      loadReceived();
      load();
      return true;
    }

    function confirm(opener, title, plan, lines, yes, go) {
      const leave = () => { close(); opener.focus(); };
      const back = button('Go back', leave, { needs: '' });
      box.replaceChildren(el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm deleting records' },
        el('p', null, el('strong', null, title)),
        el('dl', { class: 'facts' }, plan.kinds.map((k) => [el('dt', null, KINDS[k][0]), el('dd', null, plan.counts[k])])),
        lines.map((l) => el('p', null, l)),
        el('div', { class: 'row' }, button(yes, () => { leave(); go(); }, { class: 'loosen' }), back)));
      applyEnabled();
      back.focus({ preventScroll: true });
      back.scrollIntoView({ block: 'nearest' });
    }

    const confirmDelete = (opener, plan, lines) => {
      const n = howMany(plan);
      confirm(opener, 'Delete these records now?', plan, [...lines, 'This cannot be undone.'], 'Yes, delete ' + n + (n === 1 ? ' record' : ' records'),
        () => send('/api/records-delete', { before: plan.before, kinds: plan.kinds, confirm: true }, 'Deleted.'));
    };

    async function plan(n, list) {
      close();
      const mine = planSeq;
      return askRecords('/api/records-plan?days=' + n + '&kinds=' + list.join(','), () => mine !== planSeq, (m) => warn(error, m));
    }

    const save = button('Save', async () => {
      warn(error, '');
      const mode = modes.find((m) => m.input.checked)?.input.value;
      const list = chosen();
      let n = goodDays();
      const problem = !mode ? 'Choose when old records go.' : mode === 'off' ? '' : wrong(n, list);
      if (problem) { warn(error, problem); return; }
      if (n === null) n = saved ? saved.keep_days : 30;
      const rule = (yes) => { dirty = false; send('/api/records-rule', { mode, keep_days: n, kinds: list, confirm: yes }, 'Saved.').then((ok) => { if (!ok) dirty = true; }); };
      if (mode !== 'auto') { close(); rule(false); return; }
      const found = await plan(n, list);
      if (!found) return;
      confirm(save, 'Delete old records automatically?', found,
        ['These are deleted now. Later, records older than ' + n + (n === 1 ? ' day' : ' days') + ' go without asking. This cannot be undone.'],
        'Yes, delete automatically', () => rule(true));
    }, { class: 'primary' });

    async function now(opener, n, list, lines) {
      warn(error, '');
      const problem = wrong(n, list);
      if (problem) { close(); warn(error, problem); return; }
      const found = await plan(n, list);
      if (!found) return;
      if (howMany(found)) confirmDelete(opener, found, lines);
      else box.replaceChildren(el('p', { class: 'box warn', role: 'status' }, 'There is nothing to delete.'));
    }
    const old = button('Delete old records now\u2026', () => now(old, goodDays(), chosen(), []));
    const every = button('Delete all records\u2026', () => now(every, 0, all, ['Jobs still running or waiting keep theirs.']));

    const form = el('div', { on: { input: edited, change: edited } },
      el('fieldset', null, el('legend', { class: 'q' }, 'When old records go'), modes.map((m) => m.node)),
      el('div', { class: 'row' }, el('label', { for: 'keep-days' }, 'Keep for (days)'), days,
        [7, 30, 90, 365].map((n) => { const b = button(String(n), () => { days.value = n; edited(); }, { needs: '' }); b.setAttribute('aria-label', 'Keep for ' + n + ' days'); return b; })),
      el('fieldset', null, el('legend', { class: 'q' }, 'What to delete'), kinds.map((k) => k.node)));
    const summary = el('summary', null, 'Delete old records');
    u.records = el('details', { class: 'card section' }, summary,
      el('p', null, 'Halfdoor keeps a copy of what Claude received until you delete it. Nothing is deleted unless you choose it here. Your own files are never touched.'),
      el('p', null, 'This deletes copies on this computer only. It does not delete anything from Claude, or from backups.'),
      el('p', null, 'The activity log stays. It holds job names, counts and times, never file contents.'),
      news, form, el('div', { class: 'row' }, save), el('div', { class: 'row' }, old, every), error, box);
    u.records.addEventListener('toggle', () => { if (u.records.open) load(); });
    u.loadRecords = load;
    u.decide = (due) => {
      u.records.open = true;
      warn(error, '');
      close();
      confirmDelete(summary, due, ['These are older than ' + dayOf(due.before) + '.']);
    };
    return u.records;
  }

  let dueSig = '';
  function renderDue() {
    const due = state.records_due;
    // The day, not the exact time, so a moving cut-off does not redraw the buttons every poll.
    const sig = due ? JSON.stringify([dayOf(due.before), due.kinds, due.counts]) : '';
    if (sig === dueSig) return;
    dueSig = sig;
    ui.due.replaceChildren(...(due ? [el('div', { class: 'banner' },
      el('span', null, 'Records older than ' + dayOf(due.before) + ' are ready to delete: ' + listed(due.counts, due.kinds) + '.'),
      button('Look and decide', () => { showTab('received'); ui.decide(state.records_due); }),
      button('Not now', () => act('later', '/api/records-later', {}, 'Halfdoor will ask again later.')))] : []));
  }
