  /* ---------- presets ---------- */

  // Starting choices by kind of paperwork. They only add hiding, so nothing here asks for confirmation.
  function presetsPart(part, view, f, redraw) {
    if (!state.presets) return null;
    const pv = f.privacy;
    const rows = state.presets.map((preset) => {
      const adds = preset.hide.filter((g) => !pv.hide.includes(g)).map((g) => GROUP_NAME[g].charAt(0).toLowerCase() + GROUP_NAME[g].slice(1));
      const names = [pv.folder_name === 'shown' ? 'the folder name' : null, pv.file_names === 'shown' ? 'file names' : null].filter(Boolean).join(' and ');
      const effect = [adds.length ? 'Adds: ' + adds.join('; ') + '.' : '', names ? (adds.length ? 'Also hides ' : 'Hides ') + names + ' again.' : ''].filter(Boolean).join(' ');
      let action = el('span', { class: 'badge' }, '\u2713 Already hidden');
      if (effect) {
        action = button('Use this', () => {
          pending.delete(f.source);
          redraw('preset-' + preset.id);
          act('pv' + f.source, '/api/preset', { source: f.source, preset: preset.id }, 'Done. Those details are hidden now.');
        }, { fid: 'preset-' + preset.id });
        action.setAttribute('aria-label', 'Use this preset: ' + preset.title + ', for folder ' + plain(f.source));
      }
      return el('li', null, el('div', null, el('strong', null, preset.title), el('p', { class: 'muted' }, preset.why),
        el('p', null, effect || 'Changes nothing: all of this is already hidden.'),
        el('p', { class: 'muted' }, 'Worth adding to your own words: ' + preset.words + '.')), action);
    });
    const node = part('presets', 'Quick start for your kind of paperwork',
      el('p', { class: 'muted' }, state.preset_note), el('ul', { class: 'levels' }, rows));
    // A used preset loses its button: put keyboard focus on this part's summary once the folder is redrawn.
    const had = view.node.contains(document.activeElement) && document.activeElement.getAttribute('data-fid');
    if (had && had.startsWith('preset-') && !node.querySelector('[data-fid="' + had + '"]')) queueMicrotask(() => node.querySelector('summary').focus({ preventScroll: true }));
    return node;
  }
