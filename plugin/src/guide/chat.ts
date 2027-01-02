/**
 * Setup from the chat: the setup_status and set_up tools. Claude asks and explains, and this does one step at a time.
 * Claude learns counts, the model's name and what is left to do. Never a folder's name or place.
 * It adds folders only as private, only those the person picks in their own folder chooser, and can't approve, open or loosen anything.
 */
import { LwError } from '../contract/index.ts';
import { HIDING_TESTED, isFallback } from './models.ts';
import type { ToolInput, ToolOutput } from '../contract/index.ts';
import type { Found } from '../setup.ts';
import { DOWNLOAD_PAGE } from './apps.ts';
import type { System } from './apps.ts';
import type { GuideState } from './guide.ts';
import { DOWNLOAD_MB } from '../private/specialist-files.ts';
import { PRACTICE_JOB } from './practice.ts';

type Status = ToolOutput<'setup_status'>;
type Folder = NonNullable<Status['folder']>;

export interface HalfdoorApp { open(): void; installed(): boolean }

export interface PrivacyCheck { state(): Status['privacy_check']; /** Downloads it, unless it is here or on its way. */ start(): void; /** Done, failed or stopped. */ finished(): Promise<void>; close(): void }

export interface ChatParts {
  system: System;
  state: () => Promise<GuideState>;
  apps: (fresh?: boolean) => Promise<Found[]>;
  choose: (app: string, name: string) => Promise<void>;
  download: (name: string) => Promise<void>;
  cancelDownload: () => void;
  preparePractice: () => void;
  /** Removes the made-up letters once they have done their job. */
  tidyPractice: () => Promise<void>;
  addFolders: (paths: string[]) => number;
  openSite: (url: string) => void;
  /** The small model that only finds private details. */
  privacyCheck: PrivacyCheck;
  /** Halfdoor's own app window, once there is one to install. */
  halfdoorApp?: () => HalfdoorApp | undefined;
  now?: () => number; /** How often to look again while waiting. */ pollMs?: number;
}
export interface Chat { status(i: ToolInput<'setup_status'>): Promise<Status>; step(i: ToolInput<'set_up'>): Promise<Status>; busy(): boolean; close(): void }

/** Room for the model and a little more, so the disk isn't left full. */
const SPARE_GB = 2;
const OPEN_WAIT = 20, PICK_WAIT = 40;

const SAY: Record<Status['next'], string> = {
  get_app: 'The local model needs a free app called Ollama. If they agree, call set_up with step "model_app" to open its download page. They install and open it, then tell you.',
  open_app: 'The model app is installed but not answering. If they agree, call set_up with step "model_app" to open it.',
  get_model: 'Tell them the suggested model. If it is installed already, say that a suitable model is there. If not, say its size and that it downloads once. If they agree, call set_up with step "model".',
  wait: 'The model is downloading. They can keep using the computer. Call setup_status with wait_seconds to follow it, and say how far it is now and then.',
  practice: 'Offer a practice run on three made-up letters. If they agree, call set_up with step "practice". If they would rather skip it, go on to step "folder".',
  finish_practice: 'The practice is under way. Don\'t offer it again. Call check_job for it. If answers are waiting, say: "I\'ve opened the review window. Check what I\'ll receive, then come back here." If they can\'t find the window, open_page with "approval" brings it up.',
  add_folder: 'Offer to add a first folder of their own. If they agree, call set_up with step "folder", which opens their computer\'s folder chooser.',
  ready: 'Setup is done. Ask what they would like to know about their files, or suggest a task from list_tasks. Once only, you can offer the live floor with show_floor. Also once: in the Halfdoor window they can choose whether Halfdoor looks for new versions. It then asks GitHub once a day and sends nothing about them or their files. Only they can turn that on.',
};
const OWN_APP = 'First, once only, say: "Halfdoor has its own app, where you check what I receive. Want me to add it?" Wait for their answer before you go on. If they agree, call set_up with step "halfdoor_app". If they would rather not, the review window still opens by itself when it is needed.';
const CHECK = `First, once only, say: "Halfdoor has a small extra check that looks for names, addresses and account numbers before anything reaches me. It is ${DOWNLOAD_MB} MB, downloads once from Halfdoor's page on GitHub, and then works on your computer without the internet. Want it?" Wait for their answer before you go on. If they agree, call set_up with step "privacy_check". If not, everything still works, with one check fewer.`;
export const ENGLISH = 'Halfdoor\'s privacy checks were made and tested in English. In other languages they are likely to miss private details more often.';
const FOLDER: Record<Folder, string> = {
  choosing: 'The folder chooser is open on their screen. It may be behind another window. Call setup_status with wait_seconds to see when they have picked.',
  added: 'The folder is added as private: they check every answer in the review window before you get it. Tell them three things. Halfdoor controls only what goes through it, so you could still open the folder another way if they gave you access to it. And hiding can miss things, so they should read before they send. ' + ENGLISH,
  already_added: 'That folder was there already. Nothing changed.',
  cancelled: 'They closed the chooser without picking a folder. That is fine. Don\'t open it again unless they ask.',
  too_broad: 'They picked a whole home folder, drive or computer. Nothing was added. Suggest one folder inside it. If they do want all of it, they can add it in setup with open_page.',
  not_allowed: 'That folder can\'t be used, for example because it holds passwords, system files or Halfdoor\'s own data. Nothing was added. Suggest another.',
  no_chooser: 'The folder chooser could not open here. Open setup with open_page instead. They can add a folder there.',
};

