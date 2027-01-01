/**
 * `halfdoor review --here`: the person approves in their own terminal. Everything private is drawn on
 * the terminal's second screen, which leaves nothing behind when it closes. The normal screen, which
 * stays in the scrollback, gets only our own sentences and counts.
 */
import { createHash, randomBytes } from 'node:crypto';
import { writeSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { LwError } from '../contract/index.ts';
import type { Client } from '../daemon/client.ts';
import type { PageSource, TerminalState } from '../private/types.ts';
import { arrived, begin, keyOf, press, shown } from './keys.ts';
import type { Todo } from './keys.ts';
import { document, forget, itemsOf, layout } from './layout.ts';
import type { Frame, Size } from './layout.ts';
import { paint } from './text.ts';

/** Set by Claude Code in the commands it runs. Not CLAUDE_CODE_SSE_PORT: its editor extension sets that in the person's own terminals too. */
const CLAUDE = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_SESSION_ID'];
/** Anything running as the person can ask these to hand over what is on the screen, or they write it to a file. */
const COPIED: [string, string][] = [['TMUX', 'tmux'], ['STY', 'screen'], ['ZELLIJ', 'Zellij'], ['SCRIPT', 'script'], ['ASCIINEMA_REC', 'asciinema'], ['ASCIINEMA_SESSION', 'asciinema']];
/** These have no second screen, so private text would stay in view and in the scrollback. */
const NO_SECOND_SCREEN = /^(?:dumb|linux|unknown|ansi|cons\d+.*|vt\d+.*)?$/;

/** Why this is no place to show private text. Undefined when nothing speaks against it. This stops accidents. What stops a program is the question in the window. */
export function unfit(env: NodeJS.ProcessEnv, tty: boolean, platform = process.platform): string | undefined {
  if (CLAUDE.some(k => env[k])) return 'This was started by Claude Code, which could read what it shows. Open a terminal window yourself and run it there, or use the Halfdoor window.';
  if (!tty) return 'Only you can review answers. Open a terminal window and run this command there yourself.';
  const by = COPIED.find(([k]) => env[k]);
  if (by) return `This terminal runs inside ${by[1]}, which lets other programs read or keep what is on the screen. Run this in a plain terminal window, or use the Halfdoor window.`;
  if (platform !== 'win32' && NO_SECOND_SCREEN.test(env.TERM ?? '')) return 'This kind of terminal would leave private text on the screen afterwards. Use the Halfdoor window instead.';
  return undefined;
}

class Lost extends Error {}
/** Talks to the helper on this computer. Has its own agent, so that no proxy setting can send private text elsewhere. */
function connect(port: number, token: string) {
  const agent = new Agent(), self = `127.0.0.1:${port}`;
  return <T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> => new Promise((done, fail) => {
    const req = request({
      host: '127.0.0.1', port, method, path, agent, timeout: 10_000,
      headers: { host: self, 'x-lw-token': token, ...(method === 'POST' && { origin: `http://${self}`, 'content-type': 'application/json' }) },
    }, res => {
      const parts: Buffer[] = [];
      res.on('data', d => parts.push(d)).on('error', fail).on('end', () => {
        if (res.statusCode === 401) return fail(new Lost());
        try {
          const v = JSON.parse(Buffer.concat(parts).toString('utf8'));
          if (res.statusCode === 200) done(v); else fail(new LwError(v.error.code, v.error.message));
        } catch (e) { fail(e) }
      });
    });
    req.on('timeout', () => req.destroy(new Error('slow'))).on('error', fail);
    req.end(body && JSON.stringify(body));
  });
}
type Call = ReturnType<typeof connect>;

const say = (text: string) => process.stdout.write(`${text}\n`);

/** Asks in the window and waits. Returns nothing when the person said no or nobody answered. */
async function pair(client: Client): Promise<Call | undefined> {
  // Only the hash leaves now. Another program may see the request, and could not collect the answer.
  const secret = randomBytes(32).toString('base64url'), asked = await client.pairTerminal({ hash: createHash('sha256').update(secret).digest('hex') });
  const mine = { id: asked.id, secret };
  const give = () => { void client.cancelTerminal(mine).catch(() => {}).finally(() => process.exit(130)) };
  process.on('SIGINT', give).on('SIGTERM', give).on('SIGHUP', give);
  try {
    say(`The Halfdoor window asks if this terminal may show your answers.\n\n  Your number is ${asked.number}\n\nIf the window shows the same number, press "Yes, use the terminal" there.\nWaiting for you. Press Ctrl-C to cancel.`);
    for (;;) {
      await sleep(400);
      const c = await client.claimTerminal(mine);
      if (c.state === 'allowed') return connect(c.port, c.token);
      if (c.state === 'denied') { say('\nYou said no, so nothing is shown here.'); return undefined }
      if (c.state === 'gone') { say('\nNobody answered in time, so nothing is shown here. Run the command again to ask once more.'); return undefined }
    }
  } finally { process.off('SIGINT', give).off('SIGTERM', give).off('SIGHUP', give) }
}

const count = (n: number, one: string, many: string) => n === 1 ? `1 ${one}` : `${n} ${many}`;
type Ending = 'done' | 'quit' | 'lost' | 'broken';
export function ending(e: Ending, n: { approved: number; rejected: number; left: number; elsewhere: number }): string {
  const tally = [n.approved && `${n.approved} sent`, n.rejected && `${n.rejected} not sent`].filter(Boolean).join(', ');
  const title = e === 'lost' ? 'This terminal was disconnected, so it shows nothing more.' : e === 'broken' ? 'Something went wrong, so the review here ended.'
    : e === 'quit' ? 'Review closed.' : n.approved ? 'Done. Go back to Claude to see the answer.' : n.rejected ? 'Done. Go back to Claude to carry on.' : 'Nothing is waiting for you.';
  return [title, tally && `${tally}.`, n.left && `${count(n.left, 'answer still waits', 'answers still wait')} for you. Nothing is sent until you decide.`,
    n.elsewhere && `${count(n.elsewhere, 'more thing waits', 'more things wait')} in the Halfdoor window.`].filter(Boolean).join('\n');
}

const ENTER = '\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[H\x1b[J';
/** Empties the second screen before leaving it. Not with \x1b[2J, which some terminals answer by saving the screen to the scrollback. */
const LEAVE = '\x1b[0m\x1b[H\x1b[J\x1b[?7h\x1b[?25h\x1b[?1049l';

/** The screen itself. Resolves once it is closed and the normal screen is back. */
function screen(call: Call, client: Client): Promise<string> {
  const { stdin, stdout } = process, color = !process.env.NO_COLOR;
  let ui = begin(), frame: Frame, source: { key: string; is: PageSource | string } | undefined;
  let elsewhere = 0, offset = 0, used = false, misses = 0, looks = 0, approved = 0, rejected = 0, open = false, over = false, timer: NodeJS.Timeout | undefined;
  /** The last answer decided here, which stays in the list until the next look, and a decision that is on its way. */
  let decided: string | undefined, sending: Promise<unknown> | undefined;
  const size = (): Size => ({ cols: stdout.columns || 80, rows: stdout.rows || 24 });
  let finish!: (text: string) => void;
  const closed = new Promise<string>(done => { finish = done });

  /** Safe to call at any time and more than once. Written at once, because the process may be about to end. */
  const restore = () => {
    if (!open) return;
    open = false;
    for (let i = 0, rest = LEAVE; rest && i < 50; i++) try { rest = rest.slice(writeSync(stdout.fd, rest)) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') break }
    try { stdin.setRawMode(false) } catch { /* the terminal is gone */ }
  };
  const end = (e: Ending, code?: number) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    stdin.off('data', typed).pause(); stdout.off('resize', draw);
    const items = ui.items, text = () => ending(e, { approved, rejected, left: items.filter(i => i.key !== decided).length, elsewhere });
    ui = begin(); source = undefined; forget();
    restore();
    for (const s of STOPS) process.off(s, stopped);
    process.off('uncaughtException', broke).off('unhandledRejection', broke).off('exit', restore);
    const leave = () => { if (code !== undefined) { say(text()); process.exit(code) } finish(text()) };
    // Its token ends now and not in 15 minutes.
    void Promise.race([Promise.resolve(sending).catch(() => {}).then(() => call('POST', '/api/terminal-bye', {})), sleep(500)]).then(leave, leave);
  };
  const STOPS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT', 'SIGTSTP'] as const;
  const stopped = (s: NodeJS.Signals) => end('quit', s === 'SIGTSTP' ? undefined : 130);
  /** The message may hold words from an answer, so it is not shown. */
  const broke = () => end('broken', 1);

  function draw() {
    if (over) return;
    const at = size(), is = source && source.key === ui.item?.key ? source.is : undefined;
    const view = () => ({ mode: ui.mode, at: ui.at, seen: ui.seen, notice: ui.notice, n: ui.items.findIndex(i => i.key === ui.item?.key) + 1, of: ui.items.length, elsewhere, now: Date.now() + offset, ...(is !== undefined && { source: is }) });
    frame = layout(ui.item, at, view());
    const before = ui.seen;
    ui = shown(ui, frame);
    if (ui.seen !== before) frame = layout(ui.item, at, view()); // Approve is no longer faint.
    stdout.write(frame.lines.map((l, i) => `\x1b[${i + 1};1H${paint(l, color)}\x1b[K`).join(''));
  }

  async function look() {
    clearTimeout(timer);
    const turn = ++looks; // Only the newest counts: an older answer could bring back what was just decided.
    try {
      const s = await call<TerminalState>('GET', used ? '/api/state?used=1' : '/api/state');
      if (over || turn !== looks) return;
      used = false; misses = 0; elsewhere = s.elsewhere; offset = Date.parse(s.server_time) - Date.now() || 0;
      ui = arrived(ui, itemsOf(s), Date.now());
      if (!ui.items.length && !s.jobs.some(j => j.running)) return end('done');
      draw();
    } catch (e) {
      if (over || turn !== looks) return;
      if (e instanceof Lost || ++misses > 4) return end('lost');
      ui = { ...ui, notice: 'Not connected. Nothing is being sent from here.' };
      draw();
    }
    timer = setTimeout(look, 1500);
  }

  async function act(todo: Todo) {
    const i = ui.item;
    if (todo === 'quit') return end('quit');
    if (todo === 'window') return void await client.openApproval().catch(() => { ui = { ...ui, notice: 'The window could not be opened.' }; draw() });
    if (!i) return;
    if (todo === 'source') {
      let is: PageSource | string;
      try { is = await call<PageSource>('GET', `/api/source?item=${encodeURIComponent(i.key)}`) }
      catch (e) { if (e instanceof Lost) return end('lost'); is = `Your file could not be shown. ${e instanceof LwError ? e.message : ''}` }
      if (over || ui.item?.key !== i.key) return;
      source = { key: i.key, is };
      // Starts at the words the answer used.
      if (ui.mode === 'compare') ui = { ...ui, at: document(i, size().cols - 2, { mode: 'compare', source: is, now: Date.now() + offset }).first };
      return draw();
    }
    let notice = '';
    try {
      // The hash of what was drawn, so text that changed since can't go out.
      await (sending = todo === 'approve' ? call('POST', '/api/approve', { items: [{ key: i.key, hash: i.hash }] }) : call('POST', '/api/reject', { key: i.key }));
      decided = i.key;
      if (todo === 'approve') { approved++; notice = 'Sent to Claude.' } else { rejected++; notice = 'Not sent.' }
    } catch (e) {
      if (e instanceof Lost) return end('lost');
      notice = e instanceof LwError ? e.message : 'Not connected. Check the list before you try again.';
    }
    ui = { ...ui, busy: false, notice };
    await look();
  }

  function typed(data: Buffer | string) {
    const key = keyOf(data.toString());
    if (!key || over || !frame) return;
    used = true;
    const r = press(ui, key, Date.now(), frame);
    ui = r.ui;
    if (r.todo) void act(r.todo).catch(broke);
    if (!over) draw();
  }

  for (const s of STOPS) process.on(s, stopped);
  process.on('uncaughtException', broke).on('unhandledRejection', broke).on('exit', restore);
  stdout.on('error', () => end('quit', 1));
  stdin.on('error', () => end('quit', 1)).on('end', () => end('quit', 1));
  open = true;
  stdin.setRawMode(true);
  writeSync(stdout.fd, ENTER);
  stdin.resume().on('data', typed);
  stdout.on('resize', draw);
  void look().catch(broke);
  return closed;
}

export async function reviewHere(client: Client): Promise<number> {
  const no = unfit(process.env, !!process.stdin.isTTY && !!process.stdout.isTTY);
  if (no) throw new LwError('needs_confirmation', no);
  const s = await client.floorStatus();
  if (s.stopped) { say('Everything is stopped, so nothing is waiting for you.'); return 0 }
  // Counts only. It saves the person a question when there is nothing to see.
  if (!s.jobs.some(j => j.mode === 'private' && ['queued', 'running', 'waiting_approval'].includes(j.status))) { say('Nothing is waiting for you.'); return 0 }
  const call = await pair(client);
  if (!call) return 1;
  say(await screen(call, client));
  return 0;
}
