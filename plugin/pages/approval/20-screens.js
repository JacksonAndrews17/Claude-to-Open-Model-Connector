  /* ---------- full page screens ---------- */

  function gate(why) {
    generation++;
    token = null;
    state = null;
    ui = null;
    clearTimeout(pollTimer);
    cards.clear(); jobViews.clear(); folderViews.clear(); draftViews.clear(); pending.clear(); busy.clear(); askViews.clear();
    const status = el('p', { role: 'status' });
    const reopen = el('button', { type: 'button', class: 'primary', on: { click: async () => {
      reopen.disabled = true;
      try {
        await call('POST', '/api/reopen', {});
        status.textContent = 'A new window should open now. You can close this one.';
      } catch (e) {
        status.textContent = e.status ? plain(e.message) : 'Could not reach the program. Go back to Claude and ask it to open the review window.';
      }
      reopen.disabled = false;
    } } }, 'Open a new window');
    const titles = { nocode: 'Open this window again', used: 'This link could not be used', expired: 'This window was replaced by a newer one', offline: 'Not connected' };
    const body = [];
    if (why === 'used') {
      body.push(el('p', { class: 'box bad' }, 'Warning: this one-time link was refused because it was already used or is no longer good. If you did not use it yourself, another program may have opened the page first. Press nothing in any other copy of this page until you have opened a fresh one from here.'));
    } else if (why === 'offline') {
      body.push(el('p', null, 'The program behind this page did not answer. Nothing is being sent.'));
    } else {
      body.push(el('p', null, 'To keep your files safe, each window can be opened only once. Nothing was lost. Open a new one to carry on.'));
    }
    if (why === 'expired') window.close(); // Works only in a window Halfdoor opened. Anywhere else the words below stay.
    const h = el('h1', { tabindex: '-1' }, titles[why]);
    root.replaceChildren(el('main', { class: 'wrap' }, el('div', { class: 'gate' }, h, body, el('div', { class: 'row' }, reopen), status)));
    document.title = 'Halfdoor';
    h.focus();
  }
