  /* ---------- how much the person wants to check ---------- */

  /** The four lasting choices, as cards. Picking a stricter one counts at once. A looser one shows `confirm` first. */
  function levelCards(o) {
    return el('fieldset', { class: 'choices' }, el('legend', { class: 'sr' }, 'When should Halfdoor check with you?'), LEVELS.slice(0, 4).map((level) => {
      const on = level === o.current, asking = level === o.asking;
      const input = el('input', { type: 'radio', name: o.name, 'data-fid': o.fid + level, on: { change: () => o.pick(level) } });
      // Until it is confirmed, the one in force stays the one that is marked.
      input.checked = o.asking ? asking : on;
      return [el('label', { class: 'choice' + (on ? ' on' : '') + (asking ? ' asking' : '') }, input, el('span', null,
        el('strong', null, LEVEL_NAME[level]), on ? el('span', { class: 'pill on' }, 'On now') : LEVEL_TAG[level] ? el('span', { class: 'pill' }, LEVEL_TAG[level]) : null,
        el('span', { class: 'muted' }, LEVEL_TRUTH[level]))), asking ? o.confirm : null];
    }));
  }

  /** How a folder added later starts. */
  const startNow = () => (state && state.start_level) || 'ask_every';
  const startWords = () => (startNow() === 'ask_every' ? ' You read every answer until you choose otherwise.' : ' It starts with \u201c' + LEVEL_NAME[startNow()] + '\u201d, as you chose. A whole drive or home folder starts with \u201c' + LEVEL_NAME.ask_every + '\u201d.');
  const overall = { asking: null };
  function renderOverall(fid) {
    const list = state.folders.filter((f) => f.mode === 'private'), levels = new Set(list.map((f) => f.level)), v = overall;
    const sig = JSON.stringify([list.map((f) => [f.source, f.level]), v.asking, startNow(), state.limits]);
    if (!fid && ui.overall.dataset.v === sig) return;
    ui.overall.dataset.v = sig;
    if (!list.length) return swap(ui.overall, [el('p', { class: 'muted' }, 'You choose this once you have added a folder. It starts with \u201c' + LEVEL_NAME[startNow()] + '\u201d.')]);
    const current = levels.size === 1 ? [...levels][0] : null, n = list.length;
    const looser = (level) => list.filter((f) => LEVELS.indexOf(level) > LEVELS.indexOf(f.level));
    const set = async (level, confirm) => {
      for (const f of list) if (f.level !== level && !await act('lv' + f.source, '/api/level', { source: f.source, level, confirm })) return;
      say(n === 1 ? 'Changed.' : 'Changed for all ' + n + '.', true);
    };
    swap(ui.overall, [
      el('p', null, n === 1 ? 'This is for the one place you have added.' : current ? 'The same for all ' + n + ' of your folders and mailboxes.' : 'Your folders and mailboxes have different choices now. Picking one here changes all ' + n + '.'),
      levelCards({ name: 'level-all', current, asking: v.asking, fid: 'all-',
        pick(level) { if (looser(level).length) { v.asking = level; renderOverall('back'); } else { v.asking = null; renderOverall('all-' + level); set(level, false); } },
        confirm: v.asking && yesNo('Confirm checking less', el('strong', null, 'Change to \u201c' + LEVEL_NAME[v.asking] + '\u201d?'),
          [STOPS_CHECKING[v.asking], 'This checks less in ' + (looser(v.asking).length === 1 ? '1 place' : looser(v.asking).length + ' places') + '. Answers already waiting keep waiting.'],
          'Yes, check less', () => { const level = v.asking; v.asking = null; renderOverall('all-' + level); set(level, true); }, () => { v.asking = null; renderOverall('all-' + (current || 'ask_every')); }) }),
      el('p', { class: 'muted' }, 'A folder you add later starts with \u201c' + LEVEL_NAME[startNow()] + '\u201d. To change one by itself, open it in Folders.')], fid);
  }
