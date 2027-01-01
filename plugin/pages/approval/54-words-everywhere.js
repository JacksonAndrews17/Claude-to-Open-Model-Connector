  /* ---------- words hidden in every folder ---------- */

  const everywhere = { removing: null };
  function renderEverywhere(fid) {
    const words = state.everywhere, v = everywhere;
    if (v.removing !== null && !words.includes(v.removing)) v.removing = null;
    const sig = JSON.stringify([words, v.removing]);
    if (!fid && ui.everywhere.dataset.v === sig) return;
    ui.everywhere.dataset.v = sig;
    const save = (list, confirm, done) => act('everywhere', '/api/everywhere', { words: list, confirm }, done);
    swap(ui.everywhere, [el('h3', null, 'Always hide these words'),
      el('p', null, 'Hidden from Claude in every private folder, including ones you add later. To hide a word in one folder only, use \u201cYour own words\u201d in that folder below.'),
      wordsBox({ view: v, words, max: 1000, name: 'every folder', removing: v.removing, add: (more) => save([...words, ...more], false, more.length === 1 ? 'Word added.' : more.length + ' words added.'),
        ask: (w, f) => { v.removing = w; renderEverywhere('back'); v.from = f; },
        confirm: (w) => yesNo('Confirm showing Claude more', el('strong', null, 'Remove \u201c', bdi(w), '\u201d from this list?'), 'It will no longer be hidden as one of your words, so Claude may see it in answers and in shown names.',
          'Yes, remove it', () => { v.removing = null; renderEverywhere('pv-word'); save(words.filter((x) => x !== w), true, 'Word removed.'); }, () => { v.removing = null; renderEverywhere(v.from); }) })], fid);
  }
