  /* ---------- the private chat with the model on this computer ---------- */

  /**
   * A bar under every screen that opens into a panel. What the model says is only ever text or a suggestion:
   * every button below is drawn here, and does what the same button elsewhere in the app does.
   */
  const chatPart = (function () {
    const ICON = 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.500 4v-4H6a2 2 0 0 1-2-2z';
    const LOCK = 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z';
    const WHY = {
      name: 'It looks like a person\u2019s name.', organization: 'It looks like the name of a company or organization.', address: 'It looks like an address or a place.', email: 'It is an email address.',
      phone: 'It looks like a phone number.', link: 'It is a web link.', account: 'It looks like an account number.', id: 'It looks like an ID, a reference or a birth date.', number: 'It is a long number.',
      health: 'It looks like a health detail.', code: 'It looks like a password or code.', date: 'You chose to hide dates.', amount: 'You chose to hide amounts of money.', hidden: 'It is one of your own words to hide.', other: 'The model took it for something private.'
    };
    const KIND_OF = (label) => (/^\[([a-z]+)/.exec(label) || [])[1];
    let v = null, data = null, timer = 0, sent = false, seenId = 0, sig = '', askSig = '', used = new Map();

    /** The panel lies over the page, so it has to close before the person can go on there. */
    const covers = () => window.matchMedia('(max-width:71.99rem)').matches;
    const cardNow = () => { const c = flow.card(); return c && !c.gone && c.hash ? c : null; };
    /** The card an earlier message was about, if that same text still waits. */
    const cardOf = (a) => { const c = a && cards.get(a.key); return c && !c.gone && c.hash === a.hash ? c : null; };

    function build(u) {
      const w = v = {};
      w.barText = el('span', { class: 'grow' }, 'Ask the model on this computer');
      w.bar = el('button', { type: 'button', class: 'chat-bar', 'aria-expanded': 'false', 'aria-controls': 'chat-panel', on: { click: () => show(true) } }, icon(ICON), w.barText, el('span', { class: 'chat-note' }, icon(LOCK), 'Claude can\u2019t see this'));
      w.log = el('div', { class: 'chat-log', role: 'log', 'aria-label': 'Private chat', tabindex: '0' });
      w.intro = el('div', { class: 'chat-intro' });
      w.list = el('div', { class: 'chat-list' });
      w.log.append(w.intro, w.list);
      w.doing = el('div', { class: 'chat-doing', hidden: true }, el('span', { class: 'chat-dots', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')), w.doingText = el('span', { role: 'status' }), button('Stop', () => post('/api/chat-stop', {}), { class: 'quiet' }));
      w.about = el('p', { class: 'chat-about' });
      w.quick = el('div', { class: 'chat-quick' });
      w.where = el('select', { 'aria-label': 'Where to look for answers' });
      w.input = el('textarea', { rows: '1', maxlength: '2000', 'aria-label': 'Message to your own model', placeholder: 'Ask, or say what you want changed', on: {
        input: grow, keydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } } } });
      w.send = button('Ask', () => send(), { class: 'primary' });
      w.clear = button('Clear', () => { used.clear(); post('/api/chat-clear', {}).then(() => { say('Chat cleared.'); w.input.focus(); }); }, { class: 'quiet' });
      w.panel = el('section', { class: 'chat-panel', id: 'chat-panel', 'aria-label': 'Private chat', hidden: true },
        el('header', null, el('div', { class: 'grow' }, el('h2', null, 'Private chat'), el('p', null, icon(LOCK), 'Only you and your own model. Claude can\u2019t see it.')), w.clear,
          el('button', { type: 'button', class: 'quiet', on: { click: () => show(false) } }, 'Close')),
        w.log, w.doing,
        el('div', { class: 'chat-ask' }, w.about, w.quick, w.where, el('div', { class: 'chat-row' }, w.input, w.send)));
      u.chat.append(w.bar, w.panel);
      u.app.style.setProperty('--dock', '52px');
      // Keys typed here never reach the page's own shortcut for sending an answer to Claude.
      u.chat.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' && !w.panel.hidden) show(false); });
      data = null; sig = askSig = ''; seenId = 0; sent = false;
      clearTimeout(timer);
      load(true);
    }

    function grow() { v.input.style.height = 'auto'; v.input.style.height = Math.min(v.input.scrollHeight + 2, 140) + 'px'; }

    function show(on) {
      v.panel.hidden = !on;
      v.bar.setAttribute('aria-expanded', String(on));
      if (on) { mark(); draw(); v.log.scrollTop = v.log.scrollHeight; v.input.focus(); } else v.bar.focus();
    }
    const mark = () => { if (data && data.turns.length) seenId = data.turns.at(-1).id; };

    function take(next, quiet) {
      data = next;
      if (quiet || !v.panel.hidden) mark();
      draw();
      clearTimeout(timer);
      if (data.doing) timer = setTimeout(load, 700);
    }
    async function load(quiet) {
      const gen = generation;
      try { const next = await call('GET', '/api/chat'); if (gen === generation) take(next, quiet === true); } catch (e) { if (gen === generation && data && data.doing) timer = setTimeout(load, 2000); }
    }
    /** Returns whether it worked. Saving a preference asks the model first, so it may take a while. */
    async function post(path, body, ms) {
      const gen = generation;
      try { const next = await call('POST', path, body, undefined, ms); if (gen === generation) take(next); return true; } catch (e) {
        if (gen !== generation) return false;
        if (e.status === 401) { gate('expired'); return false; }
        say(e.status ? e.message : 'That did not work. Nothing was changed.', true);
        return false;
      }
    }

    async function send(text, as) {
      const own = text === undefined, words = (own ? v.input.value : text).trim(), card = cardNow();
      if (!words || sent || (data && data.doing)) return;
      sent = true;
      const body = Object.assign({ text: words }, card && { about: { key: card.key, hash: card.hash } }, !card && v.where.value && { source: v.where.value }, as && { as });
      const ok = await post('/api/chat', body);
      sent = false;
      if (ok && own) { v.input.value = ''; grow(); }
      if (ok) v.log.scrollTop = v.log.scrollHeight;
    }

    /* ---- what a reply looks like ---- */

    const note = (text) => el('p', { class: 'muted small' }, text);
    const done = (key, text) => { used.set(key, text); sig = ''; draw(); };

    function versionView(t) {
      const card = cardOf(t.version), key = 'version' + t.id, item = card && card.item;
      return [
        el('div', { class: 'chat-version' }, item ? answerView(Object.assign({}, item, { text: t.version.text })) : outgoing(t.version.text)),
        t.added ? el('p', { class: 'box warn small' }, 'This was not in the answer before, so check it: ', t.added.map((a, i) => [i ? ', ' : '', bdi(a)]), '.') : null,
        card ? el('div', { class: 'row' }, button('Use this version', () => {
          const c = cardOf(t.version);
          if (!c) { say('That answer has changed or is gone.', true); return; }
          showTab('waiting'); flow.go('item', c.key);
          if (c.edit) stopEdit(c);
          if (covers()) show(false);
          startEdit(c, undefined, t.version.text);
        }, { class: 'primary' })) : note('That answer was decided or has changed, so this version can\u2019t be used any more.'),
        card ? note('You can still change it, and nothing is sent until you press Send my version.') : null];
    }

    function detailsView(t) {
      const card = cardOf(t.about), more = el('div', { hidden: true });
      return [el('p', null, t.details.map((d) => [card ? button(bdi(d), () => hideThis(card, d, more), { class: 'seen', needs: '' }) : el('strong', null, bdi(d)), ' '])), more];
    }

    function hideView(t) {
      const mine = state.folders.filter((f) => f.mode === 'private'), out = [];
      for (const w of t.hide.words) {
        const has = state.everywhere.some((x) => sameWord(x) === sameWord(w));
        out.push(has ? el('p', null, '\u2713 \u201c', bdi(w), '\u201d is always hidden.') : button(['Always hide \u201c', bdi(w), '\u201d'], async () => { if (await act('everywhere', '/api/everywhere', { words: [...state.everywhere, w], confirm: false }, 'Hidden from now on.')) askSig = sig = ''; }));
      }
      for (const g of t.hide.kinds) {
        const open = mine.filter((f) => !f.privacy.hide.includes(g)), name = GROUP_NAME[g].toLowerCase();
        out.push(!mine.length ? null : !open.length ? el('p', null, '\u2713 Halfdoor already looks for ' + name + ' and hides them.') : button('Hide ' + name + ' in all my private folders', async () => {
          for (const f of open) if (!await savePrivacy(f, { hide: Object.keys(GROUP_NAME).filter((x) => x === g || f.privacy.hide.includes(x)) }, false)) return;
          say('Hidden from now on.'); sig = '';
        }));
      }
      return el('div', { class: 'chat-stack' }, out);
    }

    function wishView(t) {
      const key = 'wish' + t.id;
      if (used.has(key)) return el('p', null, '\u2713 ', used.get(key));
      const id = 'chat-wish-' + t.id, box = el('input', { type: 'text', id, maxlength: '200' });
      box.value = t.wish;
      const save = button(t.hide ? 'Save it as a preference too' : 'Save this preference', async () => {
        if (!box.value.trim()) { box.focus(); return; }
        save.setAttribute('data-off', ''); applyEnabled(); setText(save, 'Saving\u2026');
        if (await post('/api/wishes', { wishes: [...data.wishes, box.value.trim()] }, 120000)) { done(key, 'Saved. It counts from the next job on. You can change it in Settings, under Advanced.'); return; }
        save.removeAttribute('data-off'); setText(save, 'Try again'); applyEnabled();
      }, { class: t.hide ? '' : 'primary' });
      return el('div', { class: 'field' }, el('label', { for: id }, 'Preference for every answer'), box, el('div', { class: 'row' }, save));
    }

    function foundView(f) {
      return el('div', { class: 'chat-found' }, el('p', null, safe(f.answer)),
        f.quote ? el('blockquote', null, safe(f.quote)) : null,
        el('p', { class: 'muted small' }, 'From ', el('b', null, bdi(parts(f.file).at(-1) || f.file)), f.folder ? [' in ', bdi(f.folder)] : null, '.',
          f.unsure ? f.scanned ? ' This is a scan, so letters and numbers can be misread. Check it in the file.' : ' I couldn\u2019t match this to exact words in the file, so check it.' : '', f.part ? ' The file is long, and I read only the parts that seemed to fit.' : ''));
    }

    function lookedText(l) {
      return 'I read ' + l.read + ' of ' + l.files + (l.files === 1 ? ' file' : ' files') + '.' + (l.matched ? ' ' + l.matched + ' had words that fit, and I read the best ones.' : '')
        + (l.unread ? ' ' + l.unread + ' couldn\u2019t be looked into, such as scans or files kept only in the cloud.' : '') + (l.cut ? ' There was not enough time to look through all of them.' : '');
    }

    function turnView(t) {
      if (t.from === 'person') return el('div', { class: 'chat-me' }, el('span', { class: 'sr' }, 'You: '), safe(t.text), t.file ? el('span', { class: 'chat-file' }, 'About the answer from ', bdi(parts(t.file).at(-1) || t.file)) : null);
      return el('div', { class: 'chat-it' + (t.failed ? ' failed' : '') }, el('span', { class: 'sr' }, 'The model: '),
        t.text ? el('p', null, safe(t.text)) : null,
        t.version ? versionView(t) : null, t.details ? detailsView(t) : null,
        t.hidden ? el('ul', { class: 'hidden-list' }, t.hidden.map((h) => el('li', null, el('span', { class: 'v' }, bdi(h.value)), el('mark', { class: 'ph' }, plain(h.label)), el('span', { class: 'muted small' }, WHY[KIND_OF(h.label)] || WHY.other)))) : null,
        t.hidden ? note('To show a kind of detail from now on, open Folders, pick the folder, and use \u201cWhat Claude can see\u201d.') : null,
        t.left_visible ? note('You chose not to hide ' + t.left_visible.map((g) => GROUP_SHORT[g]).join(', ') + ' in this folder, and this answer has some.') : null,
        t.hide ? hideView(t) : null, t.wish ? wishView(t) : null,
        (t.found || []).map(foundView),
        t.looked ? note(lookedText(t.looked)) : null,
        t.screens ? el('div', { class: 'row' }, [['waiting', 'Review'], ['folders', 'Folders'], ['settings', 'Settings']].map(([id, name]) => button(name, () => { if (covers()) show(false); showTab(id); }, { needs: '' }))) : null,
        t.own_words ? note('The model said this from what it knows, not from your files. It can be wrong.') : null);
    }

    /* ---- drawing ---- */

    const INTRO = [['Ask about your own files', 'Such as \u201cHow much is my rent?\u201d'], ['Say how answers should sound', 'Such as \u201cBe brief from now on\u201d'], ['Change an answer before Claude gets it', 'Such as \u201cLeave out the amounts\u201d']];

    function drawAsk() {
      const card = cardNow(), places = state.folders.filter((f) => f.kind !== 'mail' && !f.asked_for), off = state.stopped || !!data.doing;
      const now = JSON.stringify([card && [card.key, card.hash, card.item.file, card.item.hidden.length], card ? 0 : places.map((f) => [f.source, folderName(f)]), off]);
      if (now === askSig) return;
      askSig = now;
      v.about.replaceChildren(card ? ['About the answer on screen, from ', el('b', null, bdi(parts(card.item.file).at(-1) || card.item.file))].reduce((f, x) => (f.append(x), f), document.createDocumentFragment()) : '');
      v.about.hidden = !card;
      v.quick.replaceChildren(...(card ? [['Make it shorter', 'change'], ['Is anything private left?', 'check'], ...(card.item.hidden.length ? [['Why was this hidden?', 'why']] : [])] : []).map(([t, as]) => {
        const b = button(t, () => send(t, as)); if (off) b.setAttribute('data-off', ''); return b;
      }));
      v.quick.hidden = !card;
      const was = v.where.value;
      v.where.hidden = !!card || places.length < 2;
      v.where.replaceChildren(el('option', { value: '' }, 'Look in all my folders'), ...places.map((f) => el('option', { value: f.source }, 'Look in ' + plain(folderName(f)))));
      v.where.value = places.some((f) => f.source === was) ? was : '';
      v.send.toggleAttribute('data-off', off);
      applyEnabled();
    }

    function draw() {
      if (v && state && !data) setText(v.barText, 'Ask ' + modelWhere());
      if (!v || !data || !state) return;
      const fresh = data.turns.length > 0 && data.turns.at(-1).id > seenId;
      setText(v.barText, data.doing ? data.doing + '\u2026' : fresh ? 'The model has answered you' : 'Ask ' + modelWhere());
      v.bar.classList.toggle('fresh', fresh && !data.doing);
      v.doing.hidden = !data.doing;
      if (data.doing) setText(v.doingText, data.doing + (state.jobs.some((j) => j.running) ? '. The model is also busy with a job, so this can take longer.' : '\u2026'));
      drawWishes();
      if (v.panel.hidden) return;
      drawAsk();
      v.clear.hidden = !data.turns.length;
      v.intro.hidden = data.turns.length > 0;
      if (!v.intro.childElementCount) v.intro.append(el('p', null, 'It can suggest. Only you can send something to Claude or change a setting.'), el('ul', null, INTRO.map(([a, b]) => el('li', null, el('strong', null, a), el('span', null, b)))), note('It is a small model and makes mistakes. The chat is not saved: it is gone when you press Clear or Halfdoor closes.'));
      // Redrawn only when something in it changed, so a preference being typed is not lost.
      const now = JSON.stringify([data.turns.map((t) => [t.id, !!cardOf(t.version || t.about)]), state.everywhere, data.turns.some((t) => t.hide) && state.folders.map((f) => f.privacy.hide), [...used.keys()]]);
      if (now === sig) return;
      const typing = v.list.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
      if (typing && data.turns.length === v.list.childElementCount) return;
      sig = now;
      const low = v.log.scrollHeight - v.log.scrollTop - v.log.clientHeight < 80, more = data.turns.length > v.list.childElementCount;
      v.list.replaceChildren(...data.turns.map(turnView));
      if (more || low) { const last = v.list.lastElementChild; if (last && last.offsetHeight > v.log.clientHeight) v.log.scrollTop = last.offsetTop - 12; else v.log.scrollTop = v.log.scrollHeight; }
      applyEnabled();
    }

    /* ---- the saved preferences, in Settings ---- */

    let wishSig = '', editing = -1;
    function drawWishes(fid) {
      const now = JSON.stringify([data.wishes, editing]);
      if (!fid && ui.wishes.dataset.v === now) return;
      ui.wishes.dataset.v = now;
      const save = async (list, b, text) => { b.setAttribute('data-off', ''); applyEnabled(); if (await post('/api/wishes', { wishes: list }, 120000)) { editing = -1; say(text); drawWishes('wish-new'); } else { b.removeAttribute('data-off'); applyEnabled(); } };
      const field = (value, label, word, done) => {
        const box = el('input', { type: 'text', maxlength: '200', 'aria-label': label, placeholder: 'Such as: use plain English' });
        box.value = value;
        const b = button(word, () => { if (box.value.trim()) save(done(box.value.trim()), b, 'Saved. It counts from the next job on.'); else box.focus(); }, { fid: value ? 'wish-save' : 'wish-new' });
        return el('div', { class: 'row' }, box, b);
      };
      swap(ui.wishes, [        el('p', null, 'How your own model should write its answers for Claude. They count for your private folders, from the next job on.'),
        data.wishes.length ? el('ul', { class: 'levels' }, data.wishes.map((w, i) => (editing === i ? el('li', null, field(w, 'Change this preference', 'Save', (t) => data.wishes.map((x, k) => (k === i ? t : x))), button('Cancel', () => { editing = -1; drawWishes('wish-' + i); }, { class: 'quiet', needs: '' }))
          : el('li', null, el('div', null, bdi(w)), button('Change', () => { editing = i; drawWishes('wish-save'); }, { class: 'quiet', fid: 'wish-' + i }), (() => { const b = button('Remove', () => save(data.wishes.filter((x, k) => k !== i), b, 'Removed.'), { class: 'quiet no' }); return b; })())))) : null,
        data.wishes.length < 10 ? field('', 'New preference', 'Add', (t) => [...data.wishes, t]) : null,
        el('p', { class: 'muted' }, 'The model may not follow these, so they don\u2019t protect anything. To keep something from Claude, add it to \u201cWords to always hide\u201d in Settings.')], fid || null);
      applyEnabled();
    }

    return { build, draw };
  })();
