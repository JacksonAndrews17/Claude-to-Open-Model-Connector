  /* ---------- picking files for a job ---------- */

  function renderAsks() {
    const nodes = state.asks.map((a) => {
      let view = askViews.get(a.id);
      if (!view) {
        view = { node: el('article', { class: 'job' }), at: '', look: null, ticked: new Set(), error: '', sig: '' };
        askViews.set(a.id, view);
        view.ask = a;
        loadPick(view);
      } else if (view.look?.counting || (view.look?.search && !view.look.search.done)) loadPick(view);
      view.ask = a;
      drawAsk(view);
      return view.node;
    });
    for (const id of askViews.keys()) if (!state.asks.some((a) => a.id === id)) askViews.delete(id);
    arrange(ui.asks, nodes);
  }

  async function loadPick(view, fid) {
    if (view.loading && !fid) return;
    const at = view.at, turn = view.loading = (view.loading || 0) + 1;
    const r = await ask('GET', '/api/pick?id=' + encodeURIComponent(view.ask.id) + '&at=' + encodeURIComponent(at));
    if (turn !== view.loading) return;
    view.loading = 0;
    if (r.data) view.look = r.data; else if (r.error) view.error = r.error;
    drawAsk(view, fid);
  }

  function drawAsk(view, fid) {
    const a = view.ask, l = view.look;
    const sig = JSON.stringify([a, l, [...view.ticked], view.error]);
    if (!fid && view.sig === sig) return;
    view.sig = sig;
    const again = (f) => drawAsk(view, f);
    const go = (at) => { view.at = at; view.error = ''; loadPick(view, 'up'); };
    const send = async (paths, matching, best) => {
      const r = await ask('POST', '/api/pick', { id: a.id, paths, matching, best: !!best });
      if (r.data) { say((state.folders.some((f) => f.source === a.source && f.kind === 'mail') ? number(r.data.files) + (r.data.files === 1 ? ' message' : ' messages') : filesText(r.data.files)) + ' given to this job. Tell Claude you have picked, if it has stopped waiting.', true); poll(); } else { view.error = r.error || ''; again(); }
    };
    const inside = (p) => [...view.ticked].some((t) => t !== p && p.startsWith(t + '/'));
    const name = (p) => p.slice(p.lastIndexOf('/') + 1);
    const line = (p, label, open) => {
      const li = el('li', null, inside(p) ? el('label', null, el('span', { class: 'badge' }, '\u2713'), el('span', null, label)) : tick(p, label, view.ticked, () => { view.error = ''; again(); }));
      if (open) { const b = button('Open', () => go(p), { fid: 'go-' + p }); b.setAttribute('aria-label', 'Open ' + plain(name(p))); li.append(b); }
      return li;
    };
    const has = !!a.find, deep = has && a.find.look_in === 'text_and_names', s = l && l.search;
    const most = has ? a.find.max_files : 0, some = has && l && l.matching > most;
    const closed = s ? [s.unread && filesText(s.unread) + (s.unread === 1 ? ' has' : ' have') + ' pages that could not be searched, such as scans', s.away && filesText(s.away) + (s.away === 1 ? ' is' : ' are') + ' kept only in the cloud and ' + (s.away === 1 ? 'was' : 'were') + ' left there'].filter(Boolean) : [];
    const box = state.folders.find((f) => f.source === a.source && f.kind === 'mail');
    swap(view.node, [
      el('h2', null, 'Pick the files for: ', bdi(a.label)),
      el('p', null, (deep ? 'Halfdoor looks for the words below inside your files, on this computer. ' : '') + 'The model has read nothing yet. It will read only what you pick here, and answers still follow your review level.'),
      el('dl', { class: 'facts' },
        el('dt', null, 'Claude asked for'), el('dd', null, safe(a.instruction), standsFor(a.stands_for)),
        box ? mailJobFacts(box) : [el('dt', null, 'Folder'), el('dd', null, bdi(a.source), ' (', bdi(a.path), ')')],
        has ? [el('dt', null, deep ? 'Words to look for' : 'Names to look for'), el('dd', null, a.find.words.map((m, i) => [i ? (a.find.match === 'all' ? ' and ' : ' or ') : '', '\u201c', bdi(m), '\u201d']), a.find.file_types ? ', in ' + a.find.file_types.join(', ') + ' files only' : '')] : null),
      !l ? el('p', null, view.error ? '' : 'Looking through the folder\u2026') : [
        el('p', { class: 'muted' }, filesText(l.total) + ' in this folder' + (has ? ', ' + number(l.matching) + (deep ? ' with these words' : ' with a matching name or folder') : '') + '.' + (l.counting ? ' Still looking\u2026' : '') + ' One job can take ' + number(a.most) + '. Claude is not told these numbers, only how many files you give it.'),
        s ? el('p', { class: s.failed ? 'box bad' : 'muted' }, s.failed ? 'The search stopped because this folder could not be looked through. You can still pick files yourself.'
          : s.done ? 'The search is finished.' + (l.matching ? '' : ' No file has these words.') : s.of ? 'Searched ' + number(s.searched) + ' of ' + filesText(s.of) + ' so far. You can wait, or pick now.' : 'The search is starting\u2026',
          closed.length ? ' ' + closed.join(', and ') + '. Files like that may have the words too.' : '') : null,
        has && l.matching ? el('div', { class: 'row' },
          some ? button('Use the best ' + number(most) + ' of ' + number(l.matching) + ' that match', () => send([''], true, true), { class: 'primary', needs: 'release', fid: 'best' }) : null,
          l.matching <= a.most ? button('Use ' + (some ? 'all ' : 'the ') + filesText(l.matching) + ' that match' + (l.matching === 1 ? 'es' : ''), () => send([''], true), { class: some ? null : 'primary', needs: 'release', fid: 'match' }) : null) : null,
        el('h4', null, has && l.matching ? 'Or pick yourself' : 'Pick folders or files'),
        el('p', null, 'In ', l.at ? bdi(l.at) : 'the top of this folder'),
        el('div', { class: 'row' }, l.at ? button('\u2191 Up one folder', () => go(l.at.includes('/') ? l.at.slice(0, l.at.lastIndexOf('/')) : ''), { fid: 'up' }) : null),
        el('ul', { class: 'picks' },
          l.folders.map((f) => line(f.path, [el('strong', null, bdi(name(f.path))), ' \u00b7 ' + filesText(f.files) + ' ', f.matching ? el('span', { class: 'hit' }, number(f.matching) + (f.matching === 1 ? ' match' : ' match')) : null], true)),
          l.files.map((f) => line(f.path, [bdi(name(f.path)), ' ', f.matching ? el('span', { class: 'hit' }, f.words ? f.words.map((w, i) => [i ? ', ' : '', bdi(w)]) : 'match') : null]))),
        l.more ? el('p', { class: 'muted' }, 'And ' + number(l.more) + ' more that are not shown. Open a folder or tick the whole one.') : null,
        view.ticked.size ? el('p', null, el('strong', null, 'Picked: '), [...view.ticked].map((t, i) => [i ? ', ' : '', bdi(t)])) : null],
      view.error ? el('p', { class: 'box bad', role: 'alert' }, safe(view.error)) : null,
      el('div', { class: 'row' },
        view.ticked.size ? button('Use what I picked', () => send([...view.ticked], false), { class: has && l && l.matching ? null : 'primary', needs: 'release', fid: 'use' }) : null,
        button('Give it no files', () => act('none' + a.id, '/api/pick-none', { id: a.id }, 'Turned down. The model read nothing.'), { fid: 'none' }))], fid);
    if (box) mailReword(view.node);
  }
