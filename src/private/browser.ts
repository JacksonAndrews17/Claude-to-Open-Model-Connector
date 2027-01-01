import { execFile } from 'node:child_process';

/** Fixed program paths and no shell, so nothing in the settings or environment picks what runs. */
export function openInBrowser(url: string): void {
  const [cmd, args] = process.platform === 'darwin' ? ['/usr/bin/open', [url]] as const
    : process.platform === 'win32' ? [`${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\rundll32.exe`, ['url.dll,FileProtocolHandler', url]] as const
    : ['/usr/bin/xdg-open', [url]] as const;
  execFile(cmd, args, () => { /* no message: it would hold the address */ });
}
