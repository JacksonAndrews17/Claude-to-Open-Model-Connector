  /* ---------- acting on websites: tasks, what waits, sites and what is allowed ---------- */

  const actsPart = (function () {
    const LEVELS = { off: 'Not allowed', ask_each: 'Ask me each time', ask_if_unsure: 'Ask me if unsure', allow: 'Go ahead without asking' };
    const ORDER = Object.keys(LEVELS);
    const LEVEL_NOTE = {
      ask_each: 'You see every field and where it goes before anything is typed.',
      ask_if_unsure: 'Forms you said yes to for good go ahead. New ones wait, and so does anything that looks private or comes from another page.',
      allow: 'Only buttons Halfdoor can\u2019t read for certain wait for you.'
    };
    const WARN = {
      unnamed_site: 'You didn\u2019t name this site. A page may have sent your model there', new_form: 'You haven\u2019t said yes to this form before', private_detail: 'It holds something that looks private', from_file: 'It copies a line from your file', long_code: 'It holds a long code, which can hide words', not_checked: 'Halfdoor couldn\u2019t check all of it for private details',
      from_page: 'Part of it comes from this page, not from you', from_other_site: 'Part of it was read on another site', goes_elsewhere: 'The form sends to another site', unclear: 'Halfdoor can\u2019t tell what this button does', unread_part: 'Part of this form can\u2019t be read', address: 'The address itself can carry words to the site'
    };
    const DID = { opened: 'Opened', filled: 'Filled in, for the button', pressed: 'Pressed', sent: 'Sent with', handed_over: 'Handed over to you at', signed_in: 'You signed in', not_allowed: 'Not done' };
    const STATE = { queued: 'Waits its turn', working: 'Working', waiting: 'Waiting for you', handed_over: 'Your turn', done: 'Done', stuck: 'Stopped early', stopped: 'Stopped', failed: 'Didn\u2019t work' };
    const WHY = { buys: 'This would order or pay for something', agrees: 'This would agree to something in your name', secret: 'This form asks for something only you should type' };
    const TRUST = 'A web page can hold hidden instructions that talk your model into something. ';
    const RISK = {
      messages: 'What is sent in your name can\u2019t be taken back. A message nobody looked at ends with a line that says it was sent automatically.',
      forms: 'What goes into a form goes to that site and can\u2019t be taken back.',
      sign_in: 'On a site you signed in to, your model can read what you can read there, and act as you within the choices below. You sign in yourself. Halfdoor isn\u2019t connected while you do, and never sees your password.',
      orders: 'Your model can fill a basket and an order form. It never places the order: you press that button yourself, each time. Don\u2019t save a card in this browser. Halfdoor has switched off its card saving.',
      sites: 'Your model can open any website, also ones made to trick it.',
      home_network: 'It could open pages of your router, printer or other devices. Some do something when a page is opened.',
      long: 'A task may take up to 200 steps instead of 40, so more can happen before you look.'
    };
    const BOTH = 'With both \u201cgo ahead\u201d and \u201cany site\u201d on, a page can make your model send out what another page showed, such as a message in your inbox, or your name and address from the task. In our own test a real small model followed such an order. You would only find it in the history.';

    let want = null, unfolded = new Set(), task = '', site = '', sig = '', sure = '';
    const typed = new Map();
    const looser = (a, b) => ['forms', 'messages'].some((k) => ORDER.indexOf(b[k]) > ORDER.indexOf(a[k])) || ['sign_in', 'orders', 'home_network', 'long'].some((k) => b[k] && !a[k]) || (b.sites === 'any' && a.sites === 'named');
    const redraw = (fid) => { sig = ''; draw(); if (fid) { const n = ui.panels.online.querySelector('[data-fid="' + CSS.escape(fid) + '"]'); if (n) n.focus(); } };
    const fold = (id, title, kids, open) => { const d = el('details', { class: id.startsWith('did-') ? 'acts-did' : 'card', open: unfolded.has(id) || open || null }, el('summary', { 'data-fid': id }, title), kids); d.addEventListener('toggle', () => { if (d.open) unfolded.add(id); else unfolded.delete(id); }); return d; };

    /* ----- what is allowed ----- */
    function save(to, confirm, fid) { want = null; act('acts', '/api/acts-choose', { choice: to, confirm }, 'Changed.').then(() => redraw(fid)); }
    function change(key, value, fid) {
      const now = state.acts.choice, to = Object.assign({}, now, { [key]: value });
      if (key === 'forms' && value === 'off') to.orders = false;
      if (looser(now, to)) { want = { key, to, fid }; redraw('acts-back'); } else save(to, false, fid);
    }
    function confirmFor(key) {
      if (!want || want.key !== key) return null;
      const t = want.to, free = t.forms === 'allow' || t.messages === 'allow', w = want;
      return el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm letting your model do more' }, el('p', null, el('strong', null, 'Let your model do this?')), el('p', null, (key === 'forms' || key === 'messages' ? TRUST : '') + RISK[key]),
        free && t.sites === 'any' ? el('p', null, el('strong', null, BOTH)) : null,
        el('div', { class: 'row' }, button('Keep it as it is', () => { want = null; redraw(w.fid); }, { needs: '', fid: 'acts-back' }), button('Yes, allow it', () => save(w.to, true, w.fid), { class: 'loosen', fid: 'acts-yes' })));
    }
    function levelRow(key, title, note) {
      const now = state.acts.choice[key], fid = 'acts-' + key, pick = el('select', { id: fid, 'data-fid': fid, on: { change: () => change(key, pick.value, fid) } }, ORDER.map((l) => el('option', { value: l }, LEVELS[l])));
      pick.value = want && want.key === key ? want.to[key] : now;
      return el('div', { class: 'acts-part' }, el('label', { for: fid }, el('strong', null, title)), el('p', { class: 'muted' }, note), pick, now === 'off' ? null : el('p', { class: 'muted small' }, LEVEL_NOTE[now]), confirmFor(key));
    }
    function tick(key, title, note, on, value) {
      const fid = 'acts-' + key, box = el('input', { type: 'checkbox', 'data-fid': fid, on: { change: () => change(key, value ? value(box.checked) : box.checked, fid) } });
      box.checked = on || !!(want && want.key === key);
      return el('div', { class: 'acts-part' }, el('label', { class: 'choice' + (on ? ' on' : '') }, box, el('span', null, el('strong', null, title), el('span', { class: 'muted' }, note))), confirmFor(key));
    }
    function allowed() {
      const a = state.acts, c = a.choice;
      return fold('acts-allowed', 'What your model may do online', [el('p', { class: 'muted' }, 'Everything starts off, and only you can change it here. Claude, a file or a web page never can. At every level your model stops before anything that buys, pays or agrees, and you press that button yourself.'),
        tick('sign_in', 'Use sites I signed in to', 'You sign in yourself, in a browser window of its own.', c.sign_in),
        levelRow('forms', 'Fill in forms and press buttons', 'Such as a booking request or a search with many fields.'),
        levelRow('messages', 'Send messages', 'Through a site, such as a contact form or a message box. Not in Gmail yet.'),
        c.forms === 'off' ? el('p', { class: 'acts-part muted' }, el('strong', null, 'Prepare orders'), '. Allow forms first.') : tick('orders', 'Prepare orders', 'It fills the basket and the form. You place the order.', c.orders),
        tick('sites', 'Open any website', 'Without this, only the sites on your list.', c.sites === 'any', (on) => on ? 'any' : 'named'),
        tick('home_network', 'Reach this computer and my home network', 'Such as a page on your own server.', c.home_network), tick('long', 'Work on long tasks', 'Up to 200 steps.', c.long),
        a.known ? el('div', { class: 'acts-part' }, el('p', null, number(a.known) + (a.known === 1 ? ' form goes' : ' forms go') + ' ahead because you said so.'), button('Ask me about them again', () => act('acts', '/api/acts-forget-forms', {}, 'Halfdoor will ask again.'), { fid: 'acts-forget' })) : null], !!want);
    }

    /* ----- sites ----- */
    function signingIn(s, done) {
      if (state.acts.saving) return el('div', { class: 'box', role: 'status' }, el('p', null, el('strong', null, 'Saving your sign-in to ', bdi(s), '.')), el('p', null, 'Your browser takes up to a minute for this. Leave its window open. It closes by itself.'));
      return el('div', { class: 'box', role: 'status' }, el('p', null, el('strong', null, 'Sign in to ', bdi(s), ' in the window that opened.')), el('p', null, 'Halfdoor isn\u2019t connected to that window. Check that the address at the top is the right one. When you\u2019re signed in, come back here.'), el('p', null, 'If the site offers \u201cKeep me signed in\u201d, tick it. Otherwise it may forget you when that window closes.'), el('div', { class: 'row' }, button('I\u2019m signed in', () => act('acts-in', '/api/acts-signed-in', { host: s }, 'The sign-in is kept for this site only.', 90000).then((ok) => { if (ok && done) done(); }), { class: 'primary', fid: 'acts-signed' })));
    }
    function sites() {
      const a = state.acts, box = el('input', { id: 'acts-new', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'example.com', 'data-fid': 'acts-new', on: { input: () => { site = box.value; } } });
      box.value = site;
      const add = async () => { if (!box.value.trim()) { box.focus(); return; } if (await act('acts-add', '/api/acts-site-add', { site: box.value }, 'Added.')) { site = ''; box.blur(); redraw('acts-new'); } };
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      return fold('acts-sites', 'Your sites' + (a.sites.length ? ': ' + number(a.sites.length) : ''), [el('p', { class: 'muted' }, 'Your model may open these. Each site keeps its sign-in apart from the others and from your own browser.'),
        a.sites.map((s) => a.signing_in === s.host ? signingIn(s.host) : el('div', { class: 'acts-site' }, el('span', { class: 'grow' }, el('strong', null, bdi(s.host)), el('span', { class: 'muted' }, s.signed_in ? 'You signed in on ' + dayName(s.signed_in) + (a.choice.sign_in ? '' : '. Not used until you allow it below') : 'Not signed in')),
          s.signed_in ? button('Sign out', () => act('acts-in', '/api/acts-sign-out', { host: s.host }, 'Signed out. The sign-in was deleted from this computer.'), { fid: 'out-' + s.host }) : button('Sign in\u2026', () => act('acts-in', '/api/acts-sign-in', { host: s.host }), { fid: 'in-' + s.host }), button('Remove', () => act('acts-in', '/api/acts-site-remove', { host: s.host }, 'Removed.'), { class: 'quiet stop', fid: 'rm-' + s.host }))),
        el('label', { for: 'acts-new', class: 'sr' }, 'Address of a site'), el('div', { class: 'acts-add' }, box, button('Add site', add, { fid: 'acts-add' }))], !a.sites.length || !!a.signing_in);
    }

    /* ----- what waits ----- */
    function waits(t, a) {
      const send = (to, values, said) => async () => { if (document.activeElement) document.activeElement.blur(); if (await act('acts-go', '/api/acts-answer', Object.assign({ id: a.id, to }, values ? { values: values() } : null), said)) { for (const k of typed.keys()) if (k.startsWith(a.id)) typed.delete(k); } };
      if (a.kind === 'sign_in') return state.acts.signing_in ? signingIn(state.acts.signing_in, send('carry_on')) : el('section', { class: 'acts-part' }, el('h3', null, 'Sign in to ', bdi(a.site), a.again ? ' again?' : '?'), el('p', null, (a.again ? 'This site no longer knows you, so your model can\u2019t go on. ' : 'Your model says it needs you signed in there. ') + 'A browser window opens, and Halfdoor isn\u2019t connected to it while you sign in.'), el('div', { class: 'row' }, button('Don\u2019t sign in', send('no', null, 'Not signed in.'), { fid: 'a-no' }), button('Sign in\u2026', () => act('acts-in', '/api/acts-sign-in', { host: a.site }), { class: 'primary', fid: 'a-in' })));
      if (a.kind === 'hand_over') return el('section', { class: 'acts-part' }, el('h3', null, 'Your turn, in the browser window'), el('p', null, WHY[a.why] + ', so the last step is yours. Halfdoor has let go of the page at ', el('strong', null, bdi(a.site)), ' and can\u2019t see it now.'),
        a.left.length ? el('p', null, 'Still to fill in: ', a.left.map((l, i) => [i ? ', ' : '', bdi(l)]), '.') : null, el('p', null, 'Check everything there, then press \u201c', bdi(a.button || 'the button'), '\u201d yourself if you want it.'),
        el('div', { class: 'row' }, button('Let my model go on from there', send('carry_on'), { fid: 'a-on' }), button('I\u2019ll finish it myself', send('finished', null, 'The window stays open for you.'), { class: 'primary', fid: 'a-fin' })));
      const mine = a.fields.filter((f) => !f.by_page), theirs = a.fields.filter((f) => f.by_page);
      const boxes = mine.map((f, i) => {
        const key = a.id + i, id = 'f-' + key, long = f.value.length > 80 || f.value.includes('\n'), b = el(long ? 'textarea' : 'input', { id, type: long ? null : 'text', 'data-fid': id, spellcheck: 'false', autocomplete: 'off', readonly: a.kind === 'address' || null, on: { input: () => typed.set(key, b.value) } });
        b.value = typed.has(key) ? typed.get(key) : f.value;
        return { b, node: el('div', { class: 'acts-field' }, el('label', { for: id }, bdi(f.label)), b, f.warnings.some((w) => w !== 'not_checked') ? el('ul', { class: 'reasons' }, f.warnings.filter((w) => w !== 'not_checked').map((w) => el('li', null, WARN[w] + (w === 'private_detail' && f.private.length ? ': ' + f.private.slice(0, 5).map(plain).join(', ') : '')))) : null) };
      });
      const values = () => boxes.map((x) => x.b.value), own = a.warnings.filter((w) => (w === 'not_checked' || !mine.some((f) => f.warnings.includes(w))) && !(w === 'new_form' && state.acts.choice[a.kind === 'message' ? 'messages' : 'forms'] === 'ask_each')), risky = a.warnings.some((w) => w !== 'new_form' && w !== 'address');
      const yes = a.why ? 'Fill it in and give me the page' : a.kind === 'message' ? 'Send' : a.kind === 'address' ? 'Open' : a.fields.length ? 'Fill in and press' : 'Press';
      return el('section', { class: 'acts-part' }, el('h3', null, a.kind === 'message' ? 'Send this message?' : a.kind === 'address' ? 'Open this address?' : a.fields.length ? 'Send this form?' : 'Press this button?'),
        el('p', { class: 'acts-to' }, 'On ', el('strong', null, bdi(a.site)), a.to.length ? [', and it says it sends to ', el('strong', null, a.to.map(bdi))] : '', a.button === undefined ? '' : [', with the button ', el('strong', null, '\u201c', bdi(a.button || 'no words on it'), '\u201d')], '.'),
        a.why ? el('p', null, WHY[a.why] + '. Halfdoor won\u2019t press it. You do that in the browser.') : null,
        boxes.length ? el('div', { class: 'acts-fields' }, boxes.map((x) => x.node)) : null, theirs.length ? el('div', { class: 'acts-theirs' }, el('p', null, 'The page had already filled this in, and it goes along:'), el('ul', null, theirs.map((f) => el('li', null, bdi(f.label), ': ', el('strong', null, bdi(f.value)))))) : null, own.length ? el('ul', { class: 'reasons' }, own.map((w) => el('li', null, WARN[w]))) : null,
        a.left.length ? el('p', null, 'Left for you: ', a.left.map((l, i) => [i ? ', ' : '', bdi(l)]), '.') : null, el('p', { class: 'muted small' }, 'Nothing of this has reached the page yet.'),
        el('div', { class: 'row' }, button('Don\u2019t', send('no', null, 'Not done.'), { fid: 'a-no' }), a.why || a.kind === 'address' ? null : button('Yes, and don\u2019t ask again for this form', send('always', values, 'Done. This form goes ahead from now on.'), { class: 'quiet', fid: 'a-always' }), button(yes, send('yes', values), { class: risky ? 'loosen' : 'primary', fid: 'a-yes' })));
    }

    const line = (l) => el('li', null, el('span', { class: 'muted' }, DID[l.did] + ' '), el('strong', null, bdi(l.words)), l.fields ? el('ul', null, l.fields.map((f) => el('li', null, bdi(f.label), ': ', bdi(f.value)))) : null, el('span', { class: 'muted online-when' }, timeOf(l.ts) + ' \u00b7 ', l.about ? [bdi(l.about), ' \u00b7 '] : null, bdi(l.site), l.did === 'filled' || l.did === 'pressed' || l.did === 'sent' ? (l.by === 'asked' ? ' \u00b7 you said yes' : ' \u00b7 without asking') : ''));
    const live = (t) => ['queued', 'working', 'waiting', 'handed_over'].includes(t.state);
    function card(t) {
      return el('section', { class: 'card' }, el('div', { class: 'item-head' }, el('h3', null, t.about ? [bdi(t.about), ': '] : null, bdi(t.task.length > 160 ? t.task.slice(0, 160) + '\u2026' : t.task)), el('span', { class: 'pill' + (live(t) ? ' on' : '') }, STATE[t.state])),
        t.state === 'working' ? el('p', { class: 'muted' }, t.site ? ['On ', bdi(t.site), '. You can watch in the browser window.'] : 'Starting.') : null,
        t.asks.map((a) => waits(t, a)), t.note ? el('p', null, t.note) : null, (t.steered || []).length ? el('p', { class: 'box warn' }, 'This site has text that looks like an instruction to an AI: ', bdi(t.steered.join(', ')), '. Look closely at what was done.') : null,
        t.answer ? [el('p', { class: 'acts-answer' }, bdi(t.answer)), el('p', { class: 'muted small' }, 'Your model wrote this, and it can be wrong. What was really done is in the list below.')] : null,
        t.did.length ? fold('did-' + t.id, 'What it did: ' + number(t.did.length), el('ul', { class: 'plain online-lines' }, t.did.slice().reverse().map(line))) : null,
        el('div', { class: 'row' }, live(t) ? button('Stop', () => act('acts-stop', '/api/acts-stop', { id: t.id }, 'Stopped.'), { class: 'quiet stop', fid: 'stop-' + t.id }) : button('Remove', () => act('acts-stop', '/api/acts-discard', { id: t.id }), { class: 'quiet', fid: 'gone-' + t.id })));
    }
    /** Tasks made from one job's results, counted. Each that runs or waits for the person has its own card. */
    function group(g) {
      const on = a1().filter((t) => t.group === g.id && live(t)).length + g.queued > 0, sure2 = g.trouble.slice(0, 20);
      return el('section', { class: 'card' }, el('div', { class: 'item-head' }, el('h3', null, 'With the results of \u201c', bdi(g.title), '\u201d'), el('span', { class: 'pill' + (on ? ' on' : '') }, on ? 'Working' : 'Ended')),
        el('p', null, number(g.done) + ' of ' + number(g.total) + ' done.' + (g.queued ? ' ' + number(g.queued) + (g.queued === 1 ? ' waits its turn.' : ' wait their turn.') : '')),
        g.trouble.length ? el('details', { class: 'acts-did' }, el('summary', { 'data-fid': 'tr-' + g.id }, 'Not finished: ' + number(g.trouble.length)), el('ul', null, sure2.map((x) => el('li', null, bdi(x)))), g.trouble.length > 20 ? el('p', { class: 'muted' }, 'And ' + number(g.trouble.length - 20) + ' more.') : null) : null,
        el('div', { class: 'row' }, on ? button('Stop all of these', () => act('acts-stop', '/api/acts-stop', { id: g.id }, 'Stopped.'), { class: 'quiet stop', fid: 'stop-' + g.id }) : button('Remove', () => act('acts-stop', '/api/acts-discard', { id: g.id }), { class: 'quiet', fid: 'gone-' + g.id })));
    }
    const a1 = () => state.acts.tasks;
    function starter() {
      const a = state.acts, none = !a.sites.length && a.choice.sites !== 'any', t = el('textarea', { id: 'acts-task', maxlength: '4000', 'data-fid': 'acts-task', placeholder: 'For example: ask the village hall if the main room is free on 14 March. My name is Ada Quill.', on: { input: () => { task = t.value; } } });
      t.value = task;
      return el('section', { class: 'card acts-task' }, el('h2', null, 'Give your model a task online'), a.browser ? null : el('p', { class: 'box warn' }, 'This needs Chrome, Edge or Brave on this computer. Install one of them first, then open this screen again.'),
        el('label', { for: 'acts-task' }, 'What should it do? Put in every fact it needs.'), t, el('p', { class: 'muted small' }, 'Your model works in a browser window of its own, apart from the browser you use. Claude isn\u2019t told. How well it does depends on your model: small ones lose their way on busy pages.'),
        el('div', { class: 'row' }, el('span', { class: 'muted grow' }, none ? 'Add a site below first.' : ''), button('Start', async () => { if (!t.value.trim()) { t.focus(); return; } if (await act('acts-start', '/api/acts-start', { task: t.value }, 'Started.')) { task = ''; t.blur(); redraw(); } }, { class: 'primary', needs: 'release', fid: 'acts-start' })));
    }

    function draw() {
      if (!state || !state.acts || tab !== 'online') return;
      const a = state.acts, now = JSON.stringify([a, want, state.stopped]);
      if (now === sig) return;
      // Typing isn't interrupted by something that only moved on by itself.
      const at = document.activeElement, fid = at && ui.acts.contains(at) ? at.getAttribute('data-fid') : null, sel = fid && at.selectionStart !== undefined && at.type !== 'checkbox' ? [at.selectionStart, at.selectionEnd] : null;
      sig = now;
      const busyNow = a.tasks.filter((t) => t.asks.length), rest = a.tasks.filter((t) => !t.asks.length);
      swap(ui.acts, [busyNow.map(card), a.groups.map(group), starter(), rest.map(card), sites(), allowed()]);
      applyEnabled();
      if (fid) { const n = ui.acts.querySelector('[data-fid="' + CSS.escape(fid) + '"]'); if (n) { n.focus({ preventScroll: true }); if (sel) try { n.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text field */ } } }
    }

    /** Under History. */
    function history() {
      const body = el('div'), d = el('details', { class: 'card' }, el('summary', null, 'What your model did on websites'), body);
      async function show() {
        const r = await ask('GET', '/api/acts-history');
        if (!r.data) { swap(body, [el('p', { class: 'box bad' }, safe(r.error || 'This list could not be loaded.'))]); return; }
        const lines = r.data.lines;
        swap(body, lines.length ? [el('p', { class: 'muted' }, 'Each thing was written down before it was done. Claude can\u2019t see this list.'), el('ul', { class: 'plain online-lines' }, lines.slice(0, 300).map((l) => { const li = line(l); li.lastChild.prepend(dayName(l.ts) + ' '); return li; })), lines.length > 300 ? el('p', { class: 'muted' }, 'And ' + number(lines.length - 300) + ' older ones.') : null,
          sure ? el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm deleting this list' }, el('p', null, el('strong', null, 'Delete this list?')), el('p', null, 'It can\u2019t be brought back. What was sent stays sent.'), el('div', { class: 'row' }, button('Go back', () => { sure = ''; show(); }, { needs: '' }), button('Yes, delete it', async () => { sure = ''; await act('actc', '/api/acts-clear', { confirm: true }, 'Deleted.'); show(); }, { class: 'loosen' })))
            : el('div', { class: 'row' }, button('Delete this list\u2026', () => { sure = 'y'; show(); }, { class: 'quiet stop' }))] : [el('p', { class: 'muted' }, 'Nothing yet.')]);
        applyEnabled();
      }
      d.addEventListener('toggle', () => { if (d.open) show(); });
      return d;
    }

    return { LEVELS, RISK, BOTH, looser, draw, history, build(u) { u.acts = el('div'); u.panels.online.append(u.acts); sig = ''; }, waiting: () => (state.acts ? state.acts.tasks.filter((t) => t.asks.length).length : 0) };
  })();
