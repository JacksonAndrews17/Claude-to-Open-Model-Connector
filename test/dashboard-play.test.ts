import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { Event } from '../src/contract/index.ts';
import { TOOLS } from '../src/contract/tools.ts';
import { applyStatus, createFloor, reduce } from '../dashboard/floor.js';

// The page joins these files into one script, so the demo is tested the same way.
const read = (f: string) => readFileSync(new URL(`../dashboard/${f}.js`, import.meta.url), 'utf8').replace(/^export /gm, '');
const { playSource, playParts, playSends, PLAY_JOBS, PLAY_STEPS } = new Function(`${read('sources')}\n${read('play')}\nreturn { playSource, playParts, playSends, PLAY_JOBS, PLAY_STEPS }`)();

function world() {
  let now = 0, id = 0;
  const timers = new Map<number, { at: number; f: () => void }>();
  const floor = createFloor(), events: any[] = [];
  const play = playSource({
    batch(b: any) {
      if (b.status) applyStatus(floor, TOOLS.floor_status.output.parse(b.status));
      for (const e of b.events) { events.push(Event.parse(e)); reduce(floor, e); }
    },
  }, { startedAt: Date.parse('2027-01-10T10:00:00Z'), clock: {
    now: () => now, setTimeout: (f: () => void, ms: number) => { timers.set(++id, { at: now + ms, f }); return id; }, clearTimeout: (n: number) => timers.delete(n),
  } });
  const run = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]); now = next[1].at; next[1].f();
    }
    now = end;
  };
  play.start();
  return { play, floor, events, run, files: () => [...floor.files.values()] as any[] };
}

test('demo: the visitor decides what Claude gets, and the answer follows from it', () => {
  const w = world();
  w.play.ask('contracts');
  w.run(60_000);
  assert.equal(w.floor.door.waiting, 6);
  assert.equal(w.floor.charsToClaude, 0);
  const [a, b, c, ...rest] = w.files().map(f => f.key);
  assert.ok(w.play.decide(a, 'approved'));
  assert.equal(w.play.decide(a, 'approved'), false);
  w.play.decide(b, 'rejected');
  w.play.decide(c, 'edited', 'Yes, 10 days.');
  for (const k of rest) w.play.decide(k, 'approved');
  w.run(5_000);
  assert.deepEqual(w.files().map(f => f.state), ['approved', 'rejected', 'edited', 'approved', 'approved', 'approved']);
  assert.ok(w.files().every(f => (f.at === 'desk') === !!f.got));
  const job = w.play.job('job_1');
  assert.equal(w.floor.jobs.get('job_1')!.status, 'done');
  assert.match(job.answer, /^4 of the 5 answers .*file_003 \(10 days\).* no answer for 1 file/);
  assert.ok(job.got.every((g: any) => !/Varga|knee|4471/.test(g.text)));
});

test('demo: a looser level lets through what the checks miss', () => {
  const w = world();
  w.play.setLevel('contracts', 'ask_if_flagged');
  w.play.ask('contracts');
  w.run(60_000);
  assert.deepEqual(w.files().map(f => f.state), ['waiting', 'auto', 'auto', 'waiting', 'waiting', 'auto']);
  assert.match(w.play.job('job_1').got.map((g: any) => g.text).join(), /knee surgery/);
});

test('demo: a detail the visitor leaves visible still waits, and reaches Claude only when approved', () => {
  const w = world();
  w.play.setPrivacy('contracts', 'numbers', true);
  w.play.setPrivacy('contracts', 'file_names', true);
  w.play.setLevel('contracts', 'ask_if_flagged');
  w.play.ask('contracts');
  w.run(60_000);
  const f = w.files()[3];
  assert.equal(f.state, 'waiting');
  assert.ok(!w.play.job('job_1').got.some((g: any) => /4471/.test(g.text)));
  w.play.decide(f.key, 'approved');
  w.run(5_000);
  assert.ok(w.play.job('job_1').got.some((g: any) => g.alias === 'Print supplier' && /4471/.test(g.text)));
});

