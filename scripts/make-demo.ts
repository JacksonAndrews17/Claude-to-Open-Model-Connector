// Writes fixtures/demo-run.jsonl: an invented run of about 95 seconds for the dashboard. Same bytes every time.
import { writeFileSync } from 'node:fs';
import { Event } from '../src/contract/index.ts';

export function makeDemo(): string {
  const start = Date.parse('2027-01-10T10:00:00Z'), model = 'example-model';
  const server = { kind: 'server' }, person = { kind: 'person' }, claude = { kind: 'claude', id: 'claude-desktop' };
  let seed = 7, now = 0, seq = 0, items = 0, receipts = 0, decided = 0;
  const rand = (lo: number, hi: number) => {
    seed = (seed * 48271) % 2147483647;
    return lo + (seed % (hi - lo + 1));
  };

  const lines: string[] = [];
  const todo: { at: number; run: () => void }[] = [];
  const later = (ms: number, run: () => void) => todo.push({ at: now + ms, run });
  const emit = (type: string, fields: object, gap = rand(2, 19)) => {
    now += gap;
    const e = { v: 1, seq: ++seq, ts: new Date(start + now).toISOString(), type, ...fields };
    Event.parse(e);
    lines.push(JSON.stringify(e));
  };

  type Job = {
    id: string; source: string; mode: 'open' | 'private'; role: string; label: string; units: number; level?: string;
    done: number; failed: number; waiting: number; ended: boolean; retry: number[]; fail: number[];
    released: { n: number; chars: number };
  };
  type Task = { job: Job; index: number; tries: number };
  const queue: Task[] = [], idle = [1, 2, 3, 4], door: { job: Job; item: { id: string; unit_id: string }; chars: number }[] = [];
  let deciding = false;

  const of = (j: Job) => ({ job_id: j.id, mode: j.mode });
  const called = (tool: string, j?: Job) => emit('claude.called', { actor: claude, tool, ...(j && { job_id: j.id }) });
  const step = (text: string) => emit('claude.step', { actor: claude, text });

  const receive = (j: Job) => {
    const { n, chars } = j.released;
    if (!n) return;
    j.released = { n: 0, chars: 0 };
    called('check_job', j);
    emit('claude.received', { actor: claude, tool: 'check_job', ...of(j), items: n, chars });
  };
  const release = (j: Job, chars: number) => { j.released.n++; j.released.chars += chars; };

  const maybeEnd = (j: Job) => {
    if (j.ended || j.done + j.failed < j.units || j.waiting) return;
    j.ended = true;
    emit('job.done', { ...of(j), actor: server, totals: { done: j.done, failed: j.failed, cancelled: 0 } });
    later(rand(350, 800), () => receive(j));
    later(rand(1200, 1900), () => {
      called('get_receipt', j);
      emit('receipt.created', { actor: server, job_id: j.id, receipt_id: `rcpt_${++receipts}` });
    });
  };

  // The person looks at one waiting result at a time.
  const decide = () => {
    if (deciding || !door.length) return;
    deciding = true;
    later(rand(2100, 4200), () => {
      const { job: j, item, chars: held } = door.shift()!;
      const n = ++decided;
      const type = n === 4 ? 'gate.edited' : n === 7 ? 'gate.rejected' : 'gate.approved';
      // Only released text has its size logged.
      const chars = type === 'gate.edited' ? held - 31 : held;
      emit(type, { ...of(j), actor: person, item: type === 'gate.rejected' ? item : { ...item, chars } });
      j.waiting--;
      if (type !== 'gate.rejected') release(j, chars);
      if (j.released.n >= 3) later(rand(300, 900), () => receive(j));
      deciding = false;
      decide();
      maybeEnd(j);
    });
  };

  const run = (n: number, task: Task) => {
    const { job: j, index } = task;
    const unit = { id: `u${index}`, index, of: j.units };
    const actor = { kind: 'local', id: `worker-${n}`, role: j.role, model };
    const chars_in = rand(1800, 4200);
    emit('unit.started', { ...of(j), actor, unit, metrics: { chars_in } });
    const began = now;
    // A private job's events say nothing about an answer's size or time, or why it went wrong.
    const hidden = j.mode === 'private', error_code = hidden ? 'withheld' : 'bad_format';
    later(rand(2300, 6500), () => {
      if (task.tries++ === 0 && j.retry.includes(index)) {
        emit('unit.retried', { ...of(j), actor, unit, error_code });
        later(rand(80, 240), () => run(n, task));
        return;
      }
      if (j.fail.includes(index)) {
        // A gap of exactly 1 keeps `ms` equal to the time between the two timestamps.
        emit('unit.failed', { ...of(j), actor, unit, error_code, metrics: hidden ? {} : { ms: now + 1 - began } }, 1);
        j.failed++;
      } else {
        const chars_out = rand(48, 210), ms = now + 1 - began;
        emit('unit.done', { ...of(j), actor, unit, metrics: hidden ? { chars_in } : { chars_in, chars_out, ms } }, 1);
        j.done++;
        if (j.mode === 'open') release(j, chars_out);
        else {
          const item = { id: `item_${++items}`, unit_id: unit.id };
          if (j.level === 'auto') {
            emit('gate.auto_released', { ...of(j), actor: server, item: { ...item, chars: chars_out }, approval_level: 'auto' });
            release(j, chars_out);
            if (j.released.n >= 3) later(rand(400, 900), () => receive(j));
          } else {
            emit('gate.waiting', { ...of(j), actor: server, item });
            j.waiting++;
            door.push({ job: j, item, chars: chars_out });
            decide();
          }
        }
      }
      idle.push(n);
      dispatch();
      maybeEnd(j);
    });
  };

  const dispatch = () => {
    while (idle.length && queue.length) {
      const n = idle.shift()!, task = queue.shift()!;
      later(rand(90, 420), () => run(n, task));
    }
  };

  const newJob = (id: string, source: string, mode: 'open' | 'private', role: string, label: string, units: number,
    extra: Partial<Job> = {}) => {
    const j: Job = { id, source, mode, role, label, units, done: 0, failed: 0, waiting: 0, ended: false, retry: [], fail: [],
      released: { n: 0, chars: 0 }, ...extra };
    called('start_job', j);
    emit('job.queued', { ...of(j), actor: claude, source_id: source, role, label, units, skipped: 0, ...(j.level && { approval_level: j.level }) });
    for (let index = 1; index <= units; index++) {
      emit('unit.queued', { ...of(j), actor: server, unit: { id: `u${index}`, index, of: units } });
      queue.push({ job: j, index, tries: 0 });
    }
    emit('job.started', { ...of(j), actor: server });
    dispatch();
    later(rand(500, 900), () => called('check_job', j));
  };

  const level = (from: string, to: string, ends?: number) => emit('gate.level_changed', {
    actor: person, source_id: 'test-files', from, to, ...(ends && { ends_at: new Date(start + now + ends).toISOString() }),
  });

  const script: [number, () => void][] = [
    [0, () => emit('server.started', { actor: server, version: '0.0.1' })],
    [640, () => emit('model.online', { actor: server, model, max_parallel: 4 })],
    [1900, () => called('list_sources')],
    [2750, () => step('Sorting the public guides first, then checking the contracts for short notice periods')],
    [3900, () => newJob('job_1', 'public-guides', 'open', 'sorter', 'Sort public guides by topic', 10, { retry: [6] })],
    [12400, () => newJob('job_2', 'contracts', 'private', 'reader', 'Find notice periods under 30 days', 12,
      { level: 'ask_every', retry: [4], fail: [9] })],
    [58300, () => newJob('job_3', 'newsletters', 'private', 'summarizer', 'Summarize this month\'s newsletters', 6, { level: 'auto' })],
    [70200, () => level('ask_every', 'bypass', 30 * 60_000)],
    [82400, () => level('bypass', 'ask_every')],
    [87100, () => step('All three jobs are finished. Writing up the notice periods that were released to me')],
    [94600, () => called('list_sources')],
  ];
  for (const [at, run] of script) todo.push({ at, run });

  while (todo.length) {
    let next = 0;
    todo.forEach((t, i) => { if (t.at < todo[next]!.at) next = i; });
    const [{ at, run }] = todo.splice(next, 1) as [(typeof todo)[number]];
    now = Math.max(now, at);
    run();
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] === import.meta.filename) writeFileSync(new URL('../fixtures/demo-run.jsonl', import.meta.url), makeDemo());
