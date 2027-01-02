  /* ---------- page frame ---------- */

  // One window. It opens on Home, or straight on Review when something waits.
  const SCREENS = [['home', 'Home', 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4.500v-6h-5v6H5a1 1 0 0 1-1-1z'], ['waiting', 'Review', 'M4 12.5l5 5L20 6.5'], ['work', 'Jobs', 'M9 6h11M9 12h11M9 18h11M4 6h.010M4 12h.010M4 18h.010'], ['folders', 'Folders', 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
    ['mail', 'Mail', 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3.5 7.5L12 13l8.500-5.500'],
    ['online', 'Online', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.500 2.600 3.800 5.600 3.800 9s-1.300 6.400-3.800 9c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z'],
    ['received', 'History', 'M12 7v5.200l3.300 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z'],
    ['settings', 'Settings', 'M4 7h9M18 7h2M4 17h2M11 17h9M15.500 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.500 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z']];

  function icon(d) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' })) s.setAttribute(k, v);
    p.setAttribute('d', d);
    s.append(p);
    return s;
  }

  function frame(opening) {
    const u = ui = {};
    u.tabs = {}; u.panels = {};
    u.count = el('span', { class: 'count', hidden: true }); u.workCount = el('span', { class: 'count', hidden: true }); u.actsCount = el('span', { class: 'count', hidden: true });
    for (const [id, label, d] of SCREENS) {
      u.tabs[id] = el('button', { type: 'button', on: { click: () => { places.folders.open = places.mail.open = null; if (id === 'settings') settings.go('main', true); if (id === 'work') jobsPart.list(); showTab(id); } } }, icon(d), el('span', null, label), id === 'waiting' ? u.count : id === 'work' ? u.workCount : id === 'online' ? u.actsCount : null);
      u.panels[id] = el('section', { id: 'view-' + id, 'aria-label': label });
    }
    u.panels.app = el('section', { id: 'view-app', 'aria-label': 'Halfdoor in your apps' });
    const mark = el('img', { class: 'logo', alt: '', src: document.querySelector('link[rel=icon]').href });
    u.status = el('p', { class: 'status' });
    u.stop = button('Stop everything', async () => {
      const n = flow.left();
      if (!await act('stop', '/api/stop', {}, 'Stopped. Nothing more will go to Claude.')) return;
      setText(u.stoppedText, 'Everything is stopped. Nothing goes to Claude.' + (n ? ' ' + (n === 1 ? 'What was waiting for you was' : 'The ' + n + ' things waiting for you were') + ' dropped and not sent. Ask Claude again if you need them.' : ''));
    }, { class: 'quiet stop' });
    u.stoppedText = el('span', null, 'Everything is stopped. Nothing goes to Claude.');

    u.offline = el('div', { class: 'banner bad', role: 'alert', hidden: true }, 'Not connected. Nothing is being sent from this window.');
    u.stopped = el('div', { class: 'banner bad', role: 'alert', hidden: true },
      u.stoppedText, button('Start again', () => act('resume', '/api/resume', {}, 'Started again.').then(() => setText(u.stoppedText, 'Everything is stopped. Nothing goes to Claude.'))));
    u.hold = button('Pause work', () => act('pause', '/api/pause', {}, 'Paused. Files being read now are finished first.'), { class: 'quiet' });
    u.paused = el('div', { class: 'banner warn', role: 'status', hidden: true },
      el('span', { class: 'grow' }, 'Work is paused. Files being read now are finished, and no others are started. Your private chat and previews still work.'), button('Go on', () => act('go-on', '/api/go-on', {}, 'Going on.'), { class: 'primary' }));
    u.bypass = el('div', { role: 'alert' });
    u.due = el('div'); u.gone = el('div', { role: 'alert' }); u.away = el('div'); u.saves = el('div', { role: 'alert' }); u.saved = el('div');

    u.bar = el('div', { class: 'meter', 'aria-hidden': 'true' }, el('i'));
    u.asks = el('div'); u.jobs = el('div'); u.drafts = el('div'); u.empty = el('div', { class: 'end' });
    u.panels.waiting.append(u.asks, u.jobs, u.drafts, u.empty);

    home.build(u); jobsPart.build(u);
    u.folderList = el('div'); u.adder = el('section', { class: 'card' });
    u.panels.folders.append(u.folderList, u.adder);
    u.mailList = el('div');
    u.panels.mail.append(u.mailList);
    actsPart.build(u);
    historyScreen(u);
    settings.build(u); helpPart.build(u);

    u.toastText = el('span');
    u.toast = el('div', { class: 'toast', hidden: true }, u.toastText, el('button', { type: 'button', class: 'quiet', on: { click: () => { u.toast.hidden = true; } } }, 'Close'));

    u.more = el('button', { type: 'button', class: 'more', 'aria-expanded': 'false', on: { click: () => { const on = u.app.classList.toggle('menu'); u.more.setAttribute('aria-expanded', String(on)); setText(u.more, on ? 'Close' : 'Menu'); } } }, 'Menu');
    root.replaceChildren(
      u.app = el('div', { class: 'app' },
        el('header', { class: 'side' },
          el('div', { class: 'brand' }, mark, el('h1', null, 'Halfdoor')),
          el('nav', { class: 'screens', 'aria-label': 'Screens' }, Object.values(u.tabs), u.helpTop, u.more),
          el('div', { class: 'foot' }, u.help, u.status, u.hold, u.stop)),
        el('div', { class: 'body' }, u.bar, el('div', { class: 'banners' }, u.offline, u.stopped, u.paused, u.bypass, u.away, u.saves, u.saved, u.gone, u.due, newsPart.build(u)),
          el('main', null, Object.values(u.panels)), u.chat = el('div', { class: 'dock' }))),
      u.toast);
    u.tabs.help = u.help;
    chatPart.build(u);
    places.folders.open = places.mail.open = null;
    flow.reset();
    showTab(opening);
  }

  function showTab(id) {
    if (id === 'privacy') id = 'settings'; // What the floor still calls it.
    if (id === 'drafts') id = 'waiting'; // Drafts come up in the same line as everything else that waits.
    tab = id;
    ui.toast.hidden = true;
    const review = id === 'waiting';
    for (const key of Object.keys(ui.panels)) ui.panels[key].hidden = key !== id;
    for (const key of Object.keys(ui.tabs)) { if (key === id) ui.tabs[key].setAttribute('aria-current', 'page'); else ui.tabs[key].removeAttribute('aria-current'); }
    if (id === 'help') ui.helpTop.setAttribute('aria-current', 'page'); else ui.helpTop.removeAttribute('aria-current');
    ui.bar.hidden = !review;
    if (id === 'home') home.shown();
    if (id === 'received') loadHistory();
    if (id === 'settings') settings.shown();
    if (id === 'help') helpPart.shown();
    if (state) { newsPart.draw(); renderFolders(); flow.draw(); jobsPart.draw(); actsPart.draw(); applyEnabled(); }
    shell.fit((review && !flow.wide()) || id === 'app' ? 'small' : 'big');
    window.scrollTo(0, 0);
  }

  function render() {
    ui.offline.hidden = true;
    ui.stopped.hidden = !state.stopped;
    ui.paused.hidden = !state.paused;
    renderBypass();
    renderDue();
    renderGone();
    renderAway(); renderSaves(); newsPart.draw(); helpPart.draw();
    ui.fillFolders();
    renderAsks();
    renderJobs();
    renderDrafts();
    renderAdder();
    renderEverywhere();
    renderFolders();
    renderAppOffer();
    settings.draw();
    flow.draw();
    jobsPart.draw();
    actsPart.draw();
    home.draw();
    terminalPart.draw();
    chatPart.draw();
    const count = flow.left(), ready = jobsPart.waiting(), acting = actsPart.waiting(), total = count + ready + acting;
    ui.actsCount.hidden = !acting; setText(ui.actsCount, String(acting));
    ui.tabs.online.hidden = !state.acts;
    ui.tabs.online.setAttribute('aria-label', acting ? 'Online, ' + acting + ' waiting for you' : 'Online');
    ui.workCount.hidden = !ready;
    setText(ui.workCount, String(ready));
    ui.tabs.work.setAttribute('aria-label', ready ? 'Jobs, ' + ready + ' waiting for you' : 'Jobs');
    ui.count.hidden = !count;
    setText(ui.count, count > 99 ? '99+' : String(count));
    ui.tabs.waiting.setAttribute('aria-label', count ? 'Review, ' + count + ' waiting for you' : 'Review');
    setText(ui.status, state.stopped ? 'Stopped' : state.paused ? 'Paused' : state.jobs.some((j) => j.running) || jobsPart.busy() ? state.model_off || state.model_saves === 'ask' ? 'On hold' : 'Reading\u2026' : 'Ready');
    ui.stop.hidden = state.stopped;
    ui.hold.hidden = state.stopped || !!state.paused;
    if (total !== lastCount) {
      const more = total > lastCount;
      if (more && lastCount === 0) {
        if (tab === 'app') showTab(count ? 'waiting' : ready ? 'work' : 'online'); // Setup left that screen up, and it has nothing more to say.
        shell.tell('show');
      }
      lastCount = total;
      document.title = (total ? '(' + total + ') ' : '') + 'Halfdoor';
      if (more || !total) say(total === 0 ? 'Nothing is waiting for you.' : total === 1 ? '1 is waiting for you.' : total + ' are waiting for you.');
    }
    if (first) { const wish = first; first = ''; showFirst(wish); }
    if (state.show && state.show !== shownAt) {
      // A button inside Claude asked, and nobody can tell who pressed it. Someone at work in this window keeps their screen.
      const text = state.show_from_claude && root.querySelector('.editor'); // A hidden window comes back with their text as they left it.
      if (shownAt && !(state.show_from_claude && (inUse() || (text && !document.hidden)))) { shell.tell('front'); if (text) { /* stays there */ } else if (state.show_first) showFirst(state.show_first); else if (count) showTab('waiting'); else if (ready && tab !== 'work') jobsPart.open(jobsPart.next().job_id); }
      shownAt = state.show;
    }
    applyEnabled();
  }
  let shownAt = 0;

  /** Where the floor asked to land. It only picks what is seen first, never a button, and ignores anything not here. */
  function showFirst(wish) {
    const at = wish.indexOf(':'), kind = wish.slice(0, at), id = wish.slice(at + 1);
    if (kind === 'tab' && (id === 'drafts' || id === 'privacy' || Object.hasOwn(ui.panels, id))) { showTab(id); return; }
    if (wish === 'tab:model') { settings.go('models', true); showTab('settings'); return; }
    if (kind === 'work') { if ((state.work || []).some((j) => j.job_id === id)) jobsPart.open(id); else showTab('work'); return; }
    if (kind === 'item' || kind === 'job') {
      if (kind === 'item') table.reveal(cards.get(id));
      showTab('waiting');
      flow.go(kind, id);
      return;
    }
    const f = kind === 'folder' && state.folders.find((x) => x.source === id);
    if (f) openFolder(f);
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

  /** Folders that the form in the Claude app no longer lists. Nothing starts in them until the person says so. */
  function renderGone() {
    const list = state.folders.filter((f) => (state.form_gone || []).includes(f.source)), sig = JSON.stringify(list.map((f) => f.source));
    if (ui.gone.dataset.v === sig) return;
    ui.gone.dataset.v = sig;
    const one = list.length === 1, tell = (keep, done) => act('form', '/api/form-folders', { keep }, done);
    ui.gone.replaceChildren(...(!list.length ? [] : [el('div', { class: 'banner warn' },
      el('span', { class: 'grow' }, 'Halfdoor\u2019s settings inside Claude no longer list ', list.map((f, i) => [i ? ', ' : '', '\u201c', bdi(folderName(f)), '\u201d']), '. An update can cause this. Keep ' + (one ? 'it' : 'them') + '? Claude can\u2019t use ' + (one ? 'it' : 'them') + ' until you choose.'),
      button(one ? 'Keep this folder' : 'Keep these folders', () => tell(true, 'Kept, with all your choices.')),
      button(one ? 'Remove it and forget its choices' : 'Remove them and forget their choices', () => tell(false, 'Removed from Halfdoor. Your files are untouched.'), { class: 'quiet' }))]));
  }

  /** True everywhere a sentence says where files are read. */
  const modelWhere = () => (state && state.other_computer ? 'the model on your other computer' : 'the model on this computer');
  const ModelWhere = () => modelWhere().replace('the', 'The');
  /** Stays on every screen for as long as files are read somewhere else. */
  function renderAway() {
    const o = state.other_computer, c = settings.chosen(), hidden = o && o.agreed && c && c.away_seen === o.address, sig = JSON.stringify([o || null, !!hidden]);
    if (ui.away.dataset.v === sig) return;
    ui.away.dataset.v = sig;
    ui.away.replaceChildren(...(!o || hidden ? [] : [el('div', { class: 'banner warn' },
      el('span', { class: 'grow' }, o.agreed ? ['Your files are read on another computer, ', bdi(o.address), '. The connection is ' + (o.encrypted ? '' : 'not ') + 'encrypted.']
        : ['The settings name a model on another computer, ', bdi(o.address), '. Private folders are not read there, because you have not agreed to it.']),
      o.agreed ? button('Read here instead', () => act('away', '/api/other-stop', {}, 'Your files are read on this computer again.')) : null,
      o.agreed ? button('Don\u2019t show this again', () => settings.save({ away_seen: o.address }, 'Hidden. It stays in Settings, under the model.'), { class: 'quiet' }) : button('Open Settings', () => { settings.go('models', true); showTab('settings'); }, { needs: '' }))]));
  }

  let sureSaves = false;
  /** Ollama writes what it reads to the disk, and Halfdoor's own copy of it did not start. No file is read before the person has chosen. */
  function renderSaves() {
    const how = state.model_saves, old = state.saved_at;
    if (how !== 'ask') sureSaves = false;
    const c = settings.chosen(), hidden = how === 'agreed' && !!c && c.saves_seen, sig = JSON.stringify([how || null, sureSaves, hidden]), draw = () => { renderSaves(); applyEnabled(); };
    if (ui.saves.dataset.v !== sig) {
      ui.saves.dataset.v = sig;
      const again = button('Try again', () => act('saves', '/api/model-again', {}, 'Tried again.'));
      ui.saves.replaceChildren(...(!how || hidden ? [] : how === 'agreed' ? [el('div', { class: 'banner warn' },
        el('span', { class: 'grow' }, 'Ollama saves the text of files it reads on this computer, and you agreed to that.'), again,
        button('Don\u2019t allow it any more', () => act('saves', '/api/model-saves', { agree: false }, 'No file is read while Ollama would save it.')),
        button('Don\u2019t show this again', () => settings.save({ saves_seen: true }, 'Hidden. You can change this in Settings, under Advanced.'), { class: 'quiet' }))]
        : sureSaves ? [yesNo('Confirm that Ollama may save your files\u2019 text', el('strong', null, 'Let Ollama save the text of your files?'), [
          'It saves the full text, with the real names, in a form that can be read back. Anyone who can use your account on this computer, and programs that run in it, could get to it.',
          'It stays for about a day after its last use, or longer if Ollama is closed. Backups of this computer may keep it. It is not sent to Claude.'],
          'Yes, read my files anyway', async () => { await act('saves', '/api/model-saves', { agree: true, confirm: true }, 'Files are read again.'); sureSaves = false; draw(); }, () => { sureSaves = false; draw(); })]
        : [el('div', { class: 'banner warn' },
          el('span', { class: 'grow' }, el('strong', null, 'Nothing is being read, because Ollama would save the text of your files on this computer. '),
            'Halfdoor normally prevents that by running a copy of Ollama of its own, and that copy did not start. Install the newest Ollama from ollama.com, then press \u201cTry again\u201d.'),
          again, button('Read my files anyway\u2026', () => { sureSaves = true; draw(); }, { class: 'quiet' }))]));
    }
    if (ui.saved.dataset.v === (old || '')) return;
    ui.saved.dataset.v = old || '';
    ui.saved.replaceChildren(...(!old ? [] : [el('div', { class: 'banner' },
      el('span', { class: 'grow' }, el('strong', null, 'Ollama may have saved texts it read earlier. '),
        'That can include files it read for Halfdoor before version 1.0.0. Leave Ollama open for a day without using it, and it clears them by itself. To clear them now, quit Ollama, press \u201cShow me\u201d, delete the folder \u201c', bdi(old.split(/[\\/]/).pop()), '\u201d there, and empty your trash. Your models stay.'),
      button('Show me', () => act('savedat', '/api/saved-folder', {}, 'The folder is open in another window.')),
      button('Got it', () => act('saved', '/api/settings', { saved_seen: true }, 'Halfdoor won\u2019t show this again.'), { class: 'quiet' }))]));
  }

  let bypassSig = '';
  function renderBypass() {
    const on = state.folders.filter((f) => f.level === 'bypass' || f.bypass_ends_at);
    const sig = JSON.stringify(on.map((f) => [f.source, f.bypass_ends_at, f.bypass_ends_at && left(f.bypass_ends_at)]));
    if (sig === bypassSig && ui.bypass.childElementCount === on.length) return;
    bypassSig = sig;
    ui.bypass.replaceChildren(...on.map((f) => el('div', { class: 'banner warn' },
      el('span', null, '\u26a0 Protection is paused for \u201c', bdi(folderName(f)), '\u201d',
        f.bypass_ends_at ? '. It comes back ' + left(f.bypass_ends_at) + ', at ' + clock(f.bypass_ends_at) : '', '.'),
      button('Turn it back on now', () => act('lv' + f.source, '/api/level', { source: f.source, level: 'ask_every', confirm: false }, 'Protection is back on.')))));
  }
