  /* ---------- help ---------- */

  const OLLAMA_OPEN = 'Open Ollama or LM Studio, whichever you use, and leave it open while you work.';
  /** Short answers to the likely problems, the most likely first. */
  const ANSWERS = [
    ['Claude says it can\u2019t find or use Halfdoor', ['Quit the Claude app completely, open it again and start a new chat. Halfdoor works in the Claude app on this computer, not in a browser or on a phone.', 'Still nothing? In the Claude app, open Settings, then Extensions, and check that Halfdoor is there and turned on.']],
    ['My model isn\u2019t answering', [OLLAMA_OPEN, 'If it is open already, quit it and open it again. Then look under Settings, \u201cThe model that reads your files\u201d. It says whether the model can be reached.']],
    ['It is very slow', ['The first answer takes longest, because the model has to start. A long file takes longer than a short one.', 'Close other large programs, and start with a few files. In Settings, a smaller model is faster and makes more mistakes. \u201cHow much power Halfdoor may use\u201d decides how much it does at once.']],
    ['A file could not be read', ['Halfdoor reads text, Word, PDF, Excel, CSV and saved emails, and clear scans or photos of printed English pages. It can\u2019t open a file that needs a password.', 'If the file is only online, in OneDrive, iCloud or Dropbox, open it once yourself so that it is on this computer. Then ask Claude again.']],
    ['Something private was not hidden', ['Press \u201cDon\u2019t send\u201d, or \u201cEdit\u201d to take it out. Hiding misses things, which is why you read the answer first.', 'To hide that word from now on, open Settings, then \u201cWhat is hidden from Claude\u201d, and add it.', 'The checks were made and tested in English. In other languages they are likely to miss more.']],
    ['Claude needs something that was hidden', ['Claude can often work with the label, such as [name 1], and Halfdoor can put the real details into the finished letter here.', 'To show a kind of detail, open Folders, choose the folder, and change what Claude can see there.']],
    ['I sent Claude something by mistake', ['Halfdoor can\u2019t take it back. Delete the chat in Claude. What Anthropic keeps after that follows its own privacy policy.', 'History shows exactly what Claude received.']],
    ['An answer that was waiting is gone', ['Answers wait for an hour unless you chose another time in Settings, under Advanced. They are also lost when this computer restarts. Nothing was sent. Ask Claude to do it again.']],
    ['My computer asks about \u201cnode\u201d', ['That is Halfdoor. Node is the program inside it that reads your files. Choose \u201cAllow\u201d if you added a folder in the place it names.']],
    ['How do I remove Halfdoor?', ['First delete what it keeps: open Settings, then \u201cWhat Halfdoor keeps\u201d. Then uninstall it in the Claude app, under Settings, Extensions.']]
  ];

  /** Newer versions: a notice, and the question whether Halfdoor may look. */
  const newsPart = (function () {
    let sig = '', got = false;
    const HOW = {
      file: ['Get it', 'Your browser is downloading it. Double-click the file and choose Install. Your folders and choices stay.'],
      page: ['Get it', 'The page for it is open in your browser. Download the file for your computer, double-click it and choose Install. Your folders and choices stay.'],
      plugin: ['How to update', 'In Claude Code, type \u201c/plugin\u201d, choose Halfdoor and update it. Then restart Claude Code. Your folders and choices stay.']
    };
    const choose = async (v) => { if (await act('updates', '/api/settings', { updates: v }, v === 'on' ? 'Halfdoor looks for new versions once a day.' : 'Halfdoor won\u2019t look for new versions.')) { settings.reload(); if (v === 'on') look(); } };
    const look = () => act('newslook', '/api/news-look', {}, '', 20000);
    return {
      build(u) { u.news = el('div'); sig = ''; return u.news; },
      choose, look,
      draw() {
        const n = state.news, quiet = flow.left() > 0 || tab === 'waiting' || tab === 'app', x = n && n.newer && !n.newer.later && (n.newer.security || !quiet) ? n.newer : null;
        const question = !x && n && n.ask && state.started && !quiet && (tab === 'home' || tab === 'help');
        const now = JSON.stringify([x, question, got]);
        if (now === sig) return;
        sig = now;
        ui.news.replaceChildren(...(x ? [el('div', { class: 'banner' + (x.security ? ' warn' : ''), role: x.security ? 'alert' : null },
          el('span', { class: 'grow' }, el('strong', null, 'Halfdoor ' + plain(x.version) + ' is out' + (x.security ? ', with a security fix' : '') + '. '), got ? HOW[x.how][1] : x.security ? 'Update soon.' : 'Nothing changes until you install it.'),
          got ? null : button(HOW[x.how][0], async () => { if (x.how === 'plugin' || await act('news', '/api/news-get', {})) { got = true; newsPart.draw(); applyEnabled(); } }),
          button('What\u2019s new', () => act('news', '/api/news-notes', {}, 'Open in your browser.'), { class: 'quiet' }),
          button('Not now', () => { got = false; act('news', '/api/news-later', {}); }, { class: 'quiet' }))]
          : question ? [el('div', { class: 'banner' },
            el('span', { class: 'grow' }, el('strong', null, 'May Halfdoor look for new versions? '), 'Once a day it asks GitHub, the website it comes from. GitHub sees your internet address, as any website does. Nothing about you or your files is sent, and nothing installs by itself.'),
            button('Yes, look', () => choose('on')), button('No', () => choose('off'), { class: 'quiet' }))]
          : []));
        applyEnabled();
      }
    };
  })();

  const helpPart = (function () {
    let sig = '', details = null, trouble = '', looked = '';

    /** What this screen can see is wrong, with the button that helps. The first that fits. */
    function now() {
      const n = flow.left(), to = (label, fn) => button(label, fn, { needs: '' });
      if (state.stopped) return ['Everything is stopped, so nothing is read and nothing goes to Claude.', button('Start again', () => act('resume', '/api/resume', {}, 'Started again.'))];
      if (state.model === 'no-model-chosen') return ['Halfdoor has no model yet, so it can\u2019t read your files.', to('Choose a model', () => { settings.go('models', true); showTab('settings'); })];
      if (state.model_saves === 'ask') return ['Nothing is read until you answer the note about Ollama at the top of this window.'];
      if (state.model_off) return [state.other_computer ? 'The model on your other computer didn\u2019t answer. Check that it is on and its model app is open.' : 'Your model didn\u2019t answer. ' + OLLAMA_OPEN, to('Look at the model', () => { settings.go('models', true); showTab('settings'); })];
      if ((state.form_gone || []).length) return ['Claude can\u2019t use one of your folders until you answer the note at the top of this window.'];
      if (n) return [(n === 1 ? '1 answer is' : n + ' answers are') + ' waiting for you. Claude gets nothing from ' + (n === 1 ? 'it' : 'them') + ' until you decide.', to('Review', () => showTab('waiting'))];
      if (!state.folders.length) return ['You have no folders yet, so there is nothing for Claude to ask about.', to('Add a folder\u2026', () => { showTab('folders'); openAdder(); })];
      return ['Halfdoor doesn\u2019t see a problem right now.'];
    }

    async function show() {
      const r = await ask('GET', '/api/support');
      details = r.data || null; trouble = r.error || ''; draw(true, details ? 'h-copy' : 'h-see');
    }
    const copy = () => navigator.clipboard.writeText(details.text).then(() => say('Copied. Paste it into your message.', true), () => say('Copying did not work. Select the text and copy it yourself.', true));
    async function look() {
      looked = '';
      if (await newsPart.look()) looked = 'done';
      draw(true, 'h-look');
    }

    function draw(force, fid) {
      if (tab !== 'help' || !state) return;
      const [words, go] = now(), n = state.news || {}, v = JSON.stringify([words, details, trouble, looked, n]);
      if (!force && v === sig) return;
      const open = new Set([...ui.panels.help.querySelectorAll('details[open]')].map((d) => d.dataset.q));
      sig = v;
      swap(ui.panels.help, [el('h2', null, 'Help'),
        el('section', { class: 'card' }, el('h3', null, 'Right now'), el('div', { class: 'ask-help' }, el('p', { class: 'grow' }, words), go || null)),
        el('h3', { class: 'day' }, 'Common problems'),
        el('div', { class: 'card lines answers' }, ANSWERS.map(([q, a]) => el('details', { class: 'line', 'data-q': q, open: open.has(q) }, el('summary', null, el('strong', { class: 'grow' }, q), icon('M6 9l6 6 6-6')), a.map((t) => el('p', null, t))))),
        el('section', { class: 'card' }, el('h3', null, 'Still stuck?'),
          state.support_email ? el('p', null, 'Write to ', el('strong', null, bdi(state.support_email)), '. Say what you did and what happened, and leave out anything private.')
            : el('p', null, 'You can ask on Halfdoor\u2019s page on GitHub, which needs a free account there. Anyone can read it, so leave out names, file names and anything private.'),
          el('p', null, 'It helps to add a few details about this computer and Halfdoor. They hold no text from your files, no file or folder names and nothing that was hidden. You see them first, and nothing is sent from here.'),
          trouble ? el('p', { class: 'box bad', role: 'alert' }, safe(trouble)) : null,
          details ? el('div', { class: 'text file', tabindex: '0', role: 'region', 'aria-label': 'Details for support' }, safe(details.text)) : null,
          el('div', { class: 'row' }, details ? button('Copy details for support', copy, { fid: 'h-copy' }) : button('Show details for support', show, { fid: 'h-see' }),
            state.support_email ? null : button('Ask on GitHub', () => act('askhelp', '/api/ask-help', {}, 'Open in your browser.'), { class: 'quiet', fid: 'h-ask' }))),
        el('section', { class: 'card' }, el('h3', null, 'This version'),
          el('p', null, 'You have Halfdoor ' + plain(n.version || '') + '. ' + (n.newer ? 'Version ' + plain(n.newer.version) + ' is out' + (n.newer.security ? ', with a security fix.' : '.') : looked ? 'That is the newest.' : n.looked_at ? 'It was the newest on ' + clock(n.looked_at) + '.' : '')),
          el('p', { class: 'muted' }, 'Looking asks GitHub for the list of versions. Nothing about you or your files is sent.'),
          el('div', { class: 'row' }, n.newer ? [button(n.newer.how === 'plugin' ? 'What\u2019s new' : 'Get it', () => act('news', n.newer.how === 'plugin' ? '/api/news-notes' : '/api/news-get', {}, 'Open in your browser.'), { fid: 'h-get' })] : button('Look for a new version', look, { fid: 'h-look' }),
            button('What Halfdoor keeps, and how to delete it', () => { settings.go('keeps', true); showTab('settings'); }, { class: 'quiet', needs: '', fid: 'h-keeps' })))], fid);
    }
    return {
      build(u) {
        u.panels.help = el('section', { id: 'view-help', 'aria-label': 'Help' }); details = null; trouble = looked = sig = '';
        const mark = 'M9.200 9.300a2.900 2.900 0 1 1 4.300 2.500c-1 .600-1.500 1.100-1.500 2.200M12 17h.010M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', go = () => showTab('help');
        u.help = el('button', { type: 'button', class: 'nav', on: { click: go } }, icon(mark), el('span', null, 'Help'));
        // In a narrow window the foot is below everything, so Help is in the top bar there. Only one of the two shows.
        u.helpTop = el('button', { type: 'button', class: 'help-top', 'aria-label': 'Help', title: 'Help', on: { click: go } }, icon(mark));
      },
      shown() { details = null; trouble = looked = ''; draw(true); },
      draw: () => draw(false)
    };
  })();
