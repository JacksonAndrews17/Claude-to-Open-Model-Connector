/* The mailbox part of the approval page. It shares one scope with the other parts. */

  const MAIL_NAME = { google: 'Gmail', microsoft: 'Outlook' };
  const MAIL_COMPANY = { google: 'Google', microsoft: 'Microsoft' };
  const MAIL_READ = { full: 'Whole messages', details: 'Only sender, recipients, date and subject' };
  // The same rule as the program's, so a mistake is named here instead of being refused without a reason.
  const MAIL_MATCH = /^(?:[^\s@<>",;:(){}\\]+@)?[^\s@<>",;:(){}\\]+\.[^\s@<>",;:(){}\\]+$/;
  const MAIL_SUBJECTS = 'Subject lines often say who or what a message is about, so Claude may learn that even when details inside the message are hidden. Inside a shown subject line, only your own words and details with a fixed pattern, such as an email address, are hidden. The local model does not check subject lines.';

  let mailUi = null;           // the page the things below were made for
  let mailTop = null;          // the "Mailboxes" section
  const mailBoxes = new Map(); // source -> the "What Halfdoor may read" part of its card

  function mailStart() {
    if (mailUi === ui) return;
    mailUi = ui;
    mailBoxes.clear();
    mailTop = { node: el('section', { class: 'mb', 'aria-label': 'Mailboxes' }), sig: '', open: null, forms: {}, error: '', removed: null, problem: '' };
  }

  function mailAccount(f) {
    const [, provider, ...rest] = String(f.path).split(':');
    return { provider, address: rest.join(':'), name: MAIL_NAME[provider] || 'Mail' };
  }

  /* ---------- wording on the parts of the page that folders and mailboxes share ---------- */

  const MAIL_PHRASES = [
    [NAMES_WARNING, MAIL_SUBJECTS],
    ['Claude sees real file names, including subfolder names.', 'Claude sees real subject lines. Each starts with the date received.'],
    ['Show Claude file names, including subfolder names?', 'Show Claude subject lines?'],
    ['Find a file by name', 'Find a message by its subject'], ['Type part of a name', 'Type part of a subject'], ['with a matching name or folder', 'with a matching subject'],
    ['Names to look for', 'Words to look for in subjects'], ['the top of this folder', 'this mailbox'], ['Pick folders or files', 'Pick messages'],
    ['file names', 'subject lines'], ['File names', 'Subject lines'], ['shown names', 'shown subject lines'], ['Name hidden.', 'Subject lines hidden.']
  ];

  // Never touches words that came from mail, from Claude or from the person.
  function mailReword(node) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (t.parentElement && t.parentElement.closest('bdi, .text, option, textarea, mark, .chip, .mb, .facts dd')) continue;
      let s = t.data;
      for (const [from, to] of MAIL_PHRASES) s = s.split(from).join(to);
      s = s.replace(/(?<!settings )\bfiles\b/g, 'messages').replace(/(?<!settings )\bfile\b/g, 'message')
        .replace(/\bFile\b/g, 'Message').replace(/\bfolder\b/g, 'mailbox').replace(/\bFolder\b/g, 'Mailbox');
      if (s !== t.data) t.data = s;
    }
    for (const n of node.querySelectorAll('[aria-label]')) {
      if (n.closest('.mb')) continue;
      const was = n.getAttribute('aria-label');
      const now = was.replace('for folder ', 'for mailbox ').replace(/^Your file, /, 'Your message, ').replace(': File names,', ': Subject lines,');
      if (now !== was) n.setAttribute('aria-label', now);
    }
  }

  /** Turns the folder card just drawn into a mailbox card. */
  function mailCard(view, f, out) {
    mailStart();
    const a = mailAccount(f);
    const box = el('div', null, out);
    box.querySelector('h3').replaceChildren(a.name + ': ', bdi(a.address));
    const facts = box.querySelector('.facts');
    const [where, value] = facts.children;
    where.textContent = 'Account';
    value.replaceChildren(bdi(a.address), ' (' + a.name + ')');
    facts.append(el('dt', null, 'Claude calls it'), el('dd', null, bdi(f.source)));
    // A mailbox is always private, never bypassed, and its address is never shown to Claude.
    box.querySelector('[data-fid=mode]')?.parentElement.remove();
    box.querySelector('[data-fid=lv-bypass]')?.closest('li').remove();
    box.querySelector('[data-fid=pv-folder_name]')?.closest('li').remove();
    const names = box.querySelector('[data-fid=pv-names]');
    if (names) names.textContent = 'Subject lines: ' + (f.privacy.file_names === 'shown' ? 'shown' : 'hidden');
    mailReword(box);
    const names2 = names?.parentElement.querySelector('p.muted');
    if (names2) names2.textContent = MAIL_SUBJECTS + ' Shown subject lines start with the date received.';
    facts.after(mailBoxFor(f.source).node);
    out.splice(0, out.length, ...box.childNodes);
  }

  const mailTitle = (f) => { const a = mailAccount(f); return [a.name + ': ', bdi(a.address)]; };
  const mailNeeds = (f) => { const b = state.mail?.boxes.find((x) => x.source === f.source); return !b || !b.chosen || !b.signed_in; };

  function mailJobFacts(f) {
    const a = mailAccount(f);
    return [el('dt', null, 'Mailbox'), el('dd', null, bdi(a.address), ' (' + a.name + ')')];
  }

  /* ---------- talking to the server ---------- */

  // Like act(), but the message stays next to the form that caused it.
  async function mailSend(id, path, body, onError) {
    if (busy.has(id) || !connected) return false;
    busy.add(id);
    const gen = generation;
    try {
      await call('POST', path, body);
      return gen === generation;
    } catch (e) {
      if (gen !== generation) return false;
      if (e.status === 401) { gate('expired'); return false; }
      const message = e.status ? e.message : 'Could not reach the page\'s program. Nothing was confirmed. Check before trying again.';
      onError(message);
      say(message, true);
      return false;
    } finally {
      busy.delete(id);
      if (gen === generation && token) poll();
    }
  }

  // Rebuilds a part of the page and puts the cursor back where it was.
  function mailFill(node, kids) {
    const held = node.contains(document.activeElement) && document.activeElement.getAttribute('data-fid');
    node.replaceChildren(...kids.flat(Infinity).filter(Boolean));
    if (held) mailFocus(node, held);
  }
  function mailFocus(node, fid) { const b = node.querySelector('[data-fid="' + fid + '"]'); if (b) b.focus({ preventScroll: true }); }

  const mailError = (message) => (message ? el('p', { class: 'box bad', role: 'alert' }, safe(message)) : null);

  function mailCheck(type, fid, label, props) {
    const input = el('input', Object.assign({ type, 'data-fid': fid }, props));
    return { input, node: el('label', { class: 'check' }, input, el('span', null, label)) };
  }

  let mailKeepAsked = false;
  /** The "Stay signed in" choice, or why there is none. */
  function mailKeep(holder, fid, canKeep) {
    if (!holder.keep) holder.keep = mailCheck('checkbox', fid, 'Stay signed in on this computer');
    if (canKeep === undefined) {
      // Asked only now, because the system's key store can be slow or ask for a password.
      if (!mailKeepAsked) { mailKeepAsked = true; call('POST', '/api/mail-check-keep', {}, undefined, 70000).then(poll, () => {}).finally(() => { mailKeepAsked = false; }); }
      return [el('p', { class: 'muted', role: 'status' }, 'Checking whether this computer can keep you signed in. If you go on now, you will sign in again after Halfdoor restarts, or after 8 hours without use.')];
    }
    if (!canKeep) { holder.keep.input.checked = false; return [el('p', { class: 'muted' }, 'This computer cannot keep a sign-in safely, so you will sign in again after Halfdoor restarts, or after 8 hours without use.')]; }
    return [holder.keep.node, el('p', { class: 'muted' }, 'Off means signing in again after Halfdoor restarts, or after 8 hours without use. On keeps the sign-in encrypted, but another program running as you, including a command Claude Code runs, could still get it.')];
  }

  /* ---------- the Mailboxes section: connecting ---------- */

  /** Folder cards, then the Mailboxes section, then the mailbox cards. */
  function mailArrange(nodes) {
    if (!state.mail) return nodes;
    mailStart();
    const isBox = new Set(state.folders.filter((f) => f.kind === 'mail').map((f) => folderViews.get(f.source)?.node));
    for (const box of state.mail.boxes) mailDrawBox(mailBoxFor(box.source), box);
    mailDrawTop();
    return [...nodes.filter((n) => !isBox.has(n)), mailTop.node, ...nodes.filter((n) => isBox.has(n))];
  }

  function mailWaiting(signing, fid) {
    return el('div', { class: 'box warn' },
      el('p', { role: 'status' }, 'Waiting for you to sign in on ' + (MAIL_COMPANY[signing.provider] || 'the company') + '\'s page, in your browser.'),
      el('div', { class: 'row' }, button('Cancel', () => mailSend('mail-cancel', '/api/mail-cancel', {}, () => {}), { fid })));
  }

  function mailForm(provider) {
    let form = mailTop.forms[provider];
    if (form) return form;
    const name = 'mail-read-' + (++uid);
    form = mailTop.forms[provider] = {
      full: mailCheck('radio', 'mc-full', MAIL_READ.full, { name }),
      details: mailCheck('radio', 'mc-details', MAIL_READ.details + ' (asks ' + MAIL_COMPANY[provider] + ' for a smaller permission)', { name })
    };
    form.full.input.checked = true;
    return form;
  }

  function mailDrawTop() {
    const m = state.mail, t = mailTop;
    if ((m.problem || '') !== t.problem) { t.problem = m.problem || ''; if (t.problem) say(t.problem, true); }
    const sig = JSON.stringify([m.providers, m.can_keep, m.signing_in, m.problem, t.open, t.error, t.removed]);
    if (sig === t.sig) return;
    t.sig = sig;
    const redraw = (fid) => { t.sig = ''; mailDrawTop(); applyEnabled(); if (fid) mailFocus(t.node, fid); };
    const rows = m.providers.map(({ provider, ready }) => {
      const label = MAIL_NAME[provider], company = MAIL_COMPANY[provider];
      if (!ready) return el('p', { class: 'muted' }, label + ': coming soon. ' + company + ' has to approve Halfdoor first.');
      const open = t.open === provider && !m.signing_in;
      const head = el('div', { class: 'row' }, button('Connect ' + label, () => { t.open = open ? null : provider; t.error = ''; redraw('mc-' + provider); }, { fid: 'mc-' + provider }));
      head.firstChild.setAttribute('aria-expanded', String(open));
      if (!open) return head;
      const form = mailForm(provider);
      return [head, el('div', { class: 'entry', role: 'group', 'aria-label': 'Connect ' + label },
        el('fieldset', null, el('legend', null, el('strong', null, 'What should Halfdoor be able to read?')), form.full.node, form.details.node),
        mailKeep(form, 'mc-keep', m.can_keep),
        el('p', { class: 'muted' }, 'Signing in does not let anything be read yet. You choose which folders afterwards.'),
        mailError(t.error),
        el('div', { class: 'row' },
          button('Go to ' + company + '\'s sign-in page', async () => {
            t.error = '';
            if (await mailSend('mail-connect', '/api/mail-connect', { provider, read: form.details.input.checked ? 'details' : 'full', keep: form.keep.input.checked }, (e) => { t.error = e; redraw(); })) { t.open = null; redraw(); }
          }, { class: 'primary', fid: 'mc-go' }),
          button('Cancel', () => { t.open = null; t.error = ''; redraw('mc-' + provider); }, { needs: '', fid: 'mc-back' })))];
    });
    mailFill(t.node, [
      el('h2', null, 'Mailboxes'),
      el('p', null, 'Let your local model read mail for Claude\'s jobs. You choose what may be read, and you review what Claude gets.'),
      m.signing_in ? mailWaiting(m.signing_in, 'mc-wait') : null,
      m.problem ? el('div', { class: 'box bad' }, el('p', null, safe(m.problem)),
        el('div', { class: 'row' }, button('Dismiss', () => mailSend('mail-cancel', '/api/mail-cancel', {}, () => {}), { fid: 'mc-dismiss' }))) : null,
      t.removed ? el('div', { class: 'box warn' }, el('p', { role: 'status' }, 'Disconnected. To finish, you can also remove Halfdoor in your ' + MAIL_COMPANY[t.removed] + ' account\'s app permissions.'),
        el('div', { class: 'row' }, button('Close', () => { t.removed = null; redraw(); }, { needs: '', fid: 'mc-removed' }))) : null,
      rows,
      el('p', { class: 'muted' }, 'If you also turned on Claude\'s own Gmail or Microsoft 365 connector, Claude can read that mail without Halfdoor.')
    ]);
  }

  /* ---------- one mailbox: what may be read ---------- */

  function mailBoxFor(source) {
    let v = mailBoxes.get(source);
    if (v) return v;
    const id = 'mail-' + (++uid);
    v = { source, node: el('div', { class: 'mb' }), sig: '', base: '', box: null, list: null, loading: false, picked: new Map(), checks: new Map(), confirm: null, asking: null, error: '', accessError: '' };
    const changed = () => { v.confirm = null; v.error = ''; mailRedraw(v); };
    const field = (fid, label, node) => { node.id = id + '-' + fid; node.addEventListener('input', changed); return { input: node, node: el('div', { class: 'field' }, el('label', { for: node.id }, label), node) }; };
    const number = (fid, label, max) => field(fid, label, el('input', { type: 'number', min: '1', max: String(max), step: '1', inputmode: 'numeric', 'data-fid': 'mb-' + fid }));
    const words = (fid, label) => field(fid, label, el('textarea', { spellcheck: 'false', autocomplete: 'off', rows: '2', 'data-fid': 'mb-' + fid }));
    v.days = number('days', 'How far back, in days', 3650);
    v.most = number('most', 'Most messages to read (1 to 500, newest first)', 500);
    v.only = words('only', 'Only messages to or from these addresses or domains (one per line, empty means everyone)');
    v.never = words('never', 'Never read messages to or from these (one per line)');
    v.full = mailCheck('radio', 'mb-full', MAIL_READ.full, { name: id });
    v.details = mailCheck('radio', 'mb-details', MAIL_READ.details, { name: id });
    for (const r of [v.full, v.details]) r.input.addEventListener('change', changed);
    v.changed = changed;
    mailBoxes.set(source, v);
    return v;
  }

  function mailRedraw(v, fid) {
    v.sig = '';
    if (v.box) mailDrawBox(v, v.box);
    applyEnabled();
    if (fid) mailFocus(v.node, fid);
  }

  function mailCheckFor(v, folder) {
    let c = v.checks.get(folder.id);
    if (!c) {
      c = mailCheck('checkbox', 'mb-f-' + folder.id.replace(/[^\w-]/g, '_'), bdi(folder.name));
      c.input.addEventListener('change', () => { if (c.input.checked) v.picked.set(folder.id, c.folder); else v.picked.delete(folder.id); v.changed(); });
      v.checks.set(folder.id, c);
    }
    c.folder = { id: folder.id, name: folder.name };
    c.input.checked = v.picked.has(folder.id);
    return c;
  }

  function mailPickInbox(v) {
    if (!v.list || v.box.chosen || v.picked.size) return;
    const inbox = v.list.find((f) => f.id === 'INBOX') || v.list.find((f) => f.name === 'Inbox');
    if (inbox) v.picked.set(inbox.id, { id: inbox.id, name: inbox.name });
  }

  function mailReset(v) {
    const s = v.box.scope;
    v.picked = new Map(s.folders.map((f) => [f.id, f]));
    v.days.input.value = s.days;
    v.most.input.value = s.most;
    v.only.input.value = s.only.join('\n');
    v.never.input.value = s.never.join('\n');
    // Both are set: until they are on the page, two radio buttons don't switch each other off.
    v.details.input.checked = s.read === 'details';
    v.full.input.checked = s.read !== 'details';
    v.confirm = null;
    v.error = '';
    mailPickInbox(v);
  }

  async function mailLoad(v) {
    if (v.loading) return;
    const gen = generation;
    v.loading = true; v.error = '';
    mailRedraw(v);
    try {
      const data = await call('GET', '/api/mail-folders?source=' + encodeURIComponent(v.source));
      if (gen !== generation) return;
      v.list = data.folders;
      v.loading = false;
      mailPickInbox(v);
      say('The list of folders is ready.');
      mailRedraw(v, 'mb-load');
    } catch (e) {
      if (gen !== generation) return;
      v.loading = false;
      if (e.status === 401) { gate('expired'); return; }
      v.error = e.status ? e.message : 'Could not reach the page\'s program. Try again.';
      mailRedraw(v, 'mb-load');
    }
  }

  /** What the form says, or what is wrong with it. */
  function mailChange(v) {
    const folders = [...v.picked.values()];
    if (!folders.length) return { wrong: v.list ? 'Choose at least one folder.' : 'Load the list of folders and choose at least one.' };
    if (folders.length > 50) return { wrong: 'Choose 50 folders or fewer.' };
    const days = Number(v.days.input.value), most = Number(v.most.input.value);
    if (!Number.isInteger(days) || days < 1 || days > 3650) return { wrong: 'How far back needs a whole number of days from 1 to 3650.' };
    if (!Number.isInteger(most) || most < 1 || most > 500) return { wrong: 'The most messages needs a whole number from 1 to 500.' };
    const change = { folders, days, most };
    for (const key of ['only', 'never']) {
      const list = [...new Set(v[key].input.value.split(/[\s,;]+/).map((w) => w.replace(/^@/, '').toLowerCase()).filter(Boolean))];
      const bad = list.find((w) => !MAIL_MATCH.test(w) || w.length > 320);
      if (bad) return { wrong: '\u201c' + plain(bad) + '\u201d is not an email address or a domain such as example.com.' };
      if (list.length > 200) return { wrong: 'Use 200 addresses or fewer in each box.' };
      change[key] = list;
    }
    const full = v.box.scope.read === 'full';
    if (full) change.read = v.details.input.checked ? 'details' : 'full';
    return { change };
  }

  // The same question the program asks before it will take a change without confirm.
  function mailWider(from, to) {
    return to.days > from.days || to.most > from.most
      || to.folders.some((f) => !from.folders.some((x) => x.id === f.id)) || from.never.some((n) => !to.never.includes(n))
      || (from.only.length > 0 && (!to.only.length || to.only.some((a) => !from.only.includes(a))));
  }

  function mailSummary(s) {
    const names = [];
    s.folders.forEach((f, i) => names.push(i ? ', ' : '', bdi(f.name)));
    const people = (label, list) => (list.length ? el('li', null, label, list.map((a, i) => [i ? ', ' : '', bdi(a)])) : null);
    return el('ul', null,
      el('li', null, (s.read === 'details' ? MAIL_READ.details : MAIL_READ.full) + '. Attachments are never read.'),
      el('li', null, 'Folders: ', names),
      el('li', null, 'The last ' + s.days + (s.days === 1 ? ' day' : ' days') + ', at most ' + s.most + (s.most === 1 ? ' message' : ' messages') + ', newest first.'),
      people('Only to or from: ', s.only),
      people('Never to or from: ', s.never));
  }

  async function mailSave(v, change, confirm) {
    v.confirm = null; v.error = '';
    const done = await mailSend('mc' + v.source, '/api/mail-choose', { source: v.source, change, confirm }, (e) => { v.error = e; });
    if (done) say('Saved. This is what Halfdoor may read now.', true);
    mailRedraw(v, 'mb-save');
  }

  function mailPressSave(v) {
    const { change, wrong } = mailChange(v);
    v.error = wrong || '';
    if (wrong) { mailRedraw(v, 'mb-save'); return; }
    const first = !v.box.chosen;
    if (first || mailWider(v.box.scope, change)) { v.confirm = { change }; mailRedraw(v, 'mb-back'); return; }
    mailSave(v, change, false);
  }

  /** Sign out and Disconnect, and the sign-in buttons. */
  function mailAccess(v, box) {
    const m = state.mail, a = box.scope, company = MAIL_COMPANY[a.provider];
    const ready = m.providers.some((p) => p.provider === a.provider && p.ready);
    const ask = (what) => { v.asking = what; v.accessError = ''; mailRedraw(v, what ? 'mb-no' : null); };
    const fail = (e) => { v.accessError = e; mailRedraw(v); };
    const back = (fid) => { v.asking = null; v.accessError = ''; mailRedraw(v, fid); };
    const connect = async (read) => {
      v.accessError = '';
      const done = await mailSend('mail-connect', '/api/mail-connect', Object.assign({ provider: a.provider, source: v.source, keep: v.keep.input.checked }, read ? { read } : {}), fail);
      if (done) { v.asking = null; mailRedraw(v); }
    };
    let panel = null;
    if (v.asking === 'in' || v.asking === 'more') {
      const more = v.asking === 'more';
      panel = el('div', { class: more ? 'box warn' : 'entry', role: 'group', 'aria-label': more ? 'Confirm reading whole messages' : 'Sign in again' },
        el('p', null, el('strong', null, more ? 'Let Halfdoor read whole messages?' : 'Sign in again')),
        el('p', null, more ? 'Halfdoor will also be able to read the text of messages in the folders you chose. ' + company + ' will ask you to allow it.' : 'Use the same account as before.'),
        mailKeep(v, 'mb-keep', m.can_keep),
        el('div', { class: 'row' },
          button(more ? 'Yes, go to ' + company + '\'s sign-in page' : 'Go to ' + company + '\'s sign-in page', () => connect(more ? 'full' : null), { class: more ? 'loosen' : 'primary', fid: 'mb-yes' }),
          button('Go back', () => back(more ? 'mb-more' : 'mb-in'), { needs: '', fid: 'mb-no' })));
    } else if (v.asking === 'off') {
      panel = el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm disconnecting' },
        el('p', null, el('strong', null, 'Disconnect this mailbox?')),
        el('p', null, 'Halfdoor signs out and forgets what you chose for it. Your mail is not changed. Claude keeps what it already received.'),
        el('div', { class: 'row' },
          button('Yes, disconnect', async () => {
            // Without a sign-in there is nothing to tell Google, so the person has to remove it there too.
            const leftover = a.provider === 'microsoft' || !box.signed_in;
            if (await mailSend('md' + v.source, '/api/mail-disconnect', { source: v.source }, fail)) {
              mailBoxes.delete(v.source);
              if (leftover) mailTop.removed = a.provider;
              say('Mailbox disconnected.', true);
              ui.tabs.folders.focus({ preventScroll: true });
            }
          }, { class: 'stop', fid: 'mb-yes' }),
          button('Keep it connected', () => back('mb-off'), { needs: '', fid: 'mb-no' })));
    }
    const waiting = m.signing_in && m.signing_in.source === v.source;
    return [
      el('h4', null, 'Sign-in'),
      el('p', { class: 'muted' }, !box.signed_in ? 'Not signed in.' : box.kept ? 'Signed in. The sign-in is kept on this computer.' : 'Signed in until Halfdoor restarts, or until 8 hours without use.'),
      waiting ? mailWaiting(m.signing_in, 'mb-wait') : null,
      waiting ? null : el('div', { class: 'row' },
        !box.signed_in && ready ? button('Sign in again', () => ask('in'), { class: 'primary', fid: 'mb-in' }) : null,
        box.signed_in && a.read === 'details' && ready ? button('Allow whole messages\u2026', () => ask('more'), { fid: 'mb-more' }) : null,
        box.signed_in ? button('Sign out', async () => {
          v.asking = null; v.accessError = '';
          if (await mailSend('ms' + v.source, '/api/mail-signout', { source: v.source }, fail)) say('Signed out.', true);
        }, { fid: 'mb-out' }) : null,
        button('Disconnect\u2026', () => ask('off'), { fid: 'mb-off' })),
      waiting ? null : panel,
      mailError(v.accessError)
    ];
  }

  function mailDrawBox(v, box) {
    v.box = box;
    const base = JSON.stringify([box.scope, box.chosen]);
    if (base !== v.base) { v.base = base; mailReset(v); }
    // A list belongs to one sign-in.
    if (!box.signed_in) v.list = null;
    const sig = JSON.stringify([box, v.list, v.loading, [...v.picked.keys()], v.confirm, v.asking, v.error, v.accessError, state.mail.can_keep, state.mail.signing_in, state.mail.providers]);
    if (sig === v.sig) return;
    v.sig = sig;

    const s = box.scope;
    const listed = v.list ? [...v.list, ...s.folders.filter((f) => !v.list.some((x) => x.id === f.id))] : null;
    const load = box.signed_in ? button(v.loading ? 'Loading the list\u2026' : v.list ? 'Load the list again' : 'Load the list of folders', () => mailLoad(v), { fid: 'mb-load' }) : null;
    if (load && v.loading) load.setAttribute('data-off', '');
    const confirm = v.confirm && el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm letting Halfdoor read more' },
      el('p', null, el('strong', null, box.chosen ? 'Let Halfdoor read more?' : 'Let Halfdoor read these messages?')),
      mailSummary(Object.assign({}, s, v.confirm.change)),
      el('p', null, 'Your local model reads them when a job needs them. What Claude gets still follows the review level and your hiding choices.'),
      el('div', { class: 'row' },
        button('Yes, let Halfdoor read these', () => mailSave(v, v.confirm.change, true), { class: 'loosen', fid: 'mb-yes2' }),
        button('Go back', () => { v.confirm = null; mailRedraw(v, 'mb-save'); }, { needs: '', fid: 'mb-back' })));
    const last = box.last;

    mailFill(v.node, [
      el('h4', null, 'What Halfdoor may read'),
      box.chosen
        ? mailSummary(s)
        : el('p', { class: 'box warn' }, 'Nothing can be read until you choose below and confirm.'),
      last ? el('p', { class: 'muted' }, 'Last look (' + clock(last.at) + '): ' + last.messages + (last.messages === 1 ? ' message.' : ' messages.') + (last.cut_short ? ' Only the newest 1,000 in a folder were looked at.' : '')) : null,
      el('fieldset', null, el('legend', null, el('strong', null, 'Folders or labels')),
        el('p', { class: 'muted' }, 'A folder inside another folder is listed separately and is not included automatically.'),
        box.signed_in ? null : el('p', { class: 'muted' }, 'Sign in again to load the list.'),
        listed ? listed.map((f) => mailCheckFor(v, f).node) : s.folders.map((f) => mailCheckFor(v, f).node),
        load ? el('div', { class: 'row' }, load) : null),
      v.days.node, v.most.node, v.only.node, v.never.node,
      s.read === 'full'
        ? el('fieldset', null, el('legend', null, el('strong', null, 'How much of each message')), v.full.node, v.details.node)
        : el('p', null, 'How much of each message: only sender, recipients, date and subject.'),
      el('p', { class: 'muted' }, 'Attachments are never read.'),
      mailError(v.error),
      confirm || el('div', { class: 'row' }, button(box.chosen ? 'Save these choices' : 'Let Halfdoor read these', () => mailPressSave(v), { class: 'primary', fid: 'mb-save' })),
      mailAccess(v, box)
    ]);
  }
