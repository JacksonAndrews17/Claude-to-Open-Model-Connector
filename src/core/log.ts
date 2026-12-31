import { closeSync, existsSync, fstatSync, ftruncateSync, openSync, readFileSync, writeSync } from 'node:fs';
import { CONTRACT_VERSION, Event, parseEvent } from '../contract/index.ts';
import type { NewEvent } from '../contract/index.ts';
import type { EventLog } from './api.ts';

/** Append-only event log. Everything is checked against the contract before it is written. */
export function openEventLog(path: string, now: () => Date = () => new Date()): EventLog {
  const events: Event[] = [];
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const fd = openSync(path, 'a', 0o600);
  // A crash can leave half a line at the end. Drop only that; a bad line elsewhere is a real error.
  const whole = text.slice(0, text.lastIndexOf('\n') + 1);
  if (whole.length < text.length) ftruncateSync(fd, Buffer.byteLength(whole));
  for (const line of whole.split('\n')) if (line) events.push(parseEvent(line));
  events.forEach((e, i) => { if (e.seq !== i + 1) throw new Error(`event log: expected seq ${i + 1}, found ${e.seq}`) });

  return {
    get lastSeq() { return events.length },
    append(e: NewEvent) {
      const full = Event.parse({ v: CONTRACT_VERSION, seq: events.length + 1, ts: now().toISOString(), ...e });
      const line = Buffer.from(JSON.stringify(full) + '\n'), size = fstatSync(fd).size;
      try {
        if (writeSync(fd, line) !== line.length) throw new Error('short write');
      } catch (err) { ftruncateSync(fd, size); throw err }
      events.push(full);
      return full;
    },
    read(after, limit) {
      const page = events.slice(after, after + limit);
      return { events: page, last_seq: events.length, more: after + page.length < events.length };
    },
    close() { closeSync(fd) },
  };
}
