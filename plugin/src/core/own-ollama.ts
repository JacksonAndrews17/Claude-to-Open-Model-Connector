/**
 * Ollama can keep what it has read on disk, and the whole text can be read back from that. It is a setting that only counts when
 * Ollama starts, so one the person started can't be told to stop. For those models Halfdoor starts the installed Ollama a second
 * time for itself, with that turned off. It uses the models already downloaded and is gone when Halfdoor is.
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stopTree } from './own-ollama-keeper.ts';

/** What every Ollama that Halfdoor starts is told. */
export const KEEP_NOTHING = { OLLAMA_KV_CACHE_DISK_SIZE: '0' };

export interface OwnOllama {
  /** Where it answers, started if needed. Nothing when it can't be used. */
  origin(): Promise<string | undefined>;
  /** The port it answers on, once it has run. */ port?(): number | undefined;
  /** Try again at the next question, instead of a little later. */
  again(): void;
  close(): void;
}

/** The server program inside what the person installed. Fixed places only: nothing in the settings picks what runs. */
export function ollamaProgram(platform: NodeJS.Platform = process.platform, userHome = homedir()): string | undefined {
  const list = platform === 'darwin' ? ['/Applications/Ollama.app/Contents/Resources/ollama', join(userHome, 'Applications/Ollama.app/Contents/Resources/ollama'), '/opt/homebrew/bin/ollama', '/usr/local/bin/ollama']
    : platform === 'win32' ? [join(process.env.LOCALAPPDATA ?? join(userHome, 'AppData', 'Local'), 'Programs', 'Ollama', 'ollama.exe')]
    : ['/usr/local/bin/ollama', '/usr/bin/ollama'];
  return list.find(f => existsSync(f));
}

/** Of the person's own Ollama settings only these are passed on. The rest could open it to the network or make it write down what it reads. */
const PASSED = ['OLLAMA_MODELS', 'OLLAMA_CONTEXT_LENGTH', 'OLLAMA_FLASH_ATTENTION', 'OLLAMA_KV_CACHE_TYPE', 'OLLAMA_GPU_OVERHEAD', 'OLLAMA_LLM_LIBRARY', 'OLLAMA_LOAD_TIMEOUT'];
export function ownEnv(from: NodeJS.ProcessEnv, atOnce = 2): NodeJS.ProcessEnv {
  const kept = Object.entries(from).filter(([k]) => PASSED.includes(k.toUpperCase()) || !/^(OLLAMA_|NODE_)/i.test(k));
  return {
    ...Object.fromEntries(kept), ...KEEP_NOTHING,
    // Port 0 is any free one. Ollama says which, so no other program can be taken for it.
    OLLAMA_HOST: '127.0.0.1:0',
    OLLAMA_NO_CLOUD: '1',
    // It shares the folder of models with the person's own Ollama, which may be downloading. Tidying there is not its job.
    OLLAMA_NOPRUNE: '1',
    // As many as Halfdoor asks at a time. By itself Ollama may take one, which took 40% longer in our test and no less memory.
    OLLAMA_NUM_PARALLEL: String(atOnce),
    // Gives the memory back soon after the work, like the extra check does.
    OLLAMA_KEEP_ALIVE: '2m',
  };
}

export interface OwnOptions { /** How many questions come at a time. */ atOnce?: () => number; program?: () => string | undefined; env?: NodeJS.ProcessEnv; startMs?: number; againMs?: number }

export function createOwnOllama(o: OwnOptions = {}): OwnOllama {
  const { program = ollamaProgram, startMs = 30_000, againMs = 60_000 } = o;
  let port: number | undefined, running: { keeper: ChildProcess; origin: Promise<string | undefined>; end(): void } | undefined, failed = -Infinity, closed = false;

  function start(file: string) {
    const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js', script = fileURLToPath(new URL(`./own-ollama-keeper.${ext}`, import.meta.url));
    const keeper = spawn(process.execPath, ['--no-warnings', script, file], { env: ownEnv(o.env ?? process.env, o.atOnce?.()), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let pid = 0, over = false, tell!: (origin?: string) => void;
    const origin = new Promise<string | undefined>(done => { tell = done });
    const end = () => {
      if (over) return;
      over = true; clearTimeout(timer); tell(undefined);
      if (running === mine) running = undefined;
      // Its end closes this pipe, and then it stops Ollama. If it was the keeper that died, nobody else would.
      if (keeper.exitCode !== null || keeper.signalCode !== null) { if (pid && !closed) stopTree(pid) } else keeper.stdin!.end();
    };
    const timer = setTimeout(() => { failed = Date.now(); end() }, startMs);
    createInterface({ input: keeper.stdout! }).on('line', line => {
      const [what, n] = line.split(' ');
      if (what === 'pid') pid = Number(n);
      if (what === 'port' && /^\d{1,5}$/.test(n ?? '')) { clearTimeout(timer); port = Number(n); tell(`http://127.0.0.1:${n}`) }
      if (what === 'ended') { pid = 0; if (!closed) failed = Date.now() }
    });
    keeper.stdin!.on('error', () => {});
    keeper.on('error', () => { failed = Date.now(); end() });
    keeper.on('close', end);
    // Having it must not keep Halfdoor open.
    keeper.unref();
    for (const s of [keeper.stdin, keeper.stdout]) (s as unknown as { unref?(): void }).unref?.();
    const mine = { keeper, origin, end };
    return mine;
  }

  return {
    async origin() {
      if (closed) return undefined;
      if (!running) {
        if (Date.now() - failed < againMs) return undefined;
        const file = program();
        if (!file) return undefined;
        running = start(file);
      }
      return running.origin;
    },
    port: () => port,
    again() { failed = -Infinity },
    close() { closed = true; running?.end() },
  };
}

/** Where Ollama keeps such files, if there are any now. They can come from any use of Ollama, Halfdoor's before this version included. */
export function savedByOllama(platform: NodeJS.Platform = process.platform, userHome = homedir(), env: NodeJS.ProcessEnv = process.env): string | undefined {
  const cache = platform === 'darwin' ? join(userHome, 'Library', 'Caches') : platform === 'win32' ? env.LOCALAPPDATA ?? join(userHome, 'AppData', 'Local') : env.XDG_CACHE_HOME ?? join(userHome, '.cache');
  const dir = env.OLLAMA_KV_CACHE_DIR || join(cache, 'ollama', 'kv-v1');
  try {
    for (const d of readdirSync(dir, { withFileTypes: true })) if (d.isDirectory() && readdirSync(join(dir, d.name)).some(f => f.endsWith('.kv'))) return dir;
  } catch { /* none */ }
  return undefined;
}
