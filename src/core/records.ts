/**
 * Deletes Halfdoor's own old records, by the rule the person chose on the approval page. Nothing is
 * deleted until they choose one. Only three things can go: the text Claude received, results of
 * open folders, and receipts. Never the person's files, the settings or the activity log.
 */
import { randomUUID } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { LwError, RECORD_KINDS, RecordKind } from '../contract/index.ts';
import type { Event } from '../contract/index.ts';
import type { DeletePlan, DeleteRule, RecordsState } from '../private/types.ts';
import type { EventLog } from './api.ts';
import { jobsDir, receiptsDir, receivedPath, recordsRulePath, replaceFile, storedDir } from './home.ts';
import { readReceived } from './record.ts';
import { STORED } from '../work/stored.ts';

const DAY = 86_400_000, CHECK_MS = 3_600_000, LATER_MS = 7 * DAY;
const Saved = z.strictObject({
  mode: z.enum(['off', 'ask', 'auto']), keep_days: z.number().int().min(1).max(3650), kinds: z.array(RecordKind).max(3),
  ask_after: z.iso.datetime().optional(),
});
type Saved = z.infer<typeof Saved>;
const OFF: Saved = { mode: 'off', keep_days: 30, kinds: ['received', 'results'] };

export interface Records {
  state(): RecordsState;
  /** What deleting would remove now. 0 days means everything up to this moment. */
  plan(days: number, kinds: RecordKind[]): DeletePlan;
  setRule(rule: DeleteRule, confirm: boolean): void;
  remove(before: string, kinds: RecordKind[], confirm: boolean): void;
  /** Waiting for the person's yes in "ask" mode. Worked out at start, hourly and after a change, because it reads the files. */
  due(): DeletePlan | undefined;
  later(): void;
  events(): Event[];
  close(): void;
}

