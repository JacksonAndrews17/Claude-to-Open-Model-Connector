import { basename } from 'node:path';

/**
 * The command to type in a terminal. Only an npm install puts "halfdoor" on the computer. The
 * plugin and the desktop file do not, so their users get the full path. Never send this to Claude:
 * it holds the account name.
 */
export function command(rest: string, script = process.argv[1] ?? '', node = process.execPath): string {
  if (/^halfdoor(\.cmd)?$/.test(basename(script))) return `halfdoor ${rest}`;
  // PowerShell, the usual terminal on Windows, needs the & to run a program whose path is in quotes.
  const bundled = /[\\/]runtime[\\/]node(\.exe)?$/i.exec(node);
  return `${bundled ? `${bundled[1] ? '& ' : ''}"${node}"` : 'node'} "${script}" ${rest}`;
}
