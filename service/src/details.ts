/**
 * Finds private details in the person's text. Runs only in their browser, never on the server.
 * It uses the same patterns as the desktop version and a guess at names, and takes what the model in the browser found as `found`.
 */
import { finder } from '../../src/private/extras.ts';
import { clean, locate, patternSecrets, shownKind } from '../../src/private/redact.ts';
import type { Secret } from '../../src/private/redact.ts';
import { initials, inSmallLetters, loose, spot, unusual } from './spot.ts';
import { labelWord } from '../../src/private/types.ts';
import type { Kind } from '../../src/private/types.ts';

export const GROUPS = { names: 'Names', contact: 'Contact details', numbers: 'Numbers and references', health: 'Health', dates: 'Dates', amounts: 'Amounts' } as const;
export type Group = keyof typeof GROUPS;
const GROUP: Partial<Record<Kind, Group>> = {
  name: 'names', organisation: 'names', address: 'contact', email: 'contact', phone: 'contact', link: 'contact',
  account: 'numbers', id: 'numbers', number: 'numbers', code: 'numbers', health: 'health', date: 'dates', amount: 'amounts',
};

/** A piece of the text. With `key` it is one private detail. The same detail has the same key and label everywhere. `maybe` is a word to point out, left as it is. */
export interface Piece { text: string; key?: string; label?: string; hidden?: boolean; maybe?: boolean }
export interface Choices { groups: ReadonlySet<Group>; /** Words the person asked to hide. */ words: readonly string[]; /** Keys the person chose to show. */ shown: ReadonlySet<string>; /** What the model in the browser found. */ found?: readonly Secret[] }

const CAP = "\\p{Lu}[\\p{L}\\p{M}]*(?:['’-][\\p{L}\\p{M}]+)*";
const RUN = new RegExp(`(?<![\\p{L}\\p{N}])${CAP}(?:[ \\t]+(?:(?:de|del|de la|van|van der|von|bin|al|of|and|&)[ \\t]+)?${CAP}){0,4}(?![\\p{L}\\p{N}])`, 'gu');
// Capitalized words that are not names. Guessing too much is safer than too little, so the list is short.
const NOT_NAMES = new Set((
  'a an the this that these those it its i we you he she they my our your his her their if in on at by for from to of and or but not no yes as is are was were be been '
  + 'will would shall should may might must can could do does did has have had there here when where while who what which why how all any each every both either neither such other '
  + 'please thank thanks dear hello hi regards sincerely faithfully yours best kind subject re note notes also however therefore after before during until since under over between within without '
  + 'monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec '
  + 'agreement contract tenancy lease section clause schedule appendix article part page table invoice receipt statement letter report summary date time name address phone email telephone mobile total amount '
  + 'tenant landlord client customer supplier patient employee employer buyer seller party parties company bank account number reference ref court notice term terms payment rent deposit signed signature '
  + 'defendant claimant respondent applicant appellant plaintiff witness judge district insured insurer policyholder holder borrower lender guarantor contractor landlady lessee lessor licensor licensee trustee executor beneficiary director secretary treasurer chair member committee board manager zero none nil overtime monthly weekly daily annual '
  + 'mr mrs ms miss mx dr prof professor sir madam uk us usa eu gbp usd eur vat pdf id ok faq ceo cfo hr it new first second third next last one two three four five six seven eight nine ten '
  + 'english british american french german spanish european internet god ai claude halfdoor').split(' '));
