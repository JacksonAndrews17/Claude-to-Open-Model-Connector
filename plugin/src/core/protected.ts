/**
 * Places Halfdoor does not read. Two kinds:
 * - Files and folders that look like stores of passwords or keys. Never read, in any folder.
 * - System folders, app data and other people's accounts. Left out when someone picks a whole
 *   drive, a whole home folder or the whole computer.
 * Names are all this can go by. A password inside an ordinary document is not noticed here.
 */
import { homedir, userInfo } from 'node:os';
import { posix, win32 } from 'node:path';

const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const SEP = '[\\s._-]';
const WORDS = [
  'pass(?:word|code|phrase|key)s?', 'passwd', 'kennworte?r?', 'passworte?r?', 'contrasenas?', 'mots? de passe', 'logins?', 'log-ins?', 'credentials?',
  `(?:api|access|private|secret|recovery|encryption|ssh|bitlocker|filevault|licen[cs]e|product)${SEP}?keys?`,
  `(?:recovery|backup|2fa|security)${SEP}?(?:codes?|phrases?|kit)`, `seed${SEP}?phrases?`, `emergency${SEP}?kit`,
  'id_(?:rsa|dsa|ecdsa|ed25519)', `service${SEP}?account`,
].join('|');
// "Trade secrets" is an ordinary legal document, so "secrets" counts only when it is the whole name.
const TAIL = `(?:${SEP}*(?:\\(?\\d+\\)?|export|backup|list|copy|final|new|old|file|[0-9a-f]{8}[0-9a-f-]*))*`;
const SECRET = new RegExp(`^(?:(?:.*${SEP})?(?:${WORDS})|secrets?)${TAIL}$`);
const STORES = new Set(['keychains', 'keyrings', '1password', 'bitwarden', 'keepass', 'keepassxc', 'lastpass', 'dashlane', 'gnupg', 'ssh']);

// Program code is often called login.ts or passwords.py, and holds neither.
const CODE = /\.(?:m?[jt]sx?|c[jt]s|vue|svelte|py|rb|go|rs|java|kts?|cc?|cpp|h|hpp|cs|swift|mm?|php|pl|lua|scala|clj|exs?|erl|hs|ml|dart|sh|bash|zsh|fish|ps1|bat|sql|s?css|sass|less|gradle|proto|graphql|tf|html?)$/;

/** True when a file or folder name looks like a store of passwords or keys. */
export function looksSecret(name: string, folder = false): boolean {
  const n = plain(name);
  // A folder just called "Secret" may hold any kind of paper.
  if (folder) return STORES.has(n) || (SECRET.test(n) && n !== 'secret' && !/log-?in/.test(n));
  return !CODE.test(n) && SECRET.test(n.replace(/\.[a-z0-9]{1,5}$/, ''));
}

export interface Machine { platform: NodeJS.Platform; /** The account's own home folder, as real paths. */ homes: string[] }
export const thisMachine = (): Machine => ({ platform: process.platform, homes: [...new Set([homedir(), userInfo().homedir])] });

const MAC = ['System', 'Library', 'Applications', 'private', 'usr', 'bin', 'sbin', 'opt', 'etc', 'var', 'tmp', 'dev', 'cores', 'Network', 'net', 'home'];
const LINUX = ['proc', 'sys', 'dev', 'run', 'etc', 'boot', 'usr', 'bin', 'sbin', 'lib', 'lib32', 'lib64', 'libx32', 'var', 'tmp', 'root', 'snap', 'opt', 'lost+found'];
const WINDOWS = ['Windows', 'Windows.old', 'Program Files', 'Program Files (x86)', 'ProgramData', '$Recycle.Bin', 'System Volume Information', 'Recovery', 'PerfLogs', 'MSOCache', 'Config.Msi', 'inetpub', '$WinREAgent', '$SysReset'];
const SHARED = new Set(['shared', 'public']);
const IN_HOME: Partial<Record<NodeJS.Platform, string[]>> = { darwin: ['Library', 'Applications'], win32: ['AppData', 'Application Data', 'Local Settings'] };
// A Mac shows these folders as single files. They hold app or photo data.
const PACKAGE = /\.(?:app|framework|bundle|plugin|kext|lproj|xcodeproj|photoslibrary|photolibrary|musiclibrary|tvlibrary|imovielibrary|fcpbundle|logicx|band|sparsebundle|backupdb|pkg)$/i;
const MADE_BY_TOOLS = new Set(['venv', '__pycache__', 'site-packages']);

/** True for one folder that a whole drive, home folder or computer leaves out, along with all it holds. */
export function systemPlace(path: string, m: Machine = thisMachine()): boolean {
  const p = m.platform === 'win32' ? win32 : posix;
  const fold = (s: string) => m.platform === 'linux' ? s : s.normalize('NFC').toLowerCase();
  const same = (a: string, b: string) => fold(p.normalize(a)) === fold(p.normalize(b));
  const name = p.basename(path), dir = p.dirname(path), top = p.parse(path).root;
  // Your own home folder always counts as yours, even one inside a system folder.
  if (m.homes.some(h => same(h, path) || fold(h).startsWith(fold(path.endsWith(p.sep) ? path : path + p.sep)))) return false;
  if (PACKAGE.test(name) || MADE_BY_TOOLS.has(name.toLowerCase())) return true;
  // All of a system folder, except an account's own home inside it.
  const first = fold(p.relative(top, path).split(p.sep)[0]!), mine = m.homes.some(h => fold(path).startsWith(fold(h + p.sep)));
  if (!mine && (m.platform === 'win32' ? WINDOWS : m.platform === 'darwin' ? MAC : LINUX).some(n => fold(n) === first)) return true;
  // An old system disk plugged into a Mac.
  if (m.platform === 'darwin' && same(p.dirname(dir), '/Volumes') && fold(name) === 'system') return true;
  if (m.homes.some(h => same(dir, h) && IN_HOME[m.platform]?.some(n => fold(n) === fold(name)))) return true;
  // Other people's accounts on this computer.
  const users = m.platform === 'darwin' ? '/Users' : m.platform === 'win32' ? `${top}Users` : '/home';
  return same(dir, users) && !SHARED.has(name.toLowerCase());
}
