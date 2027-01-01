  /* ---------- the table for big jobs ---------- */

  /**
   * Short, fixed answers of one big job as rows, flagged ones first. Each row shows everything
   * Claude would get for that item, so nothing is cut off or paged. Anything that doesn't fit
   * stays a full card. There is no "tick all" on purpose: a tick says "I read this row".
   */
  const ReviewTable = (function () {
    const START = 5, MAX_COLUMNS = 6, MAX_ROWS = 8, MAX_VALUE = 120, MAX_KEY = 40;
    const SHORT = {
      check_incomplete: 'A check could not run', checker_failed: 'The file may not support this',
      left_visible: 'Has a detail you chose not to hide', private_detail: 'Private details were hidden'
    };
    const ORDER = Object.keys(SHORT);

    /** The findings if the text is a short list this table can show in full, else null. */
    function findings(item) {
      if (!item.structured || item.flags.some((f) => !ORDER.includes(f))) return null;
      let list;
      try { list = JSON.parse(item.text); } catch (e) { return null; }
      if (!Array.isArray(list) || list.length > MAX_ROWS) return null;
      // What the rows are drawn from must be all of the text, with nothing lost in reading it.
      if (JSON.stringify(list, null, 2) !== item.text) return null;
      for (const x of list) {
        if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
        for (const [k, v] of Object.entries(x)) {
          if (!k.trim() || k.length > MAX_KEY) return null;
          if (v !== null && typeof v !== 'number' && typeof v !== 'boolean' && !(typeof v === 'string' && v.length <= MAX_VALUE)) return null;
        }
      }
      return list;
    }

    /** Flagged first, the least certain at the top, and otherwise in the order they came. */
    function rank(item) {
      const at = item.flags.map((f) => ORDER.indexOf(f)).filter((n) => n >= 0);
      return at.length ? Math.min(...at) : ORDER.length;
    }

    /** Which items become rows, in order. `columns` only grows, so the table keeps its shape while a job runs. */
    function plan(items, columns) {
      const cols = [...columns], rows = [];
      for (const item of items) {
        const list = findings(item);
        if (!list) continue;
        const added = [...new Set(list.flatMap((x) => Object.keys(x)))].filter((k) => !cols.includes(k));
        if (cols.length + added.length > MAX_COLUMNS) continue;
        cols.push(...added);
        rows.push({ item, list });
      }
      return { columns: cols, rows: rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.item) - rank(b.r.item) || a.i - b.i).map((x) => x.r) };
    }

    function create() {
      const justMoved = () => Date.now() - shiftedAt < 700;
      const moved = (extra) => { shiftedAt = Math.max(shiftedAt, Date.now() + extra); };

      function shut(card) {
        if (card.observer) card.observer.disconnect();
        card.sig = ''; // Built again when it is next opened.
      }

      function cell(x, key) {
        const name = el('span', { class: 'rt-key' }, fieldName(key));
        if (!Object.hasOwn(x, key)) return el('td', null, name, el('span', { class: 'rt-none' }, 'not given'));
        const v = x[key];
        if (v === null) return el('td', null, name, el('span', { class: 'rt-none' }, 'empty'));
        if (v === '') return el('td', null, name, el('span', { class: 'rt-none' }, 'empty'));
        return el('td', null, name, el('span', { class: 'rt-v' }, outgoing(String(v))));
      }

      function drawRow(t, row, item, list) {
        const card = row.card;
        const title = fileShown(state.jobs.find((j) => j.job_id === card.jobId)?.source, item.file);
        const name = (item.sender ? plain(item.sender) + ', ' : '') + plain(title) + (item.part ? ', ' + plain(item.part) : '');
        row.box = el('input', { type: 'checkbox', 'aria-label': 'I read this. Send ' + name, on: {
          click: (e) => { if (justMoved()) { e.preventDefault(); say('The list just moved. Check the row, then tick it again.', true); } },
          change: () => { row.ticked = row.box.checked ? item.hash : null; mark(t, row); },
          keydown: (e) => {
            const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const next = t.order[t.order.indexOf(card.key) + step];
            if (next) { const r = t.rows.get(next); r.box.focus({ preventScroll: true }); r.node.rows[0].scrollIntoView({ block: 'nearest' }); }
          }
        } });
        row.toggle = button('', () => open(t, row, !row.open), { needs: '' });
        const lines = Math.max(1, list.length), cols = Math.max(1, t.columns.length);
        const first = list.length ? t.columns.length ? t.columns.map((k) => cell(list[0], k)) : [el('td', null, el('span', { class: 'rt-none' }, 'empty'))]
          : [el('td', { colspan: cols }, el('span', { class: 'rt-none' }, 'Nothing found'))];
        const notice = row.changed ? el('p', { class: 'box warn', role: 'alert' }, 'This just changed. Read it again before you decide.') : null;
        const trs = [el('tr', null,
          el('td', { class: 'rt-tick', rowspan: lines }, el('label', null, row.box)),
          el('td', { class: 'rt-file', rowspan: lines },
            el('h3', { class: 'rt-name', tabindex: '-1' }, bdi(title), item.part ? [' \u00b7 ', bdi(item.part)] : null),
            item.sender ? el('span', { class: 'rt-sender small' }, 'From ', bdi(item.sender)) : null,
            item.hidden.length ? el('span', { class: 'muted small' }, item.hidden.length === 1 ? '1 detail hidden' : item.hidden.length + ' details hidden') : null,
            item.flags.some((f) => f !== 'private_detail') ? el('ul', { class: 'reasons', 'aria-label': 'Why this needs a look' }, item.flags.filter((f) => f !== 'private_detail').map((f) => el('li', null, SHORT[f]))) : null,
            notice),
          first,
          el('td', { class: 'rt-act', rowspan: lines }, el('div', { class: 'row' }, row.toggle,
            button('Don\u2019t send', async () => {
              if (justMoved()) { say('The list just moved. Check the row, then press again.', true); return; }
              if (await act(card.key, '/api/reject', { key: card.key }, 'Not sent.')) flow.tally(false);
            }))))];
        for (const x of list.slice(1)) trs.push(el('tr', null, t.columns.length ? t.columns.map((k) => cell(x, k)) : el('td', null, el('span', { class: 'rt-none' }, 'empty'))));
        for (const tr of [...row.node.rows]) if (tr !== row.more) tr.remove();
        row.node.prepend(...trs);
        row.more.firstChild.colSpan = cols + 3;
        row.toggle.setAttribute('aria-label', 'Open beside the file, or edit: ' + name);
        label(row);
      }

      function label(row) {
        row.toggle.textContent = row.open ? 'Close' : 'Open';
        row.toggle.setAttribute('aria-expanded', String(row.open));
      }

      function mark(t, row) {
        row.box.checked = row.ticked !== null;
        row.node.classList.toggle('ticked', row.ticked !== null);
        drawBar(t);
      }

      function open(t, row, on) {
        const card = row.card;
        if (!on && card.edit) { say('Save or cancel your edit first.', true); return; }
        row.open = on;
        row.more.hidden = !on;
        if (on) { row.more.firstChild.replaceChildren(card.node); updateCard(card, row.item); } else shut(card);
        label(row);
        applyEnabled();
      }

      function drawBar(t) {
        const ticks = [...t.rows.values()].filter((r) => r.ticked !== null);
        const soonest = t.order.map((k) => t.rows.get(k)).filter((r) => !r.card.gone).map((r) => r.item.expires_at).sort()[0];
        const words = ticks.length + ' of ' + t.rows.size + ' ticked.' + (soonest ? ' The first of these expires ' + left(soonest) + '.' : '') + ' Anything you leave is not sent.';
        if (t.barText.textContent !== words) t.barText.textContent = words;
        t.send.textContent = ticks.length ? 'Send the ' + ticks.length + ' ticked to Claude' : 'Send ticked rows to Claude';
        for (const b of [t.send, t.clear]) b.toggleAttribute('data-off', !ticks.length);
        applyEnabled();
      }

      async function send(t) {
        const ticks = [...t.rows.values()].filter((r) => r.ticked !== null);
        if (!ticks.length) return;
        if (ticks.some((r) => r.card.edit)) { say('Save or cancel your edit first.', true); return; }
        // The hash was taken when the row was ticked, so a row that changed since is refused.
        if (await act('job' + t.job, '/api/approve', { items: ticks.map((r) => ({ key: r.card.key, hash: r.ticked })) }, 'Sent ' + ticks.length + ' to Claude.')) flow.tally(true, ticks.length);
      }

      function start(view, job) {
        const t = view.rt = { job, columns: [], rows: new Map(), order: [], full: false, sig: '' };
        t.intro = el('div', { class: 'rt-intro' });
        t.head = el('tr');
        t.thead = el('thead', null, t.head);
        const group = (title) => { const s = el('strong'), n = el('span', { class: 'muted' }, title); return { s, node: el('tbody', { class: 'rt-group' }, el('tr', null, el('th', { scope: 'rowgroup' }, s, n))) }; };
        t.flagged = group('Private details were found and hidden here, or a check raised something.');
        t.clean = group('That does not prove they are safe to send, so read these too.');
        t.table = el('table', null, t.thead);
        t.barText = el('p');
        t.send = button('', () => send(t), { class: 'primary', needs: 'release', guard: '1' });
        t.clear = button('Clear ticks', () => { for (const r of t.rows.values()) { r.ticked = null; r.box.checked = false; r.node.classList.remove('ticked'); } drawBar(t); }, { needs: '' });
        t.bar = el('div', { class: 'rt-bar' }, el('div', { class: 'row' }, t.barText, t.send, t.clear));
        t.node = el('div', { class: 'rt' }, t.intro, t.table, t.bar);
        view.items.before(t.node);
        moved(0);
        return t;
      }

      function drawIntro(t, rows, rest) {
        const sig = JSON.stringify([t.full, rows, rest]);
        if (sig === t.introSig) return;
        t.introSig = sig;
        const had = t.intro.contains(document.activeElement);
        const swap = button(t.full ? 'Show them in a table' : 'One at a time instead', () => {
          if ([...t.rows.values()].some((r) => r.card.edit)) { say('Save or cancel your edit first.', true); return; }
          t.full = !t.full;
          renderJobs();
          flow.draw();
          applyEnabled();
        }, { class: 'quiet', needs: '' });
        t.intro.replaceChildren(...(t.full ? [] : [el('p', null, 'Read a row, then tick it. Each one shows everything Claude would get. Open a row to compare or edit it.' + (rest ? ' ' + rest + (rest === 1 ? ' longer answer is' : ' longer answers are') + ' shown in full below the table.' : ''))]), swap);
        if (had) swap.focus({ preventScroll: true });
      }

      /** Draws the rows of one job. Returns the keys it shows, so the page draws only the others as cards. */
      function render(view, j) {
        const shown = new Set();
        let t = view.rt;
        const p = plan(j.items, t ? t.columns : []);
        if (!t && p.rows.length < START) return shown;
        if (!t) t = start(view, j.job_id);
        const want = new Map();
        // An item being edited stays where it is, so the cursor never jumps.
        if (!t.full) for (const r of p.rows) { const c = cards.get(r.item.key); if (!c || !c.edit || c.row) want.set(r.item.key, r); }
        for (const [key, row] of t.rows) if (row.card.edit && !want.has(key)) want.set(key, null);

        for (const [key, row] of t.rows) {
          if (want.has(key)) continue;
          t.rows.delete(key);
          row.node.remove();
          row.card.row = null;
          shut(row.card);
          const item = j.items.find((i) => i.key === key);
          // It becomes a card again. If the text changed on the way, say so.
          if (item) { buildCard(row.card, item, itemSig(item)); if (itemSig(item) !== row.sig) { showNotice(row.card, 'This answer just changed. Read it again before you decide.'); moved(1300); } }
        }

        if (!t.full && t.columns.length !== p.columns.length || !t.head.childElementCount) {
          t.columns = p.columns;
          t.head.replaceChildren(el('th', { scope: 'col', class: 'c-tick' }, 'Tick'), el('th', { scope: 'col', class: 'c-file' }, 'File'),
            ...(t.columns.length ? t.columns.map((k) => el('th', { scope: 'col' }, fieldName(k))) : [el('th', { scope: 'col' }, 'Answer')]), el('th', { scope: 'col', class: 'c-act' }, el('span', { class: 'sr' }, 'Actions')));
          for (const g of [t.flagged, t.clean]) g.node.rows[0].firstChild.colSpan = Math.max(1, t.columns.length) + 3;
          t.shape = (t.shape || 0) + 1;
        }

        for (const [key, r] of want) {
          shown.add(key);
          if (!r) { const now = j.items.find((i) => i.key === key), c = cards.get(key); if (now && c) updateCard(c, now); continue; }
          const { item, list } = r, sig = itemSig(item);
          let row = t.rows.get(key);
          if (!row) {
            const card = cards.get(key) || makeCard(j.job_id, item);
            cards.set(key, card);
            shut(card);
            card.node.remove();
            row = card.row = { card, ticked: null, open: false, sig: '', node: el('tbody', { class: 'rt-item' }), more: el('tr', { class: 'rt-more', hidden: true }, el('td')) };
            row.node.append(row.more);
            t.rows.set(key, row);
          }
          row.item = item;
          const changed = row.sig !== '' && row.sig !== sig;
          if (changed) { row.ticked = null; row.changed = true; moved(1300); }
          if (row.sig !== sig || row.shape !== t.shape) {
            const inside = row.node.contains(document.activeElement) && !row.more.contains(document.activeElement);
            drawRow(t, row, item, list);
            row.box.checked = row.ticked !== null;
            row.node.classList.toggle('ticked', row.ticked !== null);
            row.sig = sig; row.shape = t.shape;
            if (inside) row.node.querySelector('.rt-name').focus({ preventScroll: true });
          }
          if (row.open) updateCard(row.card, item);
          else { row.card.item = row.card.latest = item; row.card.hash = item.hash; row.card.gone = false; }
        }

        const at = new Map(j.items.map((i, n) => [i.key, n]));
        const sorted = [...t.rows.values()].sort((a, b) => rank(a.item) - rank(b.item) || (at.get(a.card.key) ?? 0) - (at.get(b.card.key) ?? 0));
        const order = sorted.map((r) => r.card.key);
        if (t.order.some((k, i) => order[i] !== k)) moved(0);
        t.order = order;
        const flagged = sorted.filter((r) => r.item.flags.length), clean = sorted.filter((r) => !r.item.flags.length);
        setText(t.flagged.s, 'Look at these first (' + flagged.length + ')');
        setText(t.clean.s, 'No private details found in these (' + clean.length + ')');
        arrange(t.table, [t.thead, ...(flagged.length ? [t.flagged.node, ...flagged.map((r) => r.node)] : []), ...(clean.length ? [t.clean.node, ...clean.map((r) => r.node)] : [])]);
        t.table.hidden = t.bar.hidden = !sorted.length;
        t.intro.hidden = !p.rows.length;
        drawIntro(t, p.rows.length, t.full ? 0 : j.items.filter((i) => !shown.has(i.key)).length);
        drawBar(t);
        return shown;
      }

      /** Opens the full card of an item that is shown as a row. */
      function reveal(card) { if (card && card.row && !card.row.open) open(jobViews.get(card.jobId).rt, card.row, true); }

      return { render, reveal };
    }

    return { create, plan, findings };
  })();
  const table = ReviewTable.create();
