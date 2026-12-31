import type { Event, Receipt, ToolInput } from '../contract/index.ts';
import { safeLine } from './patterns.ts';

/** Counts come only from the event log, so a receipt can always be checked against it. */
export function buildReceipt(events: Event[], receipt_id: string, i: ToolInput<'get_receipt'>, model: string): Receipt {
  const mine = events.filter(e => 'job_id' in e && e.job_id === i.job_id);
  const n = (t: Event['type']) => mine.filter(e => e.type === t).length;
  const queued = mine.find(e => e.type === 'job.queued')!;
  const end = mine.find(e => e.type === 'job.done' || e.type === 'job.failed' || e.type === 'job.cancelled')!;
  const received = mine.filter(e => e.type === 'claude.received');
  const lines = (a: string[]) => a.map(s => safeLine(s, 300));
  return {
    receipt_id, job_id: i.job_id, finished: end.ts,
    from_log: {
      local: {
        model, units_done: end.totals.done, units_failed: end.totals.failed, units_cancelled: end.totals.cancelled,
        files_skipped: queued.skipped,
      },
      person: { approved: n('gate.approved'), edited: n('gate.edited'), rejected: n('gate.rejected'), expired: n('gate.expired') },
      claude: { calls: n('claude.called'), chars_received: received.reduce((s, e) => s + e.chars, 0), model: 'not reported' },
      approval_level: queued.mode === 'open' ? 'open' : queued.approval_level ?? 'ask_every',
    },
    claude_says: { did: lines(i.did), checked: lines(i.checked), not_checked: lines(i.not_checked) },
  };
}

const one = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function prText(r: Receipt): string {
  const { local: l, person: p } = r.from_log, c = r.claude_says;
  const local = [`finished ${one(l.units_done, 'unit')}`, `${l.units_failed} failed`,
    l.units_cancelled && `${l.units_cancelled} cancelled`, l.files_skipped && `${one(l.files_skipped, 'file')} skipped`].filter(Boolean).join(', ');
  return [
    '## AI assistance',
    `Claude: ${c.did.join('; ')}`,
    `Local workers (${l.model}): ${local}`,
    `Person: ${p.approved + p.edited + p.rejected + p.expired ? `approved ${p.approved}, edited ${p.edited}, rejected ${p.rejected}${p.expired ? `, left ${p.expired} unanswered` : ''}` : 'no approvals were needed in this job'}`,
    `Checked: ${c.checked.join('; ') || 'nothing reported'}`,
    `Not checked: ${c.not_checked.join('; ')}`,
    `Receipt: ${r.receipt_id}`,
  ].join('\n');
}
