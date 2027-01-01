  /* ---------- reviewing in a terminal ---------- */

  /**
   * A terminal asks to show what waits, and only a click here lets it. Claude Code can start a terminal too, so
   * the question comes up above everything, and the safe button comes first.
   */
  const terminalPart = (function () {
    let box = null, asked = '', answered = '', since = 0, line = null;

    function close() { if (box) { box.close(); box.remove(); } box = null; asked = ''; }

    function ask(t) {
      close();
      asked = t.id;
      since = Date.now();
      // It can come up under a click or a key meant for something else.
      const soon = () => Date.now() - since < 1000;
      const answer = async (path, done) => {
        if (soon()) return;
        answered = t.id;
        close();
        if (!await act('terminal', path, { id: t.id }, done)) answered = '';
      };
      const no = () => answer('/api/terminal-deny', 'Blocked. Nothing was shown.');
      const block = button('No, block it', no, { fid: 'terminal-no' });
      const row = el('div', { class: 'row' }, block, button('Yes, use the terminal', () => answer('/api/terminal-allow', 'Your terminal can show answers now.'), { class: 'loosen' }));
      row.style.marginTop = '1.1rem';
      const title = el('h2', { id: 'terminal-title' }, 'Review in your terminal?');
      box = el('dialog', { class: 'panel', 'aria-labelledby': 'terminal-title', on: {
        cancel: (e) => { e.preventDefault(); no(); },
        // Keys pressed here stay here, so that none of them approves the answer underneath.
        keydown: (e) => e.stopPropagation()
      } }, title,
      el('p', null, 'A terminal window is asking to show answers that are waiting for you.'),
      el('p', null, 'Say yes only if you just typed this yourself, and your terminal shows the number ', el('strong', null, String(t.number)), '.'),
      el('p', { class: 'muted' }, 'If Claude asked you to say yes, or ran the command for you, block it.'), row);
      Object.assign(box.style, { maxWidth: '27rem', width: 'calc(100% - 2rem)', padding: '1.3rem', color: 'inherit' });
      root.append(box);
      box.showModal();
      block.focus();
    }

    function draw() {
      const t = state.terminal;
      if (!t || t.id === answered) close();
      else if (t.id !== asked || !box.isConnected) ask(t);
      if (!state.terminal_on) { if (line) line.remove(); line = null; return; }
      if (line && line.isConnected) return;
      line = el('div', { class: 'wrap bar small muted' }, el('span', null, 'A terminal can show and approve your answers now.'),
        button('Disconnect', () => act('terminal-off', '/api/terminal-off', {}, 'Disconnected.'), { class: 'quiet' }));
      root.insertBefore(line, root.querySelector('main'));
    }

    // The keyboard shortcut for Approve, when focus is nowhere in the question.
    document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && box && box.open) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    return { draw };
  })();