// What the rules or the small model sometimes take for a name or an organization, in forms, tables and contracts.
const NOT_A_DETAIL = new Set((
  'mon tue tues wed weds thu thur thurs fri sat sun 1st 2nd 3rd rs r ksh tel ph fax reg regn acc iban bic swift ppsn bsb ach atm dep emp id dob pin ps tbc tba tbd age type subtotal balance amount qty dont doesnt didnt isnt wasnt cant wont im ive ill shes hes theyre youre were ex '
  + 'christmas easter ramadan diwali eid summer autumn winter spring english hindi marathi vietnamese spanish french german whatsapp visa mastercard medicare '
  + 'agent engineer plumber cleaner electrician caterer designer developer consultant freelancer trustee trustees celebrant guardian guardians guarantors landlady landlords tenants licensee grantor grantee taker owner occupier repairer preparer clinician therapist dentist physio nurse doctor coordinator apprentice bookkeeper barista dishwasher '
  + 'caseworker officer founder member members committee board staff management managing head chef senior junior assistant asst hon hony captain coach referee hr customer customers '
  + 'invoice invoices payslip payslips receipt earnings deductions overtime rents cheques dividend mortgage pension provident labour odometer tailgate wireless cancellation rooming occupants booking bookings billing reminders vaccination booster handout '
  + 'enclosures background certifications references testament deceased coffin burial paperwork beneficiaries covenants revisions annexure drainage flights cabin property tenancy sponsorship organiser organizer organised rehearsal depart departs arrives homework dental gluten halal '
  + 'kitchen fridge grill sofa extractor intercom gas electricity electric water broadband plumbing fencing mowing hedge parcels spaniel cat dog vet '
  + 'bronze silver gold soprano sop alto tenor bass physics maths chemistry biology science history geography race rota handover log draft exported handwritten daily weekly quarterly annual meeting form enrolment application notice update summary notes actions chat export '
  + 'discharge discharged admission medications conditions exclusions accommodation payroll online residential referral pharmacist documents labor hauled child children grandpa grandma respectfully relationship expenses itinerary admin acct superannuation refill households volunteer allergens deliveries concerns review strengths undertaker interment organisation organization org web pay holiday consult fee hamper spare greet kickoff love from cheers garda gardai vegan veg road traffic collision x-ray x-rays xray xrays ray rays '
  + 'dad mum mam mom nan gran grandad the a an of and for in on by to form department dept service services centre center gym').split(' '));
