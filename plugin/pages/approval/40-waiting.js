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
        view = { head: el('details', { class: 'asked' }), items: el('div'), actions: el('div'), confirming: false, headSig: '', actionSig: '' };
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
        showNotice(card, 'This answer is no longer waiting (it expired or was decided). Your typing is kept here so you can copy it. It cannot be sent.');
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
    if (focused && focused !== document.body && !focused.isConnected && tab === 'waiting') {
      const target = ui.jobs.querySelector('.now .rt-name, .item.now h2');
      if (target) target.focus({ preventScroll: true });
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
      el('summary', null, el('span', { class: 'muted' }, 'About this job: '), bdi(j.label || 'no name')),
      el('dl', { class: 'facts' },
        el('dt', null, 'Claude asked'), el('dd', null, safe(j.instruction), standsFor(j.stands_for)),
        folder?.kind === 'mail' ? mailJobFacts(folder) : [el('dt', null, 'Folder'), el('dd', null, bdi(folder ? folderName(folder) : j.source))],
        el('dt', null, 'Your choice'), el('dd', null, LEVEL_NAME[j.level] || plain(j.level)),
        el('dt', null, 'So far'), el('dd', null, j.released + ' sent to Claude, ' + j.withheld + ' not sent. ' + (j.running ? 'Still reading, so more may come.' : 'All files are read.')),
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
    if (j.rest_approved) out.push(el('p', { class: 'box warn' }, 'You chose to send the rest of this job. Later answers go to Claude without waiting for you.'));
    if (n && j.level === 'ask_per_job' && j.running) out.push(el('p', null, 'You read this job as one list. It is ready when all the files are read.'));
    if (editing && n) out.push(el('p', { class: 'muted' }, 'Finish or cancel your edit to use the buttons for the whole job.'));
    const row = el('div', { class: 'row' });
    if (n && !editing && j.level === 'ask_per_job' && !j.running) {
      row.append(button(n === 1 ? 'Send 1 answer to Claude' : 'Send all ' + n + ' answers to Claude', async () => { if (await act('job' + j.job_id, '/api/approve', { items: shown() }, 'Sent to Claude.')) flow.tally(true, n); }, { class: 'primary', needs: 'release', guard: '1', fid: 'all' }));
    }
    if ((n > 1 || n && j.running) && !editing && !j.rest_approved && !view.confirming) {
      row.append(button('Send the rest of this job without asking\u2026', () => { view.confirming = true; redo(); view.actions.querySelector('[data-fid=back]').focus(); }, { class: 'quiet', needs: 'release', fid: 'rest' }));
    }
    out.push(row);
    if (view.confirming && n && !editing && !j.rest_approved) {
      out.push(el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm sending the rest of this job' },
        el('p', null, 'This sends the ' + (n === 1 ? '1 answer' : n + ' answers') + ' waiting now, and every later answer from this job, ', el('strong', null, 'including ones you have not seen yet'), '.'),
        el('div', { class: 'row' },
          button('Yes, send all of it', () => { view.confirming = false; act('job' + j.job_id, '/api/approve-rest', { job_id: j.job_id, items: shown() }, 'Sent. The rest of this job goes to Claude too.').then((ok) => { if (ok) flow.tally(true, n); }); redo(); }, { class: 'loosen', needs: 'release', guard: '1', fid: 'yes' }),
          button('Go back', () => { view.confirming = false; redo(); const b = view.actions.querySelector('[data-fid=rest]'); if (b) b.focus(); }, { needs: '', fid: 'back' }))));
    }
    view.actions.className = n ? 'job-actions' : '';
    view.actions.replaceChildren(...out);
    if (had) { const b = view.actions.querySelector('[data-fid="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  const itemSig = (i) => JSON.stringify([i.hash, i.text, i.file, i.sender, i.alias, i.part, i.structured, i.flags, i.hidden, i.left_visible]);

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
        showNotice(card, 'This answer just changed. Read it again before you decide.');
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
    String(text).split(/(\[(?:(?:name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden) \d+|hidden)\])/).forEach((part, i) => {
      if (i % 2) out.append(el('mark', { class: 'ph', title: 'Something was hidden here' }, part));
      else out.append(safe(part));
    });
    return out;
  }

  /** A short list reads as plain lines, if that loses nothing. Anything else is shown as it is, mark for mark. */
  function answerView(item) {
    const list = item.structured ? plainList(item.text) : null;
    if (!list) return item.structured ? raw(item) : outgoing(item.text);
    if (!list.length) return el('p', { class: 'none' }, 'Nothing found in this file.');
    const value = (v) => (v === null || v === '' ? el('span', { class: 'none' }, 'empty') : v === true ? 'Yes' : v === false ? 'No' : outgoing(String(v)));
    return list.map((x) => el('dl', { class: 'finding' }, Object.entries(x).map(([k, v]) => [el('dt', null, fieldName(k)), el('dd', null, value(v))])));
  }
  function plainList(text) {
    let list;
    try { list = JSON.parse(text); } catch (e) { return null; }
    const flat = (x) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length && Object.entries(x).every(([k, v]) => k.trim() && (v === null || typeof v !== 'object'));
    return Array.isArray(list) && JSON.stringify(list, null, 2) === text && list.every(flat) ? list : null;
  }
  /** `monthly_rent` reads as "Monthly rent". Only its look changes. */
  const fieldName = (k) => { const t = k.replace(/_/g, ' ').trim(); return safe(t ? t[0].toUpperCase() + t.slice(1) : k); };
  const raw = (item) => el('div', { class: 'code' }, outgoing(item.text));

  function buildCard(card, item, sig) {
    card.sig = sig;
    card.hash = item.hash;
    card.item = item;
    card.edit = false;
    card.source = null;
    card.pre = null;
    card.title = el('h2', { tabindex: '-1' }, 'Send this answer to Claude?');
    card.expiry = el('p', { class: 'muted small' });
    card.notice = el('p', { class: 'box warn', role: 'alert', hidden: true });
    const limit = state.approval.max_release_chars;
    // Hiding is the normal case, so it is said once under the text. Everything else gets a warning of its own.
    const odd = item.flags.filter((f) => f !== 'private_detail' && !(f === 'free_text' && !item.structured));
    const reasons = odd.length
      ? el('ul', { class: 'reasons', 'aria-label': 'Why this needs a closer look' }, odd.map((f) => el('li', null, REASONS[f] || plain(f), f === 'too_long' ? ' (' + limit + ' characters)' : '',
        f === 'left_visible' && item.left_visible?.length ? ': ' + item.left_visible.map((g) => GROUP_SHORT[g] || plain(g)).join(', ') : '', '.')))
      : null;
    const steers = item.planted ? el('p', { class: 'box warn' }, item.planted === 'hint' ? 'The small extra check says your file may have text meant to steer an AI. It can\u2019t say where, and it is sometimes wrong. Look through it under \u201cCompare with your file\u201d.' : item.planted === 'read' ? 'Your file has text that may be an instruction to an AI, and the model read it. Look for it under \u201cCompare with your file\u201d.' : 'Your file has text that looks like an instruction to an AI. The model read the file without it. You can see it marked under \u201cCompare with your file\u201d.') : null;
    card.left = el('div', { class: 'panel out' },
      el('h3', null, 'Claude will receive exactly this'),
      el('div', { class: 'text', tabindex: '0', role: 'region', 'aria-label': 'Text Claude will receive for ' + plain(item.alias) }, answerView(item)));
    card.sourceBox = el('div', null, el('p', { class: 'text' }, 'Opening your file\u2026'));
    const doubt = item.flags.some((f) => f === 'checker_failed' || f === 'scanned' || f === 'check_incomplete');
    const compare = el('details', { class: 'compare', open: doubt || undefined, on: { toggle: () => scrollToQuote(card) } }, el('summary', null, 'Compare with your file'),
      el('p', { class: 'legend' }, el('mark', { class: 'm-private' }, 'Private detail'), ' ', card.usedKey = el('mark', { class: 'm-quoted' }, 'Used in the answer'), ...(item.planted && item.planted !== 'hint' ? [' \u00a0', el('mark', { class: 'm-planted' }, 'Looks like an instruction to an AI')] : [])), card.sourceBox);
    const seen = stillShowing(item, card);
    const many = item.hidden.length > 4;
    const list = el('ul', { class: 'hidden-list' }, item.hidden.map((h) => el('li', null, el('span', { class: 'v' }, bdi(h.value)), el('span', { class: 'muted' }, 'Claude sees'), el('mark', { class: 'ph' }, plain(h.label)))));
    const hidden = item.hidden.length
      ? el('details', { class: 'hides', open: !many || undefined }, el('summary', null, item.hidden.length === 1 ? '1 private detail hidden' : item.hidden.length + ' private details hidden'), list)
      : el('p', { class: 'muted' }, 'Nothing needed hiding.');
    card.approve = button('Send to Claude', async () => { if (await act(card.key, '/api/approve', { items: [{ key: card.key, hash: card.hash }] }, 'Sent to Claude.')) flow.tally(true); }, { class: 'primary', needs: 'release', guard: '1' });
    card.actions = el('div', { class: 'decide' },
      button('Don\u2019t send', async () => { if (await act(card.key, '/api/reject', { key: card.key }, 'Not sent.')) flow.tally(false); }, { class: 'no', guard: '1' }),
      button('Edit', () => startEdit(card), { fid: 'edit' }), card.approve);
    const job = state.jobs.find((j) => j.job_id === card.jobId);
    card.node.replaceChildren(
      el('p', { class: 'from' }, 'From ', item.sender ? [el('b', null, bdi(item.sender)), ': '] : null, el('b', null, bdi(fileShown(job && job.source, item.file))), item.part ? [', ', bdi(item.part)] : null),
      card.title, job ? el('p', { class: 'muted ask-line' }, 'Claude asked: ', bdi(job.instruction)) : '', card.notice, ...(reasons ? [reasons] : []), ...(steers ? [steers] : []), card.left, jobsPart.compare(card.jobId, item.file) || '', seen, hidden,
      el('p', { class: 'muted small' }, (item.flags.includes('free_text') && !item.structured ? 'The model wrote this in its own words. ' : '') + 'Hiding can miss things, so read all of it before you send it.'),
      compare, card.expiry, card.actions);
    if (card.observer) card.observer.disconnect();
    card.observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      card.observer.disconnect();
      loadSource(card);
    }, { rootMargin: '300px' });
    card.observer.observe(card.node);
  }

  /**
   * What is still readable and looks like a name, an amount or a number, listed so that the eye lands on it. It is a
   * plain pattern, not a check: it says what to look at, never that the rest is fine.
   */
  function stillShowing(item, card) {
    const text = item.text.replace(/\[[a-z]+(?: \d+)?\]/g, '\u0000'), found = [];
    for (const re of [/[\p{L}\d.+-]+@[\p{L}\d-]+\.[\p{L}\d.-]+/gu, /[$\u00a3\u20ac]\s?\d[\d,.]*\d|[$\u00a3\u20ac]\s?\d/gu, /(?<![\p{L}\d])(?:\d[ -]?){6,}(?![\p{L}\d])/gu,
      /(?<![\p{L}\d])\p{Lu}[\p{Ll}\u2019'-]+(?: (?:of|and|&|de|van) | )\p{Lu}[\p{Ll}\u2019'-]+(?: \p{Lu}[\p{Ll}\u2019'-]+)*/gu]) {
      for (const m of text.match(re) || []) { const t = m.trim().replace(/[.,]$/, ''); if (!found.includes(t)) found.push(t); }
    }
    if (!found.length) return '';
    const more = el('div', { hidden: true });
    return el('div', { class: 'showing' }, el('p', null, el('strong', null, 'Claude can read: '), found.slice(0, 8).map((t) => [button(bdi(t), () => hideThis(card, t, more), { class: 'seen', needs: '' }), ' ']), found.length > 8 ? 'and ' + (found.length - 8) + ' more. ' : null,
      el('span', { class: 'muted small' }, 'Press one to hide it.')), more);
  }

  /** Something the hiding missed: out of this one answer, or out of everything from this folder. */
  function hideThis(card, t, box) {
    const job = state.jobs.find((j) => j.job_id === card.jobId), f = job && state.folders.find((x) => x.source === job.source);
    const shut = () => { box.hidden = true; };
    box.hidden = false;
    box.replaceChildren(el('div', { class: 'box', role: 'group', 'aria-label': 'Hide this from Claude' },
      el('p', null, el('strong', null, 'Hide \u201c', bdi(t), '\u201d from Claude?')),
      el('div', { class: 'row' },
        f ? button('In every answer from ' + (f.kind === 'mail' ? 'this mailbox' : 'this folder'), async () => {
          if (await savePrivacy(f, { words: [...f.privacy.words, t] }, false)) { shut(); say('Hidden from now on. Read the answer once more, then send it.', true); }
        }) : null,
        button('Only in this answer', () => { shut(); startEdit(card, t); }, { needs: '' }),
        button('Cancel', shut, { class: 'quiet', needs: '' }))));
    applyEnabled();
    box.querySelector('button').focus();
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
    const marks = (src.marks || []).map((m) => ({ s: at(m.start), e: at(m.end), k: m.kind === 'quoted' || m.kind === 'planted' ? m.kind : 'private' })).filter((m) => m.e > m.s);
    const cuts = [...new Set([0, text.length, ...marks.flatMap((m) => [m.s, m.e])])].sort((a, b) => a - b);
    const pre = el('div', { class: 'text file', tabindex: '0', role: 'region', 'aria-label': 'Your file, ' + plain(card.item.file) });
    card.quote = null;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, b] = [cuts[i], cuts[i + 1]];
      const kinds = [...new Set(marks.filter((m) => m.s <= a && m.e >= b).map((m) => m.k))];
      if (!kinds.length) { pre.append(safe(text.slice(a, b))); continue; }
      const mark = el('mark', { class: kinds.map((k) => 'm-' + k).join(' '), title: kinds.map((k) => (k === 'quoted' ? 'Quoted in the answer' : k === 'planted' ? 'Looks like an instruction to an AI' : 'Private detail')).join(', ') }, safe(text.slice(a, b)));
      if (!card.quote && kinds.includes('quoted')) card.quote = mark;
      pre.append(mark);
    }
    card.usedKey.hidden = !card.quote;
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

  /** One box per value, so nobody has to edit the list's own punctuation. `area.value` is always the whole list. Null if it can't be shown that way. */
  function fieldEditor(item) {
    const list = plainList(item.text);
    if (!list || !list.length || list.length > 20) return null;
    const boxes = [];
    let last = null;
    const node = el('div', { class: 'fields-edit' }, list.map((x, i) => el('div', { class: 'finding-edit' }, Object.entries(x).map(([k, v]) => {
      const id = 'edit-' + (++uid), box = el('textarea', { id, rows: String(Math.min(6, Math.ceil(String(v ?? '').length / 48) || 1)), spellcheck: 'false' });
      box.value = v === null ? '' : String(v);
      box.addEventListener('focus', () => { last = box; });
      boxes.push({ box, i, k, v });
      return [el('label', { for: id }, fieldName(k)), box];
    }))));
    // A box nobody touched keeps its value and its type. Numbers and yes/no stay that if what was typed still is one.
    const read = ({ box, v }) => {
      const t = box.value;
      if (t === (v === null ? '' : String(v))) return v;
      if (typeof v === 'number' && t.trim() && Number.isFinite(Number(t))) return Number(t);
      if (typeof v === 'boolean' && /^(true|false)$/.test(t.trim())) return t.trim() === 'true';
      return t;
    };
    const whole = () => { const out = list.map((x) => ({ ...x })); for (const b of boxes) out[b.i][b.k] = read(b); return JSON.stringify(out, null, 2); };
    return {
      node,
      hide() {
        if (!last || last.selectionStart === last.selectionEnd) return false;
        last.setRangeText('[hidden]', last.selectionStart, last.selectionEnd, 'end');
        last.focus();
        return true;
      },
      hideAll(t) { for (const b of boxes) b.box.value = b.box.value.split(t).join('[hidden]'); },
      clean() { for (const b of boxes) b.box.value = b.box.value.replace(UNSEEN, ''); },
      area: { get value() { return whole(); }, focus: () => (last || boxes[0].box).focus(), addEventListener: (e, f) => node.addEventListener(e, f) }
    };
  }

  /** `instead` is another version to start from, which the person's own model suggested. */
  function startEdit(card, hideFirst, instead) {
    card.edit = true;
    card.editBase = card.item.text;
    const from = instead === undefined ? card.item : Object.assign({}, card.item, { text: instead }), fields = from.structured ? fieldEditor(from) : null;
    const area = fields ? fields.area : el('textarea', { spellcheck: 'false', 'aria-label': 'Text Claude will receive. You can change it.' });
    if (!fields) area.value = hideFirst ? from.text.split(hideFirst).join('[hidden]') : from.text;
    else if (hideFirst) fields.hideAll(hideFirst);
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
        el('div', { class: 'row' }, button('Remove hidden characters', () => { if (fields) fields.clean(); else area.value = area.value.replace(UNSEEN, ''); check(); area.focus(); }, { needs: '' })));
    };
    const typed = () => { error.hidden = true; check(); };
    area.addEventListener('input', typed);
    const hide = button('Hide the words I select', () => {
      if (fields) { if (fields.hide()) { typed(); say('Selected words replaced with [hidden].'); } else say('Select some words in a box first.', true); return; }
      const [a, b] = [area.selectionStart, area.selectionEnd];
      if (a === b) { say('Select some words in the box first.', true); area.focus(); return; }
      area.setRangeText('[hidden]', a, b, 'end');
      area.focus();
      check();
      say('Selected words replaced with [hidden].');
    }, { needs: '' });
    card.save = button('Send my version', async () => {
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
      const done = await act(card.key, '/api/edit', { key: card.key, hash: card.hash, text: area.value }, 'Your version was sent to Claude.');
      if (done) { card.edit = false; flow.tally(true); }
    }, { class: 'primary', needs: 'release', guard: '1' });
    card.changed = changed;
    card.area = area;
    card.readView = card.left;
    const panel = el('div', { class: 'panel out' },
      el('h3', null, 'Claude will receive your version'),
      el('div', { class: 'editor' }, fields ? fields.node : area, el('div', { class: 'row' }, hide), warning, error, changed,
        el('div', { class: 'decide' }, button('Cancel', () => stopEdit(card), { needs: '' }), card.save)));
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
      el('p', { class: 'box warn', role: 'alert' }, 'This answer changed while you were editing. Your typing is kept. Read the new version below before you save.'),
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
    card.actions.querySelector('[data-fid=edit]').focus();
  }