export function createRecords(o: {
  home: string; log: EventLog; now: () => Date;
  onDeleted: (gone: { jobs: Set<string>; /** Lists of names went too. */ names: boolean }) => void;
  /** Goes with the text Claude received. Not counted, because Claude can read the counts. */
  onOld?: (before: string) => void;
}): Records {
  const { home, log, now } = o;
  const events = () => log.read(0, Infinity).events;
  let waiting: DeletePlan | undefined;

  /** A rule that cannot be read deletes nothing. */
  function load(): { rule: Saved; broken: boolean } {
    try { return { rule: Saved.parse(JSON.parse(readFileSync(recordsRulePath(home), 'utf8'))), broken: false } }
    catch (e) { return { rule: OFF, broken: (e as NodeJS.ErrnoException).code !== 'ENOENT' } }
  }
  function write(path: string, text: string) {
    const tmp = `${path}.${randomUUID()}.tmp`;
    try { writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' }); replaceFile(tmp, path) } finally { rmSync(tmp, { force: true }) }
  }

  /** What is older than the cut-off. A job's text and results go together, counted from the last time it ended or Claude read it. */
  function find(before: string, kinds: RecordKind[]) {
    const cut = Date.parse(before), last = new Map<string, number>(), open = new Set<string>(), made = new Map<string, number>();
    for (const e of events()) {
      const t = Date.parse(e.ts);
      if (e.type === 'job.queued') open.add(e.job_id);
      else if (e.type === 'job.done' || e.type === 'job.failed' || e.type === 'job.cancelled') { open.delete(e.job_id); last.set(e.job_id, t) }
      else if (e.type === 'claude.received') last.set(e.job_id, t);
      else if (e.type === 'receipt.created') made.set(e.receipt_id, t);
    }
    const oldJob = (id: string, otherwise: number) => !open.has(id) && (last.get(id) ?? otherwise) < cut;

    /** Our own files only, by exact name, and never through a folder that is a link. */
    const files = (dir: string, name: RegExp, old: (id: string, mtime: number) => boolean) => {
      try { if (!lstatSync(dir).isDirectory()) return [] } catch { return [] }
      return readdirSync(dir).flatMap(f => {
        const id = name.exec(f)?.[1], path = join(dir, f);
        try { return id && old(id, lstatSync(path).mtimeMs) ? [{ id, path }] : [] } catch { return [] }
      });
    };

    const lines = kinds.includes('received') ? readReceived(home) : [];
    let next = 0;
    try { next = statSync(receivedPath(home)).mtimeMs } catch { /* nothing received yet */ }
    const keep: string[] = [], gone = { jobs: new Set<string>(), names: false };
    let received = 0;
    // Backwards, so a line that cannot be read counts as old as the one written after it.
    for (const { raw, line } of lines.reverse()) {
      if (line) next = Date.parse(line.ts);
      if (line?.job_id !== undefined ? oldJob(line.job_id, next) : next < cut) {
        received++;
        if (line?.job_id !== undefined) gone.jobs.add(line.job_id); else gone.names = true;
      } else keep.push(raw);
    }
    const results = kinds.includes('results') ? files(jobsDir(home), /^(job_\d+)\.jsonl$/, oldJob) : [], kept = kinds.includes('results') ? files(storedDir(home), STORED, (_, m) => m < cut) : [];
    const receipts = kinds.includes('receipts') ? files(receiptsDir(home), /^(rcpt_\d+)\.json$/, (id, m) => (made.get(id) ?? m) < cut) : [];
    for (const r of [...results, ...kept]) gone.jobs.add(r.id);
    return { keep: keep.reverse(), received, results, /** Results the person keeps to themselves. They see these counted, and the log doesn't say, because Claude reads it. */ kept, receipts, gone };
  }

  function plan(before: string, kinds: RecordKind[]): DeletePlan {
    const f = find(before, kinds);
    return { before, kinds, counts: { received: f.received, results: f.results.length + f.kept.length, receipts: f.receipts.length } };
  }
  const total = (p: DeletePlan) => RECORD_KINDS.reduce((n, k) => n + p.counts[k], 0);
  const cutoff = (days: number) => new Date(now().getTime() - days * DAY).toISOString();

  function erase(before: string, kinds: RecordKind[], by: 'person' | 'server') {
    const f = find(before, kinds), counts = { received: 0, results: 0, receipts: 0 };
    if (kinds.includes('received')) o.onOld?.(before);
    try {
      if (f.received) { write(receivedPath(home), f.keep.map(l => l + '\n').join('')); counts.received = f.received }
      for (const k of ['results', 'receipts'] as const) for (const { path } of f[k]) { rmSync(path, { force: true }); counts[k]++ }
      for (const { path } of f.kept) rmSync(path, { force: true });
    } finally {
      // Logged with what really went, even if it stopped half way.
      const any = counts.received + counts.results + counts.receipts;
      if (any || f.kept.length) o.onDeleted(f.gone);
      if (any) {
        log.append({ type: 'records.deleted', actor: { kind: by }, before, kinds: [...kinds], counts });
      }
    }
  }

  function check() {
    waiting = undefined;
    const { rule } = load();
    if (rule.mode === 'off' || !rule.kinds.length) return;
    if (rule.mode === 'auto') return erase(cutoff(rule.keep_days), rule.kinds, 'server');
    if (rule.ask_after && now().getTime() < Date.parse(rule.ask_after)) return;
    const p = plan(cutoff(rule.keep_days), rule.kinds);
    if (total(p)) waiting = p;
  }
  /** Tidying must never stop Halfdoor itself from working. */
  const tick = () => { try { check() } catch (e) { console.error('old records were not checked:', (e as Error).name) } };
  tick();
  const timer = setInterval(tick, CHECK_MS);
  timer.unref();

  return {
    events,
    state() {
      const { rule: { mode, keep_days, kinds }, broken } = load(), last = events().findLast(e => e.type === 'records.deleted');
      return { rule: { mode, keep_days, kinds }, broken, ...(last?.type === 'records.deleted' && { last: { ts: last.ts, by: last.actor.kind, counts: last.counts } }) };
    },
    plan: (days, kinds) => plan(cutoff(days), kinds),
    setRule(rule, confirm) {
      const kinds = RECORD_KINDS.filter(k => rule.kinds.includes(k)), { rule: was } = load();
      if (rule.mode !== 'off' && !kinds.length) throw new LwError('bad_input', 'Choose at least one kind of record.');
      const more = was.mode !== 'auto' || rule.keep_days < was.keep_days || kinds.some(k => !was.kinds.includes(k));
      if (rule.mode === 'auto' && more && confirm !== true) throw new LwError('needs_confirmation', 'This deletes records without asking, so it needs your confirmation.');
      write(recordsRulePath(home), JSON.stringify({ mode: rule.mode, keep_days: rule.keep_days, kinds } satisfies Saved, null, 2) + '\n');
      log.append({ type: 'records.rule_changed', actor: { kind: 'person' }, mode: rule.mode, keep_days: rule.keep_days, kinds });
      check();
    },
    remove(before, kinds, confirm) {
      if (confirm !== true) throw new LwError('needs_confirmation', 'Deleted records cannot be brought back, so this needs your confirmation.');
      if (Date.parse(before) > now().getTime()) throw new LwError('bad_input', 'That moment has not come yet.');
      erase(before, RECORD_KINDS.filter(k => kinds.includes(k)), 'person');
      tick();
    },
    due: () => waiting,
    later() {
      const { rule, broken } = load();
      if (broken || rule.mode !== 'ask') return;
      write(recordsRulePath(home), JSON.stringify({ ...rule, ask_after: new Date(now().getTime() + LATER_MS).toISOString() }, null, 2) + '\n');
      waiting = undefined;
    },
    close() { clearInterval(timer) },
  };
}
