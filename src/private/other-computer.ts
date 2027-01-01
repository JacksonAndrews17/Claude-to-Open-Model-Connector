/**
 * A model on another computer at home, for a person whose own computer is too small. It is off until the person names
 * one address and confirms it. Files then travel over the home network, and the usual model apps don't encrypt that.
 * So private text only goes to the very computer that was agreed: same address, same network card, looked up again
 * before every request. On another network, where a stranger may have that address, nothing is sent.
 */
import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import type { Config } from '../contract/config.ts';
import { LwError } from '../contract/common.ts';
import { checkModelUrl, editConfig, loadConfig } from '../core/config.ts';
import { createModelClient } from '../core/model.ts';
import { findModels } from '../setup.ts';
import { readAgreed, writeAgreed } from './agreed.ts';

const HERE = ['127.0.0.1', 'localhost', '[::1]'];
/** What a card's address looks like in every system's own list. Windows uses dashes, and a Mac leaves out leading zeros. */
const CARD = /(?:^|[\s(])((?:[0-9a-f]{1,2}[:-]){5}[0-9a-f]{1,2})(?=[\s)]|$)/i;

export interface OtherDeps {
  /** The card that answers at an address on this network, if this computer has just spoken to it. */
  card?: (ip: string) => Promise<string | undefined>;
  /** Ports of the usual model apps. */ ports?: readonly number[]; resolve?: (name: string) => Promise<string>;
}
const run = (file: string, args: string[]) => new Promise<string>(ok => { execFile(file, args, { timeout: 3000, encoding: 'utf8', windowsHide: true }, (_e, out) => ok(out ?? '')) });
export function parseCard(list: string, ip: string): string | undefined {
  // The address has to stand alone, or 192.168.1.2 would match the line of 192.168.1.20.
  const line = list.split('\n').find(l => l.split(/[\s()]+/).includes(ip)), hit = line && CARD.exec(line)?.[1];
  const card = hit && hit.toLowerCase().split(/[:-]/).map(x => x.padStart(2, '0')).join(':');
  return card && card !== '00:00:00:00:00:00' && card !== 'ff:ff:ff:ff:ff:ff' ? card : undefined;
}
async function systemCard(ip: string): Promise<string | undefined> {
  const list = process.platform === 'linux' ? await readFile('/proc/net/arp', 'utf8').catch(() => '')
    : process.platform === 'win32' ? await run(`${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\arp.exe`, ['-a', ip])
    : await run('/usr/sbin/arp', ['-n', ip]);
  return parseCard(list, ip);
}

/** Where the model in the settings is. `agreed` is the only other computer private text may go to. */
export function modelPlace(home: string, c: Pick<Config, 'model'>): 'here' | 'agreed' | 'elsewhere' {
  const url = checkModelUrl(c.model);
  if (HERE.includes(url.hostname)) return 'here';
  return readAgreed(home).other?.origin === url.origin ? 'agreed' : 'elsewhere';
}

/** What to show while the model is not on this computer. */
export function otherInUse(home: string): { address: string; model: string; encrypted: boolean; agreed: boolean } | undefined {
  let c: Config;
  try { c = loadConfig(home) } catch { return undefined }
  const place = modelPlace(home, c), url = new URL(c.model.base_url);
  return place === 'here' ? undefined : { address: url.hostname, model: c.model.name, encrypted: url.protocol === 'https:', agreed: place === 'agreed' };
}

const notIt = () => new LwError('model_offline', 'The other computer could not be recognized on this network, so nothing was sent to it. The person can check it in the Halfdoor app, in Settings.');
/** Run right before text is sent, after the computer has answered a first question without any text in it. */
export async function stillTheSame(home: string, base_url: string, d: OtherDeps = {}): Promise<void> {
  const url = new URL(base_url), other = readAgreed(home).other;
  // The person may have gone back to this computer while a job was running.
  if (!other || other.origin !== url.origin) throw notIt();
  if (await (d.card ?? systemCard)(url.hostname) !== other.card) throw notIt();
}

export function createOther(home: string, d: OtherDeps = {}) {
  const { card = systemCard, ports = [11434, 1234], resolve = async (name: string) => (await lookup(name, { family: 4 })).address } = d;
  const wrong = () => new LwError('bad_input', 'Type the address of a computer on your home network, such as 192.168.1.20 or study-pc.local.');

  /** Turns what the person typed into the addresses to try. Only numbers of a home network come out. */
  async function addresses(typed: string): Promise<string[]> {
    let url: URL;
    try { url = new URL(/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `http://${typed.trim()}`) } catch { throw wrong() }
    if (url.username || url.password) throw wrong();
    let ip = url.hostname;
    if (!isIPv4(ip)) {
      if (!/^[a-z0-9-]{1,63}(\.local)?$/i.test(ip)) throw wrong();
      try { ip = await resolve(ip) } catch { throw new LwError('bad_input', 'No computer with that name was found. Try its number instead, such as 192.168.1.20.') }
    }
    const list = (url.port ? [url.port] : url.protocol === 'https:' ? [443] : ports).map(p => new URL(`${url.protocol}//${ip}:${p}`).origin);
    try { for (const o of list) if (HERE.includes(checkModelUrl({ base_url: o, allow_local_network: true }).hostname)) throw wrong() } catch { throw wrong() }
    return list;
  }
  const look = async (typed: string) => {
    const found = await findModels((await addresses(typed)).map(o => [o, `${o}/v1`] as const)), hit = found.find(f => f.models.length);
    if (!hit) throw new LwError('model_offline', found.length ? 'That computer answered, but it has no model that can be used.' : 'No model app answered there. Check that the other computer is on, that its model app is open, and that the app may be used from the network.');
    const ip = new URL(hit.app).hostname, seen = await card(ip);
    if (!seen) throw new LwError('bad_input', 'That address is not on the same network as this computer, so it can\'t be used.');
    return { origin: hit.app, address: ip, encrypted: hit.app.startsWith('https:'), models: hit.models, card: seen };
  };

  return {
    async look(typed: string) { const { card: _card, ...shown } = await look(typed); return shown },
    async use(origin: string, name: string, confirm?: boolean): Promise<void> {
      const { card: seen, ...o } = await look(origin);
      if (!o.models.includes(name)) throw new LwError('bad_input', 'That computer does not have this model any more. Look again.');
      if (confirm !== true) throw new LwError('needs_confirmation', 'Your files would travel to another computer, so it needs your confirmation.');
      const c = loadConfig(home), model = { ...c.model, base_url: `${o.origin}/v1`, name, allow_local_network: true };
      // Refuses a model that the other computer itself passes on to a company.
      await createModelClient({ ...c, model }).probe();
      const before = modelPlace(home, c) === 'here' ? { base_url: c.model.base_url, name: c.model.name } : readAgreed(home).other?.before;
      writeAgreed(home, { other: { origin: o.origin, card: seen, ...(before && { before }) } });
      editConfig(home, raw => { const { context_tokens: _old, ...rest } = raw.model as Record<string, unknown>; raw.model = { ...rest, base_url: model.base_url, name, allow_local_network: true } });
    },
    /** Back to the model that was used on this computer. Only the person asks for this: Halfdoor never switches by itself. */
    stop(): void {
      const before = readAgreed(home).other?.before;
      if (!before) throw new LwError('bad_input', 'Choose a model on this computer first.');
      editConfig(home, raw => { const { allow_local_network: _a, context_tokens: _c, ...rest } = raw.model as Record<string, unknown>; raw.model = { ...rest, ...before } });
      writeAgreed(home, { other: undefined });
    },
  };
}