export function createChat(p: ChatParts): Chat {
  const { now = Date.now, pollMs = 500 } = p;
  let picking: { abort: AbortController; done: Promise<void> } | undefined, folder: Folder | undefined, offered = false, offeredCheck = false;
  /** Models whose note about memory Claude was given to pass on. */
  const warned = new Set<string>();
  /** The model they agreed to download in this chat, so they aren't asked about it twice. */
  let agreed: string | undefined;
  const pause = () => new Promise<void>(ok => { setTimeout(ok, pollMs) });

  async function look(): Promise<Status> {
    const s = await p.state(), best = s.offers.find(o => o.suggested)!;
    const found = s.apps.flatMap(a => a.models).find(m => !isFallback(m, s.memory_gb)), d = s.download;
    const mine = s.folders.length;
    const app: Status['app'] = s.apps[0] ? { state: 'open', name: s.apps[0].app as 'Ollama' | 'LM Studio' }
      : (i => i ? { state: 'closed' as const, name: i.name } : { state: 'missing' as const })(p.system.installed());
    const next: Status['next'] = d?.state === 'running' ? 'wait'
      : app.state === 'missing' ? 'get_app' : app.state === 'closed' ? 'open_app'
      : !s.model?.ready ? 'get_model'
      : s.practice.now && !s.practice.done ? 'finish_practice' : !s.practice.done && !mine ? 'practice' : !mine ? 'add_folder' : 'ready';
    if (picking) folder = 'choosing';
    const its = p.halfdoorApp?.(), own = its && (its.installed() ? 'installed' as const : 'not_installed' as const);
    const check = p.privacyCheck.state(), offerCheck = !offeredCheck && (check === 'missing' || check === 'failed') && ['practice', 'add_folder', 'ready'].includes(next);
    const note = next === 'get_model' && !best.installed && !found ? best.note : undefined;
    if (note) warned.add(best.name);
    return {
      ready: next === 'ready', next, say: folder === 'added' ? `${FOLDER.added} ${SAY[next]}` : folder ? FOLDER[folder] : offerCheck ? `${CHECK} ${SAY[next]}` : own === 'not_installed' && next === 'practice' && !offered ? `${OWN_APP} ${SAY[next]}` : next === 'get_model' && agreed === best.name && best.installed ? 'The download is finished, and they agreed to this model already. Call set_up with step "model" to start using it.' : note ? `Before they decide, tell them: "${note}" It is advice, and they can go on. ${SAY[next]}` : SAY[next],
      computer: { system: s.platform, memory_gb: s.memory_gb, ...(s.free_gb !== undefined && { free_gb: s.free_gb }) },
      app,
      ...(s.model && { model: { name: s.model.name, ready: s.model.ready } }),
      ...(next === 'get_model' && { suggested_model: found && !best.installed
        ? { name: found, installed: true, about: 'Already on this computer. We have not tested every model, so check its answers.' }
        : { name: best.name, installed: best.installed, about: `${best.tier}. ${best.about}${HIDING_TESTED.includes(best.name) ? '' : ' We have not tested how well it finds private details.'}`, ...(!best.installed && { download_gb: best.gb }) } }),
      ...(d && { download: { name: d.name, state: d.state, percent: d.total ? Math.floor(d.done / d.total * 100) : 0, ...(d.message && { message: d.message }) } }),
      ...(own && { halfdoor_app: own }),
      privacy_check: check,
      practice: s.practice.done ? 'done' : s.practice.now ?? (s.practice.added ? 'ready' : 'not_run'),
      folders: mine, ...(folder && { folder }),
      ...(mine > 0 && s.block.found && (s.block.rules.length > 0 || s.block.cannot.length > 0) && { claude_code_can_open_folders: true as const }),
    };
  }

  /** Until `over`, or the time is up. */
  async function until(seconds: number, over: (s: Status) => boolean): Promise<Status> {
    const end = now() + seconds * 1000;
    for (;;) {
      const s = await look();
      if (over(s) || now() >= end) return s;
      await pause();
    }
  }

  function pick(): void {
    const abort = new AbortController();
    const done = p.system.pickFolders(abort.signal).then(async paths => {
      if (!paths.length) { folder = 'cancelled'; return }
      const n = p.addFolders(paths);
      folder = n ? 'added' : 'already_added';
      if (n) await p.tidyPractice().catch(() => { /* the letters stay, which does no harm */ });
    }).catch((e: unknown) => {
      // Messages about a folder can name it, so only the kind of problem goes on.
      const code = e instanceof LwError ? e.code : 'internal';
      folder = code === 'needs_confirmation' ? 'too_broad' : code === 'internal' ? 'no_chooser' : 'not_allowed';
    }).finally(() => { if (picking?.abort === abort) picking = undefined });
    picking = { abort, done };
  }

  return {
    busy: () => picking !== undefined,
    close: () => picking?.abort.abort(),

    async status({ wait_seconds }) {
      const first = await look();
      if (!wait_seconds) { if (!picking) folder = undefined; return first }
      const was = JSON.stringify([first.next, first.folder, first.download?.state]);
      const s = await until(wait_seconds, x => JSON.stringify([x.next, x.folder, x.download?.state]) !== was || (x.next !== 'wait' && x.folder !== 'choosing' && x.next !== 'get_app' && x.next !== 'open_app'));
      if (!picking) folder = undefined;
      return s;
    },

    async step({ step, model }) {
      const s = await look();
      switch (step) {
        case 'model_app': {
          if (s.app.state === 'open') return s;
          const app = p.system.installed();
          if (!app) {
            p.openSite(DOWNLOAD_PAGE);
            return { ...s, say: 'The download page for Ollama should be open in their browser. They download it, open it once like any other app, and come back. Then call setup_status.' };
          }
          app.open();
          const after = await until(OPEN_WAIT, x => x.app.state === 'open');
          if (after.app.state === 'open') return after;
          return { ...after, say: app.name === 'LM Studio'
            ? 'LM Studio was opened but is not answering. In LM Studio they need to turn on its local server, on the Developer page. Then call setup_status.'
            : 'Ollama was asked to open but is not answering yet. Ask them to open it themselves, then call setup_status.' };
        }
        case 'model': {
          const apps = await p.apps(true);
          if (!apps.length) throw new LwError('model_offline', 'The model app is not open. Use the step "model_app" first.');
          if (s.download?.state === 'running') return s;
          const name = model ?? s.suggested_model?.name ?? s.model?.name;
          const has = name ? apps.find(a => a.models.includes(name) || a.models.includes(`${name}:latest`)) : undefined;
          if (has) { await p.choose(has.app, name!); return look() }
          const offer = (await p.state()).offers.find(o => o.name === name);
          if (!offer) throw new LwError('bad_input', 'That model is not on this computer, and it is not one Halfdoor can download. Leave model out to use the suggested one.');
          if (!apps.some(a => a.app === 'Ollama')) throw new LwError('model_offline', 'LM Studio is open but has no model. They can download one inside LM Studio, or open Ollama so that Halfdoor can do it.');
          if (offer.note && !warned.has(offer.name)) {
            warned.add(offer.name);
            return { ...s, say: `Nothing is downloading yet. Tell them: "${offer.note}" It is advice. If they still want it, call set_up again with the same model.` };
          }
          const free = s.computer.free_gb;
          if (free !== undefined && free < offer.gb + SPARE_GB) throw new LwError('too_large', `The model needs ${offer.gb} GB and some room to spare, and only ${free} GB is free. They need to free up space first.`);
          await p.download(offer.name);
          agreed = offer.name;
          return look();
        }
        case 'stop_download': {
          p.cancelDownload();
          return until(5, x => x.download?.state !== 'running');
        }
        case 'privacy_check': {
          offeredCheck = true;
          if (p.privacyCheck.state() === 'ready') return { ...await look(), say: 'The extra check is already on this computer. Go on with the next step.' };
          p.privacyCheck.start();
          await Promise.race([p.privacyCheck.finished(), new Promise(ok => { setTimeout(ok, PICK_WAIT * 1000).unref() })]);
          const after = await look();
          return { ...after, say: { ready: 'The extra check is in place and runs by itself from now on.', downloading: 'The extra check is still downloading and will start by itself. They don\'t have to wait.', failed: 'The extra check could not be downloaded. They can try again later. Everything else works without it.', missing: 'The extra check was not downloaded.' }[after.privacy_check] + ` ${after.say}` };
        }
        case 'halfdoor_app': {
          const its = p.halfdoorApp?.();
          if (!its) throw new LwError('bad_input', 'There is no separate Halfdoor app to add in this version. Everything opens in the browser. Go on with the next step.');
          offered = true;
          if (!its.installed()) its.open();
          return { ...await look(), say: 'Halfdoor should now be open on their screen with one button that adds the app. They press it, or close the window to skip this. When they are back, go on with the next step.' };
        }
        case 'practice': {
          if (!s.model?.ready) throw new LwError('model_offline', 'The practice needs a model first.');
          if (s.next === 'finish_practice') return s;
          p.preparePractice();
          return { ...await look(), practice_job: PRACTICE_JOB, say: 'Three made-up letters are ready. Call start_job with practice_job. Before you call check_job, which can take a while, tell them: "The review window will open in a moment. Check what I\'ll receive, then come back here." Afterwards, show them what reached you, so they see that the names were hidden.' };
        }
        case 'folder': {
          if (!picking) { folder = undefined; pick() }
          await Promise.race([picking!.done, new Promise(ok => { setTimeout(ok, PICK_WAIT * 1000).unref() })]);
          const after = await look();
          if (!picking) folder = undefined;
          return after;
        }
      }
    },
  };
}
