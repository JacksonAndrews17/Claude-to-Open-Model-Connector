  /* ---------- after a job: what happened, and doing it again ---------- */

  const HID = { name: ['name', 'names'], organisation: ['company name', 'company names'], address: ['address', 'addresses'], email: ['email address', 'email addresses'], phone: ['phone number', 'phone numbers'], account: ['account number', 'account numbers'],
    id: ['ID number', 'ID numbers'], number: ['number', 'numbers'], link: ['link', 'links'], health: ['health detail', 'health details'], code: ['code', 'codes'], date: ['date', 'dates'], amount: ['amount', 'amounts'] };
  const count = (n, one, more) => number(n) + ' ' + (n === 1 ? one : more);
  const andList = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));

  /** Three lines: read, hidden, sent. Counts only. */
  function sumLines(s) {
    const open = s.mode === 'open', other = Object.entries(s.hidden).filter(([k]) => !HID[k]).reduce((n, [, v]) => n + v, 0);
    const hid = Object.entries(s.hidden).filter(([k]) => HID[k]).sort((a, b) => b[1] - a[1]).map(([k, n]) => count(n, ...HID[k]));
    if (other) hid.push(count(other, 'other detail', 'other details'));
    const sent = s.sent + s.alone;
    return [
      ['Read privately', count(s.read, 'answer', 'answers') + ' written by your own model' + (s.failed ? '. ' + count(s.failed, 'file', 'files') + ' gave no answer' : '')],
      ['Hidden', open ? 'Nothing, because this is an open folder' : hid.length ? andList(hid) : 'Nothing was found to hide in what was sent'],
      ['Sent to Claude', open ? 'Everything, because this is an open folder' : (sent ? count(sent, 'answer', 'answers') : 'Nothing') + (s.alone ? ', ' + number(s.alone) + ' without you reading ' + (s.alone === 1 ? 'it' : 'them') : '') + (s.edited ? ', ' + number(s.edited) + ' changed by you first' : '') + (s.kept ? '. ' + number(s.kept) + ' not sent' : '')]];
  }
  const sumList = (s) => el('ul', { class: 'sums' }, sumLines(s).map(([k, v]) => el('li', null, el('strong', null, k + ': '), v, '.')));
  async function summaryOf(job) { const r = await ask('GET', '/api/summary?' + new URLSearchParams({ job })); return r.data && r.data.summary; }

  /** Under "Done". With several jobs, each has its name above it. */
  async function showSums(node, jobs) {
    const all = (await Promise.all(jobs.slice(-3).map(summaryOf))).filter(Boolean);
    if (node.isConnected && all.length) node.replaceChildren(...all.map((s) => el('div', { class: 'card' }, all.length > 1 ? el('h3', null, bdi(s.label)) : null, sumList(s))));
  }

  /** In an opened row of the history. The sentence holds only what Claude already knows: its own name for the job and the folder. */
  function jobTools(h) {
    const sums = el('div'), b = button('Do this again', () => {
      const text = 'Use Halfdoor to do \u201c' + plain(h.label || 'the last job').replace(/\s+/g, ' ').slice(0, 200) + '\u201d again' + (h.source ? ', in the folder that Halfdoor calls \u201c' + h.source + '\u201d' : '') + '.';
      navigator.clipboard.writeText(text).then(() => say('Copied. Paste it into your chat with Claude.', true), () => say('Copying did not work. Ask Claude: ' + text, true));
    }, { needs: '' });
    summaryOf(h.job_id).then((s) => { if (s) sums.append(sumList(s)); });
    return el('div', null, sums, el('div', { class: 'row' }, b));
  }
