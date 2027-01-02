import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createCore } from '../src/core/core.ts';
import { createClient } from '../src/daemon/client.ts';
import { socketPathFor, VERSION } from '../src/daemon/paths.ts';
import { runDaemon } from '../src/daemon/server.ts';
import { arrived, begin, keyOf, press, SETTLE_MS, shown } from '../src/terminal/keys.ts';
import { layout, MIN } from '../src/terminal/layout.ts';
import type { Item, View } from '../src/terminal/layout.ts';
import { ending, unfit } from '../src/terminal/review.ts';
import { bare, paint, visible, width } from '../src/terminal/text.ts';
import { job, me, setup } from './helpers.ts';
import { call, office, onDisk, redactorModel, signIn, sortPhrases } from './private-helpers.ts';

const SECRET = 'Zanzibarova', text = `Tenant: Mira ${SECRET}. Rent is due monthly.`;
const facts = { answer: { items: [{ fact: `${SECRET} pays monthly` }] }, source_text: text, model: redactorModel([`Mira ${SECRET}`]) };
const hashOf = (s: string) => createHash('sha256').update(s).digest('hex');
const mine = () => { const secret = randomBytes(32).toString('base64url'); return { secret, hash: hashOf(secret) } };
const make = async (t: TestContext) => { const x = await office({ level: 'ask_every' }); t.after(() => x.close()); return x };

/** A page that is signed in, and a terminal the person said yes to. */
async function paired(t: TestContext) {
  const o = await make(t), page = await signIn(o), { secret, hash } = mine(), { id } = o.page.terminal.ask(hash);
  assert.equal((await page.post('/api/terminal-allow', { id })).status, 200);
  const c = o.page.terminal.claim(id, secret);
  assert.ok(c.state === 'allowed');
  const head = { 'x-lw-token': c.token };
  return { o, page, id, secret, token: c.token, get: (p: string) => call(c.port, 'GET', p, undefined, head), post: (p: string, b: object) => call(c.port, 'POST', p, b, head) };
}

/* ---------- pairing ---------- */

test('only the terminal that asked can collect the token, only after a yes in the window, and only once', async t => {
  const o = await make(t), page = await signIn(o), { secret, hash } = mine(), { id, number } = o.page.terminal.ask(hash);
  assert.ok(number >= 10 && number < 100);
  const waiting = (await page.get('/api/state')).json.terminal;
  assert.deepEqual([waiting.id, waiting.number, Date.parse(waiting.until) - o.clock.t], [id, number, 120_000]);
  assert.deepEqual(o.page.terminal.claim(id, secret), { state: 'waiting' });
  assert.throws(() => o.page.terminal.ask(mine().hash), /already asking/);
  // Without the page's token nobody can say yes.
  assert.equal((await call(o.page.port, 'POST', '/api/terminal-allow', { id })).status, 401);
  assert.equal((await page.post('/api/terminal-allow', { id: 'another' })).status, 400);
  await page.post('/api/terminal-allow', { id });
  assert.equal((await page.get('/api/state')).json.terminal, undefined);
  for (const wrong of ['', hash, mine().secret]) assert.deepEqual(o.page.terminal.claim(id, wrong), { state: 'gone' });
  const got = o.page.terminal.claim(id, secret);
  assert.ok(got.state === 'allowed' && got.token !== page.token && got.port === o.page.port);
  assert.deepEqual(o.page.terminal.claim(id, secret), { state: 'gone' }, 'once');
  const after = (await page.get('/api/state'));
  assert.ok(after.json.terminal_on === true && !after.body.includes(got.token), 'the page is told there is one, not its token');
});

