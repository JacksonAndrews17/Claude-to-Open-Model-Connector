/**
 * The stage 2 check: the built program, a real local model and an MCP client, all as an app would use them.
 *   node scripts/real-run.ts --model qwen3.5:4b [--parallel 2] [--files 40] [--context 8192]
 * Runs a full job with a receipt, cancels a second one, then cuts off the model during a third and brings it back.
 * Uses invented contracts and a temporary data folder.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { confirmSource } from '../src/core/confirm.ts';
import { makeContracts } from '../src/fake-model/contracts.ts';
import { SCHEMA } from '../test/helpers.ts';

const { values: v } = parseArgs({ options: {
  model: { type: 'string', default: 'qwen3.5:4b' }, parallel: { type: 'string', default: '2' }, files: { type: 'string', default: '40' },
  port: { type: 'string', default: '11434' }, context: { type: 'string', default: '8192' },
} });
const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
// An old build may not know HALFDOOR_HOME, and would then open the person's own data folder.
execFileSync(process.execPath, [fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'inherit' });
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-real-'))), home = join(base, 'home'), docs = join(base, 'docs');
mkdirSync(home); mkdirSync(docs);
const contracts = makeContracts(40).slice(0, Number(v.files)).map(c => ({ ...c, name: `${c.name}.md` }));
for (const c of contracts) writeFileSync(join(docs, c.name), c.text);

// Sits between Halfdoor and the model app, so the model can "go offline" without stopping the app.
const open = new Set<Socket>();
const link = createServer(a => {
  const b = connect(Number(v.port), '127.0.0.1');
  for (const s of [a, b]) { open.add(s); s.on('error', () => {}); s.on('close', () => { open.delete(s); a.destroy(); b.destroy() }) }
  a.pipe(b).pipe(a);
});
const listen = (port: number) => new Promise<void>(ok => link.listen(port, '127.0.0.1', ok));
await listen(0);
const port = (link.address() as { port: number }).port;

const src = { id: 'docs', path: docs, mode: 'open', approval_level: 'ask_every' } as const;
writeFileSync(join(home, 'config.json'), JSON.stringify({
  model: { base_url: `http://127.0.0.1:${port}/v1`, name: v.model, max_parallel: Number(v.parallel), context_tokens: Number(v.context) }, sources: [src],
}));
confirmSource(home, src, docs);

const env = { ...process.env, HALFDOOR_HOME: home } as Record<string, string>;
const client = new Client({ name: 'real-run', version: '1' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env }));
const call = async (name: string, args: object = {}): Promise<any> => {
  const r = await client.callTool({ name, arguments: args as Record<string, unknown> }, { timeout: 60_000 });
  assert.ok(!r.isError, JSON.stringify(r.content));
  return r.structuredContent;
};
const job = { source: 'docs', output_schema: SCHEMA,
  instruction: 'List every clause that lets a party terminate or cancel the agreement with LESS THAN 30 days notice. Give the clause number and the notice period in days. Leave out clauses with 30 days or more, and periods that are not termination notice, such as payment or inspection.' };
const start = async (label: string) => (await call('start_job', { ...job, label })).job_id as string;
const ended = (r: any) => ['done', 'failed', 'cancelled'].includes(r.status) && !r.more;
/** Follows a job to its end, or until something is true. check_job waits for the end, so that second case asks often instead. */
const settled = async (job_id: string, until?: (r: any) => boolean) => {
  for (let after = 0, results: any[] = []; ;) {
    const r = await call('check_job', { job_id, after, wait_seconds: until ? 0 : 45 });
    results.push(...r.results); after = r.next_after;
    if ((until ?? ended)(r)) return { ...r, results };
    if (until) await sleep(100);
  }
};
const events = () => readFileSync(join(home, 'events.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

try {
  // Not spawnSync: the link above has to keep running while doctor uses it.
  const doctor = await promisify(execFile)(process.execPath, [CLI, 'doctor'], { env }).then(r => ({ ...r, code: 0 }), e => e);
  console.log(doctor.stdout.trim(), `\n(doctor exit ${doctor.code})\n`);

  let t = performance.now();
  const full = await settled(await start('Clause check'));
  const seconds = Math.round((performance.now() - t) / 1000);
  assert.equal(full.status, 'done');
  assert.equal(full.progress.done + full.progress.failed, contracts.length);
  const perfect = contracts.filter(c => {
    const key = (i: any) => `${String(i.clause).match(/\d+/)?.[0]}:${i.notice_days}`;
    const got = full.results.find((r: any) => r.file === c.name)?.items?.map(key).sort();
    return JSON.stringify(got) === JSON.stringify(c.expected.map(key).sort());
  }).length;
  const { receipt } = await call('get_receipt', { job_id: full.job_id, did: ['Ran the clause check'], checked: [], not_checked: ['The answers'] });
  assert.equal(receipt.from_log.local.units_done, full.progress.done);
  console.log('full job:', JSON.stringify({ files: contracts.length, seconds, done: full.progress.done, failed: full.progress.failed, perfect, chars_to_claude: receipt.from_log.claude.chars_received }));

  const cancelled = await start('To be cancelled');
  await settled(cancelled, r => r.progress.done >= 2);
  t = performance.now();
  await call('cancel_job', { job_id: cancelled });
  const c = await settled(cancelled);
  assert.equal(c.status, 'cancelled'); assert.ok(c.progress.done >= 2 && c.progress.cancelled > 0);
  await sleep(3_000);
  assert.equal((await call('floor_status')).running, 0);
  console.log('cancel:', JSON.stringify({ ms: Math.round(performance.now() - t - 3_000), kept: c.progress.done, cancelled: c.progress.cancelled }));

  const cut = await start('Model goes away');
  await settled(cut, r => r.progress.done >= 2);
  link.close(); open.forEach(s => s.destroy());
  while ((await call('floor_status')).model.online) await sleep(200);
  await sleep(5_000);
  assert.equal((await call('check_job', { job_id: cut, wait_seconds: 0 })).status, 'running', 'waits for the model instead of failing at once');
  await listen(port);
  const back = await settled(cut);
  assert.equal(back.status, 'done');
  console.log('offline and back:', JSON.stringify({ done: back.progress.done, failed: back.progress.failed }));

  const gone = await start('Model stays away');
  await settled(gone, r => r.progress.done >= 1);
  link.close(); open.forEach(s => s.destroy());
  const g = await settled(gone);
  assert.equal(g.status, 'failed'); assert.equal(g.error_code, 'model_offline'); assert.ok(g.results.length >= 1);
  console.log('offline for good:', JSON.stringify({ status: g.status, error: g.error_code, kept: g.progress.done }));

  const seqs = events().map(e => e.seq);
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
  console.log('PASS');
} finally {
  await client.close(); link.close(); open.forEach(s => s.destroy());
  const lock = join(home, 'daemon.lock');
  try { process.kill(Number(readFileSync(lock, 'utf8'))) } catch {}
  await sleep(500); rmSync(base, { recursive: true, force: true });
}
