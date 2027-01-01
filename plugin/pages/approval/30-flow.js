  /* ---------- one thing at a time ---------- */

  /**
   * Everything that waits is drawn by the other parts. This picks the one thing that is on screen, and what
   * comes next once it is decided. It decides nothing itself.
   */
  const flow = (function () {
    const seenJobs = new Set(); // Whose answers were decided since something last began to wait.
    let at = '', order = [], done = 0, approved = 0, kept = 0, endSig = '', shown = null;

    /** At `ask_per_job` a finished job is one list, read and decided together. */
    const together = (j) => j.level === 'ask_per_job' && !j.running && j.items.length > 1;

    function steps() {
      const out = [];
      for (const a of state.asks) { const v = askViews.get(a.id); if (v) out.push({ key: 'ask:' + a.id, size: 1, nodes: [v.node] }); }
      for (const [id, v] of jobViews) {
        if (!v.node.isConnected) continue;
        const own = [...v.items.children], rows = v.rt && !v.rt.table.hidden ? v.rt.rows.size : 0;
        if (together(v.job)) { out.push({ key: 'job:' + id, job: id, wide: rows > 0, size: v.job.items.length, nodes: [v.node, ...own, ...(v.rt ? [v.rt.node] : [])] }); continue; }
        if (v.rt && v.rt.intro.isConnected && (rows || v.rt.full)) {
          if (rows) out.push({ key: 'job:' + id, job: id, wide: true, size: rows, nodes: [v.node, v.rt.node] });
        }
        for (const card of cards.values()) if (card.jobId === id && own.includes(card.node)) out.push({ key: 'item:' + card.key, job: id, size: 1, nodes: [v.node, card.node] });
      }
      for (const d of state.copies) { const v = draftViews.get(d.copy_id); if (v) out.push({ key: 'copy:' + d.copy_id, size: 1, nodes: [v.node] }); }
      return out;
    }

    const size = (list) => list.reduce((n, s) => n + s.size, 0);

    function draw() {
      const list = steps(), was = order.findIndex((s) => s.key === at);
      const left = size(list), before = size(order);
      if (left < before) done += before - left;
      if (!before && left) { done = 0; approved = kept = 0; seenJobs.clear(); }
      for (const s of list) if (s.job) seenJobs.add(s.job);
      let step = list.find((s) => s.key === at);
      if (!step && list.length) {
        // The next one in line after the one that just went, or the first.
        const later = was < 0 ? [] : order.slice(was + 1).map((s) => s.key);
        step = list.find((s) => later.includes(s.key)) || list[0];
        at = step.key;
      }
      if (!step) at = '';
      order = list;
      const want = new Set(step ? step.nodes : []);
      for (const n of ui.panels.waiting.querySelectorAll('.now')) if (!want.has(n)) n.classList.remove('now');
      for (const n of want) n.classList.add('now');
      if (at !== shown) {
        const moved = shown !== null;
        shown = at;
        if (tab === 'waiting') {
          shiftedAt = Date.now(); // The next Approve sits where the last one was, so a double click must not reach it.
          window.scrollTo(0, 0);
          if (moved && step) heading(step);
          shell.fit(step && step.wide ? 'big' : 'small');
        }
        const card = at.startsWith('item:') && cards.get(at.slice(5));
        if (card) scrollToQuote(card);
      }
      ui.due.hidden = tab === 'waiting' && !!step;
      const where = list.indexOf(step);
      ui.bar.firstChild.style.width = left + done ? Math.round(100 * done / (left + done)) + '%' : '0';
      const asking = tab === 'waiting' && !!step;
      if (!asking) { ui.app.classList.remove('menu'); ui.more.setAttribute('aria-expanded', 'false'); setText(ui.more, 'Menu'); }
      ui.app.classList.toggle('asking', asking);
      drawNav(where, list.length);
      drawEnd(!step);
    }

    function heading(step) {
      const h = step.nodes[step.nodes.length > 1 ? 1 : 0].querySelector('h2, h3') || step.nodes[0].querySelector('h2');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    }

    let nav = null;
    function drawNav(where, of) {
      if (!nav || !ui.panels.waiting.contains(nav.node)) {
        const go = (by) => { const s = order[order.findIndex((x) => x.key === at) + by]; if (s) { at = s.key; draw(); applyEnabled(); } };
        nav = { back: el('button', { type: 'button', class: 'quiet', on: { click: () => go(-1) } }, '\u2190 Previous'), text: el('span', { class: 'muted' }), next: el('button', { type: 'button', class: 'quiet', on: { click: () => go(1) } }, 'Decide later \u2192') };
        nav.node = el('nav', { class: 'steps', 'aria-label': 'Move between what is waiting' }, nav.back, nav.text, nav.next);
        ui.panels.waiting.append(nav.node);
      }
      nav.node.hidden = of < 2;
      nav.back.disabled = where <= 0;
      nav.next.disabled = where >= of - 1;
      setText(nav.text, (order.every((s) => s.key.startsWith('job:')) ? 'Job ' : '') + (where + 1) + ' of ' + of);
    }

    function drawEnd(on) {
      ui.empty.hidden = !on;
      if (!on) { endSig = ''; return; }
      const running = state.jobs.filter((j) => j.running), failed = state.jobs.flatMap((j) => j.failures || []);
      const sig = JSON.stringify([running.map((j) => j.job_id), failed, approved, kept, state.stopped, state.folders.length]);
      if (sig === endSig) return;
      endSig = sig;
      const some = approved + kept > 0, status = el('p', { class: 'muted', role: 'status' });
      const sent = approved ? approved + ' sent to Claude' : '', not = kept ? kept + ' not sent' : '';
      const title = running.length ? 'That\u2019s everything for now' : some ? 'Done' : 'Nothing is waiting for you';
      const text = running.length ? 'Halfdoor is still reading. This window comes back when the next answer is ready.'
        : approved ? 'Go back to Claude to see the answer.' : some ? 'Go back to Claude to carry on.'
        : 'When Claude wants something from a private folder, you see it here first. Nothing leaves this computer until you say so.';
      const back = el('button', { type: 'button', class: 'primary big', on: { click: () => shell.close(status) } }, 'Back to Claude');
      const h = el('h2', { tabindex: '-1' }, title), sums = el('div', null, some ? el('p', { class: 'muted' }, [sent, not].filter(Boolean).join(', ') + '.') : '');
      ui.empty.replaceChildren(
        el('div', { class: 'tickmark' + (running.length ? ' busy' : ''), 'aria-hidden': 'true' }, running.length ? '\u2026' : '\u2713'),
        h, el('p', null, text), sums,
        back, status,
        failed.length ? el('details', null, el('summary', null, failed.length === 1 ? '1 file gave no answer' : failed.length + ' files gave no answer'),
          el('ul', { class: 'plain' }, failed.slice(0, 20).map((f) => el('li', null, bdi(f.file), ': ' + (FAILED[f.code] || 'something went wrong')))),
          failed.length > 20 ? el('p', { class: 'muted' }, 'And ' + (failed.length - 20) + ' more.') : null,
          el('p', { class: 'muted' }, 'Claude is told these failed, but not why.')) : '');
      if (some && !running.length) showSums(sums, [...seenJobs]);
      if (some && tab === 'waiting') h.focus({ preventScroll: true });
    }

    return {
      draw,
      reset() { at = ''; order = []; done = approved = kept = 0; endSig = ''; shown = null; nav = null; },
      left: () => size(order),
      wide: () => !!order.find((s) => s.key === at)?.wide,
      /** What the person decided, for the last screen. */
      tally(sent, n = 1) { if (sent) approved += n; else kept += n; },
      go(kind, id) {
        const jobId = kind === 'item' ? id.slice(0, id.indexOf('/')) : id;
        const s = order.find((x) => x.key === kind + ':' + id) || order.find((x) => x.job === jobId);
        if (s) { at = s.key; draw(); heading(s); applyEnabled(); }
      },
      /** The card on screen, if exactly one is. */
      card: () => (tab === 'waiting' && at.startsWith('item:') ? cards.get(at.slice(5)) : null)
    };
  })();

  // Sending from the keyboard. It presses the same button, so the same checks apply.
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.repeat || !ui) return;
    if (e.key === ',') { e.preventDefault(); settings.go('main', true); showTab('settings'); return; }
    const c = settings.chosen(), is = (key, want) => want === (e.shiftKey ? 'shift-' : '') + key;
    const send = e.key === 'Enter' && is('enter', c ? c.key_send : 'enter'), drop = e.key === 'Backspace' && !!c && is('backspace', c.key_reject);
    if (!send && !drop) return;
    if (drop && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)) return; // There it deletes words.
    const card = flow.card(), b = card && !card.edit && (send ? card.approve : card.reject);
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  });
