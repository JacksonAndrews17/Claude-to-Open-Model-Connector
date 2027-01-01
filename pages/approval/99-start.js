  /* ---------- start ---------- */

  async function start() {
    const raw = location.hash.slice(1);
    if (raw) history.replaceState(null, '', location.pathname + location.search);
    const [once, wish] = raw.replace(/^code=/, '').split('&show=');
    if (!once) { gate('nocode'); return; }
    const gen = ++generation;
    try {
      const res = await call('POST', '/api/session', { code: once, front: shell.fronts });
      if (gen !== generation) return;
      token = res.token;
      connected = true;
      lastCount = -1; bypassSig = dueSig = '';
      cards.clear(); jobViews.clear(); folderViews.clear(); draftViews.clear(); pending.clear(); askViews.clear();
      frame(/^(tab:(waiting|drafts)|item:|job:)/.test(wish) ? 'waiting' : wish === 'tab:app' ? 'app' : /^(tab:work$|work:)/.test(wish) ? 'work' : 'home');
      first = wish || '';
      applyEnabled();
      poll();
    } catch (e) {
      if (gen !== generation) return;
      gate(e.status ? 'used' : 'offline');
    }
  }

  window.addEventListener('hashchange', () => { if (location.hash.length > 1) { clearTimeout(pollTimer); token = null; start(); } });
  start();
