/** Finding, opening and fetching the model app, and the system's own folder chooser. Fixed programs and addresses only: nothing Claude says picks what runs. */
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LwError } from '../contract/index.ts';
import { KEEP_NOTHING } from '../core/own-ollama.ts';

export const DOWNLOAD_PAGE = 'https://ollama.com/download';

export interface Installed { name: 'Ollama' | 'LM Studio'; open: () => void }
/** What the setup talks to on this computer. Replaced in tests. */
export interface System {
  /** A model app that is installed, whether or not it is open. Ollama first. */
  installed(): Installed | undefined;
  /** The person's own folder chooser. Empty when they cancel. */
  pickFolders(signal: AbortSignal): Promise<string[]>;
}

const quiet = () => { /* setup_status shows whether it worked */ };
const launch = (file: string, args: string[]) => { const c = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ...KEEP_NOTHING } }); c.on('error', quiet); c.unref() };

const PROMPT = 'Choose a folder for Halfdoor. It stays private: you check every answer before Claude sees it.';
const MAC = [
  'activate',
  `set picked to choose folder with prompt "${PROMPT}" with multiple selections allowed`,
  'set out to ""',
  'repeat with f in picked',
  'set out to out & POSIX path of f & linefeed',
  'end repeat',
  'return out',
];
// A hidden window on top owns the chooser. Without one it can open behind the Claude app.
const WINDOWS = `$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;`
  + `$o=New-Object Windows.Forms.Form -Property @{TopMost=$true;ShowInTaskbar=$false;Opacity=0;StartPosition='CenterScreen'};$o.Show();$o.Activate();`
  + `$d=New-Object Windows.Forms.FolderBrowserDialog;$d.Description='${PROMPT}';$d.ShowNewFolderButton=$false;`
  + `if($d.ShowDialog($o) -eq 'OK'){[Console]::Out.WriteLine($d.SelectedPath)};$o.Close()`;

export function thisComputer(platform: NodeJS.Platform = process.platform, userHome = homedir()): System {
  return {
    installed() {
      if (platform === 'darwin') {
        for (const name of ['Ollama', 'LM Studio'] as const) {
          for (const dir of ['/Applications', join(userHome, 'Applications')]) {
            const app = join(dir, `${name}.app`);
            if (existsSync(app)) return { name, open: () => launch('/usr/bin/open', ['-g', ...Object.entries(KEEP_NOTHING).flatMap(([k, v]) => ['--env', `${k}=${v}`]), app]) };
          }
        }
      }
      if (platform === 'win32') {
        const programs = join(process.env.LOCALAPPDATA ?? join(userHome, 'AppData', 'Local'), 'Programs');
        for (const [name, file] of [['Ollama', join(programs, 'Ollama', 'ollama app.exe')], ['LM Studio', join(programs, 'LM Studio', 'LM Studio.exe')]] as const) {
          if (existsSync(file)) return { name, open: () => launch(file, []) };
        }
        return undefined;
      }
      // Installed without a window, such as with Homebrew.
      const file = ['/opt/homebrew/bin/ollama', '/usr/local/bin/ollama', '/usr/bin/ollama'].find(f => existsSync(f));
      return file ? { name: 'Ollama', open: () => launch(file, ['serve']) } : undefined;
    },

    pickFolders(signal) {
      const [file, args] = platform === 'darwin' ? ['/usr/bin/osascript', MAC.flatMap(l => ['-e', l])] as const
        : platform === 'win32' ? [`${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, ['-NoProfile', '-NonInteractive', '-STA', '-Command', WINDOWS]] as const
        : ['/usr/bin/zenity', ['--file-selection', '--directory', '--multiple', '--separator=\n', `--title=${PROMPT}`]] as const;
      return new Promise((done, fail) => {
        execFile(file, args, { signal, encoding: 'utf8', windowsHide: true }, (error, out, err) => {
          const picked = out.split(/\r?\n/).filter(Boolean);
          if (!error) return done(picked);
          // -128 is how a Mac says the person pressed Cancel. zenity ends with 1. The message could hold a path, so it is dropped.
          if (signal.aborted || (platform === 'darwin' ? err.includes('-128') : platform !== 'win32' && error.code === 1 && !err.trim())) return done([]);
          fail(new LwError('internal', 'The folder chooser could not be opened on this computer.'));
        });
      });
    },
  };
}
