  /* ---------- a finished text, into the person's own mail app ---------- */

  /** `get` gives {title, text}, or nothing after saying what is missing. The box stays by itself, so a redraw only closes it. */
  function mailDraft(get, fid) {
    const node = el('div', { class: 'mail-draft' });
    const shut = (focus) => { node.replaceChildren(first); applyEnabled(); if (focus) first.focus(); };
    const first = button('Open in my mail app\u2026', () => {
      node.replaceChildren(el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm opening this in your mail app' },
        el('p', null, el('strong', null, 'Open this in your mail app?')),
        el('p', null, 'It opens as a new message, with the real details in it. You add who it is for, read it and press Send yourself. Halfdoor can\u2019t send mail.'),
        el('p', null, 'Most mail apps save a message online as soon as it opens, so your mail company can have this text even if you never send it. If a website opens your mail, the text goes to that website.'),
        el('div', { class: 'row' }, yes, button('Copy the text instead', () => { const d = get(); if (d) navigator.clipboard.writeText(d.text).then(() => say('Copied. Paste it into a new message.', true), () => say('Copying did not work. Select the text and copy it yourself.', true)); }, { needs: '' }), button('Not now', () => shut(true), { needs: '' }))));
      applyEnabled(); yes.focus();
    }, { class: 'quiet', fid });
    const yes = button('Yes, open it', async () => {
      const d = get();
      if (d && await act('mail-draft', '/api/mail-draft', { title: d.title, text: d.text, confirm: true }, 'Look in your mail app. If nothing opened, copy the text instead.')) shut(false);
    }, { class: 'loosen' });
    shut(false);
    return node;
  }
