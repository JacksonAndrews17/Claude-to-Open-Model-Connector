  /* ---------- the window around this page ---------- */

  // On a Mac Halfdoor makes the window itself. Elsewhere it is Edge or Chrome without its bars, or a normal tab.
  const shell = (function () {
    const mac = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.halfdoor;
    const SIZES = { card: [580, 780], table: [1080, 820], settings: [860, 820] };
    let now = 'card';
    const tell = (what) => { if (mac) mac.postMessage(what); else if (what === 'front') window.focus(); };
    return {
      tell,
      /** True when this window can come to the front when asked. */
      fronts: !!mac,
      /** Only the window's own size. A browser tab ignores it. */
      fit(kind) {
        if (kind === now) return;
        now = kind;
        const [w, h] = SIZES[kind];
        if (mac) tell('size ' + w + ' ' + h);
        else if (!window.matchMedia('(display-mode: browser)').matches) window.resizeTo(Math.min(w, screen.availWidth), Math.min(h, screen.availHeight));
      },
      /** Back to Claude. A tab the person opened can't always close itself, so it says what to do. */
      async close(status) {
        try { await call('POST', '/api/bye', {}); } catch (e) { /* closing anyway */ }
        if (mac) { tell('close'); return; }
        window.close();
        setTimeout(() => { setText(status, 'You can close this window and go back to Claude.'); }, 400);
      }
    };
  })();
