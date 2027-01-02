import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { LwError, SERVED_TOOLS, UNTRUSTED_NOTE } from '../src/contract/index.ts';
import type { Core } from '../src/core/api.ts';
import { newSocketPath, VERSION } from '../src/daemon/paths.ts';
import { startDaemon } from '../src/daemon/server.ts';
import type { Page } from '../src/private/page.ts';
import { JOBS } from '../src/tasks/jobs.ts';
import { createKeptJobs } from '../src/tasks/kept.ts';
import type { Daemon } from '../src/daemon/server.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'lw-'));
process.env.HALFDOOR_HOME = home;
const env = { PATH: process.env.PATH!, HALFDOOR_HOME: home };

const callers: string[] = [];
let aborted: () => void = () => {};
const progress = { units: 1, queued: 0, running: 0, done: 1, failed: 0, cancelled: 0, waiting_approval: 0, withheld: 0 };
const receipt = {
  receipt_id: 'rcpt_1', job_id: 'job_1', finished: '2026-01-01T00:00:00.000Z',
  from_log: {
    local: { model: 'stub', units_done: 1, units_failed: 0, units_cancelled: 0, files_skipped: 0 },
    person: { approved: 0, edited: 0, rejected: 0, expired: 0 },
    claude: { calls: 1, chars_received: 0, model: 'unknown' }, approval_level: 'open',
  },
  claude_says: { did: ['read'], checked: [], not_checked: ['nothing known'] },
};
const core: Core = {
  listSources: async c => { callers.push(c.app); return { sources: [{ source: 'docs', kind: 'folder', mode: 'open', ready: true, files: 1, file_types: { txt: 1 } }] } },
  startJob: async () => ({ job_id: 'job_1', units: 1, skipped: 0, mode: 'open' }),
  checkJob: (_c, i, signal) => new Promise(done => {
    const value = {
      job_id: i.job_id, status: 'done' as const, mode: 'open' as const, progress, note: UNTRUSTED_NOTE, next_after: 1, more: false, failed_units: [],
      results: [{ item_id: 'item_1', unit_id: 'u1', file: 'a.txt', origin: 'local' as const, items: [{ clause: 'x' }] }],
    };
    if (i.job_id !== 'job_9') return done(value);
    signal!.addEventListener('abort', () => { aborted(); done(value) });
  }),
  cancelJob: async () => { throw new LwError('unknown_job', 'There is no job called job_7.') },
  floorStatus: async () => ({
    server_time: '2026-01-01T00:00:00.000Z', last_seq: 1, stopped: false, paused: false, model: { name: 'stub', online: true, max_parallel: 2 },
    running: 0, queued: 0, chars_to_claude: 0, workers: [], jobs: [], sources: [],
  }),
  floorEvents: async () => ({ events: [{ v: 1, seq: 1, ts: '2026-01-01T00:00:00.000Z', type: 'floor.stopped', actor: { kind: 'person' } }], last_seq: 1, more: false }),
  sayStep: async () => { throw new Error('private detail') },
  getReceipt: async () => ({ receipt: receipt as any, pr_text: 'text' }),
  fillNames: async () => ({ copy_id: 'copy_1', status: 'waiting_for_person', stand_ins: 1, note: 'x' }),
  stampCopy: async (_c, i) => ({ file: `${i.file} copy`, setting: 'properties', where: 'At the top.' }),
  listScores: async () => ({ model: 'stub', scores: [] }),
  kept: createKeptJobs({ home }),
  stopEverything: async () => {}, resume: async () => {}, busy: () => false, close: async () => {},
};

const pressed: string[] = [];
Object.assign(core, { view: {
  state: async () => ({ floor: await core.floorStatus(), may_start: false, with_you: [], kept: [] }),
  press: async (p: { press: string; id?: string }) => { pressed.push(p.press); return p.press === 'open_job' ? { open: `work:${p.id}` } : {} },
} });

let daemon: Daemon;
const realError = console.error;
const opened: string[] = [];
const setup = { ready: false, next: 'practice', say: 'x', computer: { system: 'mac', memory_gb: 16 }, app: { state: 'open', name: 'Ollama' }, privacy_check: 'ready', practice: 'not_run', folders: 0 };
const page = { bring: (show?: string) => opened.push(show ?? 'bring'), setup: { status: async () => setup, step: async (i: { step: string }) => { opened.push(i.step); return setup } }, openFloor: () => opened.push('floor'), openSetup: () => opened.push('setup'), nudge: () => opened.push('nudge'), open: () => opened.push('open'), close: async () => {} } as unknown as Page;