test('a request ends after two minutes, and after a no or no answer there is a pause', async t => {
  const o = await make(t), page = await signIn(o), a = mine(), first = o.page.terminal.ask(a.hash);
  o.clock.t += 120_000;
  assert.deepEqual(o.page.terminal.claim(first.id, a.secret), { state: 'gone' });
  assert.equal((await page.get('/api/state')).json.terminal, undefined);
  assert.equal((await page.post('/api/terminal-allow', { id: first.id })).status, 400);
  assert.throws(() => o.page.terminal.ask(a.hash), /moment ago/);
  o.clock.t += 60_000;
  const b = mine(), second = o.page.terminal.ask(b.hash);
  await page.post('/api/terminal-deny', { id: second.id });
  assert.deepEqual(o.page.terminal.claim(second.id, mine().secret), { state: 'gone' });
  assert.deepEqual(o.page.terminal.claim(second.id, b.secret), { state: 'denied' });
  assert.throws(() => o.page.terminal.ask(b.hash), /moment ago/);
  o.clock.t += 60_000;
  // Asking and giving up over and over is nagging too.
  for (let i = 0; i < 3; i++) o.page.terminal.cancel(o.page.terminal.ask(b.hash).id, b.secret);
  assert.throws(() => o.page.terminal.ask(b.hash), /moment ago/);
  o.clock.t += 600_000;
  const last = o.page.terminal.ask(b.hash);
  o.page.terminal.cancel(last.id, 'not the secret');
  assert.deepEqual(o.page.terminal.claim(last.id, b.secret), { state: 'waiting' }, 'nobody else can call it off');
  await page.post('/api/terminal-allow', { id: last.id });
  o.clock.t += 30_000;
  assert.deepEqual(o.page.terminal.claim(last.id, b.secret), { state: 'gone' }, 'a yes nobody collects runs out');
});

test('the terminal can read what waits and decide one at a time, and nothing else', async t => {
  const x = await paired(t), { o } = x;
  await o.submit(facts); await o.submit({ answer: { items: [{ days: 14 }] } });
  const s = (await x.get('/api/state')).json;
  assert.deepEqual(Object.keys(s).sort(), ['elsewhere', 'jobs', 'server_time']);
  assert.deepEqual(Object.keys(s.jobs[0]).sort(), ['items', 'job_id', 'label', 'running']);
  const [one, two] = s.jobs[0].items, pick = (i: any, hash = i.hash) => ({ items: [{ key: i.key, hash }] });
  assert.ok((await x.get(`/api/source?item=${encodeURIComponent(one.key)}`)).json.text.includes(SECRET));
  for (const p of ['received', 'record', 'records', 'places', 'browse', 'files', 'pick', 'chat', 'nonsense']) assert.equal((await x.get(`/api/${p}`)).status, 403, p);
  for (const p of ['approve-rest', 'edit', 'level', 'mode', 'privacy', 'preset', 'everywhere', 'folder-add', 'folder-remove', 'pick', 'copy-save', 'mail-draft', 'preview', 'stop', 'resume', 'bye', 'forget-names', 'terminal-allow', 'terminal-deny', 'terminal-off', 'mail-connect', 'records-delete', 'chat', 'chat-stop', 'chat-clear', 'wishes']) {
    assert.equal((await x.post(`/api/${p}`, { source: 'docs', level: 'auto', confirm: true, job_id: 'job_1', ...pick(one) })).status, 403, p);
  }
  assert.equal(o.levels.of('docs'), 'ask_every');
  assert.equal((await x.post('/api/approve', pick(one, 'old'))).status, 400);
  assert.equal((await x.post('/api/approve', { items: [...pick(one).items, ...pick(two).items] })).status, 400, 'one at a time');
  assert.deepEqual(o.desk.results('job_1'), []);
  assert.equal((await x.post('/api/approve', pick(one))).status, 200);
  assert.equal((await x.post('/api/reject', { key: two.key })).status, 200);
  assert.equal(o.desk.results('job_1').length, 1);
  assert.ok(!o.claudeSees().includes(SECRET) && !o.claudeSees().includes(x.token) && !onDisk(o.home, x.token));
  assert.equal((await x.page.get('/api/state')).status, 200, 'the window stays signed in');
});

