  /* ---------- history: what Claude received ---------- */

  function historyScreen(u) {
    u.received = el('div');
    u.week = el('p', { class: 'lead' });
    u.find = el('input', { type: 'text', placeholder: 'Search', 'aria-label': 'Search the history', autocomplete: 'off', spellcheck: 'false', on: { input: () => drawHistory() } });
    u.only = el('select', { 'aria-label': 'Which folder', on: { change: () => drawHistory() } });
    u.panels.received.append(el('h2', null, 'History'), u.week,
      el('div', { class: 'row tools' }, u.find, u.only), u.received, onlinePart.history(), actsPart.history(), recordSection(), deleteSection());
  }

  let receivedSeq = 0, receivedList = [], openEntries = new Set();
  async function loadReceived() {
    const seq = ++receivedSeq;
    const gen = generation;
    if (!receivedList.length) ui.received.replaceChildren(el('p', { class: 'muted' }, 'Loading\u2026'));
    try {
      const data = await call('GET', '/api/received');
      if (gen !== generation || seq !== receivedSeq) return;
      receivedList = data.entries;
      drawHistory();
    } catch (e) {
      if (gen !== generation || seq !== receivedSeq) return;
      if (e.status === 401) { gate('expired'); return; }
      ui.received.replaceChildren(el('p', { class: 'box bad' }, 'This list could not be loaded. ', e.status ? safe(e.message) : '', ' '), button('Try again', loadReceived));
      applyEnabled();
    }
  }

  async function loadHistory() {
    loadReceived();
    if (ui.records.open) ui.loadRecords();
    const to = new Date(Date.now() + offset), from = new Date(to.getTime() - 7 * 864e5), gen = generation;
    const r = await ask('GET', '/api/record?' + new URLSearchParams({ from: from.toISOString(), to: to.toISOString() }));
    if (gen !== generation || !r.data) return;
    const t = r.data.totals, n = r.data.text_gone ? t.sent : r.data.different, no = t.rejected + t.expired;
    setText(ui.week, 'In the last 7 days, Claude received ' + (n === 1 ? '1 answer' : number(n) + ' answers') + (no ? ' and ' + number(no) + (no === 1 ? ' was' : ' were') + ' not sent' : '') + '.');
  }

  const dayName = (iso) => {
    const d = new Date(iso), days = Math.round((new Date(Date.now() + offset).setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5);
    return isNaN(d) ? 'Some time ago' : days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: days > 300 ? 'numeric' : undefined });
  };
  const timeOf = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  function drawHistory() {
    const sources = [...new Set(receivedList.map((h) => h.source).filter(Boolean))], chosen = ui.only.value;
    ui.only.replaceChildren(el('option', { value: '' }, 'All folders'), ...sources.map((s) => el('option', { value: s }, plain(nameOf(s)))));
    ui.only.value = sources.includes(chosen) ? chosen : '';
    const words = ui.find.value.trim().toLowerCase();
    const list = receivedList.filter((h) => (!ui.only.value || h.source === ui.only.value) && (!words || ((h.label || '') + ' ' + Object.values(h.names || {}).join(' ') + ' ' + JSON.stringify(h.results)).toLowerCase().includes(words)));
    ui.find.parentElement.hidden = !receivedList.length;
    if (!list.length) {
      ui.received.replaceChildren(el('div', { class: 'card' }, el('p', null, el('strong', null, receivedList.length ? 'Nothing matches.' : 'Claude has not received anything yet.')),
        receivedList.length ? '' : el('p', { class: 'muted' }, 'Every answer that goes to Claude is kept here, word for word, so you can always look it up. One you sent shows here once Claude has picked it up, which can take until you go back to the chat.')));
      return;
    }
    const days = [], seen = new Set(), again = new Set();
    for (const h of [...receivedList].reverse()) {
      const ids = h.job_id ? h.results.map((r) => h.job_id + '/' + r.item_id) : [];
      if (ids.length && ids.every((i) => seen.has(i))) again.add(h);
      for (const i of ids) seen.add(i);
    }
    for (const h of list) { const d = dayName(h.ts); if (days.at(-1)?.[0] !== d) days.push([d, []]); days.at(-1)[1].push(h); }
    ui.received.replaceChildren(...days.map(([d, rows]) => el('section', null, el('h3', { class: 'day' }, d), el('div', { class: 'card lines' }, rows.map((h) => historyRow(h, again.has(h)))))),
      receivedList.length >= 200 ? el('p', { class: 'muted' }, 'This shows the latest 200. Older ones are counted in the record below.') : '');
  }

  function historyRow(h, again) {
    const k = JSON.stringify([h.ts, h.job_id, h.chars]), n = h.results.length;
    const slot = el('div', { class: 'got' });
    const fill = () => { if (!slot.firstChild) slot.append(h.job_id ? jobTools(h) : '', el('p', { class: 'muted' }, h.job_id ? 'Claude received exactly this:' : 'Claude was shown these names:'), ...h.results.map((r, i) => gotOne(r, i, h)),
      h.stands_for ? el('div', null, el('p', { class: 'muted' }, 'Who and what the labels mean. Only you see this:'), standsFor(h.stands_for)) : ''); };
    const details = el('details', { class: 'line', on: { toggle: () => { if (details.open) { openEntries.add(k); fill(); } else openEntries.delete(k); } } },
      el('summary', null, el('span', { class: 'grow' }, el('strong', null, h.job_id ? bdi(h.label || 'A job') : 'Names of your folders and files'),
        el('span', { class: 'muted' }, [h.source ? [bdi(nameOf(h.source)), ' \u00b7 '] : null, h.job_id ? (n === 1 ? '1 answer' : n + ' answers') : 'In a list of folders', h.mode === 'open' ? ' \u00b7 open folder' : '', again ? ' \u00b7 the same again' : ''])),
        el('span', { class: 'muted' }, timeOf(h.ts))), slot);
    if (openEntries.has(k)) { details.open = true; fill(); }
    return details;
  }

  /** One answer, laid out the way it was when the person read it. Nothing from the file is left out. */
  function gotOne(r, i, h) {
    if (!r || typeof r !== 'object') return el('div', { class: 'text' }, safe(JSON.stringify(r)));
    if (Array.isArray(r.names) || r.folder_name !== undefined) {
      return el('div', { class: 'text' }, r.folder_name !== undefined ? [bdi(r.folder_name), '\n'] : null, (r.names || []).map((x, i) => [i ? '\n' : '', bdi(x)]));
    }
    const text = r.items ? JSON.stringify(r.items, null, 2) : String(r.text ?? '');
    // Claude may have got a stand-in such as file_012. The person sees their own name for the file while Halfdoor still knows it.
    const own = h.names && h.names[r.file], hidden = h.mode === 'private' && /^file_\d+$/.test(r.file) && own !== r.file;
    return el('div', null, el('p', { class: 'from' }, el('b', null, hidden && !own ? 'Answer ' + (i + 1) : bdi(fileShown(h.source, own || r.file))), r.part ? [', ', bdi(r.part)] : null,
      hidden ? el('span', { class: 'muted small' }, own ? ' \u00b7 Claude calls it ' + r.file : ' \u00b7 file name no longer known') : null,
      (h.unseen || []).includes(r.item_id) ? [' ', el('span', { class: 'pill' }, 'Sent without you reading it')] : null), el('div', { class: 'text' }, answerView({ text, structured: !!r.items })));
  }