before(async () => {
  console.error = () => {};
  daemon = await startDaemon({ core, socketPath: newSocketPath(home), version: VERSION, page });
});
after(async () => {
  await daemon.close();
  console.error = realError;
  rmSync(home, { recursive: true, force: true });
});

for (const [era, mode] of [['modern', { pin: '2026-07-28' }], ['legacy', 'legacy']] as const) {
  test(`all tools over stdio, ${era} protocol`, async () => {
    const client = new Client({ name: `app-${era}`, version: '1' }, { versionNegotiation: { mode } });
    const errors: Error[] = [];
    client.onerror = e => errors.push(e);
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env, stderr: 'inherit' }));
    try {
      assert.equal(client.getProtocolEra(), era);
      assert.match(client.getInstructions()!, /list_sources.*start_job.*check_job/);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map(t => t.name).sort(), [...SERVED_TOOLS].sort());
      for (const t of tools) assert.ok(t.title && t.description && t.annotations && t.inputSchema && t.outputSchema, t.name);

      const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
      const good: [string, Record<string, unknown>][] = [
        ['list_sources', {}],
        ['start_job', { source: 'docs', label: 'l', instruction: 'i' }],
        ['check_job', { job_id: 'job_1' }],
        ['floor_status', {}],
        ['floor_events', {}],
        ['get_receipt', { job_id: 'job_1', did: ['read'], checked: [], not_checked: ['nothing known'] }],
        ['stamp_copy', { file: 'a.md', receipt_id: 'rcpt_1' }],
        ['fill_names', { source: 'docs', title: 'x', text: '[name 1]' }],
        ['open_page', { page: 'dashboard' }],
        ['open_page', { page: 'approval' }],
        ['open_page', { page: 'setup' }],
        ['setup_status', {}],
        ['set_up', { step: 'practice' }],
        ['show_floor', {}],
      ];
      for (const [name, args] of good) {
        const r = await call(name, args);
        assert.ok(!r.isError, `${name}: ${JSON.stringify(r.content)}`);
        assert.deepEqual(JSON.parse((r.content[0] as { text: string }).text), r.structuredContent, name);
        assert.equal(r.content.length, 1);
      }
      assert.equal(callers.at(-1), `app-${era}`);
      assert.deepEqual(opened.splice(0), ['floor', 'nudge', 'setup', 'practice', 'floor'], 'without MCP Apps, the floor opens in the browser');
      const floor = tools.find(t => t.name === 'show_floor')!._meta as { ui: { resourceUri: string } };
      const { contents: [drawn] } = await client.readResource({ uri: floor.ui.resourceUri });
      assert.equal(drawn!.mimeType, 'text/html;profile=mcp-app'); assert.match((drawn as { text: string }).text, /^<!doctype html>/i);

      const failure = async (name: string, args: Record<string, unknown>) => {
        const r = await call(name, args);
        assert.equal(r.isError, true);
        return JSON.parse((r.content[0] as { text: string }).text);
      };
      assert.deepEqual(await failure('cancel_job', { job_id: 'job_7' }), { error: { code: 'unknown_job', message: 'There is no job called job_7.' } });
      const hidden = await failure('say_step', { text: 'hi' });
      assert.equal(hidden.error.code, 'internal');
      assert.doesNotMatch(hidden.error.message, /private detail/);

      // A job is kept in the background process, and comes back ready for start_job.
      const { steps, result } = JOBS[0]!, list = async (task?: string) => (await call('list_tasks', task ? { task } : {})).structuredContent as { tasks: { task: string; job?: object }[]; kept: { kept: string; job?: object }[] };
      const { kept } = (await call('keep_job', { title: `Bills ${era}`, for_what: 'Each month', steps, result })).structuredContent as { kept: string };
      const all = await list();
      assert.ok(all.tasks.some(t => t.task === JOBS[0]!.id && !t.job) && all.kept.some(k => k.kept === kept && !k.job));
      for (const job of [(await list(kept)).kept[0]!.job, (await list(JOBS[0]!.id)).tasks[0]!.job]) assert.ok(!(await call('start_job', { source: 'docs', ...job })).isError);
      assert.equal((await failure('keep_job', { title: 'For [name 1]', for_what: '', steps, result })).error.code, 'bad_input');
      assert.equal((await failure('list_tasks', { task: 'kept_99' })).error.code, 'bad_input');

      const stopped = new Promise<void>(r => { aborted = r });
      const stop = new AbortController();
      const waiting = assert.rejects(client.callTool({ name: 'check_job', arguments: { job_id: 'job_9' } }, { signal: stop.signal }));
      setTimeout(() => stop.abort(), 300);
      await Promise.all([waiting, stopped]);
      assert.deepEqual(errors, []);
    } finally { await client.close() }
  });
}

