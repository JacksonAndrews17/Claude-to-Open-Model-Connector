  /* ---------- waiting ---------- */

  function renderJobs() {
    const seen = new Set();
    const nodes = [];
    const jobs = state.jobs.map((j) => {
      // Keep a card that is being edited, even if the server no longer lists it.
      const gone = [...cards.values()].filter((c) => c.jobId === j.job_id && c.edit && !j.items.some((i) => i.key === c.key));
      return { j, gone };
    });
    for (const [id, view] of jobViews) {
      if (state.jobs.some((j) => j.job_id === id)) continue;
      const gone = [...cards.values()].filter((c) => c.jobId === id && c.edit);
      if (gone.length) jobs.push({ j: Object.assign({}, view.job, { items: [], running: false }), gone });
    }
    const before = [...cards.values()].map((c) => c.node);
    const focused = document.activeElement;

    for (const { j, gone } of jobs) {
      if (!j.items.length && !gone.length && !j.running && !j.failures?.length) continue;
      let view = jobViews.get(j.job_id);
      if (!view) {
        view = { head: el('div'), items: el('div'), actions: el('div'), confirming: false, headSig: '', actionSig: '' };
        view.node = el('article', { class: 'job' }, view.head, view.items, view.actions);
        jobViews.set(j.job_id, view);
      }
      view.job = j;
      nodes.push(view.node);
      renderJobHead(view, j);
      const itemNodes = [];
      const rows = table.render(view, j); // Short answers of a big job. See 41-review-table.js.
      for (const item of j.items) {
        if (rows.has(item.key)) { seen.add(item.key); continue; }
        let card = cards.get(item.key);
        if (!card) { card = makeCard(j.job_id, item); cards.set(item.key, card); }
        updateCard(card, item);
        seen.add(item.key);
        itemNodes.push(card.node);
      }
      for (const card of gone) {
        card.gone = true;
        seen.add(card.key);
        showNotice(card, 'This item is no longer waiting (it expired or was decided). Your typing is kept here so you can copy it. It cannot be sent.');
        card.save.setAttribute('data-off', '');
        if (!card.row) itemNodes.push(card.node);
      }
      const after = before.filter((n) => itemNodes.includes(n));
      if (after.length && after.some((n, i) => itemNodes[i] !== n)) shiftedAt = Date.now();
      arrange(view.items, itemNodes);
      renderJobActions(view, j);
      if (state.folders.find((f) => f.source === j.source)?.kind === 'mail') mailReword(view.node);
    }

    for (const [key, card] of cards) if (!seen.has(key)) { cards.delete(key); shiftedAt = Date.now(); if (card.observer) card.observer.disconnect(); }
    for (const id of jobViews.keys()) if (!nodes.includes(jobViews.get(id).node)) jobViews.delete(id);
    arrange(ui.jobs, nodes);
    ui.empty.hidden = nodes.length > 0 || state.asks.length > 0;

    if (focused && focused !== document.body && !focused.isConnected && tab === 'waiting') {
      const target = ui.jobs.querySelector('.rt-name, .item h3') || ui.tabs.waiting;
      target.focus({ preventScroll: true });
    }
  }

  function standsFor(list) {
    return list && list.length ? el('ul', { class: 'hidden-list' }, list.map((h) => el('li', null, el('mark', { class: 'ph' }, plain(h.label)), el('span', null, 'stands for'), el('span', { class: 'v' }, bdi(h.value))))) : null;
  }

  function renderJobHead(view, j) {
    const folder = state.folders.find((f) => f.source === j.source);
    const sig = JSON.stringify([j.label, j.instruction, j.source, j.level, j.running, j.released, j.withheld, folder && folder.path, j.failures]);
    if (sig === view.headSig) return;
    view.headSig = sig;
    view.head.replaceChildren(
      el('h2', null, bdi(j.label || j.job_id)),
      el('p', { class: 'muted' }, j.running ? '\u25cf Still running. More items may arrive.' : '\u2713 Finished running.',
        ' Sent to Claude so far: ' + j.released + '. Kept back: ' + j.withheld + '.'),
      el('dl', { class: 'facts' },
        el('dt', null, 'Claude asked for'), el('dd', null, safe(j.instruction), standsFor(j.stands_for)),
        folder?.kind === 'mail' ? mailJobFacts(folder) : [el('dt', null, 'Folder'), el('dd', null, bdi(j.source), folder ? [' (', bdi(folder.path), ')'] : null)],
        el('dt', null, 'Review level'), el('dd', null, LEVEL_NAME[j.level] || plain(j.level)),
        j.failures?.length ? [el('dt', null, 'No answer from'), el('dd', null, j.failures.slice(0, 20).map((f, i) => [i ? '\n' : '', bdi(f.file), ': ' + (FAILED[f.code] || 'something went wrong')]),
          j.failures.length > 20 ? '\nand ' + (j.failures.length - 20) + ' more' : '', '\nClaude is told these failed, but not why.')] : null));
  }

  function renderJobActions(view, j) {
    const editing = j.items.some((i) => cards.get(i.key) && cards.get(i.key).edit);
    const n = j.items.length;
    const sig = JSON.stringify([n, j.level, j.running, j.rest_approved, view.confirming, editing]);
    if (sig === view.actionSig) return;
    view.actionSig = sig;
    const had = view.actions.contains(document.activeElement) && document.activeElement.getAttribute('data-fid');
    const out = [];
    const shown = () => view.job.items.map((i) => ({ key: i.key, hash: cards.get(i.key).hash }));
    const redo = () => { view.actionSig = ''; renderJobActions(view, view.job); applyEnabled(); };
    if (j.rest_approved) out.push(el('p', { class: 'box warn' }, 'You approved the rest of this job. Later results go to Claude without waiting for you.'));
    if (n && j.level === 'ask_per_job' && j.running) out.push(el('p', null, 'This folder asks once per job. The full list is ready to review when the job finishes.'));
    if (editing && n) out.push(el('p', { class: 'muted' }, 'Finish or cancel your edit to use the buttons for the whole job.'));
    const row = el('div', { class: 'row' });
    if (n && !editing && j.level === 'ask_per_job' && !j.running) {
      row.append(button(n === 1 ? 'Approve 1 item' : 'Approve all ' + n + ' items', () => act('job' + j.job_id, '/api/approve', { items: shown() }, 'Approved.'), { class: 'primary', needs: 'release', guard: '1', fid: 'all' }));
    }
    if (n && !editing && !j.rest_approved && !view.confirming) {
      row.append(button('Approve the rest of this job', () => { view.confirming = true; redo(); view.actions.querySelector('[data-fid=back]').focus(); }, { needs: 'release', fid: 'rest' }));
    }
    out.push(row);
    if (view.confirming && n && !editing && !j.rest_approved) {
      out.push(el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm approving the rest of this job' },
        el('p', null, 'This sends the ' + (n === 1 ? '1 item' : n + ' items') + ' shown now, and every later result from this job, ', el('strong', null, 'including results you have not seen yet'), '.'),
        el('div', { class: 'row' },
          button('Yes, approve all of it', () => { view.confirming = false; act('job' + j.job_id, '/api/approve-rest', { job_id: j.job_id, items: shown() }, 'Approved the rest of this job.'); redo(); }, { class: 'primary', needs: 'release', guard: '1', fid: 'yes' }),
          button('Go back', () => { view.confirming = false; redo(); const b = view.actions.querySelector('[data-fid=rest]'); if (b) b.focus(); }, { needs: '', fid: 'back' }))));
    }
    view.actions.className = n ? 'job-actions' : '';
    view.actions.replaceChildren(...out);
    if (had) { const b = view.actions.querySelector('[data-fid="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  const itemSig = (i) => JSON.stringify([i.hash, i.text, i.file, i.alias, i.part, i.structured, i.flags, i.hidden, i.left_visible]);

  function makeCard(jobId, item) {
    const card = { key: item.key, jobId, node: el('section', { class: 'item' }), sig: '', edit: false, source: null, gone: false };
    return card;
  }

  function updateCard(card, item) {
    card.gone = false;
    card.latest = item;
    const sig = itemSig(item);
    if (!card.sig) buildCard(card, item, sig);
    else if (sig !== card.sig) {
      if (card.edit) showChanged(card, item);
      else {
        const hadFocus = card.node.contains(document.activeElement);
        buildCard(card, item, sig);
        showNotice(card, 'This item just changed. Read it again before you decide.');
        shiftedAt = Date.now() + 1300;
        if (hadFocus) card.title.focus({ preventScroll: true });
      }
    }
    const when = 'Expires ' + left(item.expires_at) + '. If you do nothing, it is not sent.';
    setText(card.expiry, when);
  }

  function showNotice(card, message) {
    if (card.notice.textContent === message) return;
    card.notice.textContent = message;
    card.notice.hidden = false;
  }

  function outgoing(text) {
    const out = document.createDocumentFragment();
    String(text).split(/(\[(?:(?:name|organisation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden) \d+|hidden)\])/).forEach((part, i) => {
      if (i % 2) out.append(el('mark', { class: 'ph', title: 'Something was hidden here' }, part));
      else out.append(safe(part));
    });
    return out;
  }

  function buildCard(card, item, sig) {
    card.sig = sig;
    card.hash = item.hash;
    card.item = item;
    card.edit = false;
    card.source = null;
    card.pre = null;
    card.title = el('h3', { tabindex: '-1' }, bdi(item.file), item.part ? [' \u00b7 ', bdi(item.part)] : null);
    card.expiry = el('span', { class: 'muted' });
    card.notice = el('p', { class: 'box warn', role: 'alert', hidden: true });
    const limit = state.approval.max_release_chars;
    const reasons = item.flags.length
      ? el('ul', { class: 'reasons', 'aria-label': 'Why this needs a look' }, item.flags.map((f) => el('li', null, '\u26a0 ', REASONS[f] || plain(f), f === 'too_long' ? ' (' + limit + ' characters)' : '')))
      : el('p', { class: 'muted' }, 'No automatic check flagged anything. That does not prove it is safe to send.');
    const visible = item.left_visible?.length
      ? el('p', null, 'Left visible because you chose that for this folder: ' + item.left_visible.map((g) => GROUP_NAME[g] || plain(g)).join('; ') + '.')
      : null;
    card.left = el('div', { class: 'panel out' },
      el('h4', null, 'Claude will receive exactly this'),
      el('div', { class: 'text', tabindex: '0', role: 'region', 'aria-label': 'Text Claude will receive for ' + plain(item.alias) }, outgoing(item.text)));
    card.sourceBox = el('div', null, el('p', { class: 'text' }, 'Loading your file\u2026'));
    const right = el('div', { class: 'panel' },
      el('h4', null, 'From your file'),
      el('div', { class: 'legend' }, 'Key: ', el('mark', { class: 'm-private' }, 'dashed box = private detail'), ' \u00a0 ', el('mark', { class: 'm-quoted' }, 'thick underline = quoted in the answer')),
      card.sourceBox);
    const hidden = item.hidden.length
      ? el('details', { open: true }, el('summary', null, 'What was hidden (' + item.hidden.length + ')'),
          el('ul', { class: 'hidden-list' }, item.hidden.map((h) => el('li', null, el('mark', { class: 'ph' }, plain(h.label)), el('span', null, 'stands for'), el('span', { class: 'v' }, bdi(h.value))))))
      : el('p', { class: 'muted' }, 'Nothing was hidden.');
    card.actions = el('div', { class: 'row' },
      button('Approve', () => act(card.key, '/api/approve', { items: [{ key: card.key, hash: card.hash }] }, 'Approved.'), { class: 'primary', needs: 'release', guard: '1' }),
      button('Edit', () => startEdit(card)),
      button('Reject', () => act(card.key, '/api/reject', { key: card.key }, 'Rejected. It will not be sent.')));
    card.node.replaceChildren(
      el('div', { class: 'item-head' }, el('div', null, card.title, el('span', { class: 'muted' }, 'Claude sees this file as ', bdi(item.alias))), card.expiry),
      card.notice, reasons, ...(visible ? [visible] : []), el('div', { class: 'panels' }, card.left, right), hidden, card.actions);
    if (card.observer) card.observer.disconnect();
    card.observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      card.observer.disconnect();
      loadSource(card);
    }, { rootMargin: '300px' });
    card.observer.observe(card.node);
  }

  async function loadSource(card) {
    const sig = card.sig;
    const gen = generation;
    try {
      const src = await call('GET', '/api/source?item=' + encodeURIComponent(card.key));
      if (gen !== generation || sig !== card.sig) return;
      showSource(card, src);
    } catch (e) {
      if (gen !== generation || sig !== card.sig) return;
      if (e.status === 401) { gate('expired'); return; }
      card.sourceBox.replaceChildren(el('p', { class: 'box bad' }, 'Your file could not be shown. ', e.status ? safe(e.message) : ''),
        el('div', { class: 'row' }, button('Try again', () => loadSource(card))));
      applyEnabled();
    }
  }

  function showSource(card, src) {
    const text = String(src.text);
    const at = (n) => Math.max(0, Math.min(text.length, n | 0));
    const marks = (src.marks || []).map((m) => ({ s: at(m.start), e: at(m.end), k: m.kind === 'quoted' ? 'quoted' : 'private' })).filter((m) => m.e > m.s);
    const cuts = [...new Set([0, text.length, ...marks.flatMap((m) => [m.s, m.e])])].sort((a, b) => a - b);
    const pre = el('div', { class: 'text', tabindex: '0', role: 'region', 'aria-label': 'Your file, ' + plain(card.item.file) });
    card.quote = null;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, b] = [cuts[i], cuts[i + 1]];
      const kinds = [...new Set(marks.filter((m) => m.s <= a && m.e >= b).map((m) => m.k))];
      if (!kinds.length) { pre.append(safe(text.slice(a, b))); continue; }
      const mark = el('mark', { class: kinds.map((k) => 'm-' + k).join(' '), title: kinds.map((k) => k === 'quoted' ? 'Quoted in the answer' : 'Private detail').join(', ') }, safe(text.slice(a, b)));
      if (!card.quote && kinds.includes('quoted')) card.quote = mark;
      pre.append(mark);
    }
    card.pre = pre;
    card.scrolled = false;
    card.sourceBox.replaceChildren(pre);
    scrollToQuote(card);
  }

  function scrollToQuote(card) {
    if (card.scrolled || !card.pre || !card.pre.clientHeight) return;
    card.scrolled = true;
    if (card.quote) card.pre.scrollTop = Math.max(0, card.quote.offsetTop - card.pre.clientHeight / 3);
  }

  function startEdit(card) {
    card.edit = true;
    card.editBase = card.item.text;
    const id = 'edit-' + (++uid);
    const area = el('textarea', { id, spellcheck: 'false', 'aria-label': 'Text Claude will receive. You can change it.' });
    area.value = card.item.text;
    const warning = el('div', { hidden: true });
    const error = el('p', { class: 'box bad', role: 'alert', hidden: true });
    const changed = el('div', { hidden: true });
    const check = () => {
      UNSEEN.lastIndex = 0;
      const has = area.value.search(UNSEEN) !== -1;
      warning.hidden = !has;
      if (has) warning.replaceChildren(
        el('p', { class: 'box warn' }, 'Your text holds characters you cannot see in the box above. They are marked below.'),
        el('div', { class: 'text' }, safe(area.value)),
        el('div', { class: 'row' }, button('Remove hidden characters', () => { area.value = area.value.replace(UNSEEN, ''); check(); area.focus(); }, { needs: '' })));
    };
    area.addEventListener('input', () => { error.hidden = true; check(); });
    const hide = button('Hide selected words', () => {
      const [a, b] = [area.selectionStart, area.selectionEnd];
      if (a === b) { say('Select some words in the box first.', true); area.focus(); return; }
      area.setRangeText('[hidden]', a, b, 'end');
      area.focus();
      check();
      say('Selected words replaced with [hidden].');
    }, { needs: '' });
    card.save = button('Save and approve', async () => {
      if (card.item.structured) {
        let ok = false;
        try { ok = Array.isArray(JSON.parse(area.value)); } catch (e) { /* not valid */ }
        if (!ok) {
          error.textContent = 'This answer has to stay a list in the same layout. Change only the words inside the quotation marks, and keep the brackets, commas and quotation marks. Press Cancel to start again.';
          error.hidden = false;
          area.focus();
          return;
        }
      }
      const done = await act(card.key, '/api/edit', { key: card.key, hash: card.hash, text: area.value }, 'Your version was approved.');
      if (done) card.edit = false;
    }, { class: 'primary', needs: 'release', guard: '1' });
    card.changed = changed;
    card.area = area;
    card.readView = card.left;
    const panel = el('div', { class: 'panel out' },
      el('h4', null, 'Claude will receive your edited text'),
      el('div', { class: 'editor' }, area, el('div', { class: 'row' }, hide), warning, error, changed,
        el('div', { class: 'row' }, card.save, button('Cancel', () => stopEdit(card), { needs: '' }))));
    card.readView.replaceWith(panel);
    card.editView = panel;
    card.actions.hidden = true;
    check();
    refreshActions(card);
    applyEnabled();
    area.focus();
  }

  function showChanged(card, item) {
    const sig = itemSig(item);
    if (card.changedSig === sig) return;
    card.changedSig = sig;
    card.save.setAttribute('data-off', '');
    card.changed.hidden = false;
    card.changed.replaceChildren(
      el('p', { class: 'box warn', role: 'alert' }, 'This item changed while you were editing. Your typing is kept. Read the new version below before you save.'),
      el('div', { class: 'text' }, outgoing(item.text)),
      el('div', { class: 'row' }, button('I have read it. Keep my text', () => {
        card.hash = item.hash;
        card.item = item;
        card.sig = sig;
        card.changed.hidden = true;
        card.save.removeAttribute('data-off');
        applyEnabled();
        card.area.focus();
      }, { needs: '' })));
    applyEnabled();
  }

  function refreshActions(card) {
    const view = jobViews.get(card.jobId);
    if (view) { view.confirming = false; renderJobActions(view, view.job); }
  }

  function stopEdit(card) {
    card.edit = false;
    card.changedSig = '';
    if (card.gone) { renderJobs(); applyEnabled(); return; }
    buildCard(card, card.latest, itemSig(card.latest));
    setText(card.expiry, 'Expires ' + left(card.latest.expires_at) + '. If you do nothing, it is not sent.');
    refreshActions(card);
    applyEnabled();
    card.actions.querySelectorAll('button')[1].focus();
  }
