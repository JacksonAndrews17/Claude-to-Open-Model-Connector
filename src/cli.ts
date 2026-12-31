#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { LwError } from './contract/index.ts';
import type { Config } from './contract/index.ts';
import { loadConfig } from './core/config.ts';
import { confirmSource } from './core/confirm.ts';
import { homeDir } from './core/home.ts';
import { createSources } from './core/sources.ts';
import { createClient } from './daemon/client.ts';
import { VERSION } from './daemon/paths.ts';

const HELP = `Local Workers lets Claude hand work to a model running on this computer.

  local-workers status            Show what is running
  local-workers stop              Stop every job and allow no new ones
  local-workers resume            Allow jobs again after a stop
  local-workers confirm <folder>  Give your permission for a folder in your settings
  local-workers doctor            Check that everything is set up, and say what to fix
  local-workers help              Show this list

Claude apps start "local-workers mcp" for you. You do not need to run it yourself.`;

const home = homeDir();
const client = () => createClient({ home, version: VERSION });
const say = (text: string) => process.stdout.write(`${text}\n`);

async function mcp() {
  const { serveMcp } = await import('./mcp/server.ts');
  const core = client();
  const handle = serveMcp(core);
  process.stdin.once('end', () => void Promise.allSettled([handle.close(), core.close()]));
}

async function daemon() {
  const [{ runDaemon }, { createCore }] = await Promise.all([import('./daemon/server.ts'), import('./core/core.ts')]);
  await runDaemon({ home, makeCore: createCore });
  process.exit(0);
}

async function status() {
  const s = await client().floorStatus();
  say(s.stopped ? 'Stopped. No new jobs will start until you run: local-workers resume' : 'Ready for jobs.');
  say(`Model: ${s.model.name} (${s.model.online ? 'answering' : 'not contacted yet, or not answering'})`);
  say(`Pieces of work: ${s.running} running, ${s.queued} waiting.`);
  say(s.sources.length ? `Folders: ${s.sources.map(f => `${f.source} (${f.mode})`).join(', ')}` : 'Folders: none set up yet.');
  for (const j of s.jobs.slice(-10)) {
    const p = j.progress;
    say(`  ${j.job_id}  ${j.status}  ${p.done} of ${p.units} done, ${p.failed} failed  ${j.label}`);
  }
}

const UNCHECKED: Record<Config['sources'][number]['approval_level'], string> = {
  ask_every: '',
  ask_per_job: 'You will be asked once for a whole job, not for each piece of text before it goes to Claude.',
  ask_if_flagged: 'Text will go to Claude without asking you unless a check flags it.',
  auto: 'Text will go to Claude without asking you first.',
  bypass: 'For a limited time, text will go to Claude with no checks at all.',
};

async function confirm(id: string | undefined) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new LwError('needs_confirmation', 'Only you can confirm a folder. Open a terminal window and run this command there yourself.');
  }
  if (!id) throw new LwError('bad_input', 'Say which folder, like this: local-workers confirm <folder id>');
  const config = loadConfig(home);
  const found = createSources(config, home).get(id);
  const source = config.sources.find(s => s.id === id)!;
  if (found.not_ready_reason === 'path_blocked') {
    throw new LwError('path_blocked', 'This folder cannot be used: it is missing, or it is a place Local Workers will not read. Run: local-workers doctor');
  }
  if (source.mode === 'private' && source.approval_level === 'ask_every') {
    say(`"${id}" already asks you every time, so there is nothing to confirm.`);
    return;
  }
  say(`Folder:  ${found.root}`);
  say(`Mode:    ${source.mode}`);
  say(`Level:   ${source.approval_level}${source.mode === 'open' ? ' (not used for an open folder)' : ''}`);
  say(source.mode === 'open'
    ? 'Claude will get file names and the local model\'s answers from this folder without you checking them first.'
    : UNCHECKED[source.approval_level]);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const typed = await ask.question(`To agree, type the folder id (${id}) and press Enter. Anything else cancels: `);
  ask.close();
  if (typed.trim() !== id) {
    say('Nothing was changed.');
    process.exitCode = 1;
    return;
  }
  confirmSource(home, source, found.root);
  say('Confirmed.');
}

const [command = process.stdin.isTTY ? 'help' : 'mcp', argument] = process.argv.slice(2);

try {
  if (command === 'mcp') await mcp();
  else if (command === 'daemon') await daemon();
  else if (command === 'status') await status();
  else if (command === 'stop') {
    await client().stopEverything();
    say('Stopped. Every job is cancelled and no new ones will start until you run: local-workers resume');
  } else if (command === 'resume') {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new LwError('floor_stopped', 'Only you can allow jobs again. Open a terminal window and run this command there yourself.');
    await client().resume();
    say('Jobs are allowed again.');
  } else if (command === 'confirm') await confirm(argument);
  else if (command === 'doctor') {
    const { runDoctor } = await import('./doctor.ts');
    process.exitCode = await runDoctor(home);
  } else if (command === 'help' || command === '--help' || command === '-h') say(HELP);
  else {
    console.error(`There is no command called "${command}".\n\n${HELP}`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(e instanceof LwError ? e.message : e);
  process.exit(1);
}
