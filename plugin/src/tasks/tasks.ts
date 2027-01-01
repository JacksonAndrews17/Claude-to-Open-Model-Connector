/**
 * Ready-made tasks: instructions and answer shapes that were tried on a small local model.
 * Claude gets one from `list_tasks` and passes it to `start_job`. A task gives no extra access.
 */
import type { DetailGroup, TaskField } from '../contract/common.ts';
import type { ToolInput } from '../contract/tools.ts';

export interface Task {
  id: string; title: string; field: TaskField; does: string;
  /** Kinds of detail the answer is about. If the folder hides one, that part comes back as labels. */
  needs: DetailGroup[];
  /** What a person still has to check. Claude passes it on. */
  check: string;
  job: Pick<ToolInput<'start_job'>, 'label' | 'role' | 'split'> & { instruction: string; output_schema: Record<string, unknown> };
}

const text = (description: string) => ({ type: 'string', description });
const one = (description: string, ...values: string[]) => ({ type: 'string', enum: values, description });
const finding = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const DATE = 'As written in the file, such as "14 March 2026". Use "not stated" if the file gives none.';
const AMOUNT = 'As written in the file, with its currency. Use "not stated" if the file gives none.';
const ONE_PER_FILE = 'Return exactly one entry for the file.';

export const TASKS: readonly Task[] = [
  {
    id: 'law-key-dates', field: 'law', title: 'Find key dates and deadlines', needs: ['dates'],
    does: 'Lists every deadline, hearing, notice period, start date and end date in each file.',
    check: 'Check each deadline against the document. A small model can miss one, and it does not work out dates from court rules.',
    job: {
      label: 'Key dates and deadlines', role: 'reader', split: 'per_chunk',
      instruction: 'List every date or time limit that someone has to act on or that starts or ends something: deadlines, hearings, notice periods, start dates, end dates and renewal dates. Return one entry for each. Copy the date or time limit exactly as written. Do not work out dates yourself. Leave out the date the document was written, and dates of birth.',
      output_schema: finding({
        kind: one('What the date is for.', 'deadline', 'hearing', 'notice_period', 'start', 'end', 'renewal', 'payment', 'other'),
        date: text('The date or time limit exactly as written, such as "14 March 2026" or "within 28 days of service".'),
        what: text('What happens or must be done, in under 15 words, without names.'),
      }),
    },
  },
  {
    id: 'law-calendar-dates', field: 'law', title: 'List calendar dates only', needs: ['dates'],
    does: 'Lists the calendar dates written in each file and what each is for. Leaves out notice periods and other lengths of time.',
    check: 'An empty list means the model found no calendar date. Use the key dates task for notice periods and time limits.',
    job: {
      label: 'Calendar dates', role: 'reader', split: 'per_chunk',
      instruction: 'List every calendar date written in this file: a day and month, a month and year, or a full date. Return one entry for each. Copy the date exactly as written. A length of time is not a date, so leave out notice periods, time limits and durations. Many files have no calendar date. If this one has none, return an empty list.',
      output_schema: finding({
        date: { ...text('The calendar date, such as "14 March 2026".'), format: 'date' },
        what: text('What the date is for, in under 15 words, without names.'),
      }),
    },
  },
  {
    id: 'law-ending-terms', field: 'law', title: 'Compare how agreements end', needs: [],
    does: 'Finds the notice, renewal and early ending terms in each agreement.',
    check: 'Read the clause itself before relying on it. Exceptions elsewhere in an agreement can change it.',
    job: {
      label: 'How agreements end', role: 'reader', split: 'per_file',
      instruction: `Find the terms on ending and renewing this agreement. ${ONE_PER_FILE} If the file is not an agreement, or a term is not in it, use "not stated".`,
      output_schema: finding({
        clause: text('Number of the clause on ending the agreement, such as "12.1", or "not stated".'),
        notice: text('A number and a unit only, such as "60 days". Never add other words, such as "written" or "notice". "not stated" if none.'),
        renews: one('Whether it renews by itself.', 'yes', 'no', 'not stated'),
        early_end: one('Whether it can be ended at once for a breach or non-payment.', 'yes', 'no', 'not stated'),
      }),
    },
  },
  {
    id: 'law-sort-documents', field: 'law', title: 'Sort a case or client folder', needs: ['dates'],
    does: 'Labels each file by type and date, to build an index.',
    check: 'Look through the files marked "other", and any where the date matters.',
    job: {
      label: 'Sort documents by type', role: 'sorter', split: 'per_file',
      instruction: `Say what type of document this is and the date written on it. ${ONE_PER_FILE} The type is about the document as a whole, not about things it mentions.`,
      output_schema: finding({
        type: one('The closest type.', 'letter_or_email', 'agreement', 'court_document', 'witness_statement', 'meeting_or_call_note', 'invoice_or_payment', 'form', 'identity_document', 'other'),
        date: text(`The document's own date. ${DATE}`),
      }),
    },
  },
  {
    id: 'accounting-invoices', field: 'accounting', title: 'List invoices and receipts', needs: ['dates', 'amounts'],
    does: 'Pulls the date, due date, tax and total from each invoice or receipt.',
    check: 'Add up the totals against your own records. A small model can misread a number.',
    job: {
      label: 'Invoice and receipt details', role: 'reader', split: 'per_file',
      instruction: 'If this file is an invoice, bill, receipt or credit note, return one entry for each one in the file. If it is anything else, return an empty list. Copy amounts and dates exactly as written. Do not add anything up.',
      output_schema: finding({
        type: one('Which it is.', 'invoice', 'receipt', 'credit_note'),
        date: text(`Date of the invoice or receipt. ${DATE}`),
        due: text(`Date payment is due. ${DATE}`),
        tax: text('Only the amount of tax charged, such as "£12.00", without its name or rate. "not stated" if the file gives none.'),
        total: text('Only the final total including tax, such as "£72.00". "not stated" if the file gives none.'),
      }),
    },
  },
  {
    id: 'accounting-missing-details', field: 'accounting', title: 'Find records with something missing', needs: [],
    does: 'Checks each invoice or receipt for a date, supplier, tax line and total.',
    check: 'Open each record marked as missing something. The detail may be there in a form the model did not recognise.',
    job: {
      label: 'Records with something missing', role: 'sorter', split: 'per_file',
      instruction: 'If this file is an invoice, bill, receipt or credit note, say whether each detail is written in it. Return exactly one entry. If it is anything else, return an empty list.',
      output_schema: finding({
        date: one('Is the date of the invoice or receipt written?', 'present', 'missing'),
        supplier: one('Is the business that sold or sent it named?', 'present', 'missing'),
        tax: one('Is a tax amount written, such as VAT or sales tax? A statement that no tax applies counts as present.', 'present', 'missing'),
        total: one('Is a final total written?', 'present', 'missing'),
      }),
    },
  },
  {
    id: 'accounting-sort-expenses', field: 'accounting', title: 'Sort expenses by category', needs: ['amounts'],
    does: 'Gives each expense a category and its amount.',
    check: 'Confirm the categories. Tax treatment is for you or your accountant to decide.',
    job: {
      label: 'Sort expenses by category', role: 'sorter', split: 'per_chunk',
      instruction: 'List the expenses in this file, with the category that fits each best. If the file is one invoice or receipt, return one entry with its final total, including tax. If it lists several separate expenses, return one entry for each and leave out the list\'s totals and subtotals. Leave out money received and credit notes. Copy each amount exactly as written.',
      output_schema: finding({
        category: one('The closest category.', 'travel', 'meals', 'office_supplies', 'software', 'equipment', 'rent_and_utilities', 'insurance', 'professional_fees', 'marketing', 'wages', 'other'),
        amount: text(AMOUNT),
      }),
    },
  },
  {
    id: 'health-appointments', field: 'health', title: 'List appointments and follow-ups', needs: ['dates'],
    does: 'Finds appointments, tests and follow-ups mentioned in letters and notes.',
    check: 'Confirm each date with the clinic or the original letter. This is not medical advice.',
    job: {
      label: 'Appointments and follow-ups', role: 'reader', split: 'per_chunk',
      instruction: 'List each appointment, test, review or follow-up that is booked, asked for or recommended. Leave out ones that have already happened. Copy the date or time limit exactly as written. Do not give advice.',
      output_schema: finding({
        kind: one('What it is.', 'appointment', 'test', 'review', 'referral', 'vaccination', 'other'),
        when: text(`The date or time limit. ${DATE}`),
        status: one('How settled it is.', 'booked', 'to_be_booked', 'not stated'),
      }),
    },
  },
  {
    id: 'health-medicines', field: 'health', title: 'List medicines as written', needs: ['health'],
    does: 'Copies each medicine, dose and how often it is taken. In a folder that hides health details, medicine names may come back as labels.',
    check: 'Check every line against the original before anyone acts on it. A wrong dose can do harm. This is not medical advice.',
    job: {
      label: 'Medicines as written', role: 'reader', split: 'per_chunk',
      instruction: 'List each medicine named in this file. Copy the name, dose and how often it is taken exactly as written. Do not correct, convert, explain or add anything. If part of it is not in the file, use "not stated".',
      output_schema: finding({
        medicine: text('Only the name as written, without the dose or how often.'),
        dose: text('Dose exactly as written, such as "5 mg", or "not stated".'),
        how_often: text('How often exactly as written, such as "once a day", or "not stated".'),
        status: one('What the file says about it.', 'taking', 'started', 'stopped', 'changed', 'not stated'),
      }),
    },
  },
  {
    id: 'health-sort-records', field: 'health', title: 'Sort health records by type', needs: ['dates'],
    does: 'Labels each file by type and date, to build an index.',
    check: 'Look through the files marked "other", and any where the date matters.',
    job: {
      label: 'Sort health records by type', role: 'sorter', split: 'per_file',
      instruction: `Say what type of document this is and the date written on it. ${ONE_PER_FILE} The type is about the document as a whole, not about things it mentions.`,
      output_schema: finding({
        type: one('The closest type.', 'clinic_letter', 'referral', 'test_result', 'prescription', 'care_plan_or_note', 'insurance_or_bill', 'form', 'other'),
        date: text(`The document's own date. ${DATE}`),
      }),
    },
  },
  {
    id: 'home-bills', field: 'home', title: 'List bills and when they are due', needs: ['dates', 'amounts'],
    does: 'Finds the amount, due date and way of paying for each bill.',
    check: 'Check the amount and date on the bill before you pay.',
    job: {
      label: 'Bills and due dates', role: 'reader', split: 'per_file',
      instruction: 'If this file is a bill or asks for a payment, return one entry. If it is anything else, return an empty list. Copy amounts and dates exactly as written.',
      output_schema: finding({
        kind: one('What the bill is for.', 'energy', 'water', 'phone_or_internet', 'rent_or_mortgage', 'tax', 'insurance', 'school_or_childcare', 'medical', 'repair', 'other'),
        amount: text(`Amount to pay. ${AMOUNT}`),
        due: text(`Date payment is due. ${DATE}`),
        paid_by: one('How the file says it will be paid.', 'automatic', 'you_must_pay', 'already_paid', 'not stated'),
      }),
    },
  },
  {
    id: 'home-renewals', field: 'home', title: 'Find renewals and things that run out', needs: ['dates'],
    does: 'Finds when policies, contracts, warranties and documents end or renew.',
    check: 'Check the date and the notice needed in the original before you cancel or let anything lapse.',
    job: {
      label: 'Renewals and end dates', role: 'reader', split: 'per_file',
      instruction: 'If this file is about something that ends, expires or renews, such as insurance, a contract, a subscription, a warranty, a passport or a licence, return one entry for each. If nothing ends or renews, return an empty list. Copy dates exactly as written.',
      output_schema: finding({
        kind: one('What ends or renews.', 'insurance', 'contract_or_subscription', 'warranty', 'identity_document', 'tenancy', 'vehicle', 'membership', 'other'),
        ends: text(`Date it ends, expires or renews. ${DATE}`),
        renews: one('Whether it renews by itself.', 'yes', 'no', 'not stated'),
        notice: text('Notice needed to cancel, as written, or "not stated".'),
      }),
    },
  },
  {
    id: 'home-sort-paperwork', field: 'home', title: 'Sort household paperwork', needs: ['dates'],
    does: 'Labels each file by type and date, and says if it asks you to do something.',
    check: 'Look through the files marked "other". Do not throw anything away on this alone.',
    job: {
      label: 'Sort household paperwork', role: 'sorter', split: 'per_file',
      instruction: `Say what type of document this is, the date written on it, and whether it asks the reader to do something. ${ONE_PER_FILE} The type is about the document as a whole.`,
      output_schema: finding({
        type: one('The closest type.', 'bill', 'bank_or_savings', 'tax', 'insurance', 'home_or_tenancy', 'school', 'medical', 'vehicle', 'warranty_or_receipt', 'identity_document', 'other'),
        date: text(`The document's own date. ${DATE}`),
        asks_for_action: one('Does the reader have to pay, reply, sign, book or send something? Use "no" for general invitations and optional offers.', 'yes', 'no'),
      }),
    },
  },
];

/** What a person gets when they pick a task from the menu in their Claude app. It is sent to Claude as their message. */
export const taskPrompt = (t: Task, folder?: string): string =>
  `Use Halfdoor to run its ready-made task "${t.id}" (${t.title.toLowerCase()})${folder ? ` on this folder: ${folder}` : ''}.\n\n`
  + `Call list_sources${folder ? '' : ', and ask me which folder to use if there is more than one'}. Then call list_tasks with this task and pass its job to start_job with the folder. `
  + 'If the folder hides a kind of detail the task needs, tell me before you start. Report failed, skipped and withheld files, and tell me what the task says to check.';
