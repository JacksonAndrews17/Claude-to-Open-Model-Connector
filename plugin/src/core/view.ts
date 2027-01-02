/**
 * The live view inside Claude: what it shows, and what its buttons may do.
 *
 * The view's page and these calls pass through the Claude app, so nothing here proves that a person pressed. That is
 * why a button does only what would be harmless if Claude had pressed it, and everything in the picture is something
 * Claude can get another way. Starting and going on open Halfdoor instead, unless the person lifted `in_chat`.
 */
import type { ToolOutput, Work } from '../contract/index.ts';
import type { ViewPress, ViewState } from '../contract/view.ts';
import type { Core } from './api.ts';

/** A job whose results stay with the person, as far as Claude was told of it. */
export interface WithYou { id: string; /** Missing when the person started it. */ label?: string; /** Only where Claude may follow. */ progress?: ToolOutput<'check_job'>['progress'] }
export interface View {
  state(): Promise<ViewState>;
  /** `open`: what Halfdoor's window should show. The same for every job that stays with the person, even one that is gone. */
  press(p: ViewPress): Promise<{ open?: string }>;
}

export function createView(o: {
  core: Pick<Core, 'floorStatus'>; kept(): { id: string; title: string }[]; withYou(): WithYou[]; work: Pick<Work, 'start' | 'stop'>;
  /** The person lets these buttons start work too. */ mayStart(): boolean;
  pause(): void; goOn(): void; stopAll(): Promise<void>; resume(): void; /** A job Claude can follow. */ cancel(id: string): void;
  /** What Claude's own cancel_job does to a job that stays with the person. */ callOff(id: string): void;
}): View {
  return {
    async state() {
      return {
        floor: await o.core.floorStatus(), may_start: o.mayStart(),
        with_you: o.withYou().map(({ id, label, progress }) => ({ job_id: id, label: label ?? 'A private job', ...(progress && { progress }) })),
        kept: o.kept().slice(0, 20).map(k => ({ kept: k.id, title: k.title })),
      };
    },
    async press({ press, id = '' }) {
      const may = o.mayStart(), known = o.withYou().some(j => j.id === id);
      // Nothing about a job that stays with the person may show in the answer or in how long it takes: not its state, and not that it is gone.
      const quietly = (f: () => unknown) => { if (known) setImmediate(() => { void (async () => f())().catch(() => {}) }) };
      switch (press) {
        case 'stop_all': await o.stopAll(); return {};
        case 'pause': o.pause(); return {};
        case 'stop_job': o.cancel(id); return {};
        case 'resume': if (!may) return { open: 'tab:home' }; o.resume(); return {};
        case 'go_on': if (!may) return { open: 'tab:home' }; o.goOn(); return {};
        case 'start_mine': if (!may) return { open: `work:${id}` }; quietly(() => o.work.start(id)); return {};
        case 'stop_mine': quietly(() => may ? o.work.stop(id) : o.callOff(id)); return {};
        case 'open': return { open: 'tab:home' };
        case 'open_review': return { open: 'tab:waiting' };
        case 'open_job': return { open: `work:${id}` };
        case 'open_received': return { open: 'tab:received' };
      }
    },
  };
}
