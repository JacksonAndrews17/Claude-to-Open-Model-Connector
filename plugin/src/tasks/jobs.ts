/**
 * Ready-made jobs with several steps. They are places to start from, for different people, and not
 * a list of what Halfdoor can do. Claude gets one from `list_tasks`, changes what doesn't fit and
 * passes it to `start_job`. Like a ready-made task, a job gives no extra access.
 */
import type { DetailGroup, TaskField } from '../contract/common.ts';
import { Steps } from '../contract/work.ts';
import type { Step } from '../contract/work.ts';
import type { z } from 'zod';

export interface ReadyJob {
  id: string; title: string; field: TaskField; does: string;
  /** Kinds of detail the answer is about. If the folder hides one, that part reaches Claude as labels. */
  needs: DetailGroup[];
  /** What a person still has to check. Claude passes it on. */
  check: string;
  /** What Claude should settle with the person, or change, before it starts. */
  adapt: string;
  label: string; steps: Step[]; /** The step whose answers are the result. */ result: string;
}

const text = (description: string) => ({ type: 'string', description });
const one = (description: string, ...values: string[]) => ({ type: 'string', enum: values, description });
/** One row. Fields named in `maybe` can be left out, so that a model is never made to invent one. */
const row = (properties: Record<string, object>, ...maybe: string[]) =>
  ({ type: 'object', properties, required: Object.keys(properties).filter(k => !maybe.includes(k)), additionalProperties: false });
/** Checked here, so a mistake shows when the tests load this file. */
const steps = (s: z.input<typeof Steps>): Step[] => Steps.parse(s);

const ONCE = 'Return exactly one entry for the file.';
const AS_WRITTEN = 'Copy it exactly as written.';

