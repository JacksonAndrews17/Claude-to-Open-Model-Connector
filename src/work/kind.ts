/**
 * The kind of file a task names, such as "From each invoice, copy ...". Only then can the model say whether a file is one.
 * A task that names none, or only says "message" or "file", fits whatever it gets. Nothing here changes what is copied.
 */
const KINDS = [
  'pro forma invoice', 'invoice', 'receipt', 'quotation', 'price quote', 'purchase order', 'order confirmation', 'delivery note', 'packing slip', 'bill',
  'tenancy agreement', 'rental agreement', 'agreement', 'contract', 'lease', 'deed', 'insurance policy', 'insurance claim', 'claim form',
  'bank statement', 'account statement', 'payslip', 'pay slip', 'timesheet', 'expense report', 'tax return', 'annual report',
  'cv', 'résumé', 'resume', 'cover letter', 'job application', 'job advert', 'prescription', 'referral letter', 'lab report', 'discharge summary',
  'questionnaire', 'survey answer', 'interview transcript', 'transcript', 'essay', 'press release', 'recipe', 'certificate', 'permit', 'meeting minutes', 'meeting notes', 'visit report', 'inspection report',
].sort((a, b) => b.length - a.length);
const KIND = `(?:${KINDS.map(k => k.replaceAll(' ', '[ -]')).join('|')})`, MORE = String.raw`(?:\p{L}[\p{L}'’-]*\s+){0,2}?`;
/** "The invoice number" is a detail in a file, and not a kind of file. */
const WHOLE = String.raw`(?:s|es)?(?![\p{L}-])(?!\s*(?:numbers?|no\b|dates?|refs?|references?|totals?|amounts?|ids?|address|periods?|lines?|items?|values?|sums?|types?|status|terms?|titles?|names?|codes?|holders?|part(?:y|ies))(?!\p{L}))`;
const NAMED = new RegExp(String.raw`(?<!\p{L})(?:each|every|(?:this|the)\s+(?:file|document)\s+is|these\s+(?:files|documents)\s+are|these|this|(?:from|in|of)\s+(?:(?:all|the|an?|each|every|this|these|our|my)\s+)*)\s*(?:an?\s+|the\s+)?${MORE}(${KIND})${WHOLE}((?:\s*(?:,|\/|\bor\b|\band\b)\s*(?:or\s+|and\s+)?(?:an?\s+|the\s+)?${KIND}${WHOLE})*)`, 'giu');
/** The file is something looser, which may be about an invoice without being one. */
const LOOSE = /(?<!\p{L})(?:each|every|this|these)\s+(?:\p{L}+\s+){0,2}?(?:e-?mails?|messages?|texts?|letters?|notes?|chats?|posts?|comments?|folders?|lists?|threads?)(?!\p{L})/iu;

/** The kinds of file in a task, in its own words. None where it names none, or where the file is a message about one. */
export function kindsIn(task: string): string[] {
  const named = [...task.matchAll(NAMED)].flatMap(m => [m[1]!, ...(m[2] ?? '').match(new RegExp(KIND, 'giu')) ?? []].map(k => k.toLowerCase()));
  // "Each cover letter" is a kind, and only its last word is loose.
  return LOOSE.test(task.replace(new RegExp(KIND, 'giu'), 'paper')) ? [] : [...new Set(named)];
}
/** A job's own name may be all that says it: "Invoices from March". */
export function kindsInTitle(title: string): string[] {
  return LOOSE.test(`each ${title}`.replace(new RegExp(KIND, 'giu'), 'paper')) ? [] : [...new Set((title.match(new RegExp(String.raw`(?<![\p{L}-])${KIND}${WHOLE}`, 'giu')) ?? []).map(k => k.toLowerCase().replace(/(?<=[a-z])s$/, '')))];
}
