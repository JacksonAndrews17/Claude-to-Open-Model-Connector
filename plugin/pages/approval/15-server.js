  /* ---------- talking to the server ---------- */

  async function call(method, path, body, stopper = new AbortController(), ms = 10000) {
    const timer = setTimeout(() => stopper.abort(), ms);
    try {
      const headers = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (token) headers['x-lw-token'] = token;
      const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: stopper.signal, cache: 'no-store' });
      let data = null;
      try { data = await res.json(); } catch (e) { /* not JSON */ }
      if (!res.ok || !data) {
        const err = new Error((data && data.error && data.error.message) || 'The request did not work.');
        err.status = res.status;
        err.code = data && data.error && data.error.code;
        throw err;
      }
      return data;
    } finally { clearTimeout(timer); }
  }

  async function act(id, path, body, done, ms) {
    if (busy.has(id) || !connected) return false;
    busy.add(id);
    const gen = generation;
    try {
      const answer = await call('POST', path, body, undefined, ms);
      if (done) say(done);
      return answer;
    } catch (e) {
      if (gen !== generation) return false;
      if (e.status === 401) { gate('expired'); return false; }
      say(e.status ? e.message : 'Could not reach the page\'s program. Nothing was confirmed. Check the list before trying again.', true);
      return false;
    } finally {
      busy.delete(id);
      if (gen === generation && token) poll();
    }
  }

  /** A hidden window's page still says it has the keyboard. */
  const inUse = () => document.hasFocus() && !document.hidden;

  async function poll() {
    clearTimeout(pollTimer);
    if (!token) return;
    const gen = generation;
    const seq = ++pollSeq;
    try {
      const next = await call('GET', '/api/state' + (root.querySelector('.editor') || /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName) ? '?editing=1' : '?') + (inUse() ? '&focused=1' : ''));
      if (gen !== generation || seq !== pollSeq) return;
      connected = true;
      state = next;
      offset = Date.parse(next.server_time) - Date.now() || 0;
      render();
    } catch (e) {
      if (gen !== generation || seq !== pollSeq) return;
      if (e.status === 401) { gate('expired'); return; }
      connected = false;
      ui.offline.hidden = false;
      applyEnabled();
    }
    pollTimer = setTimeout(poll, 2000);
  }
