/** Whether people in this computer's region write the day or the month first. Nothing is sent anywhere to find out. */
import { execFileSync } from 'node:child_process';

export type DateOrder = 'day' | 'month';

/** What a region does with 17/11/2026. One that starts with the year says nothing about 03/04/2026. */
export function orderOf(locale: string): DateOrder | undefined {
  // A Mac set to English (US) with another region says en_US@rg=gbzzzz.
  const [name, more = ''] = locale.split('@'), region = /\brg=([a-z]{2})zzzz/i.exec(more)?.[1], tag = name!.split('.')[0]!.replaceAll('_', '-');
  if (!/^[a-z]{2,3}-/i.test(tag)) return undefined;
  try {
    const at = new Intl.DateTimeFormat(region ? `${tag.split('-')[0]}-${region}` : tag, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(0)).map(p => p.type).filter(t => t !== 'literal');
    return at[0] === 'day' ? 'day' : at[0] === 'month' ? 'month' : undefined;
  } catch { return undefined }
}

/** A program without a window gets no region from a Mac or Linux by itself, and would take everyone for American. */
export function regionOrder(o: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; mac?: () => string } = {}): DateOrder | undefined {
  const { platform = process.platform, env = process.env } = o;
  try {
    if (platform === 'darwin') return orderOf((o.mac ?? (() => execFileSync('/usr/bin/defaults', ['read', '-g', 'AppleLocale'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] })))().trim());
    return orderOf(platform === 'win32' ? Intl.DateTimeFormat().resolvedOptions().locale : env.LC_ALL || env.LC_TIME || env.LANG || '');
  } catch { return undefined }
}
