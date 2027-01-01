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
        status.textContent = 'A fresh page should now open in your browser. You can close this one.';
      } catch (e) {
        status.textContent = e.status ? plain(e.message) : 'Could not reach the program. Go back to Claude and ask it to open the approval page.';
      }
      reopen.disabled = false;
    } } }, 'Open a fresh page');
    const titles = { nocode: 'This page needs to be opened again', used: 'This link could not be used', expired: 'This page is no longer signed in', offline: 'Not connected' };
    const body = [];
    if (why === 'used') {
      body.push(el('p', { class: 'box bad' }, 'Warning: this one-time link was refused because it was already used or is no longer good. If you did not use it yourself, another program may have opened the page first. Press nothing in any other copy of this page until you have opened a fresh one from here.'));
    } else if (why === 'offline') {
      body.push(el('p', null, 'The program behind this page did not answer. Nothing is being released from this page.'));
    } else {
      body.push(el('p', null, 'For your safety, each link to this page works only once. Reloading or bookmarking it will not work. Open a fresh page to carry on.'));
    }
    const h = el('h1', { tabindex: '-1' }, titles[why]);
    root.replaceChildren(el('main', { class: 'wrap' }, el('div', { class: 'gate' }, h, body, el('div', { class: 'row' }, reopen), status)));
    document.title = 'Halfdoor: ' + titles[why];
    h.focus();
  }
