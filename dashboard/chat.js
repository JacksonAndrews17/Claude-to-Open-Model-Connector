// The card in the chat: an MCP App. It gets counts from floor_status and nothing else, and says so little that it can stay in a conversation.

const CARD_BUSY = ['queued', 'running', 'waiting_approval'];
const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const CARD_SAYS = {
  done: 'I’ve finished reviewing in Halfdoor. Please carry on.',
  practice: 'Practice with the made-up letters',
  folder: 'Use Halfdoor to tell me what each letter in my folder asks for',
};

/**
 * What the card shows for a floor_status answer. `jobId` is the job this card belongs to, or null for the whole floor.
 * `unread` is how many released results Claude has not collected: null when not known.
 * @returns {{title: string, line: string, way: null | {files: number, workers: string[], reading: number, waiting: number, sent: number, asleep: boolean}, acts: string[], live: boolean}}
 */
export function cardView(status, jobId, unread = null) {
  const jobs = jobId ? status.jobs.filter(j => j.job_id === jobId) : status.jobs, busy = jobs.filter(j => CARD_BUSY.includes(j.status));
  const last = jobs.at(-1), title = jobId || jobs.length === 1 ? last?.label ?? 'Halfdoor' : busy.length === 1 ? busy[0].label : 'Halfdoor';
  const sum = k => (busy.length ? busy : jobs.slice(-1)).reduce((n, j) => n + j.progress[k], 0);
  if (jobId && !last) return { title, line: 'This job is over and is no longer shown.', way: null, acts: [], live: false };
  if (!last) return { title, line: 'Ready. Your computer will do the reading, and you decide what Claude gets.', way: null, acts: ['practice', 'folder'], live: false };
  const units = sum('units'), done = sum('done'), failed = sum('failed'), waiting = sum('waiting_approval'), withheld = sum('withheld'), reading = sum('running');
  const ready = Math.max(0, done - waiting - withheld), read = done + failed;
  const way = { files: sum('queued'), reading, waiting, sent: ready,
    workers: status.workers.filter(w => w.state !== 'idle' && w.state !== 'offline' && jobs.some(j => j.job_id === w.job_id)).slice(0, 3).map(w => w.role ?? 'reader'), asleep: !status.model.online };
  const on = { title, way, live: true }, over = { title, way: null, live: false };
  if (status.stopped && busy.length) return { ...over, line: 'You stopped everything. Nothing more is read or sent.', acts: [] };
  if (busy.length) {
    const left = read < units;
    if (waiting) return { ...on, line: `${some(waiting, 'answer is', 'answers are')} waiting for you. Claude can’t see ${waiting === 1 ? 'it' : 'them'} yet.${left ? ` ${read} of ${some(units, 'file')} read so far.` : ''}`, acts: ['review', 'floor'] };
    if (!status.model.online && status.model.name === 'no-model-chosen') return { ...on, line: 'No model chosen yet. Ask Claude to set up Halfdoor.', acts: ['floor'] };
    if (!status.model.online) return { ...on, line: 'On hold. The model on your computer is not running. Open Ollama or LM Studio and it carries on.', acts: ['floor'] };
    return { ...on, line: read ? `${read} of ${some(units, 'file')} read.` : `Your computer is starting on ${some(units, 'file')}.`, acts: ['floor'] };
  }
  const bits = [withheld && `${some(withheld, 'answer was', 'answers were')} not sent.`, failed && `${some(failed, 'file')} could not be read.`].filter(Boolean).join(' ');
  if (last.status === 'cancelled') return { ...over, line: `Cancelled. ${bits}`.trim(), acts: [] };
  if (last.status === 'failed') return { ...over, line: 'This did not work. Ask Claude what went wrong.', acts: [] };
  const sent = !ready ? 'No answers went to Claude.' : unread === 0 ? `Claude has ${some(ready, 'answer')}.` : `${some(ready, 'answer')} can go to Claude.`;
  return { ...over, line: `Done. ${sent} ${bits}`.trim(), acts: jobId && unread ? ['tell'] : [], live: jobId !== null && unread !== 0 && ready > 0 };
}

/** Released results Claude has not collected yet, from this job's events. */
export function cardUnread(events, jobId, ready) {
  return Math.max(0, ready - events.filter(e => e.type === 'claude.received' && e.job_id === jobId).reduce((n, e) => n + e.items, 0));
}

/** Talks to the chat app around the page, as the MCP Apps specification (2026-01-26) says. */
export function hostLink(win, on) {
  const open = new Map();
  let id = 0;
  const post = m => win.parent.postMessage({ jsonrpc: '2.0', ...m }, '*');
  win.addEventListener('message', e => {
    const m = e.data;
    if (e.source !== win.parent || m?.jsonrpc !== '2.0') return;
    if (m.method === undefined) {
      const ask = open.get(m.id);
      open.delete(m.id);
      if (ask) m.error ? ask.no(Object.assign(new Error(m.error.message ?? 'refused'), { code: m.error.code })) : ask.yes(m.result);
    } else if (m.id !== undefined) {
      if (m.method === 'ui/resource-teardown') on.end?.();
      post(['ui/resource-teardown', 'ping'].includes(m.method) ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: 'Not supported' } });
    } else on[m.method.replace('ui/notifications/', '')]?.(m.params ?? {});
  });
  const ask = (method, params = {}) => new Promise((yes, no) => { const n = ++id; open.set(n, { yes, no }); post({ id: n, method, params }); });
  return {
    ask, tell: (method, params = {}) => post({ method, params }),
    async tool(name, args = {}) {
      const r = await ask('tools/call', { name, arguments: args });
      if (r.isError) throw new Error('tool_error');
      return r.structuredContent ?? JSON.parse(r.content.find(c => c.type === 'text').text);
    },
  };
}
