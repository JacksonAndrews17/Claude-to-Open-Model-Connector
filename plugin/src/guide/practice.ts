/** Step 2 of setup: three invented letters in a folder of their own, so the first job is never about real files. */
import { mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LwError } from '../contract/index.ts';

export const PRACTICE_ID = 'practice';
/** Directly in the home folder: macOS doesn't ask for permission there, and OneDrive doesn't copy it. */
export const practicePath = (userHome: string = homedir()) => join(userHome, 'Halfdoor practice');

/** Everyone and everything here is made up. The phone numbers are from ranges kept for fiction. */
export const LETTERS: Record<string, string> = {
  'Letter 1 - rent.txt': `Invented practice letter. Nobody in it is real.

Dear Ms Odalys Ferncastle,

Your rent for 14 Quillfeather Lane will go up from 850 to 895 a month from 1 June.
If you do not agree, write to me by 15 May. You can call me on 020 7946 0321.

Yours sincerely,
Bartholomew Winterbourne-Oake
`,
  'Letter 2 - invoice.txt': `Invented practice letter. Nobody in it is real.

To: Tobiah Marrowgate, Larkspindle Bakery Ltd

Invoice 20419 for 1,240 is now 20 days late. Please pay it by Friday 12 March
to account 00012345, or email ines@copperthistle.example if something is wrong with it.

Ines Copperthistle, Copperthistle Flour Ltd
`,
  'Letter 3 - appointment.txt': `Invented practice letter. Nobody in it is real.

Dear Mr Lucan Pellwether,

Your appointment about your asthma has moved to Tuesday 9 April at 10.40 with Dr Sunniva Hartsorrel.
Please bring your inhaler. If you cannot come, call 01632 960 118 at least two days before.

Thistledown Surgery
`,
};
export const PRACTICE_JOB = {
  source: PRACTICE_ID, label: 'Practice letters', role: 'summarizer', split: 'per_file',
  instruction: 'In one short sentence, say who this letter is to, what it asks them to do, and by when.',
} as const;

const here = (dir: string) => { try { return readdirSync(dir).filter(f => !/^(\.|desktop\.ini$|thumbs\.db$)/i.test(f)) } catch { return [] } };

/** Writes the letters that are missing, so a letter the person changed stays changed. Refuses a folder that holds anything else. */
export function writeLetters(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (here(dir).some(f => LETTERS[f] === undefined)) throw new LwError('path_blocked', 'The folder "Halfdoor practice" in your home folder has other files in it. Move them out, then try again.');
  for (const [name, text] of Object.entries(LETTERS)) {
    try { writeFileSync(join(dir, name), text, { mode: 0o600, flag: 'wx' }) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
  }
}

/** Deletes only the letters as Halfdoor wrote them. Anything changed or added stays. Returns whether the folder is gone. */
export function removeLetters(dir: string): boolean {
  for (const [name, text] of Object.entries(LETTERS)) {
    try { if (readFileSync(join(dir, name), 'utf8') === text) rmSync(join(dir, name)) } catch { /* already gone */ }
  }
  if (here(dir).length) return false;
  for (const f of ['.DS_Store', 'desktop.ini', 'Thumbs.db']) rmSync(join(dir, f), { force: true });
  try { rmdirSync(dir) } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' }
  return true;
}