test('demo: open folders pass straight through, a failed file ends the job, and stopping ends everything', () => {
  const w = world();
  w.play.ask('guides');
  w.run(60_000);
  assert.ok(w.files().every(f => f.state === 'sent' && f.got));
  assert.ok(w.events.some(e => e.type === 'unit.retried'));
  w.play.setLevel('staff-notes', 'auto');
  w.play.ask('notes');
  w.run(60_000);
  assert.equal(w.floor.jobs.get('job_2')!.status, 'done');
  assert.equal(w.files().filter(f => f.state === 'failed').length, 1);
  w.play.ask('contracts');
  w.run(6_000);
  assert.ok(w.floor.running);
  w.play.stopAll();
  assert.equal(w.floor.running + w.floor.queued + w.floor.door.waiting, 0);
  const n = w.events.length;
  w.run(60_000);
  assert.equal(w.events.length, n);
  w.play.resume();
  w.play.ask('contracts');
  w.run(5_000);
  w.play.cancel('job_4');
  assert.equal(w.floor.jobs.get('job_4')!.status, 'cancelled');
});

test('demo: pausing holds everything where it is', () => {
  const w = world();
  w.play.ask('contracts');
  w.run(2_000);
  w.play.pause();
  const n = w.events.length;
  w.run(60_000);
  assert.equal(w.events.length, n);
  w.play.play();
  w.run(60_000);
  assert.equal(w.floor.door.waiting, 6);
});

test('demo: marked text splits into plain, hidden and missed parts', () => {
  assert.equal(playSends('Ask [[name 1|Ada]] about ((her knee)).'), 'Ask [name 1] about her knee.');
  assert.deepEqual(playParts('a [[x 1|b]]').map((p: any) => p.kind), ['plain', 'hidden']);
  for (const j of Object.values(PLAY_JOBS) as any[]) for (const d of j.docs) assert.ok(d.fails || d.answer, d.name);
});

test('the demo keeps the file names Claude was given, also after they are hidden again', () => {
  const play = playSource({ batch() {} }, { startedAt: 0 });
  play.start();
  assert.deepEqual(play.names('public-guides'), []);
  play.ask('contracts');
  assert.equal(play.names('public-guides').length, 8);
  assert.deepEqual(play.names('contracts'), []);
  play.setPrivacy('contracts', 'file_names', true);
  assert.deepEqual(play.names('contracts'), []);
  play.ask('notes');
  assert.equal(play.names('contracts').length, 6);
  play.setPrivacy('contracts', 'file_names', false);
  assert.equal(play.names('contracts').length, 6);
  play.stop();
});

test('demo: a job with steps stays with the visitor, and Claude and the log hear only that it began', () => {
  const w = world();
  w.play.plan();
  assert.equal(w.play.steps.state, 'to_start');
  w.play.startSteps();
  w.run(60_000);
  assert.equal(w.play.steps.state, 'done');
  assert.equal(w.events.filter(e => e.type === 'job.with_person').length, 1);
  assert.equal(w.floor.charsToClaude + w.floor.door.waiting + w.floor.files.size, 0);
  assert.ok(!PLAY_STEPS.docs.some((d: any) => JSON.stringify(w.events).includes(d.from)));
  const wrong = () => w.play.steps.docs.filter((d: any) => d.right && d[d.right[0]] !== d.right[1]).length;
  assert.equal(wrong(), 2);
  w.play.changeStep(3, { due: '24 February', total: '129.60' });
  assert.equal(w.play.steps.docs[3].warn, null);
  assert.equal(wrong(), 1);
});

test('demo: the trial of a job with steps stops at the door, and stopping everything stops the full job', () => {
  const w = world();
  w.play.plan();
  const id = w.play.tryFirst();
  w.run(60_000);
  assert.equal(w.floor.door.waiting, PLAY_STEPS.trial);
  for (const f of w.files()) w.play.decide(f.key, 'approved');
  w.run(5_000);
  assert.ok(w.play.job(id).got.every((g: any) => !PLAY_STEPS.docs.some((d: any) => g.text.includes(d.from) || g.alias === d.name)));
  w.play.startSteps();
  w.run(2_000);
  w.play.stopAll();
  w.run(60_000);
  assert.equal(w.play.steps.state, 'stopped');
});
