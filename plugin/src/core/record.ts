/**
 * The one-page record of what Claude received. Counts come from the activity log, which is never
 * trimmed. Only the markers and the lists of names come from the stored text, and the record says
 * when that is gone.
 */
import { labelWord } from '../private/types.ts';
import { readFileSync } from 'node:fs';
import type { Event, Mode } from '../contract/index.ts';
import type { ClaudeRecord, JobSummary, RecordCounts, RecordJob } from '../private/types.ts';
import { receivedPath } from './home.ts';

export interface ReceivedLine { ts: string; job_id?: string; mode: Mode; chars: number; results: { source?: string; folder_name?: string; names?: string[] }[] }

/** Every line of received.jsonl as it stands, with what it says if it can be read. */
export function readReceived(home: string): { raw: string; line?: ReceivedLine }[] {
  let text = '';
  try { text = readFileSync(receivedPath(home), 'utf8') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e }
  return text.split('\n').filter(Boolean).map(raw => {
    try {
      const line = JSON.parse(raw) as ReceivedLine;
      return Number.isFinite(Date.parse(line.ts)) && Array.isArray(line.results) ? { raw, line } : { raw };
    } catch { return { raw } }
  });
}

const none = (): RecordCounts => ({ answered: 0, failed: 0, approved: 0, edited: 0, rejected: 0, expired: 0, unseen: 0, bypassed: 0, sent: 0, chars: 0 });
const MARKER = /\[(name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden)(?: \d+)?\]/g;

/** What happened in one job, in a few numbers. `texts` is what was let through to Claude, as far as it is still known. */
export function jobSummary(events: Event[], job: string, texts: unknown[]): JobSummary | undefined {
  const mine = events.filter(e => 'job_id' in e && e.job_id === job), q = mine.find(e => e.type === 'job.queued');
  if (q?.type !== 'job.queued') return undefined;
  const count = (...types: Event['type'][]) => mine.filter(e => types.includes(e.type)).length;
  const labels = new Map<string, Set<string>>();
  for (const [label, kind] of JSON.stringify(texts).matchAll(MARKER)) { const k = labelWord(kind!); labels.set(k, (labels.get(k) ?? new Set()).add(labelWord(label))) };
  return {
    job_id: job, label: q.label, source: q.source_id, mode: q.mode, read: count('unit.done'), failed: count('unit.failed'),
    sent: count('gate.approved', 'gate.edited'), edited: count('gate.edited'), kept: count('gate.rejected', 'gate.expired'), alone: count('gate.auto_released'),
    hidden: Object.fromEntries([...labels].map(([k, s]) => [k, s.size])),
  };
}

export function buildRecord(events: Event[], home: string, ask: { from: string; to: string; source?: string | undefined; job?: string | undefined }, made: Date): ClaudeRecord {
  const from = Date.parse(ask.from), to = Date.parse(ask.to);
  const inside = (ts: string) => { const t = Date.parse(ts); return t >= from && t <= to };
  const queued = new Map(events.flatMap(e => e.type === 'job.queued' ? [[e.job_id, e] as const] : []));
  const jobs = new Map<string, RecordJob>(), models = new Set<string>();

  for (const e of events) {
    if (!('job_id' in e) || !e.job_id || !inside(e.ts)) continue;
    const q = queued.get(e.job_id);
    if (!q || (ask.source !== undefined && q.source_id !== ask.source) || (ask.job !== undefined && q.job_id !== ask.job)) continue;
    let j = jobs.get(q.job_id);
    if (!j) {
      j = { job_id: q.job_id, label: q.label, source: q.source_id, mode: q.mode, ...(q.approval_level && { level: q.approval_level }), first: e.ts, last: e.ts, ...none() };
      jobs.set(q.job_id, j);
    }
    j.last = e.ts;
    switch (e.type) {
      case 'unit.started': if (e.actor.kind === 'local') models.add(e.actor.model); break;
      case 'unit.done': j.answered++; break;
      case 'unit.failed': j.failed++; break;
      case 'gate.approved': j.approved++; break;
      case 'gate.edited': j.edited++; break;
      case 'gate.rejected': j.rejected++; break;
      case 'gate.expired': j.expired++; break;
      case 'gate.auto_released': if (e.approval_level === 'bypass') j.bypassed++; else j.unseen++; break;
      case 'claude.received': j.sent += e.items; j.chars += e.chars; break;
    }
  }

  const different = new Set<string>();
  const markers: Record<string, number> = {}, kept = new Map<string, number>(), names = { times: 0, names: 0 };
  for (const { line } of readReceived(home)) {
    if (!line || !inside(line.ts)) continue;
    if (line.job_id === undefined) {
      const lists = line.results.filter(r => ask.source === undefined || r.source === ask.source);
      if (lists.length) names.times++;
      for (const r of lists) names.names += (r.names?.length ?? 0) + (r.folder_name === undefined ? 0 : 1);
    } else if (jobs.has(line.job_id)) {
      for (const r of line.results as { item_id?: string }[]) different.add(`${line.job_id}/${r.item_id ?? JSON.stringify(r)}`);
      kept.set(line.job_id, (kept.get(line.job_id) ?? 0) + line.chars);
      for (const [, kind] of JSON.stringify(line.results).matchAll(MARKER)) { const k = labelWord(kind!); markers[k] = (markers[k] ?? 0) + 1 }
    }
  }

  const list = [...jobs.values()].reverse(), totals = none();
  for (const j of list) for (const k of Object.keys(totals) as (keyof RecordCounts)[]) totals[k] += j[k];
  const cut = events.reduce((m, e) => e.type === 'records.deleted' && e.kinds.includes('received') ? Math.max(m, Date.parse(e.before)) : m, -Infinity);
  return {
    made_at: made.toISOString(), from: ask.from, to: ask.to, ...(ask.source !== undefined && { source: ask.source }), ...(ask.job !== undefined && { job_id: ask.job }),
    jobs: list, totals, different: different.size, models: [...models], ...(ask.job === undefined && { names }), markers,
    text_gone: list.filter(j => (kept.get(j.job_id) ?? 0) < j.chars).length,
    ...(ask.job === undefined && cut > from && { names_gone_before: new Date(cut).toISOString() }),
  };
}