export const JOBS: readonly ReadyJob[] = [
  {
    id: 'accounting-bills-table', field: 'accounting', title: 'Turn bills into one checked table', needs: ['organisations', 'dates', 'amounts'],
    does: 'Copies the supplier, dates and totals of each bill, sorts them by what they are for, checks that the parts add up and points out bills that appear twice.',
    check: 'Look at every bill marked as not adding up or appearing twice. A bill can be read wrong and still add up.',
    adapt: 'Use the person\'s own categories if they have some.',
    label: 'Bills in one checked table', result: 'table',
    steps: steps([
      {
        id: 'bill', title: 'Copy who each bill is from, its number, dates and total', kind: 'copy',
        instruction: `If this file is a bill, invoice or receipt, write down its details. ${ONCE} If it is anything else, return an empty list. Leave out anything the file does not give.`,
        output_schema: row({
          supplier: text(`The business that sent it. ${AS_WRITTEN}`), number: text(`The invoice or receipt number. ${AS_WRITTEN}`),
          date: text(`The date of the bill. ${AS_WRITTEN}`), due: text(`The date payment is due. ${AS_WRITTEN}`),
          total: text(`The final total with tax, with its currency. ${AS_WRITTEN}`),
        }, 'number', 'date', 'due', 'total'),
      },
      {
        id: 'group', title: 'Say what each bill is for', kind: 'sort',
        instruction: `If this file is a bill, invoice or receipt, choose the category that fits it best. ${ONCE} If it is anything else, return an empty list.`,
        output_schema: row({ category: one('The closest category.', 'travel', 'meals', 'supplies', 'software', 'equipment', 'rent_and_utilities', 'insurance', 'professional_fees', 'marketing', 'repairs', 'other') }),
      },
      {
        id: 'parts', title: 'Copy the amounts that make up each total', kind: 'copy',
        instruction: 'If this file is a bill, invoice or receipt, list the amounts that add up to its final total: each line\'s amount, delivery, discounts and tax. Return one entry for each. Do not list subtotals or the final total, and do not add anything up. If it is anything else, return an empty list.',
        output_schema: row({ what: text('What the amount is for, in a few words.'), amount: text('The amount exactly as written. Put a minus sign before a discount.') }),
      },
      { id: 'table', title: 'Put the details and the category side by side', kind: 'copy', uses: ['bill', 'group'], code: { do: 'join', left: 'bill', right: 'group' } },
      { id: 'added', title: 'Add up the parts of each bill', kind: 'copy', uses: ['parts'], code: { do: 'sum', of: 'parts', field: 'amount', into: 'added_up' } },
      { id: 'adds_up', title: 'Check that the parts come to the total', kind: 'check', uses: ['added', 'bill'], code: { do: 'compare', left: { step: 'added', field: 'added_up' }, is: '=', right: { step: 'bill', field: 'total' }, within: 0.01 } },
      { id: 'as_written', title: 'Check that the total is in the file', kind: 'check', uses: ['file', 'bill'], code: { do: 'in_file', of: 'bill', fields: ['total'] } },
      { id: 'twice', title: 'Look for bills that appear twice', kind: 'check', over: 'all_together', uses: ['bill'], code: { do: 'duplicates', of: 'bill', fields: ['supplier', 'number'] } },
    ]),
  },
  {
    id: 'law-agreements-table', field: 'law', title: 'List how agreements end, with the wording', needs: ['dates'],
    does: 'For each agreement, copies the notice, renewal and ending terms with the sentence they come from, checks that the sentence really is in the file, and explains it in plain words.',
    check: 'Read the clause itself before relying on it. Another clause can change what it means. This is not legal advice.',
    adapt: 'Change the terms to the ones the person cares about.',
    label: 'How each agreement ends', result: 'table',
    steps: steps([
      {
        id: 'terms', title: 'Copy the ending and renewal terms, with the sentence they come from', kind: 'copy',
        instruction: `Find the terms on ending and renewing this agreement. ${ONCE} If the file is not an agreement, return an empty list. Leave out anything the agreement does not say.`,
        output_schema: row({
          notice: text('How much notice is needed to end it, such as "60 days".'), ends: text(`The date it ends. ${AS_WRITTEN}`),
          renews: one('Whether it renews by itself.', 'yes', 'no', 'not stated'), quote: text('The one sentence that matters most for ending the agreement, copied word for word.'),
        }, 'notice', 'ends', 'quote'),
      },
      {
        id: 'plain', title: 'Explain the ending terms in plain words', kind: 'write', uses: ['file', 'terms'],
        instruction: `In one or two short sentences, say how this agreement can be ended. Use only what the agreement says. Do not give advice. ${ONCE} If the file is not an agreement, return an empty list.`,
        output_schema: row({ in_plain_words: text('One or two sentences.') }),
      },
      { id: 'table', title: 'Put the terms and the explanation side by side', kind: 'copy', uses: ['terms', 'plain'], code: { do: 'join', left: 'terms', right: 'plain' } },
      { id: 'really_there', title: 'Check that each copied sentence is in the agreement', kind: 'check', uses: ['file', 'terms'], code: { do: 'in_file', of: 'terms', fields: ['quote'] } },
    ]),
  },
  {
    id: 'teaching-feedback', field: 'teaching', title: 'Draft feedback on student work', needs: [],
    does: 'Looks for each point you ask for in every piece of work, with a quote, and drafts a short comment. You give the mark.',
    check: 'Read the work before you use a comment. A model can miss a good point or be unfair to unusual writing, so it should not decide a mark.',
    adapt: 'Ask for the points the teacher looks for and how old the students are, and put them in the first two steps.',
    label: 'Draft feedback', result: 'comment',
    steps: steps([
      {
        id: 'points', title: 'See how each piece of work meets the points', kind: 'judge',
        instruction: 'For each of these points, say how well this piece of work shows it, and copy one sentence that shows why. Points: answers the question; gives a reason or evidence; is in a clear order. Return one entry for each point.',
        output_schema: row({ point: one('Which point.', 'answers_the_question', 'gives_evidence', 'clear_order'), shown: one('How well.', 'yes', 'partly', 'no'), quote: text('The sentence from the work that comes closest, copied word for word.') }),
      },
      {
        id: 'comment', title: 'Draft a comment for the student', kind: 'write', uses: ['file', 'points'],
        instruction: 'Write a comment to the student about this piece of work, in under 80 words. Say one thing that is done well, with an example from the work, and one thing to do next. Be kind and specific. Give no mark or grade, and do not use the student\'s name.',
      },
      { id: 'real_quotes', title: 'Check that each quote is in the work', kind: 'check', uses: ['file', 'points'], code: { do: 'in_file', of: 'points', fields: ['quote'] } },
      { id: 'mark', title: 'Read the work and decide the mark', kind: 'judge', helper: 'person', uses: ['file', 'comment'], instruction: 'Change the comment where it is unfair or wrong, and give the mark yourself.' },
    ]),
  },
  {
    id: 'charity-thank-you-letters', field: 'charity', title: 'Write thank-you letters to donors', needs: ['people', 'amounts'],
    does: 'Copies each donor\'s name and gift, and puts them into your letter. The wording is the same for everyone, so nothing is made up.',
    check: 'Check the name and amount in each letter before it goes out. Anything that was not in the file is left as a visible gap.',
    adapt: 'Write the letter with the person first: their charity\'s name, what the gifts are for, who signs it, and any tax wording they have to include.',
    label: 'Thank-you letters', result: 'letter',
    steps: steps([
      {
        id: 'gift', title: 'Copy the donor\'s name and gift', kind: 'copy',
        instruction: 'List each donation in this file. Return one entry for each. Copy names, amounts and dates exactly as written. If there is no donation, return an empty list.',
        output_schema: row({ name: text('How to address the donor, such as "Ms Okafor".'), amount: text('The amount with its currency, such as "£50".'), date: text('The date of the gift.') }, 'name', 'amount', 'date'),
      },
      { id: 'letter', title: 'Put the name and gift into your letter', kind: 'write', uses: ['gift'], code: { do: 'fill_template', of: 'gift', template: 'Dear {{name}},\n\nThank you for your gift of {{amount}} on {{date}}. It makes a real difference to our work.\n\nWith warm thanks' } },
      { id: 'as_written', title: 'Check that each name and amount is in the file', kind: 'check', uses: ['file', 'gift'], code: { do: 'in_file', of: 'gift', fields: ['name', 'amount'] } },
    ]),
  },
  {
    id: 'research-interview-themes', field: 'research', title: 'Sort what people said into themes', needs: [],
    does: 'Pulls out what each person said that matters to your question, word for word, puts it under a theme and checks that the words are in the transcript.',
    check: 'Read the quotes in their place in the transcript. A model can miss what was meant, or leave out someone who disagrees.',
    adapt: 'Ask for the research question and the themes, and put them in the first step. If there are no themes yet, try a few files without the list and agree on some from what comes back.',
    label: 'Quotes by theme', result: 'quotes',
    steps: steps([
      {
        id: 'quotes', title: 'Copy what matters to your question, with a theme', kind: 'copy',
        instruction: 'This is an interview or a survey answer. List what the person being interviewed said about what helps them, what gets in their way, and what they would change. Copy their words exactly, one or two sentences at a time. Leave out the interviewer\'s words. Return an empty list if nothing fits.',
        output_schema: row({ quote: text('Their words, copied exactly.'), theme: one('The closest theme.', 'what_helps', 'what_gets_in_the_way', 'what_to_change', 'other'), about: text('What it is about, in under 8 words.') }),
      },
      { id: 'really_said', title: 'Check that each quote is in the transcript', kind: 'check', uses: ['file', 'quotes'], code: { do: 'in_file', of: 'quotes', fields: ['quote'] } },
    ]),
  },
  {
    id: 'home-year-of-bills', field: 'home', title: 'See what a year of bills came to', needs: ['amounts'],
    does: 'Finds the amount on each household bill and adds them up by kind.',
    check: 'Compare the totals with your bank statement. A bill that could not be read is not in them.',
    adapt: 'If the bills are in more than one currency, add up each on its own.',
    label: 'A year of household bills', result: 'totals',
    steps: steps([
      {
        id: 'bill', title: 'Copy the amount of each bill and what it is for', kind: 'copy',
        instruction: `If this file is a household bill or receipt, write down what it is for and the amount to pay. ${ONCE} If it is anything else, such as a reminder for a bill already sent, return an empty list.`,
        output_schema: row({
          kind: one('What it is for.', 'energy', 'water', 'phone_or_internet', 'rent_or_mortgage', 'tax', 'insurance', 'school_or_childcare', 'medical', 'repair', 'other'),
          amount: text(`The amount to pay, with its currency. ${AS_WRITTEN}`), number: text(`The bill's own number. ${AS_WRITTEN}`),
        }, 'amount', 'number'),
      },
      { id: 'as_written', title: 'Check that each amount is in the file', kind: 'check', uses: ['file', 'bill'], code: { do: 'in_file', of: 'bill', fields: ['amount'] } },
      { id: 'totals', title: 'Add up each kind', kind: 'copy', over: 'all_together', uses: ['bill'], code: { do: 'sum', of: 'bill', field: 'amount', by: 'kind' } },
      { id: 'twice', title: 'Look for bills that were counted twice', kind: 'check', over: 'all_together', uses: ['bill'], code: { do: 'duplicates', of: 'bill', fields: ['number'] } },
    ]),
  },
  {
    id: 'office-draft-replies', field: 'office', title: 'Sort messages and draft replies', needs: ['people'],
    does: 'Says what each message is about and how soon it needs an answer, lists what it asks, and drafts a reply for you to finish. Nothing is sent.',
    check: 'Read each draft beside its message before you send it yourself. Look for promises you did not mean to make.',
    adapt: 'Ask how the person likes to sound and for the facts a reply may use, such as opening hours or the returns policy, and put them in the reply step.',
    label: 'Draft replies', result: 'reply',
    steps: steps([
      {
        id: 'about', title: 'Say what each message is about and how soon it needs an answer', kind: 'sort',
        instruction: `Say what this message is about and how soon it needs an answer. ${ONCE}`,
        output_schema: row({ kind: one('The closest kind.', 'question', 'complaint', 'booking_or_order', 'payment', 'thanks', 'advert', 'other'), answer: one('How soon.', 'today', 'this_week', 'no_answer_needed') }),
      },
      {
        id: 'asks', title: 'List what each message asks for', kind: 'copy',
        instruction: 'List each question or request the sender makes in this message, in their words. Return an empty list if there is none.',
        output_schema: row({ ask: text('One question or request.') }),
      },
      {
        id: 'reply', title: 'Draft a reply', kind: 'write', uses: ['file', 'about', 'asks'],
        instruction: 'Draft a short, friendly reply to this message that answers each question or request. Use only facts from the message. Where an answer needs something you do not know, write [to fill in] there. Promise nothing. If no answer is needed, write only: No reply needed.',
      },
      { id: 'nothing_added', title: 'Check that the draft makes no promise and adds no fact', kind: 'check', uses: ['file', 'asks', 'reply'], instruction: 'The draft is right if it deals with every question or request, promises nothing, and states no fact that is not in the message. Anything marked [to fill in] is fine.' },
    ]),
  },
  {
    id: 'office-meeting-actions', field: 'office', title: 'Gather what was agreed in meetings', needs: ['people', 'dates'],
    does: 'Lists each thing someone agreed to do, with who and by when, and writes one page over all the notes.',
    check: 'Check the names and dates with the people who were there. Notes leave things out, and so can the model.',
    adapt: 'If the person wants the list and not a page, set result to actions.',
    label: 'What was agreed', result: 'page',
    steps: steps([
      {
        id: 'actions', title: 'List who agreed to do what, and by when', kind: 'copy',
        instruction: 'List each thing that someone in these meeting notes agreed to do. Return one entry for each. Leave out ideas that nobody took on. Return an empty list if there are none.',
        output_schema: row({ what: text('What will be done, in under 20 words.'), who: text('Who will do it, as written.'), by: text('By when, as written.'), meeting: text('The date of the meeting, as written.') }, 'who', 'by', 'meeting'),
      },
      {
        id: 'page', title: 'Write one page over all the meetings', kind: 'write', over: 'all_together', uses: ['actions'],
        instruction: 'Write a short page that lists what was agreed, grouped by person, with the date each thing is due. Put things with no person or no date in a group at the end. Add nothing that is not in the list.',
      },
    ]),
  },
];

/** What a person gets when they pick a job from the menu in their Claude app. It is sent to Claude as their message. */
export const jobPrompt = (j: ReadyJob, folder?: string): string =>
  `Use Halfdoor to ${j.title[0]!.toLowerCase()}${j.title.slice(1)}${folder ? `, from this folder: ${folder}` : ''}. Start from its ready-made job "${j.id}".\n\n`
  + `Call list_sources${folder ? '' : ', and ask me which folder to use if there is more than one'}. Then call list_tasks with this job and list_scores. `
  + 'Ask me what you need to fit it to my files, tell me in a sentence or two what will do each part, and try it on a few files before the rest.';
