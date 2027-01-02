/** What the live view inside Claude may ask for. These tools are for the view alone: apps that draw it keep them from the model, and other apps never see them. */
import { z } from 'zod';
import { JobId } from './common.ts';
import { TOOLS } from './tools.ts';

/** Comes with the page. Keeps out a caller that never had the page, but the page can be read, so it is no proof that a person pressed. */
const key = z.string().min(20).max(100);

export const ViewState = z.strictObject({
  floor: TOOLS.floor_status.output,
  /** The buttons may start work too, not only stop it. */ may_start: z.boolean(),
  /** Jobs whose results stay with the person. Progress only where Claude may follow. */
  with_you: z.array(z.strictObject({ job_id: JobId, label: z.string(), progress: TOOLS.check_job.output.shape.progress.optional() })),
  kept: z.array(z.strictObject({ kept: z.string(), title: z.string() })),
});
export type ViewState = z.infer<typeof ViewState>;

export const ViewPress = z.strictObject({
  press: z.enum(['stop_all', 'pause', 'go_on', 'resume', 'stop_job', 'start_mine', 'stop_mine', 'open', 'open_review', 'open_job', 'open_received']),
  id: JobId.optional(),
}).refine(p => p.id !== undefined || !['stop_job', 'start_mine', 'stop_mine', 'open_job'].includes(p.press), 'This button needs a job.');
export type ViewPress = z.infer<typeof ViewPress>;

export const VIEW_TOOLS = {
  view_state: {
    title: 'Live view: news', description: 'For Halfdoor\'s live view only.',
    annotations: { readOnlyHint: true, openWorldHint: false }, input: z.strictObject({ key }), output: ViewState,
  },
  view_press: {
    title: 'Live view: a button', description: 'For Halfdoor\'s live view only, when the person presses a button in it.',
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    input: z.strictObject({ key, press: ViewPress.shape.press, id: JobId.optional() }),
    output: z.strictObject({ did: z.enum(['done', 'opened']) }),
  },
} as const;