test('the token dies on stop, disconnect, bye, a newer terminal and 15 idle minutes', async t => {
  const dead = async (end: (x: Awaited<ReturnType<typeof paired>>) => unknown, name: string) => {
    const x = await paired(t);
    assert.equal((await x.get('/api/state')).status, 200);
    await end(x);
    assert.equal((await x.get('/api/state')).status, 401, name);
    return x;
  };
  await dead(x => { x.o.desk.stop(); x.o.desk.resume() }, 'stop, even when it started again at once');
  await dead(x => x.page.post('/api/terminal-off', {}), 'disconnect');
  await dead(x => x.post('/api/terminal-bye', {}), 'bye');
  await dead(async x => {
    const b = mine(), { id } = x.o.page.terminal.ask(b.hash);
    assert.equal((await x.get('/api/state')).status, 200, 'asking alone changes nothing');
    await x.page.post('/api/terminal-allow', { id }); x.o.page.terminal.claim(id, b.secret);
  }, 'a newer one');
  await dead(async x => {
    x.o.clock.t += 14 * 60_000; assert.equal((await x.get('/api/state?used=1')).status, 200);
    x.o.clock.t += 14 * 60_000; assert.equal((await x.get('/api/state')).status, 200);
    x.o.clock.t += 60_000; // Looking for news by itself did not count as use.
  }, 'idle');
  const o = await make(t); o.desk.stop();
  assert.throws(() => o.page.terminal.ask(mine().hash), { code: 'floor_stopped' });
});

test('no window opens by itself while the person reviews in the terminal', async t => {
  const x = await paired(t), n = x.o.urls.length;
  await x.page.post('/api/bye', {});
  x.o.clock.t += 61_000; await x.get('/api/state');
  x.o.page.nudge();
  assert.equal(x.o.urls.length, n);
  x.o.clock.t += 11_000;
  x.o.page.nudge();
  assert.equal(x.o.urls.length, n + 1, 'the terminal went quiet');
});

/* ---------- where it may run ---------- */

test('it refuses to run without a person\'s own plain terminal', () => {
  const ok = { TERM: 'xterm-256color' };
  assert.equal(unfit(ok, true, 'linux'), undefined);
  assert.equal(unfit({ ...ok, CLAUDE_CODE_SSE_PORT: '1' }, true, 'linux'), undefined, 'the person\'s own terminal in an editor');
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) assert.match(unfit({ ...ok, [k]: '1' }, true)!, /started by Claude Code/);
  assert.match(unfit(ok, false)!, /Only you/);
  for (const k of ['TMUX', 'STY', 'SCRIPT']) assert.match(unfit({ ...ok, [k]: 'x' }, true)!, /other programs read/);
  for (const TERM of [undefined, 'dumb', 'linux']) assert.match(unfit({ TERM }, true, 'linux')!, /afterwards/);
  assert.equal(unfit({}, true, 'win32'), undefined);
});

/* ---------- the screen ---------- */

const item = (o: Partial<Item> = {}): Item => ({
  key: 'job_1/item_1', file: 'Lease.md', alias: 'file_001', text: 'Short.', hash: 'h1', structured: false, flags: [], hidden: [], left_visible: [], expires_at: '2027-01-10T15:00:00Z', label: 'Check', ...o,
});
const view = (o: Partial<View> = {}): View => ({ mode: 'answer', at: 0, seen: false, n: 1, of: 3, now: Date.parse('2027-01-10T14:00:00Z'), ...o });
const size = { cols: 80, rows: 24 }, read = (f: { lines: Parameters<typeof bare>[0][] }) => f.lines.map(bare).join('\n');

test('an answer reads as names and values, with what Claude gets set apart', () => {
  const f = layout(item({ structured: true, flags: ['private_detail', 'scanned'], hidden: [{ label: '[name 1]', value: 'Hana' }],
    text: JSON.stringify([{ tenant: '[name 1]', monthly_rent: 900, paid: true, note: '' }], null, 2) }), size, view());
  const s = read(f);
  for (const want of ['1 of 3 waiting', 'From Lease.md', '! Read from a scan', 'Claude will receive exactly this\n│ Tenant: [name 1]\n│ Monthly rent: 900\n│ Paid: Yes\n│ Note: (empty)', '1 private detail hidden', 'Expires in 60 minutes', 's send to Claude']) assert.ok(s.includes(want), `${want}\n${s}`);
  assert.ok(!s.includes('Hana') && !s.includes('{'));
  assert.ok(f.lines.map(l => paint(l, false)).join('').includes('\x1b[7m[name 1]\x1b[0m'), 'a label is in reverse, also without color');
  assert.match(read(layout(item({ hidden: [{ label: '[name 1]', value: 'Hana' }] }), size, view({ mode: 'hidden' }))), /\[name 1\] stands for Hana/);
  // A list that would lose something as plain lines is shown as it is.
  assert.match(read(layout(item({ structured: true, text: '[{"a":1,"a":2}]' }), size, view())), /│ \[\{"a":1,"a":2\}\]/);
});

