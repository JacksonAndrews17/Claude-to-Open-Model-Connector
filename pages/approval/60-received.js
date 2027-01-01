  /* ---------- received ---------- */

  let receivedSeq = 0;
  async function loadReceived() {
    const seq = ++receivedSeq;
    const gen = generation;
    const box = ui.received;
    if (!box.childElementCount) box.replaceChildren(el('p', null, 'Loading\u2026'));
    try {
      const data = await call('GET', '/api/received');
      if (gen !== generation || seq !== receivedSeq) return;
      const open = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.k));
      if (!data.entries.length) { box.replaceChildren(el('p', { class: 'empty' }, 'Claude has not received anything yet.')); return; }
      box.replaceChildren(...data.entries.map((entry) => {
        const k = JSON.stringify([entry.ts, entry.job_id, entry.chars]);
        const job = state && state.jobs.find((j) => j.job_id === entry.job_id);
        const slot = el('div');
        const fill = () => { if (!slot.firstChild) slot.append(el('div', { class: 'text', tabindex: '0', role: 'region', 'aria-label': 'Exact text received' }, safe(JSON.stringify(entry.results, null, 2)))); };
        const details = el('details', null, el('summary', null, 'Show the exact text'), slot);
        details.dataset.k = k;
        details.addEventListener('toggle', () => { if (details.open) fill(); });
        if (open.has(k)) { details.open = true; fill(); }
        return el('article', { class: 'entry' },
          el('h3', null, clock(entry.ts)),
          el('p', { class: 'muted' }, entry.job_id ? ['Job ', bdi(job ? job.label : entry.job_id)] : 'Names Claude was shown when it listed folders', ' \u00b7 ' + entry.chars + ' characters \u00b7 ' + (entry.mode === 'open' ? 'Open folder' : 'Private folder')),
          details);
      }));
    } catch (e) {
      if (gen !== generation || seq !== receivedSeq) return;
      if (e.status === 401) { gate('expired'); return; }
      box.replaceChildren(el('p', { class: 'box bad' }, 'This list could not be loaded. ', e.status ? safe(e.message) : 'Press Refresh to try again.'));
    }
  }
