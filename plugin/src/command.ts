import { basename } from 'node:path';

/**
 * The command to type in a terminal. Only an npm install puts "local-workers" on the computer. The
 * plugin and the desktop file do not, so their users get the full path. Never send this to Claude:
 * it holds the account name.
 */
export function command(rest: string, script = process.argv[1] ?? '', node = process.execPath): string {
  if (/^local-workers(\.cmd)?$/.test(basename(script))) return `local-workers ${rest}`;
  const bundled = basename(node) === 'node' && basename(node.slice(0, -5)) === 'runtime';
  return `${bundled ? `"${node}"` : 'node'} "${script}" ${rest}`;
}
