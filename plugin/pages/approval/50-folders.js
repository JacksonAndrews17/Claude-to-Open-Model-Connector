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
    const sig = JSON.stringify([f, p && [p.kind, p.level, p.key], leftAlone.has(f.source + JSON.stringify(f.asked_for)), state.approval.bypass_minutes]);
    if (sig === view.sig) return;
    view.sig = sig;
    const hadNode = view.node.contains(document.activeElement);
    const had = hadNode && document.activeElement.getAttribute('data-fid');
    const out = [el('h3', null, bdi(f.source)),
      el('dl', { class: 'facts' },
        el('dt', null, 'Where it is'), el('dd', null, bdi(f.path)),
        el('dt', null, 'Kind'), el('dd', null, f.mode === 'private' ? 'Private: what Claude gets depends on the review level' : 'Open: Claude gets real file names and full results'),
        el('dt', null, 'Review level'), el('dd', null, f.mode === 'private' ? LEVEL_NAME[f.level] : 'None. Open folders are not reviewed.'),
        f.bypass_ends_at ? [el('dt', null, 'Bypass ends'), el('dd', null, clock(f.bypass_ends_at))] : null)];
    for (const w of f.warnings) out.push(el('p', { class: 'box warn' }, '\u26a0 Warning: ', safe(w)));
    if (f.asked_for && !leftAlone.has(f.source + JSON.stringify(f.asked_for))) out.push(askedFor(view, f));

    const redraw = (fid) => { view.sig = ''; drawFolder(view); applyEnabled(); if (fid) { const b = view.node.querySelector('[data-fid="' + fid + '"]'); if (b) b.focus(); } };
    const choose = (want, fid) => { pending.set(f.source, want); redraw(fid); };

    if (f.mode === 'private') {
      out.push(el('h4', null, 'Choose a review level'));
      out.push(el('ul', { class: 'levels' }, LEVELS.map((level) => {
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
      out.push(el('div', { class: 'row' }, button('Make this an open folder\u2026', () => choose({ kind: 'mode' }, 'back'), { fid: 'mode' })));
      if (p && p.kind === 'mode') out.push(confirmPanel(view, f, p, redraw));
      out.push(...seenSection(view, f, redraw, choose), previewSection(view, f));
    } else {
      out.push(el('div', { class: 'row' }, button('Make this a private folder', () => { pending.delete(f.source); act('md' + f.source, '/api/mode', { source: f.source, mode: 'private', confirm: false }, 'The folder is now private.'); }, { class: 'primary', fid: 'mode' })));
    }
    if (f.kind === 'mail') mailCard(view, f, out);
    view.node.replaceChildren(...out);
    if (had) {
      // A removed word takes its button with it: land on the box for new words instead.
      const b = view.node.querySelector('[data-fid="' + had + '"]') || (had.startsWith('pv-') ? view.wordInput : null);
      if (b) b.focus({ preventScroll: true });
    }
  }
