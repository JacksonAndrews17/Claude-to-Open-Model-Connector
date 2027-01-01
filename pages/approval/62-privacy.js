  /* ---------- privacy, and Halfdoor as an app ---------- */

  function privacyScreen(u) {
    u.overall = el('section', { class: 'card' });
    u.everywhere = el('section', { class: 'card' });
    u.wishes = el('section', { class: 'card' });
    u.guard = el('section', { class: 'card', hidden: true });
    u.kept = el('p');
    u.forget = el('section', { class: 'card', hidden: true }, el('h3', null, 'Real names behind the labels'), u.kept,
      el('div', { class: 'row' }, button('Forget them now', () => act('forget', '/api/forget-names', {}, 'Forgotten. Drafts that were waiting are gone too.'))));
    u.appCard = el('section', { class: 'card', hidden: true });
    u.model = el('dd');
    u.panels.privacy.append(el('h2', null, 'Privacy'),
      el('div', { class: 'card where' },
        el('div', null, el('strong', null, 'Stays on this computer'), el('p', null, 'Your files, the real names behind the labels, and the model that reads them.')),
        el('div', null, el('strong', null, 'Goes to Claude'), el('p', null, 'Answers you send, and answers your choice below lets through. Nothing else from your private folders.'))),
      u.overall, u.everywhere, u.wishes, u.forget, u.guard, u.appCard,
      el('details', { class: 'card' }, el('summary', null, 'Advanced'), el('dl', { class: 'facts' }, el('dt', null, 'Model in use'), u.model),
        el('p', { class: 'muted' }, 'These choices cover only what goes through Halfdoor. If Claude can control your screen or browser, it could press these buttons too, so don\u2019t let it while this window is open.')));
  }

  function renderPrivacy() {
    if (ui.model.dataset.v !== state.model) { ui.model.dataset.v = state.model; ui.model.replaceChildren(bdi(state.model)); }
    renderOverall();
  }

  let guardTick = { on: true };
  async function loadGuard(done) {
    const gen = generation, r = await ask('GET', '/api/guard');
    if (gen !== generation || !r.data) return;
    const g = r.data, secret = state ? state.folders.filter((f) => f.mode === 'private' && f.kind !== 'mail' && f.source !== 'practice').length : 0;
    ui.guard.hidden = !secret;
    if (!secret) return;
    const canLimit = g.sandbox === 'off', todo = !g.problem && (g.rules.length || canLimit);
    const tickBox = el('input', { type: 'checkbox', 'data-fid': 'g-limit', on: { change: () => { guardTick.on = tickBox.checked; go.toggleAttribute('data-off', !g.rules.length && !tickBox.checked); applyEnabled(); } } });
    tickBox.checked = guardTick.on;
    const go = button(g.rules.length ? 'Keep Claude Code out' : 'Limit its commands', async () => {
      if (await act('guard', '/api/guard', { sandbox: canLimit && guardTick.on })) loadGuard('Done. Restart Claude Code if it is open.');
    }, { fid: 'g-go' });
    go.toggleAttribute('data-off', !g.rules.length && !guardTick.on);
    swap(ui.guard, [el('h3', null, 'Claude Code'),
      el('p', null, 'Halfdoor controls only what goes through it. Claude Code, Claude\u2019s coding tool, can open files by itself. This tells it to stay out of your private folders.'),
      !g.found ? el('p', { class: 'muted' }, 'It doesn\u2019t seem to be used on this computer. If you never use it, you can leave this.') : null,
      g.problem ? el('p', { class: 'box bad' }, safe(g.problem)) : null,
      g.cannot.map((c) => el('p', { class: 'box warn' }, el('strong', null, bdi(parts(c.path).at(-1) || c.path)), ': ', safe(c.why))),
      !g.problem && !g.rules.length && g.covered ? el('p', null, el('span', { class: 'badge' }, '\u2713 '), 'Claude Code is told to stay out' + (g.covered < secret ? ' of ' + g.covered + ' of ' + secret + ' folders' : '') + '. This lowers the risk. It doesn\u2019t remove it.') : null,
      g.sandbox === 'unavailable' ? el('p', { class: 'box warn' }, 'On Windows this is not enough, because commands that Claude Code runs can still open the folder. Don\u2019t use Claude Code on this computer with a private folder.') : null,
      todo && canLimit ? el('label', { class: 'check' }, tickBox, el('span', null, el('strong', null, 'Also limit the commands it runs'), el('span', { class: 'muted block' }, 'In our test, the rule alone didn\u2019t stop a short script from reading the file. This applies to all your Claude Code projects, and commands that save files outside a project may then fail.'))) : null,
      todo ? el('div', { class: 'row' }, go) : null,
      g.rules.length && !g.problem ? el('details', null, el('summary', null, 'What this changes'), el('p', null, 'It adds these lines to the Claude Code settings on this computer. Your other settings stay, and a copy of the old file is kept beside it.'), el('ul', { class: 'plain small' }, g.rules.map((r) => el('li', null, bdi(r))))) : null], null);
    if (done) say(done, true);
  }

  /* ---------- Halfdoor in the person's apps ---------- */

  const appOffer = { where: '', error: '' };
  const MAC = /Mac/.test(navigator.platform);
  const WHERE = MAC ? 'your Applications folder' : /Win/.test(navigator.platform) ? 'your Start menu' : 'your apps';
  async function addApp() {
    const r = await ask('POST', '/api/app-install', {});
    appOffer.error = r.error || ''; appOffer.where = r.data ? r.data.where : '';
    ui.appCard.dataset.v = ui.panels.app.dataset.v = '';
    poll();
  }
  function renderAppOffer() {
    const a = state.app, v = JSON.stringify([a, appOffer]);
    if (!a || ui.appCard.dataset.v === v) return;
    ui.appCard.dataset.v = v;
    ui.appCard.hidden = !a.can_install && !a.installed;
    const error = appOffer.error ? el('p', { class: 'box bad', role: 'alert' }, safe(appOffer.error)) : null;
    swap(ui.appCard, [el('h3', null, 'Halfdoor in your apps'),
      a.installed ? [el('p', null, el('span', { class: 'badge' }, '\u2713 '), appOffer.where ? safe(appOffer.where) : 'Halfdoor is in ' + WHERE + ', so you can open it without Claude.'), error, el('div', { class: 'row' }, button('Remove it from my apps', () => { appOffer.where = appOffer.error = ''; ui.appCard.dataset.v = ''; act('app-remove', '/api/app-remove', {}, 'Removed. Your folders and choices are still here.'); }, { class: 'quiet', fid: 'app-out' }))]
        : [el('p', null, 'Add Halfdoor to ' + WHERE + ', so you can open it any time without asking Claude.'), error, el('div', { class: 'row' }, button('Add Halfdoor to my apps', addApp, { fid: 'app' }))]]);
    const status = el('p', { class: 'muted', role: 'status' }), back = (words, kind) => el('button', { type: 'button', class: kind, on: { click: () => shell.close(status) } }, words);
    const mark = el('img', { class: 'biglogo', alt: '', src: document.querySelector('link[rel=icon]').href });
    swap(ui.panels.app, [el('div', { class: 'end' }, mark, a.installed
      ? [el('h2', null, 'Halfdoor is in your apps'), el('p', null, appOffer.where ? safe(appOffer.where) : 'You can open it from ' + WHERE + '.'), back('Back to Claude', 'primary big'), status]
      : [el('h2', null, 'Keep Halfdoor in your apps?'), el('p', null, 'This window is where you read answers before Claude does. Add it to ' + WHERE + ' to open it any time.'), error,
        el('div', { class: 'stack' }, button('Add Halfdoor to my apps', addApp, { class: 'primary big', fid: 'app' }), back('Not now', 'quiet')), status])]);
  }
