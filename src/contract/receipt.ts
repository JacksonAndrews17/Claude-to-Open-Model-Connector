import { z } from 'zod';
import { ApprovalLevel, Count, JobId, ReceiptId } from './common.ts';

const lines = z.array(z.string().min(1).max(300)).max(20);

/** Claude's own account. Shown separately from what the server counted. */
export const ClaudeSays = z.strictObject({
  did: lines.min(1),
  checked: lines,
  not_checked: lines.min(1).describe('Required. Use ["nothing known"] if there is nothing to list.'),
});

export const Receipt = z.strictObject({
  receipt_id: ReceiptId,
  job_id: JobId,
  finished: z.iso.datetime(),
  from_log: z.strictObject({
    local: z.strictObject({ model: z.string(), units_done: Count, units_failed: Count, units_cancelled: Count, files_skipped: Count }),
    person: z.strictObject({ approved: Count, edited: Count, rejected: Count, expired: Count }),
    claude: z.strictObject({ calls: Count, chars_received: Count, model: z.string() }),
    approval_level: z.union([ApprovalLevel, z.literal('open')]),
  }),
  claude_says: ClaudeSays,
});
export type Receipt = z.infer<typeof Receipt>;