test('nothing in a file, a name or an answer can command the terminal or hide itself', () => {
  const bad = 'a\x1b[2J\x1b]52;c;aGk=\x07b\u202ec\u200b\u200bd\x9b5i\re\x00';
  const i = item({ text: bad, file: bad, label: bad, hidden: [{ label: '[name 1]', value: bad }] });
  for (const v of [view(), view({ mode: 'hidden' }), view({ mode: 'compare', source: { text: bad, marks: [{ start: 0, end: 9, kind: 'private' }, { start: 4, end: 12, kind: 'quoted' }] } })]) {
    const s = read(layout(i, size, v));
    assert.doesNotMatch(s, /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202e\u200b]/);
    for (const c of ['U+001B', 'U+202E', 'U+200B x2', 'U+009B', 'U+000D']) assert.ok(s.replace(/\n│?\s*/g, '').includes(c) || s.includes(c), `${c}\n${s}`);
  }
  // Same characters as the page marks.
  const page = /UNSEEN = \/(.+)\/gu;/.exec(readFileSync(new URL('../pages/approval/10-blocks.js', import.meta.url), 'utf8'))![1]!, unseen = new RegExp(page, 'u');
  for (let c = 0; c < 0x30000; c++) {
    if (c === 9 || (c >= 0xd800 && c < 0xe000)) continue;
    const ch = String.fromCodePoint(c);
    if (unseen.test(ch) !== (visible(ch)[0]?.style === 'odd')) assert.fail(c.toString(16));
  }
});

test('every line fits, at any width, and no word is lost', () => {
  const words = Array.from({ length: 300 }, (_, i) => `w${i}`), i = item({ text: `${words.join(' ')}\n${'x'.repeat(200)}\n${'漢字'.repeat(40)} 👍👍`, flags: ['checker_failed', 'scanned'] });
  for (const cols of [40, 60, 61, 80, 200]) for (const rows of [MIN.rows, 24, 60]) {
    let at = 0, all = '', f;
    for (let n = 0; n < 500; n++) {
      f = layout(i, { cols, rows }, view({ at, notice: n % 2 ? 'Something to say.' : '', elsewhere: 2 }));
      assert.equal(f.lines.length, rows);
      for (const l of f.lines) assert.ok(width(bare(l)) <= cols, bare(l));
      all += `\n${f.lines.filter(l => l[0]?.style === 'edge').map(l => bare(l).slice(2)).join('\n')}`;
      if (f.at >= f.last) break;
      at = f.at + 1;
    }
    assert.ok(f!.end);
    const seen = new Set(all.split(/\s+/));
    for (const w of words) assert.ok(seen.has(w), `${w} at ${cols}x${rows}`);
  }
  const small = layout(i, { cols: 30, rows: 8 }, view());
  assert.ok(!small.end && !read(small).includes('w1') && read(small).includes('bigger'));
});

test('a long answer can be approved only once its end was on screen, and not by a repeated or pasted key', () => {
  const long = item({ text: 'line\n'.repeat(60) + 'end' }), next = item({ key: 'job_1/item_2', hash: 'h2' });
  const see = (u: ReturnType<typeof begin>) => layout(u.item, size, view({ mode: u.mode, at: u.at, seen: u.seen }));
  let ui = arrived(begin(), [long, next], 0), f = see(ui);
  const go = (k: Parameters<typeof press>[1], now: number) => { const r = press(ui, k, now, f); ui = r.ui; f = see(ui); ui = shown(ui, f); return r.todo };
  ui = shown(ui, f);
  assert.equal(go('s', 1000), undefined);
  assert.match(ui.notice, /end first/);
  for (let i = 0; !ui.seen; i++) { assert.ok(i < 20); go('space', 1000) }
  go('up', 1000);
  go('h', 1000); assert.equal(go('s', 1000), undefined, 'not while something else is on screen');
  go('h', 1000);
  assert.equal(go('s', 1000), 'approve');
  assert.equal(go('s', 1001), undefined, 'one decision at a time');
  ui = arrived({ ...ui, busy: false }, [next], 2000); f = see(ui); ui = shown(ui, f);
  assert.equal(ui.item, next);
  assert.equal(go('s', 2000 + SETTLE_MS - 1), undefined);
  assert.equal(go('s', 2000 + SETTLE_MS), 'approve');
  // Text that changed has to be read again.
  ui = arrived({ ...ui, busy: false }, [item({ ...next, text: 'Other.', hash: 'h3' })], 5000);
  assert.ok(!ui.seen && /just changed/.test(ui.notice) && ui.since === 5000);
  assert.deepEqual(['s', 'S', ' ', '\x1b[B', '\x03', 'sss', 'ns', '\x1b', 'x', '__proto__'].map(keyOf), ['s', 's', 'space', 'down', 'q', undefined, undefined, undefined, undefined, undefined]);
});

