  /* ---------- page frame ---------- */

  function frame() {
    const u = ui = {};
    const tabNames = [['waiting', 'Waiting'], ['folders', 'Folders'], ['received', 'What Claude received']];
    u.tabs = {}; u.panels = {};
    const list = el('div', { class: 'tabs wrap', role: 'tablist', 'aria-label': 'Views' });
    for (const [id, label] of tabNames) {
      u.tabs[id] = el('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'view-' + id, on: {
        click: () => showTab(id),
        keydown: (e) => {
          const i = tabNames.findIndex((t) => t[0] === id);
          const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? 2 : null;
          if (j === null) return;
          e.preventDefault();
          const next = tabNames[(j + 3) % 3][0];
          showTab(next);
          u.tabs[next].focus();
        }
      } }, label);
      list.append(u.tabs[id]);
      u.panels[id] = el('section', { role: 'tabpanel', id: 'view-' + id, 'aria-labelledby': 'tab-' + id });
    }
    u.stop = button('Stop everything', () => act('stop', '/api/stop', {}, 'Stopped. Nothing more will be released.'), { class: 'stop' });
    u.offline = el('div', { class: 'banner bad', role: 'alert', hidden: true }, el('div', { class: 'wrap' }, '\u26a0 Not connected. Nothing is being released from this page.'));
    u.stopped = el('div', { class: 'banner bad', role: 'alert', hidden: true }, el('div', { class: 'wrap' },
      el('span', null, '\u25a0 Stopped. All jobs are halted and waiting text is held.'),
      button('Start again', () => act('resume', '/api/resume', {}, 'Started again.'))));
    u.bypass = el('div', { role: 'alert' });
    u.model = el('small');

    u.asks = el('div');
    u.jobs = el('div');
    u.empty = el('div', { class: 'empty', hidden: true },
      el('h2', null, 'Nothing is waiting for you'),
      el('p', null, 'When a job in a private folder has something for Claude, it appears here with the exact words Claude would get. Nothing is sent from a held item until you approve it. Keep this page open.'));
    u.panels.waiting.append(el('h2', { class: 'sr' }, 'Waiting'), u.asks, u.empty, u.jobs);

    u.folderList = el('div');
    u.adder = el('section', { class: 'folder' });
    u.everywhere = el('section', { class: 'folder' });
    u.panels.folders.append(el('h2', { class: 'sr' }, 'Folders'),
      el('p', { class: 'box warn' }, 'This page controls only what goes through Halfdoor. If Claude can control your browser or screen, it could press these buttons, so don\'t let it while this page is open.'),
      u.adder, u.everywhere, u.folderList);

    u.received = el('div');
    u.panels.received.append(el('h2', null, 'What Claude received'),
      el('p', { class: 'muted' }, 'The exact text that left, newest first (up to 200 entries).'),
      el('div', { class: 'row' }, button('Refresh', loadReceived)), u.received);

    u.toastText = el('span');
    u.toast = el('div', { class: 'toast', hidden: true }, u.toastText, el('button', { type: 'button', on: { click: () => { u.toast.hidden = true; } } }, 'Close'));

    root.replaceChildren(
      el('header', null,
        el('div', { class: 'wrap bar' }, el('div', { class: 'brand' }, el('h1', null, 'Halfdoor'), u.model), u.stop),
        list),
      u.offline, u.stopped, u.bypass,
      el('main', { class: 'wrap' }, Object.values(u.panels)),
      u.toast);
    showTab('waiting');
  }

  function showTab(id) {
    tab = id;
    for (const key of Object.keys(ui.tabs)) {
      const on = key === id;
      ui.tabs[key].setAttribute('aria-selected', String(on));
      ui.tabs[key].tabIndex = on ? 0 : -1;
      ui.panels[key].hidden = !on;
    }
    if (id === 'received') loadReceived();
    if (id === 'waiting') for (const c of cards.values()) scrollToQuote(c);
  }

  function render() {
    ui.offline.hidden = true;
    ui.stopped.hidden = !state.stopped;
    if (ui.model.dataset.v !== state.model) { ui.model.dataset.v = state.model; ui.model.replaceChildren('Review before it leaves. Model on this computer: ', bdi(state.model)); }
    renderBypass();
    renderAsks();
    renderJobs();
    renderAdder();
    renderEverywhere();
    renderFolders();
    const count = state.jobs.reduce((n, j) => n + j.items.length, 0) + state.asks.length;
    if (count !== lastCount) {
      lastCount = count;
      setText(ui.tabs.waiting, count ? 'Waiting (' + count + ')' : 'Waiting');
      document.title = (count ? '(' + count + ') ' : '') + 'Halfdoor: review';
      say(count === 0 ? 'Nothing is waiting.' : count === 1 ? '1 item is waiting.' : count + ' items are waiting.');
    }
    if (first) { const wish = first; first = ''; showFirst(wish); }
    applyEnabled();
  }

  /** Where the dashboard asked to land. It only scrolls and focuses a heading, never a button, and ignores anything not on the page. */
  function showFirst(wish) {
    const at = wish.indexOf(':'), kind = wish.slice(0, at), id = wish.slice(at + 1);
    if (kind === 'tab' && Object.hasOwn(ui.tabs, id)) { showTab(id); return; }
    const node = kind === 'item' ? cards.get(id)?.node : kind === 'job' ? jobViews.get(id)?.node : kind === 'folder' ? folderViews.get(id)?.node : null;
    if (!node) return;
    if (kind === 'item') table.reveal(cards.get(id));
    showTab(kind === 'folder' ? 'folders' : 'waiting');
    const fold = kind === 'folder' && node.querySelector('details.fold');
    if (fold) fold.open = true;
    const title = node.querySelector(kind === 'job' ? 'h2' : 'h3');
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'start' });
    shiftedAt = Date.now();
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
