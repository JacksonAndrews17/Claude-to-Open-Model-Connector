/**
 * Lets one terminal window show what is waiting, after the person says yes in the Halfdoor window.
 * Anything running as the person can reach the socket that asks for this, Claude Code's commands
 * included. So asking gives out nothing but a number, and only a click in the signed-in window,
 * which the socket cannot make, turns the request into a token.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { LwError } from '../contract/index.ts';

const ASK_MS = 2 * 60_000, CLAIM_MS = 30_000, IDLE_MS = 15 * 60_000, REST_MS = 60_000, MANY_MS = 10 * 60_000, MANY = 5, HERE_MS = 10_000;

interface Ask { id: string; number: number; hash: string; until: number; allowed: boolean; stops: number }
export interface TerminalAsk { id: string; number: number; until: string }
export type Claim = { state: 'waiting' | 'denied' | 'gone' } | { state: 'allowed'; port: number; token: string };

export interface Pairing {
  /** `hash` is the SHA-256 of a secret that stays in the asking terminal, so nobody else can collect the answer. */
  ask(hash: string): { id: string; number: number };
  /** What became of a request. The token comes out once, and only for the secret behind the hash. */
  claim(id: string, secret: string): Claim;
  /** The terminal gave up waiting. */
  cancel(id: string, secret: string): void;
  /* The rest is for the page and its server, never for the socket. */
  waiting(): TerminalAsk | undefined;
  allow(id: string): void;
  deny(id: string): void;
  /** Whether this is the connected terminal's token. */
  check(token: string): boolean;
  /** The person did something there. Looking for news by itself does not count, or a forgotten terminal would stay signed in. */
  used(): void;
  readonly on: boolean;
  /** The terminal asked for news a moment ago, so the person is looking at it. */
  readonly here: boolean;
  end(): void;
}

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
/** Compares digests, so neither the time taken nor the length says anything about the secret. */
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));

/** `stops` goes up on every "Stop everything", whoever pressed it. A request or a token from before it is dead. */
export function createPairing(o: { now: () => number; port: () => number; stops: () => number }): Pairing {
  const { now, port, stops } = o;
  let ask: Ask | undefined, last: { id: string; hash: string } | undefined, token: string | undefined;
  let lastUse = 0, lastSeen = 0, tokenStops = 0, restUntil = 0, asked: number[] = [];

  const sweep = () => {
    if (ask && (now() >= ask.until || ask.stops !== stops())) { if (!ask.allowed) restUntil = now() + REST_MS; ask = undefined }
    if (token && (now() - lastUse >= IDLE_MS || tokenStops !== stops())) token = undefined;
  };
  /** Still undecided. Once the person said yes, only the terminal that asked has anything to do with it. */
  const open = (id: string) => {
    sweep();
    if (!ask || ask.allowed || ask.id !== id) throw new LwError('bad_input', 'That terminal is not asking any more.');
    return ask;
  };

  return {
    ask(hash) {
      sweep();
      if (ask) throw new LwError('bad_input', 'Another terminal is already asking, and it was not this one. If you did not start it yourself, press "No, block it" in the Halfdoor window.');
      asked = asked.filter(t => now() - t < MANY_MS);
      if (now() < restUntil || asked.length >= MANY) throw new LwError('bad_input', 'A terminal asked a moment ago. Wait a little and try again, or use the Halfdoor window.');
      asked.push(now());
      ask = { id: randomBytes(12).toString('base64url'), number: randomInt(10, 100), hash, until: now() + ASK_MS, allowed: false, stops: stops() };
      return { id: ask.id, number: ask.number };
    },
    claim(id, secret) {
      sweep();
      const a = ask;
      if (a && a.id === id && same(digest(secret), a.hash)) {
        if (!a.allowed) return { state: 'waiting' };
        ask = undefined;
        token = randomBytes(32).toString('base64url'); // A terminal connected earlier stops working.
        lastUse = lastSeen = now(); tokenStops = stops();
        return { state: 'allowed', port: port(), token };
      }
      return { state: last && last.id === id && same(digest(secret), last.hash) ? 'denied' : 'gone' };
    },
    cancel(id, secret) { if (ask && ask.id === id && same(digest(secret), ask.hash)) ask = undefined },

    waiting() { sweep(); return ask && !ask.allowed ? { id: ask.id, number: ask.number, until: new Date(ask.until).toISOString() } : undefined },
    allow(id) { const a = open(id); a.allowed = true; a.until = now() + CLAIM_MS; asked = [] },
    deny(id) { const a = open(id); last = { id: a.id, hash: a.hash }; ask = undefined; restUntil = now() + REST_MS },
    check(given) { sweep(); if (!token || !same(given, token)) return false; lastSeen = now(); return true },
    used() { lastUse = now() },
    get on() { sweep(); return token !== undefined },
    get here() { sweep(); return token !== undefined && now() - lastSeen < HERE_MS },
    end() { token = undefined },
  };
}
