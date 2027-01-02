  /* ---------- what Claude can see ---------- */

  // Hiding more is sent with confirm false. Showing more only ever goes through privacyConfirm.
  function savePrivacy(f, change, confirm, done) {
    return act('pv' + f.source, '/api/privacy', { source: f.source, change, confirm }, done);
  }

  function seenSection(view, f, redraw, choose) {
    const pv = f.privacy;
    let p = pending.get(f.source);
    if (p && p.kind === 'privacy') {
      const [what, value] = p.key;
      const moot = what === 'hide' ? !pv.hide.includes(value) : what === 'words' ? !pv.words.includes(value) : pv[what] === 'shown';
      if (moot) { pending.delete(f.source); p = null; }
    } else p = null;
    const asked = pending.get(f.source), follow = asked && asked.kind === 'follow' ? asked : null;
    const open = view.open || (view.open = {});

    const part = (id, summary, ...kids) => {
      const node = el('details', { class: 'part', open: !!open[id] },
        el('summary', { 'data-fid': 'pv-' + id }, summary), ...kids);
      node.addEventListener('toggle', () => { open[id] = node.open; });
      return node;
    };
    // One setting: its state in words, and the button that changes it.
    const setting = (o) => {
      const fid = 'pv-' + o.id;
      const b = button(o.hidden ? o.show + '\u2026' : 'Hide', () => {
        if (o.hidden) choose({ kind: 'privacy', key: o.key, fid }, 'back');
        else { pending.delete(f.source); redraw(fid); o.hide(); }
      }, { fid });
      b.setAttribute('aria-label', (o.hidden ? o.show + ': ' : 'Hide: ') + o.label + ', for folder ' + plain(f.source));
      const asking = p && p.key[0] === o.key[0] && p.key[1] === o.key[1];
      return [el('li', null, el('div', null, el('strong', null, o.label), el('p', { class: 'muted' }, o.state)),
        el('span', { class: 'badge' }, o.hidden ? '\u2713 Hidden' : 'Shown'), b),
        asking ? el('li', null, privacyConfirm(f, p, redraw)) : null];
    };
    const name = (key, label, hiddenState, shownState) => setting({
      id: key, key: [key], label, hidden: pv[key] !== 'shown', show: 'Show',
      state: pv[key] !== 'shown' ? hiddenState : shownState,
      hide: () => savePrivacy(f, { [key]: 'hidden' }, false, 'Name hidden.')
    });
    const groups = Object.keys(GROUP_NAME);
    const shownGroups = groups.filter((g) => !pv.hide.includes(g));
    const word = (v) => (v === 'shown' ? 'shown' : 'hidden');

    return [
      el('p', { class: 'muted' }, 'Applies to new answers and ones still waiting. It can\u2019t take back what Claude already received.'),
      f.level === 'bypass' || f.bypass_ends_at ? el('p', { class: 'box warn' }, '\u26a0 Protection is paused, so nothing is hidden in answers, whatever is chosen here. Folder and file names still follow your setting.') : null,
      f.privacy_file_looser ? el('p', { class: 'box warn' }, '\u26a0 Warning: the settings file asks to show Claude more than you agreed to here. It has no effect. If you did not make that change, another program may have.') : null,

      presetsPart(part, view, f, redraw),

      part('names', 'Names: folder name ' + word(pv.folder_name) + ', file names ' + word(pv.file_names),
        el('p', { class: 'muted' }, NAMES_WARNING),
        el('ul', { class: 'levels' },
          name('folder_name', 'This folder\'s name', ['Claude sees ', bdi(f.source), ' instead.'], 'Claude sees the real folder name.'),
          name('file_names', 'File names', 'Claude sees numbers such as file_001 instead.', 'Claude sees real file names, including subfolder names.'))),

      part('hide', 'Details to hide in answers: ' + (shownGroups.length ? 'all but ' + shownGroups.map((g) => GROUP_SHORT[g]).join(', ').replace(/, ([^,]*)$/, ' and $1') : 'all'),
        el('p', { class: 'muted' }, 'Hiding misses things, so this lowers what gets through and does not make text safe. Your own words are always hidden.'),
        el('ul', { class: 'levels' }, groups.map((g) => {
          const hidden = pv.hide.includes(g);
          return setting({
            id: 'h-' + g, key: ['hide', g], label: GROUP_NAME[g] + (GROUP_NOTE[g] || ''), hidden, show: 'Stop hiding',
            state: hidden ? 'Hidden where it is found.' : 'Claude can see these in answers.',
            hide: () => savePrivacy(f, { hide: groups.filter((x) => x === g || pv.hide.includes(x)) }, false, 'Now hidden.')
          });
        }), name('codes', 'Passwords, long codes, and private details of no clear kind', 'Hidden where it is found.', 'Claude can see these in answers.'))),

      part('follow', 'A job with steps on all files: Claude gets ' + FOLLOW[f.follow][0].replace(/^./, (c) => c.toLowerCase()),
        el('p', { class: 'muted' }, 'This is for bigger jobs under Jobs, and counts for ones that start from now on.'),
        el('fieldset', { class: 'choices' }, el('legend', { class: 'sr' }, 'What should Claude get from a job on all files?'), Object.keys(FOLLOW).filter((to) => to !== 'doubts' || f.kind !== 'mail').map((to) => {
          const all = Object.keys(FOLLOW), fid = 'fo-' + to, on = to === f.follow, input = el('input', { type: 'radio', name: 'follow-' + f.source, 'data-fid': fid, on: { change: () => {
            if (all.indexOf(to) > all.indexOf(f.follow)) { choose({ kind: 'follow', to }, 'back'); return; }
            pending.delete(f.source); redraw(fid); setFollow(f, to, false);
          } } });
          input.checked = follow ? follow.to === to : on;
          return [el('label', { class: 'choice' + (on ? ' on' : '') + (follow && follow.to === to ? ' asking' : '') }, input, el('span', null, el('strong', null, FOLLOW[to][0]), on ? el('span', { class: 'pill on' }, 'On now') : null, el('span', { class: 'muted' }, FOLLOW[to][1]))),
            follow && follow.to === to ? yesNo('Confirm telling Claude more', el('strong', null, 'Let Claude have \u201c' + FOLLOW[to][0].replace(/^./, (c) => c.toLowerCase()) + '\u201d?'), FOLLOW_WARNING[to] + (to === 'progress' ? '' : ' ' + onlinePart.sharing(f)), 'Yes, tell Claude more',
              () => { pending.delete(f.source); redraw(fid); setFollow(f, to, true); }, () => { pending.delete(f.source); redraw('fo-' + f.follow); }) : null];
        }))),

      part('words', 'Your own words to always hide: ' + (pv.words.length || 'none yet'),
        ...wordsEditor(view, f, p, redraw, choose))
    ].filter(Boolean);
  }

  const setFollow = (f, to, confirm) => act('fo' + f.source, '/api/follow', { source: f.source, to, confirm }, 'Changed.');

  const sameWord = (w) => w.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

  function wordsEditor(view, f, p, redraw, choose) {
    const words = f.privacy.words;
    return wordsBox({ view, words, max: 200, name: 'folder ' + f.source, removing: p && p.key[0] === 'words' ? p.key[1] : null,
      add: (more) => savePrivacy(f, { words: [...words, ...more] }, false, more.length === 1 ? 'Word added.' : more.length + ' words added.'),
      ask: (w, fid) => choose({ kind: 'privacy', key: ['words', w], fid }, 'back'), confirm: () => privacyConfirm(f, p, redraw) });
  }

  /** A list of words with a box to add more, one per line. */
  function wordsBox(o) {
    const { view, words } = o;
    view.words = o;
    // The box and its message are made once, so typing survives every redraw.
    if (!view.wordInput) {
      const id = 'word-' + (++uid);
      view.wordError = el('p', { class: 'box bad', role: 'alert', id: id + '-error', hidden: true });
      view.wordInput = el('textarea', { id, class: 'words', rows: '3', autocomplete: 'off', spellcheck: 'false', 'data-fid': 'pv-word', 'aria-describedby': id + '-help ' + id + '-error', on: {
        input: () => { view.wordError.hidden = true; }
      } });
    }
    const id = view.wordInput.id;
    const add = button('Add to the list', () => addWords(view), { fid: 'pv-add' });
    add.setAttribute('aria-label', 'Add to the list for ' + plain(o.name));
    return [
      el('p', { class: 'muted', id: id + '-help' }, 'Such as a client\'s name or a project\'s code name. Capitals and spacing don\'t matter. Misspellings and nicknames are not caught. The list is kept as plain text on this computer.'),
      words.length ? el('ul', { class: words.length > 8 ? 'levels long' : 'levels' }, words.map((w, i) => {
        const fid = 'pv-w-' + i;
        const remove = button('Remove\u2026', () => o.ask(w, fid), { fid });
        remove.setAttribute('aria-label', 'Remove the word ' + plain(w));
        return [el('li', null, el('div', null, bdi(w)), remove), o.removing === w ? el('li', null, o.confirm(w)) : null];
      })) : null,
      el('label', { for: id }, 'Words or phrases to hide, one on each line'), view.wordInput,
      view.wordError, el('div', { class: 'row' }, add),
      el('details', { class: 'small' }, el('summary', null, 'Numbers and word beginnings'), el('p', { class: 'muted' }, 'For numbers with a set pattern, use # for each digit, at least two together: INV-#### hides INV-0042. End with * to hide every word that starts the same: Blue* hides Bluefinch.'))
    ];
  }

  async function addWords(view) {
    const o = view.words, input = view.wordInput, typed = input.value;
    const count = (w, re) => (w.normalize('NFKC').match(re) || []).join('').length;
    const have = new Set(o.words.map(sameWord)), more = [];
    let wrong = '';
    for (const line of typed.split('\n')) {
      const w = line.trim();
      if (!w || have.has(sameWord(w))) continue;
      if (count(w, /[\p{L}\p{N}]/gu) < 2 && count(w, /#{2,}/g) < 3) wrong = wrong || '\u201c' + w + '\u201d is too short. Use at least 2 letters or numbers.';
      else if (w.length > 100) wrong = wrong || 'A line is too long. Use 100 characters or fewer.';
      have.add(sameWord(w)); more.push(w);
    }
    if (!wrong) wrong = !typed.trim() ? 'Type a word first.' : !more.length ? 'That is already in the list.'
      : o.words.length + more.length > o.max ? 'That would be ' + (o.words.length + more.length) + ' words. The list can hold ' + o.max + '.'
      : !connected ? 'Not connected. Nothing was saved.' : '';
    view.wordError.textContent = wrong;
    view.wordError.hidden = !wrong;
    if (wrong) { input.focus(); return; }
    if (await o.add(more)) { if (input.value === typed) input.value = ''; }
    else if (input.isConnected) { view.wordError.textContent = 'This was not saved. It is still in the box.'; view.wordError.hidden = false; }
  }

  function privacyConfirm(f, p, redraw) {
    const [what, value] = p.key;
    const pv = f.privacy;
    const unread = f.level !== 'ask_every' && f.level !== 'ask_per_job';
    let title;
    let text;
    let change;
    if (what === 'hide') {
      title = ['Stop hiding \u201c' + GROUP_NAME[value] + '\u201d?'];
      text = 'Claude will be able to see these in answers. The local model sometimes files a detail under the wrong kind, so other private details may show too.';
      change = { hide: pv.hide.filter((g) => g !== value) };
    } else if (what === 'words') {
      title = ['Remove \u201c', bdi(value), '\u201d from your words?'];
      text = 'It will no longer be hidden as one of your words, so Claude may see it in answers and in shown names.';
      change = { words: pv.words.filter((w) => w !== value) };
    } else if (what === 'codes') {
      title = ['Stop hiding passwords, long codes and unclear private details?'];
      text = 'Claude will be able to see these in answers. A password or key that Claude has seen is best changed afterwards.';
      change = { codes: 'shown' };
    } else {
      title = [what === 'folder_name' ? 'Show Claude this folder\'s name?' : 'Show Claude file names, including subfolder names?'];
      text = NAMES_WARNING;
      change = { [what]: 'shown' };
    }
    return el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm showing Claude more' },
      el('p', null, el('strong', null, title)),
      el('p', null, text),
      unread && what !== 'folder_name' && what !== 'file_names' ? el('p', null, 'With your choice for this folder, answers can go to Claude without you reading them first.') : null,
      el('div', { class: 'row' },
        button(what === 'words' ? 'Yes, remove it' : 'Yes, show it', () => {
          pending.delete(f.source);
          redraw(p.fid);
          savePrivacy(f, change, true, what === 'words' ? 'Word removed.' : 'Setting changed.');
        }, { class: 'loosen', fid: 'yes' }),
        button(what === 'words' ? 'Keep it' : 'Keep it hidden', () => { pending.delete(f.source); redraw(p.fid); }, { needs: '', fid: 'back' })));
  }

  function minutesField(holder) {
    const id = 'min-' + (++uid);
    const input = el('input', { id, type: 'number', min: '1', max: '480', step: '1', inputmode: 'numeric', 'data-fid': 'minutes', on: { input: (e) => { holder.minutes = e.target.value; } } });
    input.value = holder.minutes;
    return el('div', { class: 'row' }, el('label', { for: id }, 'For how many minutes? (up to 480)'), input);
  }

  function goodMinutes(value) {
    const n = Number(value);
    if (Number.isInteger(n) && n >= 1 && n <= 480) return n;
    say('Enter a whole number of minutes from 1 to 480.', true);
    return null;
  }

  function confirmPanel(view, f, p, redraw) {
    const toOpen = p.kind === 'mode';
    return el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm a looser setting' },
      el('p', null, el('strong', null, toOpen ? 'Make this folder open?' : p.level === 'bypass' ? 'Pause protection for this folder?' : 'Change to \u201c' + LEVEL_NAME[p.level] + '\u201d?')),
      el('p', null, toOpen ? OPEN_WARNING : STOPS_CHECKING[p.level]),
      el('p', null, 'This is for new answers. Ones already waiting keep waiting.'),
      !toOpen && p.level === 'bypass' ? minutesField(p) : null,
      el('div', { class: 'row' },
        button(toOpen ? 'Yes, make it open' : p.level === 'bypass' ? 'Yes, pause it' : 'Yes, check less', () => {
          const body = toOpen ? { source: f.source, mode: 'open', confirm: true } : { source: f.source, level: p.level, confirm: true };
          if (!toOpen && p.level === 'bypass') { const m = goodMinutes(p.minutes); if (m === null) return; body.minutes = m; }
          pending.delete(f.source);
          act('set' + f.source, toOpen ? '/api/mode' : '/api/level', body, 'Setting changed.');
          redraw();
        }, { class: 'loosen', fid: 'yes' }),
        button('Keep it as it is', () => { pending.delete(f.source); redraw(toOpen ? 'mode' : 'lv-' + p.level); }, { needs: '', fid: 'back' })));
  }

  function askedFor(view, f) {
    const a = f.asked_for;
    const holder = view.asked || (view.asked = { minutes: String(state.approval.bypass_minutes) });
    const toOpen = a.mode === 'open';
    const levelDiffers = !toOpen && a.level !== f.level;
    const looserLevel = !toOpen && LEVELS.indexOf(a.level) > LEVELS.indexOf(f.level);
    const what = toOpen ? 'an open folder' : (a.mode !== f.mode ? 'a private folder, ' : '') + '\u201c' + (LEVEL_NAME[a.level] || plain(a.level)) + '\u201d';
    return el('div', { class: 'box bad', role: 'group', 'aria-label': 'Unconfirmed change from the settings file' },
      el('p', null, el('strong', null, 'The settings file asks for ' + what + '.'), ' It has no effect unless you confirm it here. If you did not make this change, another program may have.'),
      toOpen && f.mode !== 'open' ? el('p', null, OPEN_WARNING) : null,
      looserLevel ? el('p', null, STOPS_CHECKING[a.level]) : null,
      levelDiffers && a.level === 'bypass' ? minutesField(holder) : null,
      el('div', { class: 'row' },
        button('Confirm this change', async () => {
          let minutes = null;
          if (levelDiffers && a.level === 'bypass') { minutes = goodMinutes(holder.minutes); if (minutes === null) return; }
          if (a.mode !== f.mode && !await act('set' + f.source, '/api/mode', { source: f.source, mode: a.mode, confirm: true }, 'Setting changed.')) return;
          if (levelDiffers) {
            const body = { source: f.source, level: a.level, confirm: true };
            if (minutes !== null) body.minutes = minutes;
            await act('set' + f.source, '/api/level', body, 'Setting changed.');
          }
        }, { fid: 'ask-yes' }),
        button('Leave it as it is', () => { leftAlone.add(f.source + JSON.stringify(a)); view.sig = ''; drawFolder(view); applyEnabled(); say('Left unchanged. The settings file request has no effect.', true); }, { class: 'primary', needs: '', fid: 'ask-no' })));
  }