test('the last words on the normal screen are counts only', () => {
  const n = { approved: 2, rejected: 1, left: 0, elsewhere: 0 };
  assert.equal(ending('done', n), 'Done. Go back to Claude to see the answer.\n2 sent, 1 not sent.');
  assert.equal(ending('quit', { ...n, approved: 0, rejected: 0, left: 1 }), 'Review closed.\n1 answer still waits for you. Nothing is sent until you decide.');
});

/* ---------- the real thing ---------- */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
/** Runs a command in a real terminal of its own, 80 by 24, and passes everything through. */
const PTY = `
import fcntl, os, pty, select, struct, sys, termios
pid, fd = pty.fork()
if pid == 0:
    import time; time.sleep(0.2)
    os.execvp(sys.argv[1], sys.argv[1:])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
os.write(2, str(pid).encode() + b'\\n')
watch = [fd, 0]
while True:
    for r in select.select(watch, [], [])[0]:
        try: data = os.read(r, 65536)
        except OSError: data = b''
        if r == fd:
            if not data: sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) & 255)
            os.write(1, data)
        elif data: os.write(fd, data)
        else: watch.remove(0)
`;
const hasPty = process.platform !== 'win32' && spawnSync('python3', ['-c', 'import pty, os; os.waitstatus_to_exitcode']).status === 0;

