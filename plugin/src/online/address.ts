/** Where an address really leads: the web, this computer and the home network, or a place that is never opened. */
import { BlockList, isIP } from 'node:net';
import { LwError } from '../contract/common.ts';

export type Where = 'web' | 'home' | 'closed';
const list = (...nets: [string, number, ('ipv4' | 'ipv6')?][]) => { const b = new BlockList(); for (const [a, n, t = 'ipv4'] of nets) b.addSubnet(a, n, t); return b };
const HOME = list(['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], ['127.0.0.0', 8], ['fc00::', 7, 'ipv6'], ['::1', 128, 'ipv6']);
/** Link-local holds the secrets of rented machines, and the rest can't be a website. */
const CLOSED = list(['0.0.0.0', 8], ['169.254.0.0', 16], ['192.0.0.0', 24], ['192.0.2.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]);
/** The part of IPv6 that the web uses, and what in it only wraps an older address. */
const WEB6 = list(['2000::', 3, 'ipv6']), WRAPS6 = list(['2002::', 16, 'ipv6'], ['2001::', 23, 'ipv6'], ['2001:db8::', 32, 'ipv6']);

export function whereIs(address: string): Where {
  const v = isIP(address);
  if (v === 4) return CLOSED.check(address) ? 'closed' : HOME.check(address) ? 'home' : 'web';
  if (v !== 6) return 'closed';
  // An IPv4 address written as IPv6 (::ffff:10.0.0.1), or passed on by a network that only speaks IPv6 (64:ff9b::).
  const full = new URL(`http://[${address}]/`).hostname.slice(1, -1), old = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(full);
  if (old) { const n = [parseInt(old[1]!, 16), parseInt(old[2]!, 16)]; return whereIs(n.flatMap(x => [x >> 8, x & 255]).join('.')) }
  if (HOME.check(address, 'ipv6')) return 'home';
  return WEB6.check(address, 'ipv6') && !WRAPS6.check(address, 'ipv6') ? 'web' : 'closed';
}

const MOST = 500;
/** An address as it may be opened, or an error that says what is wrong with it. */
export function readAddress(text: string, base?: URL): URL {
  const no = (why: string) => new LwError('bad_input', why);
  if (text.length > (base ? 2000 : MOST)) throw no('The address is too long.');
  let u: URL;
  try { u = new URL(text, base) } catch { throw no('That is not a web address.') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw no('Only http and https addresses can be opened.');
  if (u.username || u.password) throw no('The address holds a name or a password.');
  u.hash = '';
  return u;
}
export const hostOf = (u: URL): string => u.hostname.replace(/^\[|\]$/g, '');
