  /* ---------- home ---------- */

  /**
   * The workshop, and around it what the person may want to do next. The picture is a page of its own in a
   * sandboxed frame: it can't reach this one, its key or any private text. It asks for counts here, and can
   * ask for a screen to be shown, which does no more than a link from the floor always did.
   */
  const FIRST_ASKS = ['Use Halfdoor to summarize the letters in my folder.', 'Use Halfdoor to list the amount and due date in each of my invoices.'];

  const home = (function () {
    let view = null, sig = '', held = [];

    function build(u) {
      view = { title: el('h2'), text: el('p', { class: 'lead' }), go: button('Review', () => { const w = jobsPart.next(); if (!flow.left() && w) jobsPart.open(w.job_id); else showTab('waiting'); }, { class: 'primary big', needs: '' }), start: el('div') };
      view.frame = el('iframe', { class: 'floor', sandbox: 'allow-scripts', title: 'The workshop: who is working on what. Everything here is also written on this page.' });
      view.box = el('div', { class: 'floor-box' }, view.frame);
      u.panels.home.append(el('div', { class: 'home-head' }, el('div', { class: 'grow' }, view.title, view.text), view.go), view.box, view.start);
      sig = ''; held = [];
    }

    /** Only once Home is on screen with its words, because the first drawing can keep a slow computer busy for seconds. */
    function load() {
      const f = view.frame, c = settings.chosen();
      if (!c) return;
      const src = '/floor?in=home' + (c.look === 'auto' ? '' : '&look=' + c.look) + (c.home === 'simple' ? '&view=simple' : '');
      if (f.src && f.getAttribute('src') !== src) { f.removeAttribute('src'); view.box.classList.remove('ready'); }
      if (!f.src && tab === 'home' && state) requestAnimationFrame(() => setTimeout(() => { if (view && view.frame === f && !f.src) f.src = src; }, 60));
    }

    async function answer(m) {
      const back = (x) => view && view.frame.contentWindow && view.frame.contentWindow.postMessage(Object.assign({ halfdoor: 1, id: m.id }, x), '*'); // The frame has no address of its own to name.
      const whole = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
      try {
        if (m.read === 'events') { back({ data: await call('GET', '/floor/events?after=' + whole(m.after) + '&limit=' + Math.min(500, whole(m.limit) || 200)) }); return; }
        const data = await call('GET', '/floor/status');
        // The person's own names for their folders. The floor's own address doesn't know them, because any program here can read that.
        data.folder_names = Object.fromEntries((state ? state.folders : []).map((f) => [f.source, folderName(f)]));
        back({ data });
      } catch (e) { back({ failed: true }); }
    }

    window.addEventListener('message', (e) => {
      const m = e.data;
      if (!view || !view.frame.contentWindow || e.source !== view.frame.contentWindow || !m || m.halfdoor !== 1) return;
      if (m.ready) { view.box.classList.add('ready'); view.box.classList.toggle('simple', m.ready === 'simple'); }
      else if (typeof m.open === 'string') showFirst(m.open);
      else if (Number.isSafeInteger(m.id) && (m.read === 'status' || m.read === 'events')) { if (tab === 'home') answer(m); else if (held.length < 4) held.push(m); } // Nobody is looking, so it can wait.
    });

    function copied(text) {
      const b = button('Copy', () => navigator.clipboard.writeText(text).then(() => { setText(b, 'Copied'); say('Copied. Paste it into your chat with Claude.'); }, () => say('Copying did not work. Type it into your chat with Claude.', true)), { needs: '', class: 'quiet' });
      return el('li', null, el('span', { class: 'grow' }, text), b);
    }

    return {
      build,
      shown() { load(); const list = held; held = []; for (const m of list) answer(m); },
      draw() {
        load();
        const n = flow.left(), w = n ? null : jobsPart.next(), jobs = [...state.jobs.filter((j) => j.running), ...(state.work || []).filter((j) => j.state === 'running' && !state.jobs.some((x) => x.running && x.job_id === j.job_id)).map((j) => ({ label: j.title }))], fresh = !state.started, own = state.folders.length > 0, model = state.model !== 'no-model-chosen';
        const now = JSON.stringify([n, w && [w.job_id, w.state], jobs.map((j) => j.label), fresh, own, model, state.stopped, !!state.paused, !!state.other_computer, !!state.model_off, state.model_saves || null, state.ended_early || null]);
        if (now === sig) return;
        sig = now;
        setText(view.title, n ? (n === 1 ? '1 answer is' : n + ' answers are') + ' waiting for you' : state.stopped ? 'Everything is stopped' : w ? (w.state === 'to_start' ? 'A job is ready to start' : w.trial ? 'A trial is ready to check' : 'Your results are ready') : jobs.length && (state.model_off || state.model_saves === 'ask') ? 'On hold' : state.paused ? 'Work is paused' : jobs.length ? 'Working' : fresh ? 'Welcome to Halfdoor' : state.ended_early ? 'A job stopped early' : 'All quiet');
        view.text.replaceChildren(...[n ? 'Claude can\u2019t see ' + (n === 1 ? 'it' : 'them') + ' until you send ' + (n === 1 ? 'it' : 'them') + '.'
          : state.stopped ? 'Nothing goes to Claude until you start again.'
          : w ? ['\u201c', bdi(w.title), '\u201d' + (w.state === 'to_start' ? ' starts when you say so.' : w.trial ? ' tried a few files. See if the answers are right.' : ' waits for you to look at it and save it.')]
          : jobs.length && state.model_saves === 'ask' ? 'Nothing is read until you answer the first note above.'
          : jobs.length && state.model_off ? (state.other_computer ? 'The model on your other computer is not answering. If it answers within a minute, the reading goes on by itself. Check that it is on and its model app is open.' : 'Your model is not answering. Open Ollama or LM Studio within a minute, and the reading goes on by itself.')
          : state.paused ? 'No new file is read until you go on.'
          : jobs.length ? [ModelWhere() + ' is reading for \u201c', bdi(jobs[0].label), '\u201d', jobs.length > 1 ? ' and ' + (jobs.length - 1) + ' more' : '', '.']
          : fresh ? (state.other_computer ? '' : 'Your files are read here, on this computer. ') + 'Claude gets only what you allow.'
          : state.ended_early ? ['\u201c', bdi(state.ended_early.label), '\u201d did not finish' + (state.ended_early.model_off ? ', because your model stopped answering. Open its app, then' : '. You can') + ' ask Claude to try again.']
          : 'Nothing is waiting for you. Ask Claude when you need something from your files.'].flat().filter(Boolean));
        setText(view.go, w ? (w.state === 'to_start' ? 'See the plan' : 'Have a look') : 'Review');
        view.go.hidden = !n && (!w || state.stopped);
        view.start.replaceChildren(...(!fresh ? [] : [el('section', { class: 'card' },
          el('h3', null, !model ? 'Finish setting up' : own ? 'Try it now' : 'First, add a folder'),
          !model ? [el('p', null, 'Halfdoor needs a model on this computer to read for you. Claude can help you pick one. Copy this into your chat:'), el('ul', { class: 'asks' }, copied('Set up Halfdoor for me.'))] : own ? el('p', null, 'Copy one of these into your chat with Claude. You see every answer here before Claude does.') : el('p', null, 'Pick one with files you would like help with. Nothing in it goes to Claude by itself.'),
          !model ? null : own ? el('ul', { class: 'asks' }, FIRST_ASKS.map(copied)) : el('div', { class: 'row' }, button('Add a folder\u2026', () => { showTab('folders'); openAdder(); }, { class: 'primary' })))]));
      }
    };
  })();