test('in a real terminal: private text is only ever on the second screen, and the socket gives none of it away', { skip: !hasPty && 'needs python3' }, async t => {
  const files = Object.fromEntries([1, 2, 3, 4].map(n => [`Letter ${n} Fennimore.md`, `Client ${SECRET} number ${n}. Notice is 14 days.`]));
  const x = await setup({ files, mode: 'private', confirm: false, model: { answer: r => r.system.startsWith('You mark') ? '{"found":[]}' : r.system.startsWith('You sort') ? sortPhrases(r.user) : r.system.startsWith('You check') ? '{"supported":true}' : `Found ${SECRET} in it` } });
  await x.core.close();
  const urls: string[] = [], running = runDaemon({ home: x.home, makeCore: createCore, openBrowser: u => { urls.push(u) } });
  const c = createClient({ home: x.home, version: VERSION, spawn: () => {} });
  const kids: ReturnType<typeof spawn>[] = [];
  t.after(async () => {
    for (const k of kids) k.kill('SIGKILL');
    await c.stopEverything(); await c.close();
    await new Promise<void>(ok => request({ socketPath: socketPathFor(x.home), path: '/shutdown', method: 'POST' }, r => { r.resume().on('end', ok) }).end());
    await running; await x.fake.close();
  });
  const until = async (ok: () => boolean | Promise<boolean>, what: string) => { for (let i = 0; !await ok(); i++) { assert.ok(i < 500, what); await sleep(20) } };
  const id = (await c.startJob(me, { ...job, instruction: 'Everything' })).job_id;
  const check = () => c.checkJob(me, { job_id: id, after: 0, wait_seconds: 0 });
  await until(async () => (await check()).status === 'waiting_approval', 'answers wait');
  const port = Number(new URL(urls[0]!).port), token = (await call(port, 'POST', '/api/session', { code: urls[0]!.split(/[#&]/)[1] })).json.token;
  const page = (method: string, path: string, body?: object) => call(port, method, path, body, { 'x-lw-token': token });

  const start = (env: Record<string, string> = {}) => {
    const p = spawn('python3', ['-c', PTY, process.execPath, CLI, 'review', '--here'], { env: { PATH: process.env.PATH!, HOME: x.home, TERM: 'xterm-256color', HALFDOOR_HOME: x.home, ...env } });
    kids.push(p);
    const r = { p, out: '', pid: 0, code: undefined as number | undefined };
    p.stdout.setEncoding('utf8').on('data', d => { r.out += d }); p.stderr.on('data', d => { r.pid ||= Number(String(d).trim()) });
    p.on('close', code => { r.code = code ?? -1 });
    return r;
  };
  /** Splits what the terminal got into its two screens. */
  const clean = (out: string) => {
    const [before, ...rest] = out.split('\x1b[?1049h');
    assert.equal(rest.length, 1, 'one second screen');
    const [inside, after, ...more] = rest[0]!.split('\x1b[?1049l');
    assert.ok(after !== undefined && !more.length, 'left once');
    for (const s of [before!, after]) for (const w of [SECRET, 'Fennimore', token]) assert.ok(!s.includes(w), `${w} on the normal screen`);
    assert.ok(inside!.endsWith('\x1b[H\x1b[J\x1b[?7h\x1b[?25h'), 'emptied before it closes');
    return { inside: inside!, after };
  };

  const claude = start({ CLAUDECODE: '1' });
  await until(() => claude.code !== undefined, 'refused');
  assert.ok(claude.code === 1 && /started by Claude Code/.test(claude.out) && !claude.out.includes('1049h'));

  // What anything on this computer can ask the helper for.
  const probe = mine(), asked = await c.pairTerminal({ hash: probe.hash });
  assert.deepEqual(Object.keys(asked).sort(), ['id', 'number']);
  assert.deepEqual(await c.claimTerminal({ id: asked.id, secret: probe.secret }), { state: 'waiting' });
  await c.cancelTerminal({ id: asked.id, secret: probe.secret });
  await assert.rejects(c.pairTerminal({ hash: 'x' }), { code: 'bad_input' });

  const join = async () => {
    const r = start();
    await until(() => /Your number is \d\d/.test(r.out), 'asks');
    const { terminal } = (await page('GET', '/api/state')).json;
    assert.equal(String(terminal.number), /Your number is (\d\d)/.exec(r.out)![1]);
    assert.ok(!r.out.includes('1049h'));
    assert.equal((await page('POST', '/api/terminal-allow', { id: terminal.id })).status, 200);
    await until(() => r.out.includes('waiting') && r.out.includes(SECRET), 'shows the answer');
    await sleep(SETTLE_MS + 100);
    return r;
  };
  const one = await join();
  one.p.stdin.write('s');
  await until(async () => (await check()).results.length === 1, 'approved');
  await until(() => one.out.includes('1 of 3 waiting'), 'the next one');
  await sleep(SETTLE_MS + 100);
  one.p.stdin.write('d');
  await until(async () => (await check()).progress.withheld === 1, 'rejected');
  one.p.stdin.write('\x03');
  await until(() => one.code !== undefined, 'Ctrl-C ends it');
  const first = clean(one.out);
  assert.match(first.inside, /Fennimore/);
  assert.match(first.after, /Review closed\.\s+1 sent, 1 not sent\.\s+2 answers still wait/);
  assert.equal((await page('GET', '/api/state')).json.terminal_on, undefined, 'signed out at once');

  for (const signal of ['SIGTERM', 'SIGHUP'] as const) {
    const r = await join();
    process.kill(r.pid, signal);
    await until(() => r.code !== undefined, signal);
    clean(r.out);
  }
  const last = await join();
  last.p.stdin.write('s');
  await until(async () => (await check()).results.length === 2, 'approved');
  await until(() => last.out.includes('1 of 1 waiting'), 'the last one');
  await sleep(SETTLE_MS + 100);
  last.p.stdin.write('s');
  await until(() => last.code !== undefined, 'ends by itself');
  assert.equal(last.code, 0);
  assert.match(clean(last.out).after, /Done\. Go back to Claude to see the answer\.\s+2 sent\./);
  assert.ok(!onDisk(x.home, 'terminal-'), 'nothing about it in the log');
});
