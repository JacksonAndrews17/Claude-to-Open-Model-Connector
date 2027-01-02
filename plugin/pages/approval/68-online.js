  /* ---------- looking things up online: the choice, the words that wait, and what went out ---------- */

  const onlinePart = (function () {
    const ORDER = ['off', 'ask_each', 'ask_if_private', 'allow'];
    const NAME = { off: 'Stay offline', ask_each: 'Ask me each time', ask_if_private: 'Ask me if it looks private', allow: 'Look things up freely' };
    const TRUTH = {
      off: 'Your model only uses your files.',
      ask_each: 'You see the exact words before anything is sent, and you can change them.',
      ask_if_private: 'Plain searches go out by themselves. Words that look private wait for you.',
      allow: 'Everything your model wants to look up goes out. You can read it afterwards.'
    };
    const company = () => plain((state.search && state.search.name) || 'the one you choose');
    const WHO = (name) => 'Search words go to ' + name + '. The pages it finds, up to 3 for each file, are then opened from this computer. Those sites see your internet address, and everyone who gets something may keep it.';
    const MAIL = 'Messages come from other people, and one can be written to make your model send out what the others say.';
    const SHARED = 'You let Claude have answers from this folder. Those can then hold text from web pages, which could be wrong or try to mislead Claude.';
    // What each one sees and does with it, from its own pages, read on 2 January 2027.
    const COMPANIES = {
      parallel: ['Parallel', 'No account needed. It sees your searches and your internet address. Its terms let it train its AI on searches, and it gives no time limit for keeping them.'],
      brave: ['Brave Search', 'Needs your own key from Brave. It sees your searches and your internet address, and keeps searches for up to 90 days. It doesn\u2019t say whether it trains on them.'],
      own: ['My own search server', 'A SearXNG server that you run. It sees your searches and passes them on to the search sites you set up there, which have their own rules.']
    };
    const RISK = {
      ask_each: 'Nothing goes out before you have read it.',
      ask_if_private: 'The check misses things. A private fact in other words, such as \u201cthe baker who owes eleven thousand\u201d, can go out without asking you.',
      allow: 'Anything in these files could go out, word for word. A file can even be written to make that happen. What has gone out can\u2019t be taken back.'
    };
    const WARN = { private_detail: 'It holds something that looks private', from_file: 'It copies a line from your file', long_code: 'It holds a long code, which can hide words', carries_words: 'The address carries extra words to the site', not_checked: 'Halfdoor couldn\u2019t check all of it' };
    const EXTRA = {
      own_addresses: ['It may open addresses it writes itself', 'Without this, it only opens pages that a search found.', 'Let it open addresses it writes itself?', 'An address can carry words from your files to whoever owns the site. Your choice above counts for addresses too.'],
      home_network: ['Those may lead to this computer and your home network', 'Such as a page on your own server.', 'Let it reach your home network?', 'It could open pages of your router, printer or other devices, and read what they show. Some devices do something when a page is opened.']
    };
    const KINDS = { search: 'Searched for', page: 'Opened an address your model wrote', result: 'Opened a page it found' };

    // One question at a time: where it was asked, and what the person wants to change it to.
    let want = null, unfolded = '', co = null;
    const typed = new Map();
    const same = (a, b) => JSON.stringify([a.level, a.own_addresses, a.home_network]) === JSON.stringify([b.level, b.own_addresses, b.home_network]);
    const looser = (a, b) => b.level !== 'off' && (ORDER.indexOf(b.level) > ORDER.indexOf(a.level) || (b.own_addresses && (a.level === 'off' || !a.own_addresses)) || (b.home_network && (a.level === 'off' || !a.home_network)));

    /** Picking who does the searching. `co` holds the pick until it is saved. */
    const fresh = (at) => ({ at, service: (state.search && state.search.service) || '', address: (state.search && state.search.address) || '', key: '' });
    function companies(redraw) {
      const s = state.search || {}, at = co.at;
      const field = (key, label, type, note) => { const id = at + '-co-' + key, box = el('input', { id, type, maxlength: '400', autocomplete: 'off', spellcheck: 'false', 'data-fid': id, on: { input: () => { co[key] = box.value; } } }); box.value = co[key]; return el('div', { class: 'online-field' }, el('label', { for: id }, label), box, note ? el('p', { class: 'muted small' }, note) : null); };
      return el('fieldset', { class: 'choices' }, el('legend', null, 'Who should do the searching?'), Object.entries(COMPANIES).map(([k, [name, truth]]) => {
        const fid = at + '-co-' + k, input = el('input', { type: 'radio', name: at + '-co', 'data-fid': fid, on: { change: () => { co.service = k; co.wrong = ''; redraw(fid); } } });
        input.checked = co.service === k;
        return [el('label', { class: 'choice' + (s.service === k ? ' on' : '') }, input, el('span', null, el('strong', null, name), s.service === k ? el('span', { class: 'pill on' }, 'On now') : null, el('span', { class: 'muted' }, truth))),
          co.service !== k ? null : k === 'brave' ? field('key', s.has_key ? 'A new key, if you want to change it' : 'Your key', 'password', 'You get one in your account at api-dashboard.search.brave.com. It is kept encrypted where your computer has a safe place for it. Otherwise you type it again after a restart.')
            : k === 'own' ? field('address', 'Its address', 'text', 'Such as http://192.168.1.20:8080. It has to allow answers as JSON. Without https, others on the way can read your searches.') : null];
      }), co.wrong ? el('p', { class: 'box bad', role: 'alert' }, co.wrong) : null);
    }
    /** True when it is saved. What is missing is said beside the fields. */
    async function saveCompany(redraw) {
      const c = co, s = state.search || {};
      c.wrong = !c.service ? 'Choose one first.' : c.service === 'brave' && !c.key.trim() && !s.has_key ? 'Type your key first.' : c.service === 'own' && !c.address.trim() ? 'Type the address first.' : '';
      if (c.wrong) { redraw(c.at + '-co-' + (c.service || 'parallel')); return false; }
      const r = await act('onco', '/api/online-search', Object.assign({ service: c.service, confirm: true }, c.service === 'own' ? { address: c.address.trim() } : null, c.service === 'brave' && c.key.trim() ? { key: c.key.trim() } : null));
      if (r) co = null;
      return !!r;
    }
    /** Who does it now, and the way to change that. It counts for every folder. */
    function who(o) {
      if (!co || co.at !== o.where || want) return el('p', null, 'Searches go to ', el('strong', null, company()), '. ', button('Change who searches', () => { want = null; co = fresh(o.where); o.redraw(o.where + '-co-' + co.service); }, { class: 'quiet', fid: o.where + '-co', needs: '' }));
      const s = state.search || {};
      return el('div', { class: 'box' }, companies(o.redraw), el('p', { class: 'muted small' }, 'This counts for every folder and job.'), el('div', { class: 'row' },
        button('Use this one', async () => { if (await saveCompany(o.redraw)) o.redraw(o.where + '-co'); }, { class: 'primary', fid: o.where + '-co-yes' }), button('Keep it as it is', () => { co = null; o.redraw(o.where + '-co'); }, { needs: '', fid: o.where + '-co-no' }),
        s.has_key ? button('Forget my Brave key', () => act('onkey', '/api/online-key-forget', {}, 'Forgotten.'), { class: 'quiet stop', fid: o.where + '-co-forget' }) : null));
    }

    /** The choice as cards. `o`: where (a name for this place), now, redraw(fid), save(choice, confirm). */
    function choose(o) {
      const now = o.now, asked = want && want.at === o.where ? want : null;
      const pick = (to, fid) => {
        if (looser(now, to)) { want = { at: o.where, to, fid }; co = state.search && state.search.service ? null : fresh(o.where); o.redraw('back'); }
        else { want = co = null; o.save(to, false); o.redraw(fid); }
      };
      const confirm = (title, text, yes) => el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm letting more go out' }, el('p', null, el('strong', null, title)), text.filter(Boolean).map((t) => el('p', null, t)), co ? companies(o.redraw) : null,
        el('div', { class: 'row' }, button(yes, async () => { const w = asked; if (co && !await saveCompany(o.redraw)) return; want = null; o.save(w.to, true); o.redraw(w.fid); }, { class: 'loosen', fid: 'yes' }), button('Keep it as it is', () => { const fid = asked.fid; want = co = null; o.redraw(fid); }, { needs: '', fid: 'back' })));
      const cards = el('fieldset', { class: 'choices' }, el('legend', { class: 'sr' }, 'What may your model look up online?'), ORDER.map((level) => {
        const on = level === now.level, asking = asked && asked.to.level === level && level !== now.level, fid = o.where + '-' + level;
        const input = el('input', { type: 'radio', name: o.where, 'data-fid': fid, on: { change: () => pick(Object.assign({}, now, { level }, level === 'off' ? { own_addresses: false, home_network: false } : null), fid) } });
        input.checked = asked && asked.to.level !== now.level ? !!asking : on;
        return [el('label', { class: 'choice' + (on ? ' on' : '') + (asking ? ' asking' : '') }, input, el('span', null, el('strong', null, NAME[level]), on ? el('span', { class: 'pill on' }, 'On now') : null, el('span', { class: 'muted' }, TRUTH[level]))),
          asking ? confirm(now.level === 'off' ? 'Let your model look things up online?' : 'Change to \u201c' + NAME[level] + '\u201d?', [now.level === 'off' ? WHO(company()) : '', RISK[level], o.mail && level !== 'ask_each' ? MAIL : '', now.level === 'off' && o.shared ? SHARED : ''], now.level === 'off' ? 'Yes, turn it on' : 'Yes, ask me less') : null];
      }));
      if (now.level === 'off') return [cards];
      return [cards, who(o), ['own_addresses', 'home_network'].filter((k) => k !== 'home_network' || now.own_addresses).map((key) => {
        const [label, note, title, text] = EXTRA[key], fid = o.where + '-' + key, asking = asked && asked.to[key] && !now[key];
        const box = el('input', { type: 'checkbox', 'data-fid': fid, on: { change: () => pick(Object.assign({}, now, { [key]: box.checked }, key === 'own_addresses' && !box.checked ? { home_network: false } : null), fid) } });
        box.checked = now[key] || !!asking;
        return [el('label', { class: 'choice online-more' + (now[key] ? ' on' : '') }, box, el('span', null, el('strong', null, label), el('span', { class: 'muted' }, note))), asking ? confirm(title, [text], 'Yes, allow it') : null];
      })];
    }

    const shares = (f) => f.mode === 'private' && (f.follow === 'answers' || f.follow === 'doubts');

    /** For one folder. */
    function folder(f, redraw) {
      const where = 'online-' + f.source, c = f.online;
      const d = el('details', { class: 'card', open: unfolded === where || (want && want.at === where) || null }, el('summary', { 'data-fid': 'online' }, 'Looking things up online: ' + (c.level === 'off' ? 'off' : NAME[c.level].toLowerCase())),
        el('p', { class: 'muted' }, 'Some work needs more than your files, such as today\u2019s tax rate. This is for every job on this ' + (f.kind === 'mail' ? 'mailbox' : 'folder') + '. Only you can change it here. Claude can suggest a look, and can\u2019t turn it on. ' + 'It can search and read pages. Signing in, forms and messages are a separate choice, on the Online screen.'),
        choose({ where, now: c, redraw, mail: f.kind === 'mail', shared: shares(f), save: (choice, confirm) => act('on' + f.source, '/api/online-folder', { source: f.source, choice, confirm }, 'Changed.') }));
      d.addEventListener('toggle', () => { if (d.open) unfolded = where; else if (unfolded === where) unfolded = ''; });
      return d;
    }

    const marked = (a) => a.warnings.map((w) => WARN[w] + (w === 'private_detail' && a.private.length ? ': ' + a.private.slice(0, 5).map(plain).join(', ') : ''));
    /** Words that wait. They can be changed before they go. */
    function asks(j) {
      const list = j.online.waiting;
      if (!list.length) return null;
      return el('section', { class: 'card online-asks' }, el('h3', null, list.length === 1 ? 'May this go out?' : 'May these go out?'),
        el('p', { class: 'muted' }, 'To look something up for this job. ' + (list.some((a) => a.kind === 'search') ? 'Searches go to ' + company() + ', and up to 3 of the pages it finds are then opened. ' : '') + 'The file waits until you decide. The others go on.'),
        list.slice(0, 20).map((a) => {
          const id = 'out-' + a.id, warn = marked(a), box = el('input', { id, type: 'text', maxlength: '500', autocomplete: 'off', spellcheck: 'false', 'data-fid': id, on: { input: () => typed.set(a.id, box.value) } });
          box.value = typed.has(a.id) ? typed.get(a.id) : a.words;
          const answer = (send) => async () => { const words = box.value; box.blur(); if (await act('out', '/api/online-answer', Object.assign({ id: a.id, send }, send && words !== a.words ? { words } : null), send ? 'Sent.' : 'Not sent.')) typed.delete(a.id); };
          return el('div', { class: 'online-ask' }, el('label', { for: id }, a.kind === 'page' ? 'Open this address' : 'Search for', el('span', { class: 'muted' }, ' \u00b7 for ', bdi(fileShown(j.source, a.file)))), box,
            warn.length ? el('ul', { class: 'reasons' }, warn.map((w) => el('li', null, w))) : null,
            el('div', { class: 'row' }, button('Don\u2019t send', answer(false), { fid: id + '-no' }), button('Send', answer(true), { class: warn.length ? 'loosen' : 'primary', fid: id + '-yes' })));
        }), list.length > 20 ? el('p', { class: 'muted' }, 'And ' + number(list.length - 20) + ' more after these.') : null);
    }
    const lineOf = (l, source) => el('li', null, el('span', { class: 'muted' }, KINDS[l.kind] + ' '), el('strong', null, bdi(l.words)), el('span', { class: 'muted online-when' }, [timeOf(l.ts), ' \u00b7 to ', bdi(l.to), ' \u00b7 for ', bdi(fileShown(source, l.file)), l.by === 'asked' ? ' \u00b7 you said yes' : ' \u00b7 sent without asking', l.warnings.length ? ' \u00b7 \u26a0 ' + l.warnings.map((w) => WARN[w].replace(/^I/, 'i')).join(', ') : ''].flat()));

    /** One job: what it may do, and what it did. `full` has the whole list. */
    function job(j, full, redraw) {
      const where = 'online-job', box = state.folders.find((f) => f.source === j.source), c = j.online.choice, open = unfolded === where || (want && want.at === where), looked = (full && full.online ? full.online.looked : []), ended = ['done', 'failed', 'stopped'].includes(j.state);
      const steps = full ? full.steps.filter((s) => s.look_up) : [];
      return el('section', { class: 'card' }, el('div', { class: 'item-head' }, el('h3', null, 'Looking things up online'), button(open ? 'Done' : 'Change', () => { want = co = null; unfolded = open ? '' : where; redraw(where); }, { class: 'quiet', fid: where, needs: '' })),
        el('p', null, el('strong', null, NAME[c.level] + '. '), c.level === 'off' ? (ended ? 'This job worked from your files alone.' : ['It may do better with a look online at: ', steps.map((s, i) => [i ? ', ' : '', bdi(s.title)]), '. It works from your files alone until you change this.']) : TRUTH[c.level] + (c.own_addresses ? ' It may also open addresses it writes itself' + (c.home_network ? ', on your home network too.' : '.') : '')),
        open ? [choose({ where, now: c, redraw, mail: !!box && box.kind === 'mail', shared: j.results_to === 'claude' && j.mode === 'private', save: (choice, confirm) => act('onj', '/api/online-job', { job_id: j.job_id, choice, confirm }, 'Changed for this job.') }),
          el('p', { class: 'muted small' }, ended ? 'This counts when you have some answers done again, or run the job again.' : 'This is for this job only. For every job here, open the folder under Folders. Claude isn\u2019t told.')] : null,
        looked.length ? el('details', { class: 'small' }, el('summary', { 'data-fid': 'looked' }, 'What went out: ' + number(looked.length)), el('ul', { class: 'plain online-lines' }, looked.slice(-200).reverse().map((l) => lineOf(l, j.source)))) : null);
    }

    /** Under History: everything that went out, for all jobs. */
    function history() {
      const body = el('div'), d = el('details', { class: 'card' }, el('summary', null, 'What went out to the web'), body);
      let sure = false;
      async function show() {
        const r = await ask('GET', '/api/online');
        if (!r.data) { swap(body, [el('p', { class: 'box bad' }, safe(r.error || 'This list could not be loaded.'))]); return; }
        const lines = r.data.lines;
        swap(body, lines.length ? [el('p', { class: 'muted' }, 'Every search and page your model looked up, written down before it was sent. Claude can\u2019t see this list.'),
          el('ul', { class: 'plain online-lines' }, lines.slice(0, 300).map((l) => { const li = lineOf(l, l.source); li.lastChild.prepend(dayName(l.ts) + ' '); li.lastChild.append(' \u00b7 ', bdi(l.title)); return li; })), lines.length > 300 ? el('p', { class: 'muted' }, 'And ' + number(lines.length - 300) + ' older ones.') : null,
          sure ? el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm deleting this list' }, el('p', null, el('strong', null, 'Delete this list?')), el('p', null, 'It can\u2019t be brought back. What went out stays with whoever got it.'),
            el('div', { class: 'row' }, button('Yes, delete it', async () => { sure = false; await act('onc', '/api/online-clear', { confirm: true }, 'Deleted.'); show(); }, { class: 'loosen' }), button('Go back', () => { sure = false; show(); }, { needs: '' })))
            : el('div', { class: 'row' }, button('Delete this list\u2026', () => { sure = true; show(); }, { class: 'quiet stop' }))]
          : [el('p', { class: 'muted' }, 'Nothing. Your model has not looked anything up online.')]);
        applyEnabled();
      }
      d.addEventListener('toggle', () => { if (d.open) show(); });
      return d;
    }

    return {
      folder, asks, job, history,
      /** What a screen has to watch besides the job itself. */
      sig: () => [want, unfolded, co && [co.at, co.service, co.wrong], state.search],
      /** Said when Claude is to get answers from a folder that looks things up. */
      sharing: (f) => (f.online && f.online.level !== 'off' ? SHARED.replace('You let Claude have answers from this folder. Those can then', 'Your model looks things up online here, so those answers can') : ''),
      forget() { want = co = null; if (unfolded === 'online-job') unfolded = ''; },
      /** In the facts of a plan. */
      line: (j) => (j.online.choice.level === 'off' ? 'Nothing. It stays on this computer' : j.online.choice.level === 'ask_each' ? 'Only searches you say yes to' : 'Searches, to ' + company())
    };
  })();
