  /* ---------- preview a file ---------- */
  // Everything shown goes through safe(), plain() or textContent, as on the rest of the page.

  const PREVIEW_MS = 280000;
  const seenSettings = (f) => JSON.stringify([f.privacy, f.level]);

  /** Made once per folder and kept, so a choice, typing or a result survives every redraw. */
  function previewSection(view, f) {
    const v = view.preview || (view.preview = makePreview(view));
    v.settingsChanged(f);
    return v.node;
  }

  function makePreview(view) {
    const id = 'pf-' + (++uid);
    const source = view.folder.source;
    let running = null;
    let shown = null;   // the last result
    let settings = '';  // the folder's choices when it was made
    let listing = 0;
    let typing = 0;

    const find = el('input', { id: id + '-find', type: 'text', autocomplete: 'off', spellcheck: 'false', 'data-fid': id + '-find' });
    const list = el('select', { id: id + '-file', size: '6', 'data-fid': id + '-file' });
    const count = el('p', { class: 'muted', role: 'status' });
    const words = el('textarea', { id: id + '-words', rows: '3', spellcheck: 'false', 'data-fid': id + '-words', 'aria-describedby': id + '-wordhelp' });
    const ask = el('input', { id: id + '-ask', type: 'text', maxlength: '4000', autocomplete: 'off', 'data-fid': id + '-ask', 'aria-describedby': id + '-askhelp' });
    const go = button('Preview', () => run(1), { class: 'primary', fid: id + '-go' });
    const stop = button('Stop', () => { if (running) running.abort(); }, { needs: '', fid: id + '-stop' });
    const status = el('p', { role: 'status', class: 'muted' });
    const error = el('p', { class: 'box bad', role: 'alert', hidden: true });
    const stale = el('div', { class: 'box warn', hidden: true }, el('p', null, 'This folder\'s settings changed after this preview was made.'),
      el('div', { class: 'row' }, button('Update the preview', () => run(shown && shown.part ? shown.part.n : 1))));
    const out = el('div');
    stop.hidden = true;

    async function loadFiles() {
      const mine = ++listing;
      const gen = generation;
      try {
        const r = await call('GET', '/api/files?source=' + encodeURIComponent(source) + '&find=' + encodeURIComponent(find.value.trim()), undefined, undefined, 30000);
        if (gen !== generation || mine !== listing) return;
        const was = list.value;
        list.replaceChildren(...r.files.map((name) => { const o = el('option', null, plain(name)); o.value = name; return o; }));
        if (r.files.includes(was)) list.value = was; else if (r.files.length) list.selectedIndex = 0;
        setText(count, !r.total ? 'No readable files match.' : r.total > r.files.length ? 'Showing ' + r.files.length + ' of ' + r.total + ' files. Type part of a name to find others.' : r.total + (r.total === 1 ? ' file' : ' files'));
      } catch (e) {
        if (gen !== generation || mine !== listing) return;
        if (e.status === 401) { gate('expired'); return; }
        setText(count, 'The files could not be listed. ' + (e.status ? plain(e.message) : ''));
      } finally { reword(); }
    }
    // A mailbox is previewed the same way, but holds messages.
    function reword() { if (view.folder.kind === 'mail') mailReword(node); }
    find.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(loadFiles, 250); });

    const trial = () => {
      const seen = new Map();
      for (const line of words.value.split('\n')) if (line.trim() && !seen.has(sameWord(line))) seen.set(sameWord(line), line.trim());
      return [...seen.values()];
    };

    function fail(message) { error.replaceChildren(safe(message)); error.hidden = false; }

    async function run(part) {
      error.hidden = true;
      const tried = trial();
      if (!list.value) { fail('Choose a file first.'); list.focus(); return; }
      const bad = tried.find((w) => w.length > 100 || (w.normalize('NFKC').match(/[\p{L}\p{N}]/gu) || []).length < 2);
      if (bad !== undefined || tried.length > 50) { fail(bad === undefined ? 'Try up to 50 words at a time.' : 'Each word needs at least 2 letters or numbers, and 100 characters at most.'); words.focus(); return; }
      if (running) running.abort();
      const mine = running = new AbortController();
      const gen = generation;
      const body = { source, file: list.value, part, words: tried };
      if (ask.value.trim()) body.instruction = ask.value.trim();
      const before = seenSettings(view.folder);
      // Never leave an old result beside a new choice.
      shown = null; stale.hidden = true; out.replaceChildren();
      stop.hidden = false;
      setText(status, 'The model on this computer is reading the file. A long file can take a few minutes.');
      reword();
      try {
        const r = await call('POST', '/api/preview', body, mine, PREVIEW_MS);
        if (gen !== generation || mine !== running) return;
        shown = r; settings = before;
        draw(r, body);
        setText(status, 'Preview ready.');
        settingsChanged(view.folder);
      } catch (e) {
        if (gen !== generation || mine !== running) return;
        if (e.status === 401) { gate('expired'); return; }
        setText(status, '');
        if (e.status) fail(e.message);
        else if (mine.signal.aborted) setText(status, 'Stopped. No preview was made.');
        else fail('Could not reach the page\'s program.');
      } finally {
        if (mine === running) { running = null; stop.hidden = true; applyEnabled(); reword(); }
      }
    }

    function close() {
      shown = null; stale.hidden = true; out.replaceChildren(); setText(status, 'Preview closed.');
      call('POST', '/api/preview-forget', {}).catch(() => {});
      go.focus();
    }

    function verdict(r) {
      if (r.level === 'bypass' && !r.waits) return el('p', { class: 'box warn' }, '\u26a0 Bypass is on for this folder, so nothing is hidden and nothing waits for you. Words you try here have no effect until it ends.');
      if (!r.asked) return null;
      return el('p', { class: r.waits ? null : 'box warn' }, r.waits
        ? 'At this folder\'s review level, this answer would wait for you first.' + (r.level === 'ask_if_flagged' && !r.flags.includes('scanned') ? ' A job that asks for short, fixed answers may not wait.' : '')
        : '\u26a0 At this folder\'s review level, this answer would go to Claude without you reading it.');
    }

    function draw(r, body) {
      const trying = r.words.length
        ? el('div', null, el('h4', null, 'Words you tried'),
            el('ul', { class: 'hidden-list' }, r.words.map((w) => el('li', null, el('strong', null, bdi(w.word)),
              el('span', null, w.found ? 'in this text ' + (w.found === 1 ? 'once' : w.found + ' times') : 'not in this text. Check the spelling.')))),
            el('div', { class: 'row' }, button('Keep these words for this folder', async () => {
              const have = view.folder.privacy.words;
              const more = r.words.map((w) => w.word).filter((w) => !have.some((h) => sameWord(h) === sameWord(w)));
              if (!more.length) { say('Those words are already in this folder\'s list.', true); return; }
              if (have.length + more.length > 200) { say('The list holds 200 words, and these would not fit.', true); return; }
              if (await savePrivacy(view.folder, { words: [...have, ...more] }, false)) say('Words saved. They are now hidden in real answers from this folder.', true);
            })))
        : null;
      const parts = r.part
        ? el('div', { class: 'row' }, el('span', null, 'Part ' + r.part.n + ' of ' + r.part.of + ' of this file.'),
            r.part.n > 1 ? button('Previous part', () => run(r.part.n - 1)) : null, r.part.n < r.part.of ? button('Next part', () => run(r.part.n + 1)) : null)
        : null;
      const card = { item: { file: r.file }, sourceBox: el('div') };
      const title = el('h4', { tabindex: '-1' }, 'Preview of ', bdi(r.file));
      out.replaceChildren(...[title,
        el('p', { class: 'muted' }, r.alias === undefined ? 'Claude would see a number such as file_012 instead of this name.' : ['Claude would see this file as ', bdi(r.alias), '.']),
        body.instruction ? el('p', null, 'Your question: ', bdi(body.instruction)) : null,
        r.complete ? null : el('p', { class: 'box bad' }, 'A check did not finish, so private details may be showing that would normally be hidden. Press Preview to try again.'),
        verdict(r), parts,
        el('div', { class: 'panels' },
          el('div', { class: 'panel out' }, el('h4', null, r.asked ? 'Claude would receive exactly this' : r.level === 'bypass' ? 'Your file, with nothing hidden' : 'Your file, with details hidden'),
            el('div', { class: 'text', tabindex: '0', role: 'region', 'aria-label': 'Preview of what Claude would get' }, outgoing(r.text))),
          el('div', { class: 'panel' }, el('h4', null, 'From your file'),
            el('div', { class: 'legend' }, 'Key: ', el('mark', { class: 'm-private' }, 'dashed box = private detail')), card.sourceBox)),
        el('p', { class: 'muted' }, 'A clean preview is not proof. Hiding misses things, so look for names and details still showing in the preview. Numbers such as [name 1] can differ in a real job.'),
        r.left_visible.length ? el('p', null, 'Left visible because you chose that for this folder: ' + r.left_visible.map((g) => GROUP_NAME[g] || plain(g)).join('; ') + '.') : null,
        trying,
        r.hidden.length
          ? el('details', null, el('summary', null, 'What was hidden (' + r.hidden.length + ')'),
              el('ul', { class: 'hidden-list' }, r.hidden.map((h) => el('li', null, el('mark', { class: 'ph' }, plain(h.label)), el('span', null, 'stands for'), el('span', { class: 'v' }, bdi(h.value))))))
          : el('p', { class: 'muted' }, 'Nothing was hidden.'),
        el('div', { class: 'row' }, button('Close preview', close, { needs: '' }))].filter(Boolean));
      showSource(card, r.source);
      applyEnabled();
      title.focus({ preventScroll: true });
    }

    function settingsChanged(f) { stale.hidden = !shown || settings === seenSettings(f); }

    const node = el('details', { class: 'part preview' },
      el('summary', { 'data-fid': id }, 'Preview a file: see what Claude would get'),
      el('p', { class: 'muted' }, 'Only you see this. It starts no job, and nothing in it goes to Claude or into a log. Claude gets answers about your files, not the files themselves. The preview shows a whole file so you can check the hiding, or the answer to a question you type.'),
      el('label', { for: find.id }, 'Find a file by name'), find,
      el('label', { for: list.id }, 'File'), list, count,
      el('label', { for: words.id }, 'Words to try hiding'),
      el('p', { class: 'muted', id: id + '-wordhelp' }, 'One per line, on top of this folder\'s own list. They are not saved unless you choose to keep them.'), words,
      el('label', { for: ask.id }, 'Question (optional)'),
      el('p', { class: 'muted', id: id + '-askhelp' }, 'Such as \u201cWhat is the notice period?\u201d Leave it empty to see the whole file. Claude writes its own questions, so real answers will differ.'), ask,
      el('div', { class: 'row' }, go, stop), status, error, stale, out);
    node.addEventListener('toggle', () => { if (node.open) loadFiles(); });
    return { node, settingsChanged };
  }
