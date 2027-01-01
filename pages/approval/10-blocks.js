  /* ---------- safe building blocks ---------- */

  // Anything a reader cannot see, or that changes the order text is shown in.
  const UNSEEN = /\r(?!\n)|(?![\n\t\r\u00a0 ])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;

  function code(ch) { return 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'); }

  function safe(value) {
    const s = String(value == null ? '' : value).replace(/\r\n/g, '\n');
    const out = document.createDocumentFragment();
    let last = 0;
    UNSEEN.lastIndex = 0;
    const hits = [...s.matchAll(UNSEEN)];
    for (let i = 0; i < hits.length; i++) {
      const at = hits[i].index;
      const ch = hits[i][0];
      let count = 1;
      while (i + 1 < hits.length && hits[i + 1][0] === ch && hits[i + 1].index === at + count * ch.length) { count++; i++; }
      if (at > last) out.append(document.createTextNode(s.slice(last, at)));
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = 'hidden character ' + code(ch) + (count > 1 ? ' \u00d7' + count : '');
      out.append(chip);
      last = at + count * ch.length;
    }
    if (last < s.length) out.append(document.createTextNode(s.slice(last)));
    return out;
  }

  const plain = (v) => String(v == null ? '' : v).replace(UNSEEN, (c) => '[hidden character ' + code(c) + ']');
  const bdi = (v) => el('bdi', null, safe(v));

  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'on') { for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn); }
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) node.append(kid);
    return node;
  }

  // needs: 'live' = only while connected. 'release' = also not while stopped.
  function button(label, onClick, opts) {
    const o = opts || {};
    return el('button', { type: 'button', class: o.class, 'data-needs': o.needs === undefined ? 'live' : o.needs, 'data-fid': o.fid, 'data-guard': o.guard, on: { click: (e) => {
      if (o.guard && Date.now() - shiftedAt < 700) { say('The list just moved. Check what you are approving, then press again.', true); return; }
      onClick(e);
    } } }, label);
  }

  function applyEnabled() {
    for (const b of root.querySelectorAll('button[data-needs]')) {
      const need = b.getAttribute('data-needs');
      const off = (need !== '' && !connected) || (need === 'release' && !!(state && state.stopped)) || b.hasAttribute('data-off');
      if (b.disabled !== off) b.disabled = off;
    }
  }

  let toastTimer = 0;
  function say(message, visible) {
    live.textContent = '';
    live.textContent = plain(message);
    if (!visible || !ui) return;
    ui.toastText.replaceChildren(safe(message));
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 6000);
  }

  function setText(node, value) { if (node.textContent !== value) node.textContent = value; }

  // Put nodes in order, moving only what is out of place so focus and scroll survive.
  function arrange(parent, nodes) {
    for (const child of [...parent.children]) if (!nodes.includes(child)) child.remove();
    nodes.forEach((n, i) => { if (parent.children[i] !== n) parent.insertBefore(n, parent.children[i] || null); });
  }
