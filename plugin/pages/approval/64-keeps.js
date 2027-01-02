  /* ---------- what Halfdoor keeps, and deleting all of it ---------- */

  const keepsPart = (function () {
    let data = null, trouble = '', sure = false, erasing = false;
    const ticked = new Set();
    const bytes = (n) => (n < 1000 ? 'Almost nothing' : n < 1e6 ? 'About ' + number(Math.round(n / 1e3)) + ' KB' : 'About ' + number(Math.round(n / 1e6)) + ' MB');
    const line = (title, text, side) => el('div', { class: 'line set' }, el('span', { class: 'grow' }, el('strong', null, title), el('span', { class: 'muted' }, text)), side ? el('span', { class: 'muted value' }, side) : null);

    async function load() {
      const gen = generation, r = await ask('GET', '/api/keeps');
      if (gen !== generation) return;
      data = r.data || null; trouble = r.error || '';
      draw();
    }
    const box = () => el('div', { class: 'box warn', role: 'group', 'aria-label': 'Confirm deleting everything' },
      el('p', null, el('strong', null, 'Delete everything Halfdoor keeps? This can\u2019t be undone.')),
      el('ul', { class: 'plain' },
        el('li', null, 'Jobs stop. Answers waiting for you, and results you haven\u2019t saved, are lost and not sent.'),
        el('li', null, 'Your history, folder list, choices, words to hide and website sign-ins are deleted' + (data.mailboxes ? ', and your mailboxes are disconnected.' : '.')),
        el('li', null, 'Your own files stay, and so does everything you saved with Halfdoor.')),
      data.models.length ? el('fieldset', null, el('legend', null, 'Delete these models from Ollama too? Other programs may use them.'), data.models.map((m) => {
        const t = el('input', { type: 'checkbox', 'data-fid': 'k-' + m.name, on: { change: () => { if (t.checked) ticked.add(m.name); else ticked.delete(m.name); } } });
        t.checked = ticked.has(m.name);
        return el('label', { class: 'check' }, t, el('span', null, m.title + ' (', bdi(m.name), '), about ' + m.gb + ' GB'));
      })) : null,
      el('div', { class: 'row' }, button(erasing ? 'Deleting\u2026' : 'Yes, delete everything', erase, { class: 'erase', fid: 'k-yes' }), button('Keep it as it is', () => { sure = false; draw('k-all'); }, { needs: '', fid: 'k-no' })));

    async function erase() {
      if (erasing) return;
      erasing = true; draw();
      const r = await act('erase', '/api/erase', { models: [...ticked], confirm: true }, '', 90000);
      erasing = false;
      if (r) gone(r); else draw();
    }

    /** The last screen. The program behind it is closing, so nothing on it asks for anything. */
    function gone(r) {
      const names = new Map(data.models.map((m) => [m.name, m.title])), apps = MAC ? 'Applications folder' : 'apps', status = el('p', { class: 'muted', role: 'status' }), h = el('h2', { tabindex: '-1' }, 'Everything is deleted');
      const left = [
        r.files ? 'Some of it could not be deleted, because another program was using it. Restart this computer, then open Halfdoor and delete everything again.' : '',
        r.linked ? 'Part of what Halfdoor kept is in another place, because someone moved it there and left a link. Halfdoor did not delete it. You can delete it where it is.' : '',
        r.mail ? 'A mailbox could not be signed out. To be sure, withdraw Halfdoor\u2019s permission in your Google or Microsoft account.' : '',
        r.outlook && !r.mail ? 'For Outlook, also withdraw Halfdoor\u2019s permission in your Microsoft account. Only you can do that.' : '',
        r.app ? 'Halfdoor could not be taken out of your ' + apps + '. You can delete it there.' : '',
        r.models.length ? 'Ollama did not delete ' + r.models.map((m) => names.get(m) || m).join(' and ') + '. You can delete it in Ollama.' : ''].filter(Boolean);
      generation++; token = null; state = null; clearTimeout(pollTimer);
      if (r.files || r.linked) setText(h, 'Almost everything is deleted');
      root.replaceChildren(el('main', { class: 'wrap' }, el('div', { class: 'end' }, left.length ? null : el('div', { class: 'tickmark', 'aria-hidden': 'true' }, '\u2713'), h,
        el('p', null, 'Your own files, and what you saved with Halfdoor, are where they were.'),
        left.map((t) => el('p', { class: 'box warn' }, t)),
        el('div', { class: 'card left' }, el('h3', null, 'Remove Halfdoor itself'), el('p', null, 'In the Claude app, open Settings, then Extensions, and uninstall Halfdoor. In Claude Code, type \u201c/plugin\u201d and uninstall it there.'),
          el('p', { class: 'muted' }, 'If you leave it installed, it starts as new the next time Claude uses it. Folders you chose in its form inside Claude then come back.')),
        r.window ? el('p', null, 'Close this window in the next ten minutes. Only then can its own files be deleted too.') : null,
        el('button', { type: 'button', class: 'primary big', on: { click: () => shell.close(status) } }, 'Close this window'), status)));
      document.title = 'Halfdoor';
      ui = null;
      h.focus();
    }

    function draw(fid) {
      if (!ui || !ui.keeps) return;
      if (!data) return swap(ui.keeps, [el('div', { class: 'card' }, trouble ? [el('p', null, safe(trouble)), button('Try again', load)] : el('p', { class: 'muted' }, 'Looking\u2026'))]);
      const b = data.bytes;
      swap(ui.keeps, [
        el('div', { class: 'card lines' },
          line('Your history', 'What Claude received, results, receipts, what was looked up and done online, and a log of what was done', bytes(b.history)),
          line('Your folders and choices', (!data.folders ? 'No folders yet' : data.folders === 1 ? '1 folder' : number(data.folders) + ' folders') + (data.mailboxes ? ', ' + (data.mailboxes === 1 ? '1 mailbox' : number(data.mailboxes) + ' mailboxes') : '') + ', your settings, your words to hide, and websites with your sign-ins there. Only the list of folders, not the files.', bytes(b.choices)),
          b.results ? line('Results you chose to keep', 'From jobs you haven\u2019t saved as files', bytes(b.results)) : null,
          b.jobs ? line('Jobs you kept for next time', 'Their steps, without files or answers', bytes(b.jobs)) : null,
          b.mail ? line('Your mailbox sign-in', 'Encrypted, so you stay signed in', bytes(b.mail)) : null,
          b.programs ? line('Parts of Halfdoor', 'Such as its window. Nothing about you or your files', bytes(b.programs)) : null,
          data.app ? line('Halfdoor in your apps', 'So you can open it without Claude') : null,
          data.practice ? line('The practice letters', 'Three made-up letters in your home folder') : null),
        el('section', { class: 'card' }, el('h3', null, 'What stays, even if you delete everything'), el('ul', { class: 'plain' },
          el('li', null, 'Your own files, and letters, tables and documents you saved with Halfdoor.'),
          el('li', null, 'What Claude already received. To delete that, delete the chat in Claude.'),
          el('li', null, 'Your models in Ollama or LM Studio. Halfdoor asks about the ones it offers.'),
          state && state.saved_at ? el('li', null, 'Text that Ollama saved by itself. The note at the top says how to clear it.') : null,
          data.blocked ? el('li', null, 'The lines that keep Claude Code out of your private folders, which still protect you, and the copy of its settings from before.') : null,
          data.others ? el('li', null, data.others === 1 ? 'One thing in Halfdoor\u2019s folder that Halfdoor didn\u2019t make.' : number(data.others) + ' things in Halfdoor\u2019s folder that Halfdoor didn\u2019t make.') : null,
          data.linked ? el('li', null, 'What is behind a link in Halfdoor\u2019s folder. Someone moved part of it to another place, and you have to delete it there.') : null,
          el('li', null, 'Backups of this computer.'))),
        el('section', { class: 'card' }, el('h3', null, 'Delete everything'), el('p', null, 'For when you stop using Halfdoor, give this computer away or want to start again. To delete only old history, use ', el('strong', null, 'History'), ' instead.'),
          sure ? box() : el('div', { class: 'row' }, button('Delete everything\u2026', () => { sure = true; draw('k-no'); }, { class: 'stop', fid: 'k-all' })))], fid);
    }
    return {
      build(u) { u.keeps = el('div'); data = null; sure = erasing = false; ticked.clear(); return u.keeps; },
      shown() { sure = false; ticked.clear(); draw(); load(); }
    };
  })();