test('stdout carries only protocol messages, and the server ends when its input closes', async () => {
  const child = spawn(process.execPath, [CLI, 'mcp'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const lines: string[] = [];
    const out = createInterface({ input: child.stdout! });
    out.on('line', l => lines.push(l));
    const send = (m: object) => child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'raw', version: '1' } } });
    await once(out, 'line');
    send({ method: 'notifications/initialized' });
    send({ id: 2, method: 'tools/call', params: { name: 'list_sources', arguments: {} } });
    await once(out, 'line');
    const exited = once(child, 'exit');
    child.stdin!.end();
    assert.equal((await exited)[0], 0);
    for (const l of lines) assert.equal(JSON.parse(l).jsonrpc, '2.0');
    assert.equal(callers.at(-1), 'raw');
  } finally { if (child.exitCode === null) child.kill('SIGKILL') }
});

for (const [era, mode] of [['modern', { pin: '2026-07-28' }], ['legacy', 'legacy']] as const) {
  test(`an app that can draw pages gets the floor in the chat, ${era} protocol`, async () => {
    const client = new Client({ name: 'x', version: '1' }, { versionNegotiation: { mode }, capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env, stderr: 'inherit' }));
    try {
      opened.length = 0;
      const r = await client.callTool({ name: 'show_floor', arguments: {} });
      assert.equal((r.structuredContent as { shown: string }).shown, 'chat');
      assert.deepEqual(opened, []);
      assert.match((r.structuredContent as { say: string }).say, /^No job is running\. Claude has received nothing so far\./);

      // The page carries the key for its buttons. Claude may be able to read it, so what the buttons may do is tested in view.test.ts.
      const [page, ui] = await client.readResource({ uri: 'ui://halfdoor/room' }).then(x => [(x.contents[0] as { text: string }).text, (x.contents[0] as any)._meta.ui]);
      assert.equal(ui.preferredDisplayMode, 'fullscreen');
      const key = /const KEY = '([\w-]{32})'/.exec(page)![1]!;
      const own = (await client.listTools()).tools.filter(t => t.name.startsWith('view_'));
      assert.deepEqual(own.map(t => [t.name, (t._meta as any).ui.visibility]), [['view_state', ['app']], ['view_press', ['app']]]);
      for (const [name, args] of [['view_state', {}], ['view_press', { press: 'stop_all' }]] as const) {
        assert.equal((await client.callTool({ name, arguments: { key: 'x'.repeat(32), ...args } })).isError, true);
      }
      assert.deepEqual(pressed, []);
      assert.equal(((await client.callTool({ name: 'view_state', arguments: { key } })).structuredContent as any).may_start, false);
      assert.deepEqual((await client.callTool({ name: 'view_press', arguments: { key, press: 'stop_all' } })).structuredContent, { did: 'done' });
      assert.deepEqual((await client.callTool({ name: 'view_press', arguments: { key, press: 'open_job', id: 'job_2' } })).structuredContent, { did: 'opened' });
      assert.deepEqual([pressed.splice(0), opened.splice(0)], [['stop_all', 'open_job'], ['work:job_2']]);
      assert.equal((await client.callTool({ name: 'view_press', arguments: { key, press: 'approve' } })).isError, true);
      assert.equal((await client.callTool({ name: 'view_press', arguments: { key, press: 'stop_job' } })).isError, true);
    } finally { await client.close() }
  });
}
