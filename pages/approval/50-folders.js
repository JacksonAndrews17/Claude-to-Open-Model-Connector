  /* ---------- folders ---------- */

  function renderFolders() {
    const nodes = [];
    for (const f of state.folders) {
      let view = folderViews.get(f.source);
      if (!view) { view = { node: el('article', { class: 'folder' }), sig: '' }; folderViews.set(f.source, view); }
      view.folder = f;
      drawFolder(view);
      nodes.push(view.node);
    }
    if (!nodes.length) nodes.push(ui.noFolders || (ui.noFolders = el('p', { class: 'empty' }, 'No folders are set up yet.')));
    arrange(ui.folderList, mailArrange(nodes));
  }

  function drawFolder(view) {
    const f = view.folder;
    const p = pending.get(f.source);
    const sig = JSON.stringify([f, p && [p.kind, p.level, p.key, p.path], leftAlone.has(f.source + JSON.stringify(f.asked_for)), state.approval.bypass_minutes, state.folders.length > 3]);
    if (sig === view.sig) return;
    view.sig = sig;
    const hadNode = view.node.contains(document.activeElement);
    const had = hadNode && document.activeElement.getAttribute('data-fid');
    const out = [el('h3', null, bdi(f.source)),
      el('dl', { class: 'facts' },
        el('dt', null, 'Where it is'), el('dd', null, bdi(f.path), f.broad ? '\nA whole home folder, drive or computer. You pick the files for each job.' : ''),
        f.inside ? [el('dt', null, 'Inside'), el('dd', null, bdi(f.inside), '. This folder keeps its own settings. Words hidden in ', bdi(f.inside), ' are hidden here too.')] : null,
        f.size ? [el('dt', null, 'Files'), el('dd', null, sizeText(f.size))] : null,
        el('dt', null, 'Kind'), el('dd', null, f.mode === 'private' ? 'Private: what Claude gets depends on the review level' : 'Open: Claude gets real file names and full results'),
        el('dt', null, 'Review level'), el('dd', null, f.mode === 'private' ? LEVEL_NAME[f.level] : 'None. Open folders are not reviewed.'),
        f.bypass_ends_at ? [el('dt', null, 'Bypass ends'), el('dd', null, clock(f.bypass_ends_at))] : null)];
    for (const w of f.warnings) out.push(el('p', { class: 'box warn' }, '\u26a0 Warning: ', safe(w)));
    for (const path of f.left_out) out.push(leftOut(view, f, path));
    if (f.asked_for && !leftAlone.has(f.source + JSON.stringify(f.asked_for))) out.push(askedFor(view, f));

    const redraw = (fid) => { view.sig = ''; drawFolder(view); applyEnabled(); if (fid) { const b = view.node.querySelector('[data-fid="' + fid + '"]'); if (b) b.focus(); } };
    const choose = (want, fid) => { pending.set(f.source, want); redraw(fid); };

    if (f.mode === 'private') {
      out.push(el('h4', null, 'Choose a review level'));
      out.push(el('ul', { class: 'levels' }, LEVELS.filter((level) => !(f.broad && level === 'bypass')).map((level) => {
        const current = level === f.level;
        const looser = LEVELS.indexOf(level) > LEVELS.indexOf(f.level);
        const row = el('li', { class: current ? 'current' : null },
          el('div', null, el('strong', null, LEVEL_NAME[level]), el('p', { class: 'muted' }, LEVEL_TRUTH[level])),
          current ? el('span', { class: 'badge' }, '\u2713 In use') : button(looser ? 'Loosen to this\u2026' : 'Use this', () => {
            if (looser) choose({ kind: 'level', level, minutes: String(state.approval.bypass_minutes) }, 'back');
            else { pending.delete(f.source); act('lv' + f.source, '/api/level', { source: f.source, level, confirm: false }, 'Review level changed.'); }
          }, { fid: 'lv-' + level }));
        if (!current) row.querySelector('button').setAttribute('aria-label', (looser ? 'Loosen to: ' : 'Use: ') + LEVEL_NAME[level] + ', for folder ' + plain(f.source));
        return [row, p && p.kind === 'level' && p.level === level ? el('li', null, confirmPanel(view, f, p, redraw)) : null];
      })));
      if (!f.broad) out.push(el('div', { class: 'row' }, button('Make this an open folder\u2026', () => choose({ kind: 'mode' }, 'back'), { fid: 'mode' })));
      if (p && p.kind === 'mode') out.push(confirmPanel(view, f, p, redraw));
      out.push(...seenSection(view, f, redraw, choose), previewSection(view, f));
    } else {
      out.push(el('div', { class: 'row' }, button('Make this a private folder', () => { pending.delete(f.source); act('md' + f.source, '/api/mode', { source: f.source, mode: 'private', confirm: false }, 'The folder is now private.'); }, { class: 'primary', fid: 'mode' })));
    }
    if (f.kind !== 'mail') {
      out.push(el('div', { class: 'job-actions' }, el('div', { class: 'row' }, button('Remove this folder\u2026', () => choose({ kind: 'remove' }, 'back'), { fid: 'remove' }))));
      if (p && p.kind === 'remove') out.push(yesNo('Confirm removing this folder', el('strong', null, 'Remove this folder from Halfdoor?'),
        'Your files stay where they are. Halfdoor forgets the folder\'s settings and its list of words, and stops any job running on it.' + (f.inside ? ' Its files will then follow the settings of the folder around it.' : ''),
        'Yes, remove it', () => { pending.delete(f.source); act('rm' + f.source, '/api/folder-remove', { source: f.source, confirm: true }, 'Folder removed.'); redraw('remove'); },
        () => { pending.delete(f.source); redraw('remove'); }));
    }
    if (f.kind === 'mail') mailCard(view, f, out);
    if (state.folders.length > 3) {
      // With many folders each one is a line to open. One that needs an answer is open already.
      const asks = p || f.left_out.length || f.bypass_ends_at || (f.asked_for && !leftAlone.has(f.source + JSON.stringify(f.asked_for))) || (f.kind === 'mail' && mailNeeds(f));
      const more = el('details', { class: 'fold' }, el('summary', { 'data-fid': 'fold' }, f.kind === 'mail' ? mailTitle(f) : bdi(f.path), el('br'), el('span', { class: 'muted' },
        (f.mode === 'private' ? LEVEL_NAME[f.level] : 'Open folder') + (f.size ? ' \u00b7 ' + filesText(f.size.files) + (f.size.counting ? ' so far' : '') : '') + (f.warnings.length ? ' \u00b7 \u26a0 ' + (f.warnings.length === 1 ? '1 warning' : f.warnings.length + ' warnings') : ''))), ...out.splice(1));
      more.open = !!(view.unfolded || asks);
      more.addEventListener('toggle', () => { view.unfolded = more.open; });
      out.push(more);
    }
    view.node.replaceChildren(...out);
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
    return asking ? yesNo('Confirm including this folder', el('strong', null, 'Include \u201c', bdi(path), '\u201d?'), 'Its files will follow the settings of ' + plain(f.source) + '. Any settings and words it had of its own are forgotten.',
      'Yes, include it', () => { pending.delete(f.source); act('in' + f.source, '/api/folder-include', { source: f.source, path, confirm: true }, 'Folder included.'); again('include'); }, () => { pending.delete(f.source); again('include'); })
      : el('div', { class: 'box warn' }, el('p', null, 'Left out: ', bdi(path), '. This private folder was taken out of the settings outside this page, so Halfdoor does not read it.'),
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
