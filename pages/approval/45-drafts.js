  /* ---------- drafts ---------- */

  const STAND_IN = /\[\s*(\p{L}+)\s+(\d{1,6})\s*\]/gu;

  // Filled the same way the server does it, so the preview is what gets saved.
  function filled(text, draft, chosen, gap) {
    return text.replace(STAND_IN, (all, kind, n) => {
      const label = '[' + kind.toLowerCase() + ' ' + Number(n) + ']';
      return draft.names.some((x) => x.label === label) ? chosen[label].trim() || gap || label : all;
    });
  }

  function preview(view) {
    const out = document.createDocumentFragment();
    const text = view.draft.text;
    let last = 0;
    for (const m of text.matchAll(STAND_IN)) {
      const label = '[' + m[1].toLowerCase() + ' ' + Number(m[2]) + ']';
      if (!view.draft.names.some((x) => x.label === label)) continue;
      const value = view.chosen[label].trim();
      out.append(safe(text.slice(last, m.index)), el('mark', { class: value ? 'm-private' : 'ph', title: value ? 'Filled in from ' + label : 'Not chosen yet' }, safe(value || label)));
      last = m.index + m[0].length;
    }
    out.append(safe(text.slice(last)));
    return out;
  }

  function renderDrafts() {
    const nodes = [];
    for (const d of state.copies) {
      let view = draftViews.get(d.copy_id);
      // A draft never changes once sent, so its card is made once and typing in it is safe.
      if (!view) { view = makeDraft(d); draftViews.set(d.copy_id, view); }
      setText(view.expiry, 'Forgotten ' + left(d.expires_at) + ' if you do nothing.');
      const warned = state.folders.some((f) => f.source === d.source && f.warnings.length);
      view.routes.hidden = !warned;
      nodes.push(view.node);
    }
    for (const id of draftViews.keys()) if (!state.copies.some((d) => d.copy_id === id)) draftViews.delete(id);
    arrange(ui.drafts, nodes);
    ui.forget.hidden = !state.names_kept && !nodes.length;
    setText(ui.kept, 'When Claude sees a label such as [name 1], Halfdoor remembers the real name so it can fill in letters for you. It is kept in memory only and is gone about 4 hours after you last use Halfdoor. Forgetting now also removes drafts that are waiting.');
  }

  function makeDraft(d) {
    const view = { draft: d, chosen: {}, edited: null };
    const id = 'draft-' + (++uid);
    const folder = state.folders.find((f) => f.source === d.source);
    for (const n of d.names) view.chosen[n.label] = n.value || '';
    view.expiry = el('span', { class: 'muted' });
    view.body = el('div', { class: 'text', tabindex: '0', role: 'region', 'aria-label': 'The draft with real details' });
    view.title = el('span');
    const name = el('input', { type: 'text', id: id + '-name', autocomplete: 'off', spellcheck: 'false' });
    const place = el('input', { type: 'text', id: id + '-folder', autocomplete: 'off', spellcheck: 'false' });
    place.value = d.folder;
    let named = false;
    name.addEventListener('input', () => { named = true; });
    const error = el('p', { class: 'box bad', role: 'alert', hidden: true });
    const fail = (message, node) => { error.textContent = message; error.hidden = false; if (node) node.focus(); };
    const draw = () => {
      view.body.replaceChildren(preview(view));
      view.title.replaceChildren(bdi(filled(d.title, d, view.chosen)));
      if (!named) name.value = filled(d.title, d, view.chosen);
    };

    const fields = d.names.map((n, i) => {
      const input = el('input', { type: 'text', id: id + '-v' + i, list: id + '-l' + i, autocomplete: 'off', spellcheck: 'false' });
      input.value = view.chosen[n.label];
      input.addEventListener('input', () => { view.chosen[n.label] = input.value; error.hidden = true; draw(); });
      const unsure = n.value == null;
      return { n, input, row: el('li', null,
        el('div', null, el('label', { for: input.id }, el('mark', { class: 'ph' }, plain(n.label)), ' becomes'),
          unsure ? el('p', { class: 'box warn' }, '\u26a0 This could be more than one person or thing. Choose one, or type it.',
            el('span', { class: 'row' }, n.forms.map((f) => button(bdi(f), () => { input.value = view.chosen[n.label] = f; error.hidden = true; draw(); }, { needs: '' }))))
            : n.forms.length > 1 ? el('p', { class: 'muted' }, 'Also written: ', n.forms.filter((f) => f !== n.value).map((f, k) => [k ? ', ' : '', bdi(f)])) : null),
        input, el('datalist', { id: id + '-l' + i }, n.forms.map((f) => el('option', { value: f })))) };
    });
    const list = el('ul', { class: 'levels' }, fields.map((f) => f.row));

    const area = el('textarea', { 'aria-label': 'The draft. You can change it.' });
    area.addEventListener('input', () => { view.edited = area.value; });
    const edit = button('Edit the text', () => {
      const missing = fields.find((f) => !view.chosen[f.n.label].trim());
      if (missing) { fail('Choose what ' + missing.n.label + ' should say first.', missing.input); return; }
      area.value = view.edited = filled(d.text, d, view.chosen);
      view.body.replaceWith(area);
      for (const f of fields) f.input.disabled = true;
      edit.hidden = true; undo.hidden = false;
      area.focus();
    }, { needs: '' });
    const undo = button('Undo my edits', () => {
      view.edited = null;
      area.replaceWith(view.body);
      for (const f of fields) f.input.disabled = false;
      edit.hidden = false; undo.hidden = true;
      draw(); edit.focus();
    }, { needs: '' });
    undo.hidden = true;

    const save = button('Save on this computer', async () => {
      error.hidden = true;
      const missing = fields.find((f) => !view.chosen[f.n.label].trim());
      if (missing) { fail('Choose what ' + missing.n.label + ' should say first.', missing.input); return; }
      const body = { copy_id: d.copy_id, values: view.chosen, name: name.value, folder: place.value };
      if (view.edited !== null) body.text = view.edited;
      const done = await act(d.copy_id, '/api/copy-save', body, 'Saved.');
      if (done && ui) say('Saved: ' + done.saved + '. Claude was not told where it is or what it says.', true);
    }, { class: 'primary', needs: 'release' });
    const drop = button('Discard', () => act(d.copy_id, '/api/copy-discard', { copy_id: d.copy_id }, 'Discarded.'));

    const mail = mailDraft(() => {
      error.hidden = true;
      const missing = view.edited === null && fields.find((f) => !view.chosen[f.n.label].trim());
      if (missing) { fail('Choose what ' + missing.n.label + ' should say first.', missing.input); return null; }
      return { title: filled(d.title, d, view.chosen), text: view.edited !== null ? view.edited : filled(d.text, d, view.chosen) };
    });

    view.routes = el('p', { class: 'box warn', hidden: true }, '\u26a0 Claude may be able to open files in this folder without Halfdoor, so it could read the saved copy too. Open it in Folders to see why.');
    view.node = el('article', { class: 'job' },
      el('div', { class: 'item-head' }, el('h3', { tabindex: '-1' }, view.title), view.expiry),
      el('p', { class: 'muted' }, 'Claude wrote this with stand-ins. Your computer filled in the real details. A name can be wrong, so read it all before you use it.', d.format === 'docx' && /\*\S|^#/m.test(d.text) ? ' Marks such as ** and # become bold text and headings in the Word file.' : ''),
      list,
      el('div', { class: 'panel' }, el('h4', null, 'What will be saved'), el('div', { class: 'legend' }, el('mark', { class: 'm-private' }, 'Filled in on this computer')), view.body),
      el('div', { class: 'row' }, edit, undo),
      el('div', { class: 'row' }, el('label', { for: name.id }, 'File name'), name, el('span', { class: 'muted' }, '.' + d.format)),
      el('div', { class: 'row' }, el('label', { for: place.id }, 'Folder inside ', bdi(folder ? folderName(folder) : d.source)), place),
      view.routes,
      el('p', { class: 'muted' }, 'Keep the saved copy out of the chat. Dragging it in, or pasting from it, gives Claude the real details.'),
      error, el('div', { class: 'row' }, save, drop), mail);
    draw();
    return view;
  }
