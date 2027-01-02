  /* ---------- folders and mailboxes: a list, and one at a time ---------- */

  const places = { folders: { open: null }, mail: { open: null } };
  const placeOf = (f) => (f.kind === 'mail' ? 'mail' : 'folders');
  const CHEVRON = 'M9 5l7 7-7 7';

  const parts = (path) => String(path).split(/[\\/]+/).filter(Boolean);
  /** The name people know it by. The whole path is under Advanced. */
  function folderName(f) {
    if (f.kind === 'mail') { const a = mailAccount(f); return a.address || a.name; }
    const p = parts(f.path);
    return p.length ? (/^[A-Za-z]:$/.test(p.at(-1)) ? 'Drive ' + p.at(-1) : p.at(-1)) : 'This whole computer';
  }
  const nameOf = (source) => { const f = state.folders.find((x) => x.source === source); return f ? folderName(f) : source; };
  /** The checks in src/private/routes.ts speak to people who know the settings files. These say the same in a few words. */
  const CODE_WAY = 'Claude Code could open it', APP_WAY = 'A Claude add-on could open it', PART_WAY = 'Claude Code is partly blocked', WIN_WAY = 'Claude Code is mostly blocked', NO_CHECK = 'Not fully checked';
  const WAY_ORDER = [APP_WAY, CODE_WAY, PART_WAY, WIN_WAY, NO_CHECK];
  const WAYS = {
    [CODE_WAY]: 'Halfdoor controls only what goes through it. Claude\u2019s coding tool can open files by itself unless it is told to stay out. If nobody uses Claude Code on this computer, you can leave this.',
    [PART_WAY]: 'It is told not to open this folder, but a script it runs still could. To close that too, tick \u201cAlso limit the commands it runs\u201d in Settings.',
    [WIN_WAY]: 'It is told not to open this folder, but a script it runs still could. Windows has no way to close that, so avoid using Claude Code on this computer for private work.',
    [APP_WAY]: 'Another add-on in the Claude app can reach this folder, so Claude could read it without asking you. Turn it off in the Claude app, under Settings, then Extensions.',
    [NO_CHECK]: 'Halfdoor could not check every other way Claude might open this folder.',
  };
  const wayIn = (list) => {
    const all = new Set(list.map((w) => /could not be read|did not finish/.test(w) ? NO_CHECK : /Claude Desktop/.test(w) ? APP_WAY : /sandbox does not run/.test(w) ? WIN_WAY : /sandbox/.test(w) ? PART_WAY : CODE_WAY));
    if (all.has(CODE_WAY)) for (const w of [PART_WAY, WIN_WAY]) all.delete(w);
    return [...all].sort((a, b) => WAY_ORDER.indexOf(a) - WAY_ORDER.indexOf(b));
  };
  /** A message's own subject and date, without the code that keeps two alike apart. */
  const fileShown = (source, file) => {
    const m = state.folders.some((f) => f.source === source && f.kind === 'mail') && /^(\d{4}-\d\d-\d\d) (.*) \([0-9a-f]{8}\)$/s.exec(String(file));
    return m ? '\u201c' + m[2] + '\u201d, ' + new Date(m[1] + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : file;
  };
  const inside = (f) => parts(f.path).at(-2);
  const needsYou = (f) => f.left_out.length > 0 || !!(f.asked_for && !leftAlone.has(f.source + JSON.stringify(f.asked_for))) || (f.kind === 'mail' && mailNeeds(f));

  function openFolder(f, back) {
    const place = placeOf(f);
    places[place].open = back ? null : f.source;
    showTab(place);
    const to = back ? folderViews.get(f.source)?.row : folderViews.get(f.source)?.node.querySelector('h2');
    if (to) { if (!back) to.tabIndex = -1; to.focus({ preventScroll: true }); }
  }

  function renderFolders() {
    mailArrived();
    for (const f of state.folders) {
      let view = folderViews.get(f.source);
      if (!view) { view = { node: el('article'), sig: '', row: el('button', { type: 'button', class: 'line', on: { click: () => openFolder(view.folder) } }), rowSig: '' }; folderViews.set(f.source, view); }
      view.folder = f;
      drawRow(view);
      if (places[placeOf(f)].open === f.source) drawFolder(view);
    }
    for (const [place, box] of [['folders', ui.folderList], ['mail', ui.mailList]]) {
      const list = state.folders.filter((f) => placeOf(f) === place), at = places[place];
      if (at.open && !list.some((f) => f.source === at.open)) at.open = null;
      const nodes = at.open ? [folderViews.get(at.open).node] : [ui[place + 'Head'] || (ui[place + 'Head'] = el('div')), ...(list.length ? [ui[place + 'Rows'] || (ui[place + 'Rows'] = el('div', { class: 'card lines' }))] : [])];
      if (!at.open && list.length) arrange(ui[place + 'Rows'], list.map((f) => folderViews.get(f.source).row));
      if (!at.open) setHead(place, list.length);
      arrange(box, place === 'mail' ? mailArrange(nodes, !!at.open) : nodes);
    }
    ui.adder.hidden = !!places.folders.open;
  }

  function setHead(place, n) {
    const head = ui[place + 'Head'], sig = !!n + '|' + !!state.other_computer;
    if (head.dataset.v === sig) return;
    head.dataset.v = sig;
    head.replaceChildren(...(place === 'folders'
      ? [el('h2', null, 'Folders'), el('p', { class: 'lead' }, n ? ModelWhere() + ' can read these for you. Halfdoor never gives Claude the files.' : 'Add a folder, and your own model can read it for you. Halfdoor never gives Claude the files.')]
      : [el('h2', null, 'Mail'), el('p', { class: 'lead' }, state.other_computer ? 'Your other computer is doing the reading now, and mail is never read there. Mail waits until you read on this computer again.' : 'Let your own model read mail for you. You choose what it may read, and what Claude gets is up to you.')]));
  }

  function drawRow(view) {
    const f = view.folder, level = f.mode === 'private' ? f.level : 'open';
    const sig = JSON.stringify([f.path, level, f.size, f.warnings.length, needsYou(f), f.kind === 'mail' && state.mail?.boxes.find((b) => b.source === f.source)]);
    if (sig === view.rowSig) return;
    view.rowSig = sig;
    const mail = f.kind === 'mail';
    const notes = [mail ? mailAccount(f).name : null, LEVEL_ROW[level], f.size && !mail ? filesText(f.size.files) + (f.size.counting ? ' so far' : '') : null].filter(Boolean).join(' \u00b7 ');
    view.row.replaceChildren(icon(SCREENS.find((s) => s[0] === placeOf(f))[2]), el('span', { class: 'grow' }, el('strong', null, bdi(folderName(f))), el('span', { class: 'muted' }, notes)),
      needsYou(f) ? el('span', { class: 'pill' }, mail ? (state.mail?.boxes.find((b) => b.source === f.source)?.signed_in === false ? 'Sign in again' : 'Choose what Halfdoor may read') : 'Needs you') : f.warnings.length ? el('span', { class: 'pill' }, wayIn(f.warnings)[0]) : '', icon(CHEVRON));
  }

  const SEEN = { people: 'names of people', organisations: 'names of organizations', contact: 'contact details', numbers: 'account and ID numbers', health: 'health details', dates: 'dates', amounts: 'amounts' };
  /** The whole setting in one line. Kept in step with LEVEL_TRUTH. */
  function claudeGets(f) {
    if (f.mode !== 'private') return 'every answer in full, and real file names. Nothing is hidden or held for you.';
    const pv = f.privacy, all = Object.keys(GROUP_SHORT), seen = all.filter((g) => !pv.hide.includes(g)), mail = f.kind === 'mail';
    const names = [!mail && pv.folder_name === 'shown' && 'folder name', pv.file_names === 'shown' && (mail ? 'subjects' : 'file names')].filter(Boolean);
    const named = names.length ? ' It also gets the real ' + andList(names) + '.' : '';
    if (f.level === 'bypass') return 'every answer in full, because protection is paused.' + (scansWait() ? ' Only answers from scans wait for you.' : '') + named;
    return { ask_every: 'only the answers you have read and sent.', ask_per_job: 'only the answers you send, once you have seen the whole job.', ask_if_flagged: 'answers that look fine right away, and the rest when you send them.', auto: 'every answer right away, except ' + (scansWait() ? 'scans and ' : '') + 'very long ones' + (limit('unfinished') === 'level' ? '.' : ', and ones a check could not finish.') }[f.level]
      + (f.follow === 'progress' ? ' It also sees how far a job on all files is.' : '') + (seen.length === all.length ? (pv.codes === 'shown' ? ' Only your own words are hidden.' : ' Only passwords, codes and your own words are hidden.') : ' Private details are hidden where Halfdoor finds them.' + (seen.length ? ' ' + andList(seen.map((g) => SEEN[g])).replace(/^./, (c) => c.toUpperCase()) + ' are shown.' : '') + (pv.codes === 'shown' ? ' Passwords and long codes are shown.' : '')) + named;
  }

  function drawFolder(view) {
    const f = view.folder, mail = f.kind === 'mail';
    const p = pending.get(f.source);
    const sig = JSON.stringify([f, p && [p.kind, p.level, p.key, p.path], onlinePart.sig(), leftAlone.has(f.source + JSON.stringify(f.asked_for)), state.approval.bypass_minutes, state.limits]);
    if (sig === view.sig) return;
    view.sig = sig;
    const had = view.node.contains(document.activeElement) && document.activeElement.getAttribute('data-fid');
    const redraw = (fid) => { view.sig = ''; drawFolder(view); applyEnabled(); if (fid) { const b = view.node.querySelector('[data-fid="' + fid + '"]'); if (b) b.focus(); } };
    const choose = (want, fid) => { pending.set(f.source, want); redraw(fid); };
    const at = inside(f), secret = f.mode === 'private';

    const out = [
      el('button', { type: 'button', class: 'quiet back', 'data-fid': 'list', on: { click: () => openFolder(f, true) } }, '\u2190 ' + (mail ? 'All mailboxes' : 'All folders')),
      el('h2', null, bdi(folderName(f))),
      el('p', { class: 'lead' }, mail ? mailAccount(f).name : [at ? ['In ', bdi(at), '. '] : null, f.size ? sizeText(f.size) : null, f.broad && limit('picking') !== 'claude' ? ' You pick the files for each job.' : null]),
      el('p', { class: 'gets' }, el('strong', null, 'Claude gets: '), claudeGets(f)),
      secret ? el('div', { class: 'row own' }, button(f.privacy.words.length ? 'Your own words to hide: ' + f.privacy.words.length : 'Add your own words to hide', () => {
        const part = view.node.querySelector('[data-fid="pv-words"]')?.parentElement;
        if (!part) return;
        part.open = true; part.scrollIntoView({ block: 'start' }); view.wordInput.focus({ preventScroll: true });
      }, { fid: 'own-words', needs: '' })) : null,
      f.warnings.length ? el('div', { class: 'box warn' }, wayIn(f.warnings).map((w) => [el('p', null, el('strong', null, w + '.')), el('p', null, WAYS[w])]),
        wayIn(f.warnings).some((w) => w === CODE_WAY || w === PART_WAY) ? el('div', { class: 'row' }, button('Keep it out', () => { settings.go('guard', true); showTab('settings'); }, { fid: 'guard', needs: '' })) : null,
        el('details', { class: 'small' }, el('summary', null, 'Advanced'), f.warnings.map((w) => el('p', null, safe(w))))) : null,
      ...f.left_out.map((path) => leftOut(view, f, path)),
      f.asked_for && !leftAlone.has(f.source + JSON.stringify(f.asked_for)) ? askedFor(view, f) : null];
    if (mail) { mailStart(); out.push(el('section', { class: 'card' }, mailBoxFor(f.source).node)); }

    if (secret) {
      const asking = p && p.kind === 'level' && p.level !== 'bypass' ? p.level : null;
      out.push(el('section', { class: 'card' }, el('h3', null, 'When should Halfdoor check with you?'),
        levelCards({ name: 'level-' + f.source, current: f.level, asking, fid: 'lv-',
          pick(level) {
            if (LEVELS.indexOf(level) > LEVELS.indexOf(f.level)) choose({ kind: 'level', level }, 'back');
            else { pending.delete(f.source); redraw(); act('lv' + f.source, '/api/level', { source: f.source, level, confirm: false }, 'Changed.'); }
          },
          confirm: asking && confirmPanel(view, f, p, redraw) })));
      const seen = el('section', { class: 'card' }, el('h3', null, 'What Claude can see'), seenSection(view, f, redraw, choose));
      const preview = el('section', { class: 'card' }, previewSection(view, f));
      if (mail) { mailSeen(seen, f); mailReword(preview); }
      out.push(seen, preview);
    } else {
      out.push(el('section', { class: 'card' }, el('h3', null, 'This folder is open'), el('p', null, 'This is for files with nothing private in them.'),
        el('div', { class: 'row' }, button('Make it private', () => { pending.delete(f.source); act('md' + f.source, '/api/mode', { source: f.source, mode: 'private', confirm: false }, 'The folder is now private.'); }, { class: 'primary', fid: 'mode' }))));
    }

    if (f.online) out.push(onlinePart.folder(f, redraw));
    const more = view.more || (view.more = { open: false });
    const advanced = el('details', { class: 'card', open: more.open || (p && (p.kind === 'mode' || p.level === 'bypass')) || undefined }, el('summary', { 'data-fid': 'more' }, 'Advanced'),
      el('dl', { class: 'facts' },
        mail ? null : [el('dt', null, 'Where it is'), el('dd', null, bdi(f.path))],
        f.inside ? [el('dt', null, 'Inside'), el('dd', null, bdi(nameOf(f.inside)), '. It keeps its own settings. Words hidden there are hidden here too.')] : null,
        el('dt', null, 'Claude calls it'), el('dd', null, bdi(f.source))),
      secret && !mail && !f.broad ? [
        el('div', { class: 'choice-row' }, el('div', null, el('strong', null, 'Pause protection for a while'), el('p', { class: 'muted' }, LEVEL_TRUTH.bypass)),
          button('Pause\u2026', () => choose({ kind: 'level', level: 'bypass', minutes: String(state.approval.bypass_minutes) }, 'back'), { fid: 'lv-bypass' })),
        p && p.kind === 'level' && p.level === 'bypass' ? confirmPanel(view, f, p, redraw) : null,
        el('div', { class: 'choice-row' }, el('div', null, el('strong', null, 'Make this an open folder'), el('p', { class: 'muted' }, 'For files with nothing private in them. Claude gets full answers and real file names.')),
          button('Make it open\u2026', () => choose({ kind: 'mode' }, 'back'), { fid: 'mode' })),
        p && p.kind === 'mode' ? confirmPanel(view, f, p, redraw) : null] : null);
    advanced.addEventListener('toggle', () => { more.open = advanced.open; });
    out.push(advanced);

    if (!mail) {
      out.push(p && p.kind === 'remove' ? yesNo('Confirm removing this folder', el('strong', null, 'Remove this folder from Halfdoor?'),
        'Your files stay where they are. Halfdoor forgets the folder\'s settings and its list of words, and stops any job running on it.' + (f.inside ? ' Its files will then follow the settings of the folder around it.' : ''),
        'Yes, remove it', () => { pending.delete(f.source); act('rm' + f.source, '/api/folder-remove', { source: f.source, confirm: true }, 'Folder removed.'); redraw('remove'); },
        () => { pending.delete(f.source); redraw('remove'); })
        : el('div', { class: 'row' }, button('Remove this folder\u2026', () => choose({ kind: 'remove' }, 'back'), { class: 'quiet stop', fid: 'remove' })));
    }
    view.node.replaceChildren(...out.filter(Boolean));
    if (had) {
      // A removed word takes its button with it: land on the box for new words instead.
      const b = view.node.querySelector('[data-fid="' + had + '"]') || (had.startsWith('pv-') ? view.wordInput : null);
      if (b) b.focus({ preventScroll: true });
    }
  }

  const number = (n) => n.toLocaleString('en');
  const filesText = (n) => number(n) + (n === 1 ? ' file' : ' files');
  function sizeText(s) {
    return filesText(s.files) + ' the model can read' + (s.counting ? ' so far. Still looking\u2026' : s.cut ? '. There are more, but this is the most Halfdoor lists.' : '.')
      + (s.unopened ? ' ' + (s.unopened === 1 ? '1 folder' : number(s.unopened) + ' folders') + ' could not be opened. Your computer may be keeping Halfdoor out of them.' : '');
  }
  // A warning box with a yes that shows Claude more, or takes something away, and a way back.
  function yesNo(label, title, text, yes, onYes, onNo) {
    return el('div', { class: 'box warn', role: 'group', 'aria-label': label }, el('p', null, title), [].concat(text).map((t) => el('p', null, t)),
      el('div', { class: 'row' }, button(yes, onYes, { class: 'loosen', fid: 'yes' }), button('Keep it as it is', onNo, { needs: '', fid: 'back' })));
  }
  function leftOut(view, f, path) {
    const p = pending.get(f.source), asking = p && p.kind === 'include' && p.path === path;
    const again = (fid) => { view.sig = ''; drawFolder(view); applyEnabled(); const b = view.node.querySelector('[data-fid="' + fid + '"]'); if (b) b.focus(); };
    return asking ? yesNo('Confirm including this folder', el('strong', null, 'Include \u201c', bdi(parts(path).at(-1) || path), '\u201d?'), 'Its files will follow the settings of ' + plain(folderName(f)) + '. Any settings and words it had of its own are forgotten.',
      'Yes, include it', () => { pending.delete(f.source); act('in' + f.source, '/api/folder-include', { source: f.source, path, confirm: true }, 'Folder included.'); again('include'); }, () => { pending.delete(f.source); again('include'); })
      : el('div', { class: 'box warn' }, el('p', null, 'Left out: ', bdi(path), '. This private folder was taken out of the settings by something other than this window, so Halfdoor does not read it.'),
        button('Include it\u2026', () => { pending.set(f.source, { kind: 'include', path }); again('back'); }, { fid: 'include' }));
  }

  /** Redraws a part of the page and keeps the keyboard where it was. */
  function swap(node, kids, fid) {
    const now = fid || (node.contains(document.activeElement) && document.activeElement.getAttribute('data-fid'));
    const scroll = node.querySelector('.picks')?.scrollTop;
    node.replaceChildren(...kids.flat(Infinity).filter(Boolean));
    if (scroll && node.querySelector('.picks')) node.querySelector('.picks').scrollTop = scroll;
    applyEnabled();
    if (now) { const b = [...node.querySelectorAll('[data-fid]')].find((n) => n.getAttribute('data-fid') === now); if (b) b.focus({ preventScroll: !fid }); }
  }
  /** Like act, but hands back the answer or the error for the caller to show. */
  async function ask(method, path, body) {
    const gen = generation;
    try { const data = await call(method, path, body); return gen === generation ? { data } : {}; }
    catch (e) {
      if (gen !== generation) return {};
      if (e.status === 401) { gate('expired'); return {}; }
      return { error: e.status ? e.message : 'Could not reach the page\'s program.', code: e.code };
    }
  }
  function tick(path, label, set, after) {
    const box = el('input', { type: 'checkbox', 'data-fid': 'tick-' + path, on: { change: () => { if (box.checked) set.add(path); else set.delete(path); after(); } } });
    box.checked = set.has(path);
    return el('label', null, box, el('span', null, label));
  }
