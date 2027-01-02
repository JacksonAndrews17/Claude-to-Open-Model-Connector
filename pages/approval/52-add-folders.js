  /* ---------- adding folders ---------- */

  const adder = { open: false, places: null, at: null, browse: null, chosen: new Map(), confirm: false, error: '', busy: false };
  async function openAdder() {
    const a = adder;
    a.open = true; renderAdder('close');
    const [p, b] = await Promise.all([ask('GET', '/api/places'), ask('GET', '/api/browse')]);
    a.places = p.data ? p.data.places : []; a.browse = b.data || null; a.error = p.error || b.error || ''; renderAdder();
  }
  function renderAdder(fid) {
    const a = adder;
    const sig = JSON.stringify([startNow(), a.open, a.places, a.at, a.browse, [...a.chosen], a.confirm, a.error, a.busy]);
    if (!fid && ui.adder.dataset.v === sig) return;
    ui.adder.dataset.v = sig;
    const again = (f) => renderAdder(f);
    const title = el('h3', null, 'Add a folder');
    if (!a.open) {
      return swap(ui.adder, [title, el('p', null, 'One folder, several, or a whole drive. Everything you add starts private.' + startWords()),
        el('div', { class: 'row' }, button('Add a folder\u2026', openAdder, { class: 'primary', fid: 'open' }))], fid);
    }
    const close = () => { Object.assign(a, { open: false, places: null, browse: null, confirm: false, error: '' }); a.chosen.clear(); again('open'); };
    const set = { has: (k) => a.chosen.has(k), add: () => {}, delete: (k) => a.chosen.delete(k) };
    const row = (key, paths, label, broad, added) => el('li', null, added ? el('label', null, el('span', { class: 'badge' }, '\u2713 Added'), el('span', null, label))
      : tick(key, label, Object.assign({}, set, { add: () => a.chosen.set(key, { paths, name: key, broad }) }), () => { a.confirm = false; a.error = ''; again(); }));
    const go = async (path, f) => {
      const r = await ask('GET', '/api/browse?path=' + encodeURIComponent(path));
      if (r.data) { a.browse = r.data; a.error = ''; } else a.error = r.error || '';
      again(f);
      if (r.data) ui.adder.querySelectorAll('.picks')[1]?.scrollTo(0, 0);
    };
    const b = a.browse, picked = [...a.chosen.values()], broad = picked.some((c) => c.broad);
    const send = async (confirm) => {
      a.busy = true; again();
      const r = await ask('POST', '/api/folder-add', { paths: [...new Set(picked.flatMap((c) => c.paths))], confirm });
      a.busy = false;
      if (r.data) { const n = r.data.added; close(); say(n === 0 ? 'Those folders were already there.' : n === 1 ? '1 folder added, as private.' : n + ' folders added, as private.', true); poll(); return; }
      if (r.code === 'needs_confirmation') a.confirm = true; else a.error = r.error || '';
      again(a.confirm ? 'back' : 'add');
    };
    swap(ui.adder, [title,
      el('p', { class: 'muted' }, 'Tick as many as you like. What you add is private: Claude gets nothing from it until you send it. ' + (limit('files') === 'all' ? '' : 'Hidden files, and files and folders named like passwords or keys, are not read. ') + 'The checks for private details were made and tested in English, and are likely to miss more in other languages.'),
      a.places ? [el('h4', null, 'Usual places'), el('ul', { class: 'picks' }, [...a.places].sort((x, y) => x.broad - y.broad).map((p) => row('place:' + p.label, p.paths, safe(p.label), p.broad, p.added)))] : el('p', null, 'Looking\u2026'),
      b ? [el('h4', null, 'Or find a folder'), el('p', { class: 'muted' }, 'Looking in ', el('strong', null, bdi(parts(b.path).at(-1) || b.path))),
        el('div', { class: 'row' }, b.parent ? button('\u2191 Up one folder', () => go(b.parent, 'up'), { fid: 'up' }) : null),
        b.folders.length ? el('ul', { class: 'picks' }, b.folders.map((d) => { const li = row(d.path, [d.path], bdi(d.name), false, d.added); const o = button('Open', () => go(d.path, 'up'), { fid: 'go-' + d.path }); o.setAttribute('aria-label', 'Open ' + plain(d.name)); li.append(o); return li; })) : el('p', { class: 'muted' }, 'No folders in here.'),
        b.more ? el('p', { class: 'muted' }, 'And ' + number(b.more) + ' more that are not shown.') : null] : null,
      picked.length ? el('p', null, el('strong', null, 'Chosen: '), picked.map((c, i) => [i ? ', ' : '', bdi(c.name.startsWith('place:') ? c.name.slice(6) : parts(c.name).at(-1) || c.name)])) : null,
      a.error ? el('p', { class: 'box bad', role: 'alert' }, safe(a.error)) : null,
      a.confirm ? yesNo('Confirm adding a large area', el('strong', null, 'Let the local model read this much?'), [
        ModelWhere() + ' may read documents anywhere in it: text, Word, PDF, Excel and CSV files, and saved emails. Claude can\'t. ' + (limit('picking') === 'claude' ? 'Nothing' : 'You pick the files for every job, and nothing') + ' goes to Claude until you send it, unless you choose otherwise.',
        'Left out: system files, app data, hidden files, other people\'s accounts, and anything named like a password or key. A password written inside an ordinary document is not noticed, so look for those when you review.',
        'Your computer may ask you to allow access to places such as Desktop, Documents and Downloads. The name it shows may be \u201cnode\u201d.'],
        'Yes, add it', () => send(true), () => { a.confirm = false; again('add'); })
        : el('div', { class: 'row' },
          picked.length ? button(a.busy ? 'Adding\u2026' : picked.length === 1 ? 'Add 1 choice' : 'Add ' + picked.length + ' choices', () => { if (a.busy) return; if (broad) { a.confirm = true; again('back'); } else send(false); }, { class: 'primary', fid: 'add' }) : null,
          button('Cancel', close, { needs: '', fid: 'close' }))], fid);
  }
