  /* ---------- page frame ---------- */

  // One window with two places: what waits for the person, one thing at a time, and Settings.
  const SETTINGS = [['folders', 'Folders and mail'], ['received', 'What Claude received']];

  function frame() {
    const u = ui = {};
    u.tabs = {}; u.panels = {};
    const list = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Settings' });
    for (const [id, label] of SETTINGS) {
      u.tabs[id] = el('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'view-' + id, on: {
        click: () => showTab(id),
        keydown: (e) => {
          const i = SETTINGS.findIndex((t) => t[0] === id);
          const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? SETTINGS.length - 1 : null;
          if (j === null) return;
          e.preventDefault();
          const next = SETTINGS[(j + SETTINGS.length) % SETTINGS.length][0];
          showTab(next);
          u.tabs[next].focus();
        }
      } }, label);
      list.append(u.tabs[id]);
      u.panels[id] = el('section', { role: 'tabpanel', id: 'view-' + id, 'aria-labelledby': 'tab-' + id });
    }
    u.panels.waiting = el('section', { id: 'view-waiting', 'aria-label': 'Waiting for you' });

    const mark = el('img', { class: 'logo', alt: '', src: document.querySelector('link[rel=icon]').href });
    u.title = el('h1', null, 'Review');
    u.count = el('span', { class: 'muted' });
    u.bar = el('div', { class: 'meter', 'aria-hidden': 'true' }, el('i'));
    u.toSettings = el('button', { type: 'button', class: 'quiet', on: { click: () => showTab('folders') } }, 'Settings');
    u.toReview = el('button', { type: 'button', class: 'quiet', on: { click: () => { showTab('waiting'); u.toSettings.focus({ preventScroll: true }); } } }, '\u2190 Back to review');
    u.stop = button('Stop everything', () => act('stop', '/api/stop', {}, 'Stopped. Nothing more will be released.'), { class: 'quiet stop' });
    u.offline = el('div', { class: 'banner bad', role: 'alert', hidden: true }, el('div', { class: 'wrap' }, 'Not connected. Nothing is being sent from this window.'));
    u.stopped = el('div', { class: 'banner bad', role: 'alert', hidden: true }, el('div', { class: 'wrap' },
      el('span', null, 'Everything is stopped. Nothing goes to Claude.'),
      button('Start again', () => act('resume', '/api/resume', {}, 'Started again.'))));
    u.bypass = el('div', { role: 'alert' });
    u.due = el('div');

    u.asks = el('div'); u.jobs = el('div'); u.drafts = el('div');
    u.empty = el('div', { class: 'end' });
    u.panels.waiting.append(u.asks, u.jobs, u.drafts, u.empty);

    u.kept = el('p', { class: 'muted' });
    u.forget = el('section', { class: 'folder', hidden: true }, el('h3', null, 'Real names behind the labels'), u.kept,
      el('div', { class: 'row' }, button('Forget real details now', () => act('forget', '/api/forget-names', {}, 'Forgotten. Drafts that were waiting are gone too.'))));

    u.folderList = el('div');
    u.adder = el('section', { class: 'folder' });
    u.everywhere = el('section', { class: 'folder' });
    u.model = el('p', { class: 'muted' });
    u.panels.folders.append(u.folderList, u.adder, u.everywhere, u.forget,
      el('p', { class: 'muted' }, 'These settings cover only what goes through Halfdoor. If Claude can control your screen or browser, it could press these buttons too, so don\'t let it while this window is open.'), u.model);

    u.received = el('div');
    u.panels.received.append(recordSection(), deleteSection(),
      el('h3', null, 'The exact text that left'),
      el('p', { class: 'muted' }, 'Newest first, up to 200 entries.'),
      el('div', { class: 'row' }, button('Refresh', loadReceived)), u.received);

    u.toastText = el('span');
    u.toast = el('div', { class: 'toast', hidden: true }, u.toastText, el('button', { type: 'button', class: 'quiet', on: { click: () => { u.toast.hidden = true; } } }, 'Close'));
    u.settingsBar = el('div', { class: 'wrap bar' }, list, u.stop);

    root.replaceChildren(
      el('header', null, el('div', { class: 'wrap bar' }, mark, u.title, u.count, el('span', { class: 'grow' }), u.toReview, u.toSettings), u.settingsBar, u.bar),
      u.offline, u.stopped, u.bypass, u.due,
      el('main', { class: 'wrap' }, u.panels.waiting, u.panels.folders, u.panels.received),
      u.toast);
    flow.reset();
    showTab('waiting');
  }

  function showTab(id) {
    if (id === 'drafts') id = 'waiting'; // Drafts come up in the same line as everything else that waits.
    tab = id;
    const review = id === 'waiting';
    for (const key of Object.keys(ui.panels)) ui.panels[key].hidden = key !== id;
    for (const key of Object.keys(ui.tabs)) {
      const on = key === id;
      ui.tabs[key].setAttribute('aria-selected', String(on));
      ui.tabs[key].tabIndex = on || (review && key === 'folders') ? 0 : -1;
    }
    ui.settingsBar.hidden = ui.toReview.hidden = review;
    ui.toSettings.hidden = ui.count.hidden = ui.bar.hidden = !review;
    setText(ui.title, review ? 'Review' : 'Settings');
    if (id === 'received') { loadReceived(); if (ui.records.open) ui.loadRecords(); }
    if (state) flow.draw();
    shell.fit(review ? flow.wide() ? 'table' : 'card' : 'settings');
    window.scrollTo(0, 0);
  }

  function render() {
    ui.offline.hidden = true;
    ui.stopped.hidden = !state.stopped;
    if (ui.model.dataset.v !== state.model) { ui.model.dataset.v = state.model; ui.model.replaceChildren('Model on this computer: ', bdi(state.model)); }
    renderBypass();
    renderDue();
    ui.fillFolders();
    renderAsks();
    renderJobs();
    renderDrafts();
    renderAdder();
    renderEverywhere();
    renderFolders();
    flow.draw();
    terminalPart.draw(); // See 35-terminal.js.
    const count = flow.left();
    if (count !== lastCount) {
      const more = count > lastCount;
      if (more && lastCount === 0) shell.tell('show');
      lastCount = count;
      document.title = (count ? '(' + count + ') ' : '') + 'Halfdoor';
      if (more || !count) say(count === 0 ? 'Nothing is waiting for you.' : count === 1 ? '1 is waiting for you.' : count + ' are waiting for you.');
    }
    if (first) { const wish = first; first = ''; showFirst(wish); }
    if (state.show && state.show !== shownAt) { if (shownAt) shell.tell('front'); shownAt = state.show; }
    applyEnabled();
  }
  let shownAt = 0;

  /** Where the floor asked to land. It only picks what is seen first, never a button, and ignores anything not here. */
  function showFirst(wish) {
    const at = wish.indexOf(':'), kind = wish.slice(0, at), id = wish.slice(at + 1);
    if (kind === 'tab' && (id === 'drafts' || Object.hasOwn(ui.panels, id))) { showTab(id); return; }
    if (kind === 'item' || kind === 'job') {
      if (kind === 'item') table.reveal(cards.get(id));
      showTab('waiting');
      flow.go(kind, id);
      return;
    }
    const node = kind === 'folder' ? folderViews.get(id)?.node : null;
    if (!node) return;
    showTab('folders');
    const fold = node.querySelector('details.fold');
    if (fold) fold.open = true;
    const h = node.querySelector('h2, h3');
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    node.scrollIntoView({ block: 'start' });
  }

  function clock(iso) {
    const d = new Date(iso);
    return isNaN(d) ? String(iso) : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function left(iso) {
    const s = Math.floor((Date.parse(iso) - (Date.now() + offset)) / 1000);
    if (isNaN(s)) return 'soon';
    if (s <= 0) return 'now';
    if (s < 60) return 'in under a minute';
    const m = Math.ceil(s / 60);
    if (m < 120) return 'in ' + m + (m === 1 ? ' minute' : ' minutes');
    return 'in about ' + Math.round(m / 60) + ' hours';
  }

  let bypassSig = '';
  function renderBypass() {
    const on = state.folders.filter((f) => f.level === 'bypass' || f.bypass_ends_at);
    const sig = JSON.stringify(on.map((f) => [f.source, f.bypass_ends_at, f.bypass_ends_at && left(f.bypass_ends_at)]));
    if (sig === bypassSig && ui.bypass.childElementCount === on.length) return;
    bypassSig = sig;
    ui.bypass.replaceChildren(...on.map((f) => el('div', { class: 'banner warn' }, el('div', { class: 'wrap' },
      el('span', null, '\u26a0 No protection on folder \u201c', bdi(f.source), '\u201d',
        f.bypass_ends_at ? ' until ' + clock(f.bypass_ends_at) + ' (ends ' + left(f.bypass_ends_at) + ')' : '', '.'),
      button('Turn protection back on', () => act('lv' + f.source, '/api/level', { source: f.source, level: 'ask_every', confirm: false }, 'Protection is back on.'))))));
  }
