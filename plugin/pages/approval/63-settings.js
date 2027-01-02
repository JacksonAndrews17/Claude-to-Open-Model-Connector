  /* ---------- settings ---------- */

  /**
   * One short page, and everything else behind it. Each row changes at once. Whatever lets Claude see more is not a row
   * here: it opens the part that asks for a yes. Only the person can use this screen, because Claude has no tool for it.
   */
  const settings = (function () {
    const PARENT = { main: null, checking: 'main', hiding: 'main', models: 'main', app: 'main', keeps: 'main', advanced: 'main', guard: 'advanced', wishes: 'advanced', pause: 'advanced' };
    const TITLE = { main: 'Settings', checking: 'When Halfdoor checks with you', hiding: 'What is hidden from Claude', models: 'The model that reads your files', app: 'Halfdoor in your apps', keeps: 'What Halfdoor keeps', advanced: 'Advanced', guard: 'Keep Claude Code out', wishes: 'How answers are written', pause: 'Pause protection' };
    const LEAD = { main: 'Halfdoor works well without changing anything here.', keeps: 'All of this is on this computer only.', advanced: 'For when you want it exactly your way.' };
    const DEFAULTS = { look: 'auto', home: '3d', waiting: 'open', front: false, key_send: 'enter', key_reject: 'off', length: 'as_asked', dates: 'auto', away_seen: '', saves_seen: false };
    const CMD = MAC ? '\u2318' : 'Ctrl+', KEYS = MAC ? { enter: 'Return', shift: 'Shift ', back: 'Delete' } : { enter: 'Enter', shift: 'Shift+', back: 'Backspace' };
    let typed = '', whole = false, page = 'main', data = null, models = null, rule = null, asking = false, words = '', view = null, timer = 0, seq = 0, trouble = '', scores = null, scoreTimer = 0, scoreSeq = 0, team = null, teamTimer = 0, teamSeq = 0, tryMore = false;
    /** A looser choice that waits for a yes, and what is going on with another computer. */
    let loosen = null, far = { typed: '', found: null, model: '', error: '', busy: false, sure: false };

    /* Controls */
    const save = async (change, done) => {
      if (!data) return;
      if (await act('settings', '/api/settings', change, done || 'Saved.')) { data = { ...data, choices: { ...data.choices }, work: { ...data.work } }; for (const [k, v] of Object.entries(change)) (k in data.work ? data.work : data.choices)[k] = v; }
      paint(); home.draw(); if (state) { renderAway(); renderSaves(); applyEnabled(); }
    };
    const now = (k) => (k in data.work ? data.work : data.choices)[k];
    const named = (k) => ({ 'aria-labelledby': 'set-' + k });
    const few = (k, list) => el('div', { class: 'seg', role: 'group', ...named(k) }, list.map(([v, label]) => {
      const b = button(label, () => { if (now(k) !== v) save({ [k]: v }); }, { fid: k + v });
      b.setAttribute('aria-pressed', String(now(k) === v));
      return b;
    }));
    /** `other` names a value that is not in the list, which someone can have set in the settings file. */
    const many = (k, list, other) => {
      const all = list.some(([v]) => v === now(k)) ? list : [...list, [now(k), other ? other(now(k)) : String(now(k))]];
      const s = el('select', { 'data-fid': k, ...named(k), on: { change: () => save({ [k]: all[s.selectedIndex][0] }) } }, all.map(([v, label]) => option(String(v), label)));
      s.selectedIndex = all.findIndex(([v]) => v === now(k));
      return s;
    };
    const onOff = (k) => {
      const b = button('', () => save({ [k]: !now(k) }), { class: 'switch', fid: k });
      for (const [a, v] of Object.entries({ role: 'switch', 'aria-checked': String(now(k)), ...named(k) })) b.setAttribute(a, v);
      return b;
    };
    /** A choice that can loosen a rule. The stricter way counts at once, and the looser way asks first. */
    const loose = (kind, list, value, path, field, more) => {
      const all = list.some(([v]) => v === value) ? list : [...list, [value, 'About ' + number(Math.round(value / 5)) + ' words']];
      const at = (v) => all.findIndex(([x]) => x === v), s = el('select', { 'data-fid': 's-' + kind, ...named(kind), on: { change: () => {
        const to = all[s.selectedIndex];
        if (kind === 'chars' ? to[0] > value : at(to[0]) > at(value)) { loosen = { kind, to, path, field, more }; paint('back'); } else setLoose({ to, path, field, more }, false);
      } } }, all.map(([v, label]) => option(String(v), label)));
      s.selectedIndex = at(loosen && loosen.kind === kind ? loosen.to[0] : value);
      return s;
    };
    async function setLoose(l, confirm) { loosen = null; if (await act('settings', l.path, { ...l.more, [l.field]: l.to[0], confirm }, 'Saved.')) await load(); view.list.dataset.v = ''; paint(); }
    /** One of the limits that count for everything. The careful choice is the first. */
    const limitRow = (name, list) => loose(name, list, data.limits[name], '/api/limits', 'value', { name });
    const LOOSER = {
      scans: () => ['Treat scans like other answers?', ['A misread name may not be recognized, and then it is not hidden. Where you chose \u201c' + LEVEL_NAME.auto + '\u201d, such an answer goes to Claude without you seeing it. \u201c' + LEVEL_NAME.ask_if_flagged + '\u201d still asks.']],
      unfinished: () => ['Let an answer go when a check did not finish?', ['Part of it may then not have been searched for private details. Where you chose \u201c' + LEVEL_NAME.auto + '\u201d, it goes to Claude as it is. So does an answer that repeats how you like answers written.']],
      picking: () => ['Let Claude pick the files?', ['Claude can then search inside your private files, and is told how many match. That alone can give something away, such as whether a name is in any of them.', 'It can also start a job on a whole home folder or drive without asking you which files.']],
      files: (l) => (l.to[0] === 'copies' ? ['Read Halfdoor\u2019s finished copies too?', ['They hold real details, and words that Claude or your model wrote. A later job can take those for facts from your own files.']]
        : ['Leave nothing out?', ['Files named like passwords, keys or logins are then read as well, and hidden files. Halfdoor hides passwords and long codes in answers, but it misses some.', 'In a whole home folder or drive, hidden files and system folders still stay out.']]),
      keep_results: () => ['Keep unsaved results on the disk?', ['A restart then doesn\u2019t lose them. They hold real names and details, in a folder only your account can open. Programs you run could open it too, and Claude Code is one of them.', 'They go when you remove the job, or change this back.']],
      same_name: () => ['Replace the earlier file?', ['When you save a result under a name you used before, the earlier file is gone, with any changes you made in it. Only files in \u201cHalfdoor finished copies\u201d are ever replaced. A set of documents still gets its own new folder.']],
      rounds: () => ['Let Claude try as often as it likes?', ['Your computer can then be busy for a long time with answers that seldom get better.']],
      in_chat: () => ['Let buttons inside Claude start work?', ['They could then start a private job, stop one, go on after a pause, and let work start again after \u201cStop everything\u201d. The Claude app passes each press on, so Claude could press them too, and could tell that a private job was started.', 'What goes to Claude is still decided only here.']],
      planted: (l) => (l.to[0] === 'tell' ? ['Let the model read it too?', ['Such text can change an answer, and small models follow it often. You are still told which files have it.']] : ['Stop looking for it?', ['Such text can change an answer, and nothing will tell you. Each file is then read a little faster.']]),
      steer_check: () => ['Turn the extra check off?', ['Nothing warns you then about such text that the other checks miss. You can turn it on again at any time.']],
      steering: (l) => (l.to[0] === 'always' ? ['Look harder in every job?', ['The model then reads each file once more first, so a file can take twice as long.', 'It finds more of such text, and still not all of it.']] : ['Never ask the model to look?', ['Jobs that go online then rely on Halfdoor\u2019s own words alone, which miss most of what they don\u2019t know. Text on a web page can do the most harm there.']]),
      letters: () => ['Check each letter afterwards?', ['Writing then takes about three times as long. Halfdoor looks for each thing you asked for, and has the letter written once more if something is missing.']],
      start: (l) => ['Start new folders with \u201c' + l.to[1] + '\u201d?', [STOPS_CHECKING[l.to[0]], 'This is for folders you add from now on. The ones you have stay as they are.']],
      chars: (l) => ['Let longer answers go unread?', ['Where you chose not to read every answer, one of up to ' + l.to[1].toLowerCase() + ' can then go to Claude without you seeing it. A longer answer has more room for a private detail that Halfdoor missed.']]
    };
    const looseBox = () => { const l = loosen, [title, text] = LOOSER[l.kind](l); const yes = { files: 'Yes, read them', keep_results: 'Yes, keep them', same_name: 'Yes, replace it', picking: 'Yes, let Claude pick', rounds: 'Yes, allow it', planted: 'Yes, change this', steering: 'Yes, change this', letters: 'Yes, check them', steer_check: 'Yes, turn it off', in_chat: 'Yes, allow it' }[l.kind]; return yesNo(yes ? 'Confirm this choice' : 'Confirm checking less', el('strong', null, title), text, yes || 'Yes, check less', () => setLoose(l, true), () => { loosen = null; paint('s-' + l.kind); }); };
    /** The small model that looks for such text too. One press adds it. It can go again once it is off. */
    function steerRow() {
      const s = data.steer;
      if (!s || (data.limits.planted === 'off' && s.state !== 'here')) return null;
      const press = (path, done, fid) => async () => { if (await act('settings', path, {}, done)) await load(); view.list.dataset.v = ''; paint(fid); };
      const off = data.limits.steer_check === 'off', pct = s.done ? Math.min(99, Math.round(s.done / s.mb / 10000)) : 0;
      const text = s.state === 'here' ? (off ? 'It is off. Remove it to get ' + s.mb + ' MB back' : 'It warns you about a file. It misses some, and is sometimes wrong')
        : s.state === 'downloading' ? 'Downloading, ' + pct + '%'
        : (s.state === 'failed' ? 'The download did not finish. ' : '') + 'A small model that warns you about more files. It misses some, and is sometimes wrong. It downloads once from huggingface.co, then works on this computer, and adds a second or two for each page';
      return ['steer_check', '', text, () => (s.state === 'here' ? el('div', { class: 'row' }, limitRow('steer_check', [['on', 'On'], ['off', 'Off']]), off ? button('Remove', press('/api/steer-remove', 'Removed.', 'steer-add'), { class: 'quiet', fid: 'steer-remove' }) : null)
        : s.state === 'downloading' ? button('Stop', press('/api/steer-stop', 'Stopped.', 'steer-add'), { class: 'quiet', fid: 'steer-stop' })
        : button('Add, ' + s.mb + ' MB', press('/api/steer-add', 'The download has started.', 'steer-stop'), { fid: 'steer-add' })), 'Extra check for text that gives an AI orders', 'prompt injection planted hidden instruction attack small model specialist'];
    }
    /** Opens a page, or does something. The whole row is the button. */
    const go = (to, value) => ({ to, value });

    /* What is on the two pages */
    const minutes = (m) => (m === 1 ? '1 minute' : m < 60 ? m + ' minutes' : m === 60 ? '1 hour' : m > 1440 && m % 1440 === 0 ? m / 1440 + ' days' : m % 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m / 60 + ' hours');
    const seconds = (s) => (s === 290 ? 'Almost 5 minutes' : s % 60 ? s + ' seconds' : s === 60 ? '1 minute' : s / 60 + ' minutes');
    const secret = () => state.folders.filter((f) => f.mode === 'private');
    const checks = () => { const list = secret(), l = new Set(list.map((f) => f.level)); return !list.length ? LEVEL_NAME.ask_every : l.size === 1 ? LEVEL_NAME[[...l][0]] : 'Different for each folder'; };
    const kept = () => (!rule ? '' : rule.mode === 'off' ? 'Until you delete it' : (rule.mode === 'ask' ? 'Asks you after ' : 'Deleted after ') + number(rule.keep_days) + ' days');
    function rows() {
      const n = state.everywhere.length, chosen = state.model !== 'no-model-chosen';
      return {
        main: [
          ['Privacy', [
            ['level', checks(), 'For all your folders and mailboxes', go('checking'), 'When Halfdoor checks with you', 'approve review ask'],
            ['hide', '', 'Names, addresses, numbers' + (n ? ' and ' + (n === 1 ? '1 word' : number(n) + ' words') + ' of your own' : ', and any words you add'), go('hiding'), 'What is hidden from Claude', 'redact words']]],
          ['This computer', [
            ['parallel', '', 'Light reads one file at a time and uses the least memory. Balanced reads two, which is quicker', () => few('parallel', [[1, 'Light'], [2, 'Balanced'], [4, 'Full']]), 'How much power Halfdoor may use', 'speed slow fast'],
            ['model', chosen ? '' : 'Choose one', chosen ? (state.other_computer ? 'On another computer at home' : 'On this computer, not on the internet') : 'Halfdoor needs one to read your files', go('models'), 'The model that reads your files', 'download ollama lm studio another computer network score confidence check test']]],
          ['The app', [
            ['waiting', '', '', () => many('waiting', [['open', 'Open the window'], data.can.icon ? ['icon', 'Only show the icon at the top'] : null, ['nothing', 'Do nothing']].filter(Boolean)), 'When an answer waits for you', 'notify popup icon menu bar tray'],
            ['look', '', '', () => few('look', [['auto', 'Like my computer'], ['light', 'Light'], ['dark', 'Dark']]), 'Appearance', 'theme color dark mode'],
            ['home', '', '', () => few('home', [['3d', '3D view'], ['simple', 'Simple']]), 'Home', '3d floor'],
            state.app && (state.app.can_install || state.app.installed) ? ['app', state.app.installed ? 'Added' : 'Not added', state.app.installed ? 'You can open it without Claude' : 'So you can open it without Claude', go('app'), 'Halfdoor in your apps', 'install remove dock'] : null,
            ['updates', '', 'Asks GitHub once a day. Nothing about you or your files is sent', () => few('updates', [['on', 'On'], ['off', 'Off']]), 'Look for new versions', 'update upgrade security github']]],
          ['Records', [['records', kept(), 'It stays on this computer only', go(() => { showTab('received'); ui.records.open = true; ui.records.scrollIntoView({ block: 'start' }); ui.records.querySelector('summary').focus({ preventScroll: true }); }), 'How long your history is kept', 'delete old history'],
            ['keeps', '', 'See all of it, or delete everything', go('keeps'), 'What Halfdoor keeps', 'delete everything erase remove uninstall storage']]],
          ['', [['advanced', '', 'Every limit, and the keys', go('advanced'), 'Advanced', '']]]],
        advanced: [
          ['Reading', [
            ['parallel2', '', 'More is quicker, needs more memory, and slows down your other programs', () => many('parallel', [1, 2, 3, 4, 6, 8].map((v) => [v, String(v)])), 'Files read at the same time', 'speed power parallel'],
            ['timeout_seconds', '', 'After this, Halfdoor gives up on that file', () => many('timeout_seconds', [60, 120, 180, 240, 290].map((v) => [v, seconds(v)]), seconds), 'Longest time for one file', 'timeout slow'],
            ['wishes', '', 'In your own words, such as \u201cuse plain English\u201d', go('wishes'), 'How answers are written', 'preferences style tone language'],
            ['length', '', 'Claude can still ask for something else', () => many('length', [['as_asked', 'What Claude asks for'], ['short', 'Short'], ['full', 'Detailed']]), 'Usual length of an answer', 'short long detailed'],
            ['dates', '', 'When nothing else in the file settles it. ' + (data.dates_here ? 'In this computer\u2019s region the ' + data.dates_here + ' comes first' : 'This computer doesn\u2019t say what is usual here'), () => many('dates', [['auto', 'As in this region'], ['day', '3 April'], ['month', 'March 4'], ['ask', 'Always point it out']]), 'A date like 03/04/2026 means', 'day month first american european format'],
            state.model_saves === 'agreed' ? ['saves', 'Allowed', 'Stop this, and no file is read while Ollama would save it', go(() => act('saves', '/api/model-saves', { agree: false }, 'No file is read while Ollama would save it.')), 'Ollama saves what it reads', 'cache disk'] : null]],
          ['Checking and hiding', [
            ['start', '', 'A whole drive always starts with every answer read', () => loose('start', LEVELS.slice(0, 4).map((l) => [l, LEVEL_NAME[l]]), data.start_level, '/api/start-level', 'level'), 'New folders start with', 'default level approve'],
            ['chars', '', 'Longer ones always wait for you, whatever you chose', () => loose('chars', [1000, 2000, 4000, 8000, 16000, 30000, 60000].map((n) => [n, 'About ' + number(n / 5) + ' words']), data.unread_chars, '/api/unread-chars', 'chars'), 'Longest answer that may go unread', 'limit characters length size'],
            ['scans', '', 'Letters in a scan or photo can be misread', () => limitRow('scans', [['wait', 'Always wait for you'], ['level', 'Like other answers']]), 'Answers read from scans', 'picture photo ocr wait'],
            ['unfinished', '', 'So not all of it was searched for private details', () => limitRow('unfinished', [['wait', 'Always wait for you'], ['level', 'Like other answers']]), 'Answers a check could not finish', 'incomplete wait'],
            ['planted', '', 'Someone may put it in a file to change what you get', () => limitRow('planted', [['leave_out', 'Leave it out and tell me'], ['tell', 'Only tell me'], ['off', 'Don\u2019t look']]), 'Text in a file that gives an AI orders', 'prompt injection planted hidden instruction attack'],
            ['steering', '', 'Finds more of it, and takes longer. Halfdoor\u2019s own quick look is always there', () => limitRow('steering', [['online', 'In jobs that go online'], ['always', 'In every job'], ['never', 'Never']]), 'Let the model look for such text too', 'prompt injection planted hidden steer harder'],
            steerRow(),
            ['picking', '', 'In private folders, and in a whole home folder or drive. For mail you always pick', () => limitRow('picking', [['person', 'I pick them'], ['claude', 'Claude may']]), 'When a job needs only some files', 'search find pick choose files'],
            ['files', '', data.limits.files === 'all' ? 'Every file it can read counts' : 'They are not read, in any folder', () => limitRow('files', [['usual', 'Hidden, passwords, own copies'], ['copies', 'Hidden and passwords'], ['all', 'Nothing']]), 'Files that are left out', 'hidden password keys finished copies skip'],
            ['expires_minutes', '', 'They are then gone, and Claude never gets them', () => many('expires_minutes', [15, 30, 60, 120, 240, 480, 1440, 4320, 10080].map((v) => [v, minutes(v)]), minutes), 'Unread answers are dropped after', 'expire waiting'],
            ['guard', '', 'So it can\u2019t open your private folders by itself', go('guard'), 'Keep Claude Code out', 'coding terminal sandbox'],
            ['pause', state.folders.some((f) => f.level === 'bypass' || f.bypass_ends_at) ? 'Paused now' : '', 'For one folder and a short time. Asks you to confirm', go('pause'), 'Pause protection', 'bypass off']]],
          ['Jobs', [
            ['keep_results', '', 'Results that stay with you, until you save them. Mail is never kept on the disk', () => limitRow('keep_results', [['memory', 'Only in memory'], ['disk', 'On this computer\u2019s disk']]), 'Where unsaved results are kept', 'restart lose disk memory'],
            ['same_name', '', 'For one file with a job\u2019s results', () => limitRow('same_name', [['both', 'Keep both'], ['replace', 'Replace the old one']]), 'Saving under a name that is taken', 'overwrite replace duplicate'],
            ['letters', '', 'So that nothing you asked for is missing. Takes about three times as long', () => limitRow('letters', [['once', 'Write once'], ['checked', 'Write, then check']]), 'Letters and other texts', 'write writing check draft'],
            ['rounds', '', 'You can always do that yourself, as often as you like', () => limitRow('rounds', [['few', 'A few times'], ['any', 'As often as it likes']]), 'Claude may have an answer done again', 'redo retry rounds'],
            ['in_chat', '', 'In the live view that Claude can show in the chat', () => limitRow('in_chat', [['stop', 'Stop, pause and open'], ['start', 'Start and go on too']]), 'What buttons inside Claude may do', 'live view chat card pause resume start control']]],
          ['Documents', [
            ['documents', '', 'For copies you save with Halfdoor', () => many('documents', [['visible', 'In a line you can see'], ['properties', 'In the file\u2019s details'], ['log_only', 'Only in your history']]), 'Say that AI helped', 'attribution mark stamp']]],
          ['Window and keys', [
            shell.fronts ? ['front', '', 'So other windows don\u2019t cover it', () => onOff('front'), 'Stay in front while something waits', 'top pin'] : null,
            ['key_send', '', 'For the answer on screen', () => many('key_send', [['enter', CMD + (MAC ? ' ' : '') + KEYS.enter], ['shift-enter', CMD + (MAC ? ' ' : '') + KEYS.shift + KEYS.enter], ['off', 'No key']]), 'Key for \u201cSend to Claude\u201d', 'keyboard shortcut approve'],
            ['key_reject', '', 'For the answer on screen', () => many('key_reject', [['off', 'No key'], ['backspace', CMD + (MAC ? ' ' : '') + KEYS.back], ['shift-backspace', CMD + (MAC ? ' ' : '') + KEYS.shift + KEYS.back]]), 'Key for \u201cDon\u2019t send\u201d', 'keyboard shortcut reject']]],
          ['Start over', [['reset', '', 'Back to the careful choices it came with. Your folders, words and model stay', go(() => { asking = true; paint('reset-yes'); }), 'Put every setting back', 'default factory reset']]]]
      };
    }
    function row(r, inMain) {
      const [id, value, text, control, title] = r, k = id === 'parallel2' ? 'parallel' : id;
      const words = el('span', { class: 'grow' }, el('strong', { id: 'set-' + k }, title), text ? el('span', { class: 'muted' }, text) : null);
      if (typeof control === 'function') return el('div', { class: 'line set' }, words, control());
      return button([words, value ? el('span', { class: 'muted value' }, value) : null, icon('M9 6l6 6-6 6')], () => (typeof control.to === 'function' ? control.to() : open(control.to)), { class: 'line set', needs: '', fid: 'to-' + id });
    }
    const group = ([name, list]) => { const r = list.filter(Boolean); return r.length ? el('section', null, name ? el('h3', { class: 'day' }, name) : el('div', { class: 'day' }), el('div', { class: 'card lines' }, r.map(row))) : null; };
    const resetBox = () => el('div', { class: 'box warn', role: 'group', 'aria-label': 'Put every setting back' }, el('p', null, el('strong', null, 'Put every setting back?')),
      el('p', null, 'Halfdoor will look and work as it did on the first day, and you will read every answer before Claude does. Your folders, mailboxes, own words, history and model stay.'),
      el('div', { class: 'row' }, button('Put them back', async () => { asking = false; loosen = null; if (await act('settings', '/api/settings-reset', {}, 'Every setting is back to how it started.')) await load(); paint('to-reset'); home.draw(); }, { class: 'primary', fid: 'reset-yes' }),
        button('Cancel', () => { asking = false; paint('to-reset'); }, { class: 'quiet', needs: '' })));

    /* The model */
    const isChosen = (app, name) => models.chosen && models.chosen.name === name && (!models.chosen.app || models.chosen.app === app);
    const offerOf = (app, name) => (app === 'Ollama' && models.offers.find((o) => o.name === name || o.name + ':latest' === name)) || null;
    const UNTESTED = 'We haven\u2019t tested how well this one finds private details.';
    const tested = (app, name) => app === 'Ollama' && models.hiding_tested.includes(name);
    async function choose(path, body, done) { if (await act('model', path, body, done)) { scores = null; await Promise.all([loadModels(), loadScores(), loadTeam()]); } }
    function modelsPage() {
      if (!models) return [el('div', { class: 'card' }, trouble ? [el('p', null, safe(trouble)), button('Try again', loadModels)] : el('p', { class: 'muted' }, 'Looking for models on this computer\u2026'))];
      const d = models.download, going = d && d.state === 'running', here = models.apps.flatMap((a) => a.models.map((name) => [a.app, name]));
      const line = (name, text, side) => el('div', { class: 'line set' }, el('span', { class: 'grow' }, el('strong', null, bdi(name)), [].concat(text).filter(Boolean).map((t) => el('span', { class: 'muted' }, t))), side);
      const inUse = () => el('span', { class: 'pill on' }, 'In use');
      const missing = models.chosen && !models.chosen.ready && !state.other_computer;
      const offers = models.offers.filter((o) => !o.installed), fitting = offers.filter((o) => o.suggested), others = offers.filter((o) => !o.suggested);
      const offerLine = (o) => line(o.title, ['By ' + o.maker + '. ' + o.about, o.speed + ' ' + o.gb + ' GB to download.' + (o.room ? '' : ' There isn\u2019t enough free space for it now.'), 'License: ' + o.license, o.note],
        !going && o.room ? button(o.fits ? 'Download' : 'Download anyway', () => choose('/api/model-get', { name: o.name }, 'The download has started.'), { fid: 'm-get' + o.name }) : null);
      const own = el('input', { type: 'text', 'data-fid': 'm-own', 'aria-label': 'Name of another model', placeholder: 'Such as gemma4:12b', autocomplete: 'off', spellcheck: 'false', maxlength: '200', on: { input: () => { typed = own.value; } } });
      own.value = typed;
      return [
        missing ? el('p', { class: 'box warn' }, 'The model Halfdoor uses, ', bdi(models.chosen.name), ', can\u2019t be reached now. Open ', models.chosen.app ? bdi(models.chosen.app) : 'the app it is in', ', or choose another one.') : null,
        going ? el('div', { class: 'card' }, el('p', null, el('strong', null, 'Downloading ', bdi(d.name))), el('progress', { max: 100, value: d.total ? Math.round(d.done / d.total * 100) : 0, 'aria-label': 'Download' }),
          el('p', { class: 'muted' }, d.total ? Math.round(d.done / d.total * 100) + '% of ' + (d.total / 1e9).toFixed(1) + ' GB. You can leave this screen.' : 'Starting\u2026'), button('Stop the download', () => choose('/api/model-stop', {}, 'Stopped.'), { class: 'quiet', fid: 'm-stop' })) : null,
        d && d.state === 'failed' ? el('p', { class: 'box bad', role: 'alert' }, 'The download did not finish. ', d.message ? safe(d.message) : '') : null,
        el('section', null, el('h3', { class: 'day' }, 'On this computer'), el('div', { class: 'card lines' }, here.length ? here.map(([app, name]) => line(offerOf(app, name)?.title || name, [(offerOf(app, name) ? plain(name) + ', in ' : 'In ') + plain(app), tested(app, name) ? '' : UNTESTED], isChosen(app, name) ? inUse() : button('Use this one', () => choose('/api/model', { app, name }, 'Halfdoor uses this model from now on.'), { fid: 'm-' + app + name })))
          : line('None found', 'Open Ollama or LM Studio, or ask Claude: \u201cSet up Halfdoor for me.\u201d', button('Look again', loadModels, { fid: 'm-look' })))),
        scorePart(),
        teamPart(going),
        el('section', null, el('h3', { class: 'day' }, 'Models that suit this computer'), el('div', { class: 'card lines' }, fitting.length ? fitting.map(offerLine) : line('You have them all', 'The ones we suggest are on this computer already.')),
          others.length ? el('details', { class: 'more', open: whole, on: { toggle: (e) => { whole = e.target.open; } } }, el('summary', null, 'See the other ' + others.length + ' on our list'), el('div', { class: 'card lines' }, others.map(offerLine))) : null,
          el('div', { class: 'card' }, el('p', null, el('strong', null, 'Use any other model')), el('p', { class: 'muted' }, 'Copy its name from ollama.com/library. We know nothing about its size, license or quality, so read its page there first.'),
            el('div', { class: 'row' }, own, button('Download', () => { if (typed.trim()) choose('/api/model-get', { name: typed.trim() }, 'The download has started.'); }, { fid: 'm-own-get', class: 'quiet' })))),
        el('p', { class: 'muted' }, 'This computer has ' + models.memory_gb + ' GB of memory' + (models.card_gb ? ' and a graphics card with ' + models.card_gb + ' GB' : '') + '. Larger models usually make fewer mistakes and are slower. Speeds are estimates. All of these run on this computer.'),
        farPart()];
    }
    /* How well the model is likely to do */
    const WORK = { copy: ['Copying details', 'Names, dates and amounts, as they stand in a file'], sort: ['Sorting', 'Putting files or messages into groups'], judge: ['Weighing things up', 'Questions that take some thought'], write: ['Writing', 'Letters, summaries and notes'], check: ['Checking answers', 'Saying whether an answer is right'] };
    const SUGGEST = { good: 'Suggested. Still check a few', check_more: 'Check its answers', better_elsewhere: 'Claude may do this better', not_tried: 'Not tried yet' };
    const basisOf = (s, note) => [
      s.basis === 'guess' ? (scores.billions ? 'A first guess from its size' : 'A first guess, and its size isn\u2019t known') : s.basis === 'short_check' ? 'Short check, ' + s.tasks + ' small made-up tasks' : s.basis === 'tested_by_us' ? 'Tested by Halfdoor on ' + note.on : number(s.tasks) + ' answers you marked',
      note.marked ? 'You marked ' + (note.marked === 1 ? '1 answer' : number(note.marked) + ' answers') + '. From 10, yours count instead.' : '',
      s.kind === 'write' && s.basis === 'short_check' ? 'This checks that everything asked for is there and nothing is made up, not how well it reads.' : '',
      s.note || ''].filter(Boolean);
    const spell = (m) => (m.from === m.to ? 'about ' + minutes(m.to) : m.to < 60 ? 'about ' + m.from + ' to ' + m.to + ' minutes' : 'up to ' + Math.ceil(m.to / 60) + ' hours');
    function scorePart() {
      const s = scores;
      if (!s) return null;
      const c = s.check, going = c && c.state === 'running', pct = (v) => Math.round(v * 100) + '%';
      const row = (k) => {
        const guess = k.basis === 'guess', note = s.notes[k.kind] || {}, ten = Math.round(k.right * 10), about = ten === 10 ? 'Nearly always right' : ten === 0 ? 'Almost never right' : 'About ' + ten + ' in 10 right';
        const bar = el('span', { class: 'likely', 'aria-hidden': 'true' }, el('i'), el('b'));
        bar.children[0].style.left = pct(k.low); bar.children[0].style.width = pct(k.high - k.low); bar.children[1].style.left = pct(k.right);
        return el('li', { class: 'line set score' }, el('span', { class: 'grow' }, el('strong', null, WORK[k.kind][0]), el('span', { class: 'muted' }, WORK[k.kind][1]), basisOf(k, note).map((t) => el('span', { class: 'muted small' }, t))),
          el('span', { class: 'say' }, bar, guess ? null : el('span', null, about, el('span', { class: 'sr' }, ', likely between ' + pct(k.low) + ' and ' + pct(k.high))), el('span', { class: k.suggestion === 'good' || guess ? 'hint' : 'hint warn' }, SUGGEST[k.suggestion])));
      };
      const press = async (path, done, next) => { const ok = await act('scores', path, {}, done); await loadScores(ok ? next : ''); };
      const time = s.minutes ? (s.checked ? 'Last time it took ' : 'It usually takes ') + spell(s.minutes) + (s.checked ? '.' : ' for a model this size, and longer on a computer without a graphics card.') : 'It can take from a few minutes to an hour or more.';
      return el('section', null, el('h3', { class: 'day' }, 'How well this model is likely to do'),
        el('p', { class: 'muted' }, 'The mark is our best estimate. The wider the band, the less sure we are. These are suggestions, and you can give it any work.'),
        s.changed && !going ? el('p', { class: 'box warn' }, 'This model was changed since you checked it, so the old results don\u2019t count any more.') : null,
        el('ul', { class: 'card lines scores' }, s.scores.map(row)),
        going ? el('div', { class: 'card' }, el('p', null, el('strong', null, c.waiting ? 'The check is waiting' : 'Checking: ' + WORK[c.kind][0].toLowerCase())),
          el('progress', { max: c.of, value: c.done, 'aria-label': 'Short check' }),
          el('p', { class: 'muted' }, c.waiting ? 'Your own work goes first. The check carries on by itself.' : c.done + ' of ' + c.of + ' tasks' + (c.minutes_left ? ', about ' + minutes(c.minutes_left) + ' left' : '') + '. You can leave this screen.'),
          button('Stop the check', () => press('/api/scores-stop', 'Stopped.', 's-run'), { class: 'quiet', fid: 's-stop' }))
        : el('div', { class: 'card' }, c && c.state === 'failed' ? el('p', { class: 'box bad', role: 'alert' }, 'The check did not finish. ', c.why ? safe(c.why) : '') : null,
          c && c.state === 'stopped' ? el('p', { class: 'muted' }, 'You stopped the last check. Kinds of work it had finished are kept.') : null,
          el('p', null, 'The short check gives the model 100 small made-up tasks. None of your files are used. ', time),
          el('p', { class: 'muted' }, 'Your own work goes first, and you can stop it at any time. ' + (s.notices === 'yes' ? 'If this model changes later, Halfdoor checks it again by itself.' : s.notices === 'partly' ? 'If its size or format changes later, Halfdoor checks it again by itself. This model app doesn\u2019t report smaller changes, so run it again after an update.' : 'This model app doesn\u2019t say when a model changes, so run it again after an update.')),
          button(s.checked ? 'Run the short check again' : 'Run the short check', () => press('/api/scores-check', 'The check has started.', 's-stop'), { fid: 's-run' })),
        s.marks ? el('p', { class: 'muted' }, 'The answers you marked are kept on this computer as counts, without any text. Claude never gets counts from private folders. ', button('Forget my marks', () => press('/api/scores-forget', 'Forgotten.', 's-run'), { class: 'quiet', fid: 's-forget' })) : null);
    }
    /* Other models for single kinds of work. The main one does the rest, and it alone finds private details. */
    const inTen = (n) => 'about ' + Math.round(n * 100) + ' in 100';
    function teamPart(going) {
      const t = team;
      if (!t || !(t.others.length || t.worth.length || Object.keys(t.on).length)) return null;
      const title = (m) => (t.others.find((o) => o.model === m) || t.worth.find((o) => o.model === m) || {}).title || m, kinds = Object.keys(WORK), any = Object.keys(t.on).length > 0, run = t.check;
      const give = async (list, name, done, fid) => { if (await act('model', '/api/team', { kinds: list, name }, done)) await loadTeam(fid); };
      const row = (k) => {
        const on = t.on[k], names = t.others.map((o) => o.model), pick = el('select', { 'data-fid': 't-' + k, 'aria-label': 'Model for: ' + WORK[k][0], on: { change: () => { const to = pick.value; pick.blur(); give([k], to || null, 'Changed. Jobs you start from now on use it.', 't-' + k); } } },
          option('', 'Main model'), names.concat(on && !names.includes(on) ? [on] : []).map((m) => option(m, title(m) + (t.missing.includes(m) ? ' (missing)' : ''))));
        pick.value = on || '';
        return el('div', { class: 'line set' }, el('span', { class: 'grow' }, el('strong', null, WORK[k][0]), el('span', { class: 'muted' }, WORK[k][1])), pick);
      };
      const why = (b) => WORK[b.kind][0] + ': ' + inTen(b.right) + ' right, and your main model ' + inTen(b.main_right) + '. ' + (b.basis === 'tested_by_us' ? 'Both tested by Halfdoor on the same made-up files.' : b.basis === 'short_check' ? 'From the short check, ' + b.tasks + ' small made-up tasks, so this is a rough guide.' : 'From answers you marked.') + (b.note ? ' ' + b.note : '');
      const byModel = (list) => [...new Set(list.map((b) => b.model))].map((m) => list.filter((b) => b.model === m));
      const offer = (bs, text, press) => el('div', { class: 'card' }, el('p', null, el('strong', null, bdi(title(bs[0].model)), ' may do some work better')), el('ul', { class: 'sums' }, bs.map((b) => el('li', null, safe(why(b))))), el('p', { class: 'muted' }, text), press);
      const fresh = t.better.filter((b) => t.on[b.kind] !== b.model), checkable = t.others.filter((o) => !run || run.model !== o.model);
      return el('section', null, el('h3', { class: 'day' }, 'Use more than one model'),
        el('p', { class: 'muted' }, 'Models are good at different things. You can give a kind of work to another model on this computer. They take turns, so a small computer only holds one at a time. Each change of turn takes a little longer.'),
        el('p', { class: 'muted' }, 'Your main model still finds the private details in every file before Claude gets anything.'),
        t.missing.length ? el('p', { class: 'box warn' }, t.missing.map((m, k) => [k ? ', ' : '', bdi(m)]), t.missing.length === 1 ? ' isn\u2019t on this computer any more.' : ' aren\u2019t on this computer any more.', ' Jobs that need it can\u2019t start. Choose another model for that work below.') : null,
        byModel(fresh).map((bs) => offer(bs, 'It is on this computer already.', button(bs.length === 1 ? 'Use it for this' : 'Use it for these', () => give(bs.map((b) => b.kind), bs[0].model, 'Changed. Jobs you start from now on use it.', 't-' + bs[0].kind), { fid: 't-use' + bs[0].model }))),
        byModel(t.worth).map((bs) => offer(bs, bs[0].gb + ' GB to download. Your main model stays.', going ? null : button('Download and use it for ' + (bs.length === 1 ? 'this' : 'these'), () => choose('/api/team-get', { kinds: bs.map((b) => b.kind), name: bs[0].model }, 'The download has started.'), { fid: 't-get' + bs[0].model }))),
        t.others.length || any ? el('div', { class: 'card lines' }, kinds.map(row)) : null,
        any ? el('div', { class: 'row' }, button('Use one model for everything', () => give(kinds, null, 'Your main model does everything again.', 't-copy'), { class: 'quiet', fid: 't-off' })) : null,
        run ? el('div', { class: 'card' }, el('p', null, el('strong', null, run.waiting ? 'The check is waiting: ' : 'Checking ', bdi(title(run.model)))), el('progress', { max: run.of, value: run.done, 'aria-label': 'Short check of another model' }), el('p', { class: 'muted' }, run.waiting ? 'Your own work goes first. The check carries on by itself.' : run.done + ' of ' + run.of + ' tasks. You can leave this screen.'),
          button('Stop the check', async () => { await act('scores', '/api/scores-stop', {}, 'Stopped.'); await loadTeam('t-more'); }, { class: 'quiet', fid: 't-stop' })) : null,
        checkable.length ? el('details', { class: 'more', open: tryMore, on: { toggle: (e) => { tryMore = e.target.open; } } }, el('summary', { 'data-fid': 't-more' }, 'Find out what your other models are good at'),
          el('p', { class: 'muted' }, 'The short check gives a model 100 small made-up tasks. None of your files are used. Halfdoor suggests a model here only when it does clearly better than your main one, so check your main model too.'),
          el('div', { class: 'card lines' }, checkable.map((o) => el('div', { class: 'line set' }, el('span', { class: 'grow' }, el('strong', null, bdi(title(o.model))), el('span', { class: 'muted' }, o.checked ? 'Right out of 100: ' + o.scores.map((k) => WORK[k.kind][0].toLowerCase() + ' ' + Math.round(k.right * 100)).join(', ') : 'Not checked yet' + (o.minutes ? '. It usually takes ' + spell(o.minutes) : '')), o.failed === undefined ? null : el('span', { class: 'hint warn' }, 'The last check did not finish. ', safe(o.failed))),
            run || (scores && scores.check && scores.check.state === 'running') ? null : button(o.checked ? 'Check again' : 'Check it', async () => { await act('scores', '/api/scores-check', { name: o.model }, 'The check has started.'); await loadTeam('t-stop'); }, { fid: 't-check' + o.model }))))) : null);
    }
    async function loadTeam(fid) {
      clearTimeout(teamTimer);
      const gen = generation, mine = ++teamSeq, r = await ask('GET', '/api/team');
      if (gen !== generation || mine !== teamSeq) return;
      if (r.data) team = r.data.team;
      if (page === 'models' && tab === 'settings') { paint(fid); if (team && team.check) teamTimer = setTimeout(loadTeam, 3000); }
    }
    async function loadScores(fid) {
      clearTimeout(scoreTimer);
      const gen = generation, mine = ++scoreSeq, r = await ask('GET', '/api/scores');
      if (gen !== generation || mine !== scoreSeq) return;
      if (r.data) scores = r.data.scores || null;
      if (page === 'models' && tab === 'settings') { const had = document.activeElement && document.activeElement.getAttribute('data-fid'); paint(fid || (had === 's-stop' && !(scores && scores.check && scores.check.state === 'running') ? 's-run' : undefined)); if (scores && scores.check && scores.check.state === 'running') scoreTimer = setTimeout(loadScores, 2000); }
    }
    /** A model on another computer in the person's home: look, choose, then say yes. */
    function farPart() {
      const f = far, o = state.other_computer, redo = (fid) => { view.list.dataset.m = ''; paint(fid); };
      const title = el('h3', { class: 'day' }, 'On another computer at home');
      if (o && o.agreed) return el('section', null, title, el('div', { class: 'card lines' }, line2(o.model, 'At ' + plain(o.address) + (o.encrypted ? ', encrypted' : ', not encrypted'), button('Stop using it', async () => { await choose('/api/other-stop', {}, 'Your files are read on this computer again.'); }, { fid: 'far-stop' }))));
      const look = async () => { if (f.busy || !f.typed.trim()) return; Object.assign(f, { busy: true, error: '', found: null, sure: false }); redo(); const r = await ask('POST', '/api/other-look', { address: f.typed }); f.busy = false; f.found = r.data || null; f.model = r.data ? r.data.models[0] : ''; f.error = r.error || ''; redo(r.data ? 'far-model' : 'far-at'); };
      const at = el('input', { type: 'text', 'data-fid': 'far-at', 'aria-label': 'Address of the other computer', placeholder: 'Such as 192.168.1.20', autocomplete: 'off', spellcheck: 'false', maxlength: '200', on: { input: () => { f.typed = at.value; }, keydown: (e) => { if (e.key === 'Enter') look(); } } });
      at.value = f.typed;
      const pick = f.found && el('select', { 'data-fid': 'far-model', 'aria-label': 'Model on that computer', on: { change: () => { f.model = pick.value; } } }, f.found.models.map((m) => option(m, m)));
      if (pick) pick.value = f.model;
      return el('section', null, title, el('div', { class: 'card' },
        el('p', null, 'If you have a stronger computer at home, it can do the reading. Your files then leave this computer and travel over your home network. Most people don\u2019t need this.'),
        el('details', f.typed || f.found ? { open: true } : null, el('summary', null, 'Set this up'),
          el('p', null, 'On the other computer, allow the model app to be used from your network. In LM Studio this is \u201cServe on Local Network\u201d, and Ollama has the same choice in its settings. Any device on your network can then use that model.'),
          el('div', { class: 'row tools' }, at, button(f.busy ? 'Looking\u2026' : 'Look for it', look, { fid: 'far-look' })),
          f.error ? el('p', { class: 'box bad', role: 'alert' }, safe(f.error)) : null,
          f.found && !f.sure ? el('div', { class: 'row tools' }, pick, button('Use this model\u2026', () => { f.sure = true; redo('back'); }, { fid: 'far-use' })) : null,
          f.found && f.sure ? yesNo('Confirm reading on another computer', el('strong', null, 'Read your files on ', bdi(f.found.address), '?'), [
            'The full text of your private files, before anything is hidden, will go to that computer. ' + (f.found.encrypted ? 'The connection is encrypted.' : 'The connection is not encrypted, so someone else on your network, or who controls your router, could read it.'),
            'Its model app may keep a copy, which anyone who uses that computer may see and Halfdoor can\u2019t delete. Use only a computer and a network you trust, never shared or public Wi-Fi.', 'Mail is not read there. It waits until you read on this computer again.', 'Claude still gets only what you allow. A notice stays on every screen until you hide it.'],
            'Yes, use that computer', async () => { const done = await act('model', '/api/other-use', { origin: f.found.origin, name: f.model, confirm: true }, 'That computer reads your files from now on.'); if (done) far = { typed: '', found: null, model: '', error: '', busy: false, sure: false }; else f.sure = false; await loadModels(); redo(); }, () => { f.sure = false; redo('far-use'); }) : null)));
    }
    const line2 = (name, text, side) => el('div', { class: 'line set' }, el('span', { class: 'grow' }, el('strong', null, bdi(name)), el('span', { class: 'muted' }, text)), side);
    async function loadModels() {
      clearTimeout(timer);
      const gen = generation, mine = ++seq;
      trouble = '';
      const r = await ask('GET', '/api/settings?models=1');
      if (gen !== generation || mine !== seq) return;
      const before = models && models.download;
      if (r.data) { models = r.data.models || null; if (!models) trouble = 'Models can\u2019t be chosen here.'; } else trouble = r.error || 'The models could not be listed.';
      if (page !== 'models' || tab !== 'settings') return;
      paint();
      const d = models && models.download;
      if (d && d.state === 'running') timer = setTimeout(loadModels, 2000);
      // A finished download can change which model does what, so those parts are asked for again.
      else if (d && before && before.state === 'running') { loadScores(); loadTeam(); }
    }

    /* Pausing is in each folder, so this only leads there. */
    const pausePage = () => { const list = secret(); return [el('p', { class: 'lead' }, 'Claude then gets everything from that folder, with nothing hidden or held. Use it at your own risk. Choose the folder, then \u201cAdvanced\u201d.'),
      el('div', { class: 'card lines' }, list.length ? list.map((f) => button([el('span', { class: 'grow' }, el('strong', null, bdi(folderName(f))), el('span', { class: 'muted' }, LEVEL_ROW[f.level])), icon('M9 6l6 6-6 6')], () => openFolder(f), { class: 'line set', needs: '', fid: 'p-' + f.source })) : el('p', { class: 'line muted' }, 'You have no private folders yet.'))]; };

    /* Drawing */
    function paint(fid) {
      if (!view || !state || tab !== 'settings') return;
      const up = PARENT[page];
      for (const [name, node] of Object.entries(view.fixed)) node.hidden = name !== page;
      setText(view.title, TITLE[page]);
      view.back.hidden = !up;
      if (up) setText(view.back.lastChild, TITLE[up]);
      view.lead.hidden = !LEAD[page]; setText(view.lead, LEAD[page] || '');
      view.find.hidden = page !== 'advanced';
      view.foot.hidden = page !== 'main' && page !== 'advanced';
      if (!data && (page === 'main' || page === 'advanced')) { swap(view.list, [el('p', { class: 'muted' }, trouble || 'Loading\u2026')]); return; }
      if (page === 'main' || page === 'advanced') {
        // A list that is open would close if it were drawn again.
        const sig = JSON.stringify([page, words, asking, loosen, !!state.other_computer, state.model_saves, data, rule, checks(), state.everywhere.length, state.model, state.app, state.folders.map((f) => [f.level, f.bypass_ends_at])]);
        if (!fid && view.list.dataset.v === sig) return;
        view.list.dataset.v = sig;
        const all = rows(), find = page === 'advanced' ? words.trim().toLowerCase() : '';
        const hits = find && [...all.main, ...all.advanced].flatMap(([, l]) => l).filter((r) => r && r[0] !== 'advanced' && r[0] !== 'parallel' && find.split(/\s+/).every((w) => (r[4] + ' ' + r[2] + ' ' + r[5]).toLowerCase().includes(w)));
        swap(view.list, find ? [loosen ? looseBox() : null, hits.length ? group(['', hits]) : el('div', { class: 'card' }, el('p', null, 'No setting has these words.'))] : [all[page].map((g) => [group(g), loosen && g[1].some((r) => r && r[0] === loosen.kind) ? looseBox() : null]), asking && page === 'advanced' ? resetBox() : null], fid);
        if (fid) view.list.querySelector('[data-fid="' + fid + '"]')?.scrollIntoView({ block: 'nearest' });
        return;
      }
      view.list.dataset.v = '';
      if (page === 'models') { const sig = JSON.stringify([models, scores, team, trouble, state.other_computer || null]); if (fid || view.list.dataset.m !== sig || !view.list.childElementCount) { view.list.dataset.m = sig; swap(view.list, modelsPage(), fid); } return; }
      delete view.list.dataset.m;
      if (page === 'pause') { const sig = JSON.stringify(secret().map((f) => [f.source, f.level])); if (view.list.dataset.p !== sig) { view.list.dataset.p = sig; swap(view.list, pausePage()); } return; }
      view.list.replaceChildren();
    }
    /** To one of its pages. `quiet` when the tab is about to be shown anyway. */
    function open(to, quiet) {
      const from = page;
      page = to; asking = false; loosen = null; words = view.find.value = '';
      delete view.list.dataset.p; delete view.list.dataset.m; view.list.dataset.v = '';
      if (quiet) return;
      shown();
      window.scrollTo(0, 0);
      const back = PARENT[from] === to && view.list.querySelector('[data-fid="to-' + { checking: 'level', hiding: 'hide', models: 'model' }[from] + '"],[data-fid="to-' + from + '"]');
      (back || view.title).focus({ preventScroll: !back });
    }
    async function load() {
      const gen = generation, r = await ask('GET', '/api/settings');
      if (gen !== generation) return;
      if (r.data) { data = r.data; trouble = ''; } else trouble = r.error || 'The settings could not be loaded.';
      dress(); paint(); if (state) home.draw();
      clearTimeout(steerTimer);
      if (data && data.steer && data.steer.state === 'downloading' && page === 'advanced' && tab === 'settings') steerTimer = setTimeout(load, 2000);
    }
    let steerTimer = 0;
    let worn = '', pinned = false;
    /** Colors and the window, as chosen. */
    function dress() {
      if (!data) return;
      const { look, front } = data.choices, pin = front && !!state && flow.left() > 0;
      if (look !== worn) { worn = look; if (look === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = look; shell.tell('look ' + look); }
      if (pin !== pinned) { pinned = pin; shell.tell('pin ' + (pin ? 1 : 0)); }
    }
    function shown() {
      load();
      if (page === 'main') ask('GET', '/api/records').then((r) => { if (r.data) { rule = r.data.rule; paint(); } });
      if (page === 'models') { loadModels(); loadScores(); loadTeam(); }
      if (page === 'guard') loadGuard();
      if (page === 'keeps') keepsPart.shown();
      paint();
    }
    return {
      build(u) {
        u.overall = el('section', { class: 'card' }); u.everywhere = el('section', { class: 'card' }); u.wishes = el('section', { class: 'card' }); u.guard = el('section', { class: 'card' }); u.appCard = el('section', { class: 'card' });
        u.kept = el('p');
        u.forget = el('section', { class: 'card', hidden: true }, el('h3', null, 'Real names behind the labels'), u.kept, el('div', { class: 'row' }, button('Forget them now', () => act('forget', '/api/forget-names', {}, 'Forgotten. Drafts that were waiting are gone too.'))));
        const fixed = {
          checking: u.overall,
          hiding: el('div', null, el('div', { class: 'card where' },
            el('div', null, el('strong', null, 'Stays on this computer'), u.stays = el('p')),
            el('div', null, el('strong', null, 'Goes to Claude'), el('p', null, 'Answers you send, and answers your choices let through. Nothing else from your private folders.'))), u.everywhere, el('section', { class: 'card' }, el('h3', null, 'Kinds of detail'), el('p', null, 'Each folder has its own list, so a folder of recipes can hide less than one of contracts. Names, addresses, numbers and health details are hidden to begin with.'), el('div', { class: 'row' }, button('Choose a folder', () => showTab('folders'), { needs: '' }))), u.forget),
          guard: u.guard, wishes: u.wishes, app: u.appCard, keeps: keepsPart.build(u) };
        view = { fixed, title: el('h2', { tabindex: '-1' }), lead: el('p', { class: 'lead muted' }), list: el('div'), back: button([el('span', { 'aria-hidden': 'true' }, '\u2039 '), el('span')], () => open(PARENT[page]), { class: 'quiet back', needs: '' }),
          find: el('input', { type: 'text', class: 'find', placeholder: 'Find a setting', 'aria-label': 'Find a setting', autocomplete: 'off', spellcheck: 'false', on: { input: () => { words = view.find.value; paint(); } } }),
          foot: el('p', { class: 'muted' }, 'Only you can change these, not Claude. If you let Claude control your screen or browser it could press these buttons too, so close this window first.') };
        data = models = rule = scores = team = null; page = 'main'; worn = ''; pinned = false;
        u.panels.settings.append(view.back, view.title, view.lead, view.find, ...Object.values(fixed), view.list, view.foot);
        load();
      },
      go: open, shown, save, reload: load,
      draw() { setText(ui.stays, state.other_computer ? 'Your files and the real names behind the labels. While your other computer does the reading, the text of files you use also goes there.' : 'Your files, the real names behind the labels, and the model that reads them.'); renderOverall(); dress(); paint(); },
      /** Nothing until it is known, so Home is not drawn twice. */
      chosen: () => (data ? data.choices : trouble ? DEFAULTS : null)
    };
  })();