const noDetail = (v: string) => { const w = v.replace(/['’]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []; return w.length > 0 && w.every(x => NOT_A_DETAIL.has(x) || (w.length > 1 && NOT_NAMES.has(x))) };
const plain = (w: string) => /n['’]t$|^(?:i|you|we|they|he|she|it|that|there|who|what|here|let)['’](?:s|ve|ll|d|m|re)$/i.test(w) || NOT_NAMES.has(w.toLowerCase()) || /^(?:mon|tues|wednes|thurs|fri|satur|sun)days$/i.test(w);

/** Capitalized words that look like names. It can't know, so it also catches some places and products. `maybe` holds words that could be a name or just start a sentence. */
export function guessNames(text: string): { names: Secret[]; maybe: string[] } {
  const small = new Set(text.replace(/\S*@\S+|https?:\S+|www\.\S+/g, ' ').match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{M}]+/gu) ?? []), names = new Set<string>(), maybe = new Set<string>();
  for (const m of text.matchAll(RUN)) {
    let parts = m[0].split(/[ \t]+/);
    const before = text.slice(Math.max(0, m.index - 3), m.index), after = text.slice(m.index + m[0].length), starts = m.index === 0 || /[.!?:;\n"“(•*#|-]\s*$/.test(before);
    const line = text.slice(text.lastIndexOf('\n', m.index - 1) + 1).split('\n', 1)[0]!, heading = !/\p{Ll}/u.test(line) || /^#/.test(line);
    while (parts.length && (plain(parts[0]!) || (starts && parts.length > 1 && small.has(parts[0]!.toLowerCase())))) parts = parts.slice(1);
    while (parts.length && (plain(parts.at(-1)!.replace(/['’]s$/, '')) || /^\p{Ll}|^&$/u.test(parts.at(-1)!))) parts.pop();
    const value = parts.join(' ').replace(/['’]s$/, ''), one = parts.length === 1;
    if (value.replace(/[^\p{L}]/gu, '').length < 2 || (one && small.has(value.toLowerCase()))) continue;
    // Alone on its line, as in a signature or "Hana,".
    const alone = one && line.replace(/,\s*$/, '').trim() === value && !heading;
    // Short capitals are nearly always ordinary, as in PIN or ACAS, so they are only pointed out.
    if (one && !alone && /^\p{Lu}{2,5}$/u.test(value)) maybe.add(value);
    // Every word is an everyday one, as in Retail or First aid. The small model decides whether it is a name.
    else if (!parts.some(unusual) && !alone) maybe.add(value);
    else if ((heading || (one && starts && parts[0] === m[0] && !alone) || (starts && /^[ \t]*:/.test(after))) && !(parts.some(unusual) && !/^[ \t]*:/.test(after))) maybe.add(value); else names.add(value);
  }
  return { names: [...names].map(value => ({ kind: 'name', value })), maybe: [...maybe].filter(v => !names.has(v)) };
}

// Common words for health. The page says that health details can slip through, because no list or small model is good at them.
const HEALTH = new RegExp(`(?<!\\p{L})(?:${[
  '\\p{L}{4,}(?:itis|aemia|emia|osis|oma|plegia|pathy|algia)', 'asthma\\p{L}*', 'cancer', 'tumou?rs?', 'diabet\\p{L}+', 'dementia', "alzheimer['’]?s", "parkinson['’]?s", 'depress(?:ion|ed)', 'anxiety', 'autis\\p{L}+', 'adhd', 'hiv', 'stroke', 'epilep\\p{L}+', 'seizures?', 'migraines?',
  'dyslex\\p{L}+', 'dysprax\\p{L}+', 'coeliac', 'celiac', 'allerg(?:y|ies|ic)(?: to \\p{L}+)?', 'eczema', 'arrhythmia', 'angina', 'blood pressure', 'cholesterol', 'kidneys?', 'chest (?:pains?|tightness)', 'breathless\\p{L}*', 'fatigue', 'incontinen\\p{L}+', 'pressure sores?', 'amput\\p{L}+', 'fractur\\p{L}+', 'concussion',
  'pregnan\\p{L}+', 'miscarriage', 'fertility', 'ivf', 'maternity', 'expecting (?:their|her|our|a) (?:\\p{L}+ )?(?:child|baby)', 'surgery', 'operation', '(?:hip|knee) replacement', 'biopsy', 'chemotherapy', 'radiotherapy', 'dialysis', 'transplant', 'physiotherap\\p{L}+', 'mri', 'ct scan', 'x-?rays?', '(?:the|a|her|his|my) scan', 'a? ?lump', 'dentist',
  'disab\\p{L}+', 'wheelchair', 'walking (?:frame|stick|aid)s?', 'walks with a \\p{L}+', 'white stick', 'hearing aids?', 'crutches', 'inhalers?', 'tablets', 'medication', 'prescri\\p{L}+', 'antidepressants?', 'painkillers?', 'insulin', 'morphine', 'warfarin', 'aspirin', 'ibuprofen', 'paracetamol', '\\p{L}{3,}(?:pril|sartan|statin|olol|cillin|mycin|xaban|formin|azepam|oxetine|prazole|codone)',
  'diagnos\\p{L}+', 'counsell?(?:ing|or)', 'therap(?:y|ist)', 'ptsd', 'post-traumatic', 'stress disorder', 'burn-?out', 'mental health', 'self-harm\\p{L}*', 'suicid\\p{L}+', 'addict\\p{L}+', 'drinking', 'ex-?smoker', 'units a week', 'rehab\\p{L}*', 'sick(?:ness)? (?:leave|days?|note|absence)', '(?:had a|after the|history of) falls?', 'heart (?:attack|failure|condition)', 'fibrillation', 'infection', '(?:hospital|clinic) appointments?', '(?:eye|breast|memory|fertility|sexual health) clinic', 'minor injur\\p{L}+(?: unit)?', 'lost \\d+ ?kg', 'confus(?:ed|ion)', 'low vision', '(?:poor|failing|losing (?:her|his|my)) (?:eye)?sight', 'wounds?', 'guide dog', 'rollator', 'zimmer(?: frame)?', 'concentrator', 'headaches?', 'difficulty (?:concentrating|sleeping|walking|breathing|swallowing)', 'memory (?:test|loss|problems?|cafe|café)', '(?:soft tissue|whiplash|head|spinal|back) injur\\p{L}+', 'whiplash', 'bruis\\p{L}+', 'swelling', 'swollen', 'numb(?:ness)?', 'pins and needles', 'nause\\p{L}+', 'diarrh\\p{L}+', 'constipat\\p{L}+', 'bleeding', 'pain(?:s|ful)?', 'nursing mothers?', 'breast-?feed\\p{L}+', 'not (?:been )?sleeping', 'sleeping (?:badly|poorly|tablets?|pills?)', 'wetting', 'prostate', 'clots?', 'in (?:a|plaster|an?) (?:boot|cast|sling|splint)', 'in plaster', '\\d{2,3} over \\d{2,3}', '\\d{2,3}/\\d{2,3} ?mmhg', '(?:strongly |weakly )?(?:positive|negative) for \\p{L}+', 'anti-\\p{L}+', 'platelets?', 'haemoglobin', 'hemoglobin', 'white cell count', 'ferritin', 'antibod\\p{L}+',
  'levothyroxine|naproxen|donepezil|memantine|lithium|metformin|gabapentin|pregabalin|sertraline|citalopram|escitalopram|fluoxetine|mirtazapine|venlafaxine|duloxetine|amitriptyline|quetiapine|olanzapine|risperidone|aripiprazole|clozapine|lamotrigine|levetiracetam|valproate|carbamazepine|methylphenidate|ritalin|concerta|adderall|lisdexamfetamine|elvanse|salbutamol|ventolin|albuterol|prednisolone|prednisone|hydrocortisone|methotrexate|hydroxychloroquine|sulfasalazine|adalimumab|humira|furosemide|spironolactone|amlodipine|digoxin|clopidogrel|heparin|apixaban|tamoxifen|letrozole|anastrozole|finasteride|tamsulosin|sildenafil|viagra|ozempic|wegovy|mounjaro|semaglutide|tirzepatide|testosterone|oestrogen|estrogen|progesterone|estradiol|hrt|the pill|mini pill|zopiclone|melatonin|tramadol|fentanyl|oxycodone|methadone|naltrexone|buprenorphine|antabuse|antibiotics?|steroids?|antihistamines?|cetirizine|loratadine|diclofenac|co-codamol|tylenol|advil|acetaminophen|diazepam|valium|xanax|propranolol|beta blockers?|statins?|folic acid|iron tablets|vitamin d|b12 injections?',
  'psoriasis', 'endometriosis', 'pcos', 'fibroids?', 'hysterectomy', 'mastectomy', 'vasectomy', 'colonoscopy', 'endoscopy', 'mammogram', 'ultrasound', 'smear test', 'hospice', 'palliative', 'terminal(?:ly)? (?:ill|illness|diagnosis)', 'metasta\\p{L}+', 'remission', 'leuk\\p{L}+', 'melanoma', 'sepsis', 'pneumonia', 'bronchi\\p{L}+', 'tubercul\\p{L}+', 'covid(?:-19)?', 'shingles', 'chicken ?pox', 'measles', 'hepatitis', 'jaundice', 'vertigo', 'tinnitus', 'hearing loss', 'glaucoma', 'cataracts?', 'macular \\p{L}+', 'retinopathy', 'paralys\\p{L}+', 'sclerosis', 'dystrophy', 'tremors?', 'stammer', 'stutter', 'tourette\\p{L}*', 'dyscalculia', 'learning (?:difficult|disabilit)\\p{L}+', 'stoma', 'catheter', 'feeding tube', 'pacemaker', 'stent', 'prosthe\\p{L}+', 'frail\\p{L}*', 'bedbound', 'housebound', 'nervous breakdown', 'psychiatr\\p{L}+', 'psycholog\\p{L}+', 'hallucinat\\p{L}+', 'paranoi\\p{L}+', 'delusion\\p{L}*', 'withdrawal symptoms', 'detox', 'weight (?:loss|gain)', 'dizz(?:y|iness)', 'thyroid', 'chemo', 'radiation', 'oncolog\\p{L}+', 'physio', 'acl', 'epipens?', 'panic attacks?', 'relapse\\p{L}*', 'gravely ill', '(?:is|was|he[\\x27’]s|she[\\x27’]s|been|very|seriously|terminally|really|feeling) ill', 'unwell', 'grommets?', 'blood (?:type|group|thinners?|tests?|sugar|clots?)(?: ?:? ?(?:ab|a|b|o)[+-])?', '(?:her|his|my|their) sugar', 'type [12](?! error)', 'cigarettes', 'smok(?:er|es|ing)', 'alcohol\\p{L}*', 'drinks? (?:a|per|on) \\p{L}+', 'palpitations?', 'rheumat\\p{L}+', 'hba1c \\d+', 'oxygen', 'neonatal', 'premature', 'born at \\d+ weeks', 'pendant alarm', 'mobility (?:scooter|aid)s?', '(?:very |nearly |partly |going )?(?:deaf|blind)', '(?:new|thick|wears|wearing) glasses', 'braces?', 'tonsils?', '(?:cut|hurt|broke|bumped|sprained|twisted|injured|fell on|banged) (?:her|his|my|their) \\p{L}+', '(?:broken|sprained|torn|fractured|dislocated|sore|bad|dodgy|left|right|my|her|his|both) (?:arm|wrist|leg|ankle|knee|hip|foot|shoulder|collarbone|elbow|finger|toe|ribs?|spine|neck|jaw|nose|eyes?|ear|lung|breast|hand|calf|shin|hands|knees|hips)s?(?! side)', '(?:arm|wrist|leg|ankle|knee|hip|foot|shoulder|back|neck|chest|stomach|joint|tooth) (?:pain|trouble|injury|problems?|op|ache|strain)', "(?:knee|back|hip)[\\x27’]?s (?:gone|gone again|bad|playing up)", 'disc injury', 'full tear', 'steri-?strips?', 'stitches', 'lesions?', 'rash', 'dry skin', 'cough(?:ing|s)?', 'fever', 'vomit\\p{L}+', 'bed ?wet\\p{L}*', 'wet the bed', '(?:low|feeling low)(?= mood|[.,])', 'low mood', 'tearful', 'distress(?:ed)?', 'sleeps? (?:poorly|badly)', "(?:isn[\\x27’]?t|not) sleeping", 'insomnia', 'grief', 'menopaus\\p{L}+', 'perimenopaus\\p{L}+', 'phased return', 'on health grounds', 'admitted (?:to hospital|overnight)', 'my treatment', '(?:soft|low-salt|gluten-free|diabetic) diet', '(?:baby|[\\x27’]m|[\\x27’]s) (?:is )?due in (?:january|february|march|april|may|june|july|august|september|october|november|december)', 'due with (?:their|her|our) \\p{L}+ child', '(?:no|nut|peanut|shellfish|dairy|egg|lactose) (?:nuts|allergy|intoleran\\p{L}+)', 'shellfish', 'fasting', 'nicotine', 'sober', 'aa meetings?', 'overdos\\p{L}+', 'not be here', 'bipolar', 'schizo\\p{L}+', 'ocd', 'anorexi\\p{L}+', 'bulimi\\p{L}+', 'eating disorder', 'scoliosis', 'hernia', 'ulcers?', 'sciatica', 'gout', 'copd', 'ibs', 'crohn\\p{L}*', 'lupus', 'down[\\x27’]?s syndrome', 'cerebral palsy', 'speech therapy', 'special needs', 'ehcp', '\\d+(?:\\.\\d+)? ?kg',
].join('|')})(?!\\p{L})`, 'giu');
/** Whether a question is about health. The details it asks about are hidden at first, so the page then asks the person whether to show them. */
export const aboutHealth = (asks: readonly string[]): boolean => asks.some(a => a.search(HEALTH) >= 0 || /(?<!\p{L})(?:health|medic\p{L}*|drugs?|dos(?:e|es|age)|symptoms?|allerg\p{L}*|diet\p{L}*|injur\p{L}*|ill(?:ness)?|treatments?|conditions? (?:does|do|is|are|has)|diagnos\p{L}*|referred|referral|first aid|doctor|nurse|hospital|clinic|vet|exercises?|side effects?|test results?)(?!\p{L})/iu.test(a));
const MORE_PHONES = /\(\d{3,5}\)[ .-]?\d{3,8}(?:[ .-]?\d{2,4})?(?!\d)/g;

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Text that already looks like one of our labels is changed, so it can't be taken for one. */
const LOOKALIKE = /\[(\p{L}+ \d+)\]/gu;

export function prepare(raw: string): string { return clean(raw).replace(LOOKALIKE, '($1)') }

/** An amount or a row of figures is not a phone number, although its digits can look like one. */
/** The date that an exported chat puts before every message. */
const stamp = (text: string, v: string) => new RegExp(`^\\[?${v.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')},? \\d{1,2}:\\d\\d`, 'mu').test(text);
const figures = (v: string) => /^\d{4}-\d\d-\d\d/.test(v) || / {2}|,/.test(v) || (/\.\d{2}(?!\d)/.test(v) && (v.match(/\./g)?.length ?? 0) < 3);
const BIRTH = /(?<!\p{L})(?:birth|birthday|born|dob|d\.o\.b)(?!\p{L})/iu, DAY = /^(?:\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)? \p{Lu}\p{L}{2,9},? \d{4}|\p{Lu}\p{L}{2,9} \d{1,2},? \d{4})$/u;
/** A file that mentions a birth date has every full date taken for one. A hearing or a deadline is needed for the answer, so a recent date is kept unless it stands near the word. */
function ordinaryDate(text: string, value: string): boolean {
  if (!DAY.test(value)) return false;
  const year = (v: string) => Number(/\d{4}/.exec(v)?.[0] ?? 0), newest = Math.max(0, ...(text.match(/(?<!\d)20\d\d(?!\d)/g) ?? []).map(Number));
  if (!year(value) || year(value) < newest - 2) return false;
  for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + 1)) if (BIRTH.test(text.slice(Math.max(0, at - 40), at + value.length + 12))) return false;
  return true;
}
/** What the rules find in a whole file. The file says more about a name than a few lines do, so this is then looked for in the lines. */
export function gather(text: string): Secret[] {
  const names = guessNames(text).names;
  const ours = spot(text);
  // A date in a birth date column stays hidden, so what our own rules found isn't weighed again.
  return [...ours, ...initials(text, [...names, ...ours]), ...[...patternSecrets(text), ...[...text.matchAll(MORE_PHONES)].map(m => ({ kind: 'phone' as const, value: m[0] })), ...names, ...inSmallLetters(names)]
    .filter(s => !(s.kind === 'phone' && figures(s.value)) && !(s.kind === 'id' && (ordinaryDate(text, s.value) || stamp(text, s.value))))];
}

/** Splits text into plain pieces and private details. `text` must come from prepare(). */
export function pieces(text: string, { groups, words: own, shown, found = [] }: Choices): Piece[] {
  const secrets = new Map<string, Secret>();
  const guess = guessNames(text);
  for (const s of [...found, ...gather(text)].filter(d => !((d.kind === 'name' || d.kind === 'organisation' || d.kind === 'address') && noDetail(d.value))).map(d => d.kind === 'name' ? { ...d, value: d.value.replace(/['’]s$/, '') } : d).sort((a, b) => b.value.length - a.value.length)) {
    const key = words(s.value).join(' ');
    if (key && !secrets.has(key)) secrets.set(key, s);
  }
  // "Ms Abara" and "Hana Abara" are one person, unless two longer names could both be meant.
  const home = new Map<string, string>();
  for (const [key, s] of secrets) {
    if (s.kind !== 'name') continue;
    const mine = key.split(' ').filter(w => !NOT_NAMES.has(w)), fits = [...secrets].filter(([k, o]) => o.kind === 'name' && k !== key && !home.has(k) && mine.length > 0 && k.split(' ').length > mine.length && mine.every(w => k.split(' ').includes(w)));
    if (fits.length === 1) home.set(key, fits[0]![0]);
  }
  const spans: { start: number; end: number; kind: Kind; key: string }[] = [];
  for (const [key, s] of secrets) {
    const group = GROUP[s.kind];
    if (group && !groups.has(group)) continue;
    for (const p of locate(text, s)) spans.push({ ...p, kind: shownKind(s), key: home.get(key) ?? key });
  }
  for (const e of finder({ dates: groups.has('dates'), amounts: groups.has('amounts'), words: [...own], source: text })(text)) spans.push({ start: e.start, end: e.end, kind: e.kind, key: `${e.kind}:${e.key}` });
  for (const p of loose(text)) if (groups.has(GROUP[p.kind]!)) spans.push({ ...p, key: `${p.kind}:${words(text.slice(p.start, p.end)).join(' ')}` });
  if (groups.has('health')) for (const m of text.matchAll(HEALTH)) spans.push({ start: m.index, end: m.index + m[0].length, kind: 'health', key: `health:${m[0].toLowerCase()}` });
  // The person's own words win over a guess. After that the longest wins, as in the desktop version.
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: typeof spans = [];
  for (const p of spans) {
    const last = merged.at(-1);
    if (last && p.start < last.end) { if (p.kind === 'hidden' || shown.has(last.key)) { last.key = p.key; last.kind = p.kind } last.end = Math.max(last.end, p.end) } else merged.push({ ...p });
  }
  const maybe: { start: number; end: number }[] = [];
  if (groups.has('names')) for (const value of guess.maybe) for (const p of locate(text, { kind: 'other', value })) if (/^\p{Lu}/u.test(text.slice(p.start, p.end))) maybe.push(p);
  maybe.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Piece[] = [], labels = new Map<string, string>(), count = new Map<string, number>();
  let at = 0;
  const rest = (to: number) => {
    for (const m of maybe) if (m.start >= at && m.end <= to) {
      if (m.start > at) out.push({ text: text.slice(at, m.start) });
      out.push({ text: text.slice(m.start, m.end), maybe: true }); at = m.end;
    }
    if (to > at) out.push({ text: text.slice(at, to) });
  };
  for (const p of merged) {
    rest(p.start);
    let label = labels.get(p.key);
    if (!label) { const n = (count.get(p.kind) ?? 0) + 1; count.set(p.kind, n); labels.set(p.key, label = `[${labelWord(p.kind)} ${n}]`) }
    out.push({ text: text.slice(p.start, p.end), key: p.key, label, hidden: !shown.has(p.key) });
    at = p.end;
  }
  rest(text.length);
  return out;
}

export const result = (list: readonly Piece[]): string => list.map(p => p.hidden ? p.label! : p.text).join('');

/** Puts the real details back into Claude's answer. The fullest way a detail was written is used each time. */
export function fillBack(answer: string, list: readonly Piece[]): { text: string; missing: string[] } {
  const real = new Map<string, string>(), missing = new Set<string>();
  for (const p of list) if (p.hidden && p.text.length > (real.get(p.label!) ?? '').length) real.set(p.label!, p.text);
  const text = answer.replace(/\[(?:name|organi[sz]ation|address|email|phone|account|id|number|link|health|code|other|date|amount|hidden) \d+\]/g, l => { const r = real.get(l); if (r === undefined) missing.add(l); return r ?? l });
  return { text, missing: [...missing] };
}
