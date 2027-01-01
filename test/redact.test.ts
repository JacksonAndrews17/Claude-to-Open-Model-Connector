import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { clean, createHider, hideIn, modelSecrets, patternSecrets } from '../src/private/redact.ts';
import type { Secret } from '../src/private/redact.ts';
import { redactorModel } from './private-helpers.ts';

const hide = (text: string, ...s: Secret[]) => createHider(s).hide(clean(text));
const name = (value: string): Secret => ({ kind: 'name', value });

test('a detail is hidden however the answer writes it', () => {
  const jane = name('Zoë Okafor-Lindqvist');
  for (const t of ['Zoë Okafor-Lindqvist', 'ZOE OKAFOR LINDQVIST', 'zoe okafor-lindqvist', 'Z o ë  O k a f o r - L i n d q v i s t', 'Zo\u200bë Oka\u00adfor-Lindqvist', 'Okafor', 'Lindqvist\'s', 'Zoë'])
    assert.doesNotMatch(hide(`Signed by ${t} today`, jane), /ok|lind|zo/i, t);
  assert.equal(hide('H. A. and H.A. saw UK staff', name('Hana Abara')), '[name 1] and [name 1] saw UK staff');
  assert.equal(hide('sent to Marrow & Finch Ltd today'), 'sent to [organization 1] today');
  assert.doesNotMatch(hide('See est/blk/019, and/or call.'), /019/);
  assert.match(hide('and/or 24/7'), /and\/or 24\/7/);
  assert.equal(hide('Okafor met Okafor and Rossi', jane, name('Rossi')), '[name 1] met [name 1] and [name 2]');
  const acct: Secret = { kind: 'account', value: '12-3456-78' };
  for (const t of ['12345678', '12 3456 78', '1234.5678']) assert.doesNotMatch(hide(`Account ${t}.`, acct), /\d{2}/, t);
});

test('one birth date heading hides every date in the list, and other files keep their dates', () => {
  assert.equal(hide('| Name | DOB |\n| A | 05/06/1954 |\n| B | 1988-09-30 |\n| C | 3 May 1990 |'), '| Name | DOB |\n| A | [id 1] |\n| B | [id 2] |\n| C | [id 3] |');
  assert.equal(hide('Renewal is due 05/06/2027.'), 'Renewal is due 05/06/2027.');
});

test('a short phone number with its code in brackets is hidden, and numbers that only look like one are not', () => {
  for (const t of ['Her nephew is on (555) 0142 after nine.', '| Brask | (555) 0118 |', '(555)-0142', '(555)0142', 'Landline (555) 2026 if needed']) assert.match(hide(t), /\[phone 1\]/, t);
  for (const t of ['A loss of (250) 1,200', '-(250) 1200', '£(250) 1200', '(250) £1200', 'We had (300) 2026 budget lines', 'in (2024) 1500 people', 'rows (12) 1400', 'vol. 12 (300) 1201', '45(300) 1201', '(250) 12000', '(250) | 1200', '(150) 1200', '(250) 1200 %', '(250) 1200kg']) assert.equal(hide(t), t);
});

test('a phone number goes whole, and a company the model called a name is labelled as one', () => {
  assert.equal(hide('Call +44 7700 900123 or (555) 010-0118 (or +1 (555) 010-0119).'), 'Call [phone 1] or [phone 2] (or [phone 3]).');
  assert.equal(hide('Call us (07700 900123).'), 'Call us ([phone 1]).');
  assert.equal(hide('Fox Trading Ltd paid Ana Fox. Fox signed.', name('Fox Trading Ltd'), name('Ana Fox')), '[organization 1] paid [name 1]. [organization 1] signed.');
});

test('names that are ordinary words are hidden without hiding the words', () => {
  assert.equal(hide('Will will mark the rose for Rose', name('Will'), name('Rose')), '[name 1] will mark the rose for [name 2]');
});

test('keys, nested values and long numbers are covered, and useful values are kept', () => {
  const v = hideIn([{ 'Okafor': [{ n: 12345678, days: 14, ok: true, on: '2027-01-10' }] }], createHider([name('Okafor')]));
  assert.equal(JSON.stringify(v), '[{"[name 1]":[{"n":"[number 1]","days":14,"ok":true,"on":"2027-01-10"}]}]');
});

test('the model pass ignores made-up details and says when it could not finish', async () => {
  const s = new AbortController().signal, text = 'Letter to Rossi.';
  const good = { ...redactorModel([]), chat: async () => ({ text: '{"found":[{"kind":"name","text":"Rossi"},{"kind":"name","text":"Smith"}]}', cut_off: false }) };
  assert.deepEqual(await modelSecrets(text, good, 8192, s), { secrets: [name('Rossi')], complete: true });
  for (const reply of [{ text: 'sorry', cut_off: false }, { text: '{"found":[]}', cut_off: true }, { text: '{"found":[3]}', cut_off: false }])
    assert.equal((await modelSecrets(text, { ...good, chat: async () => reply }, 8192, s)).complete, false);
  assert.equal((await modelSecrets(text, good, 600, s)).complete, false, 'no room to ask');
});

test('a hostile file cannot stall the patterns', () => {
  const t = performance.now();
  for (const x of ['a', ' ', '1', 'A1', 'a.', '- ']) patternSecrets(x.repeat(30_000));
  assert.ok(performance.now() - t < 5_000);
});

test('patterns alone catch most planted contact details and numbers', () => {
  const all = JSON.parse(readFileSync('fixtures/private/secrets.json', 'utf8')) as { file: string; secrets: { value: string; kind: string; in: string; hard: boolean }[] }[];
  const kinds = new Set(['email', 'phone', 'account', 'link', 'id']), missed: string[] = [];
  let n = 0;
  for (const f of all) {
    const out = hide(readFileSync(`fixtures/private/files/${f.file}`, 'utf8'));
    for (const s of f.secrets) if (s.in === 'text' && kinds.has(s.kind)) { n++; if (out.includes(s.value)) missed.push(`${s.kind}: ${s.value}`) }
  }
  console.log(`# patterns missed ${missed.length} of ${n}: ${missed.join(' | ')}`);
  assert.ok(missed.length / n < 0.1);
});

test('a title and surname get the label of the full name, but never when it could be someone else', () => {
  const t = 'Dear Ms Ferncastle, this is for Odalys Ferncastle. Ms Odalys Ferncastle signs.';
  assert.equal(hide(t, name('Odalys Ferncastle')), 'Dear [name 1], this is for [name 1]. [name 1] signs.');
  const two = hide('Mr Reyl and Ms Reyl met Tomas Reyl.', name('Tomas Reyl')).match(/\[name \d+\]/g)!;
  assert.equal(new Set(two).size, 3, 'a Mr and a Ms with one surname');
  const kin = hide('Ms Abara wrote to Hana Abara and Ife Abara.', name('Hana Abara'), name('Ife Abara')).match(/\[name \d+\]/g)!;
  assert.equal(new Set(kin).size, 3, 'two people it could be');
});

test('a person and their company get a label each, and neither stays visible', () => {
  const t = 'This asks Tobiah Marrowgate of Larkspindle Bakery Ltd to pay.';
  assert.equal(hide(t, name('Tobiah Marrowgate')), 'This asks [name 1] of [organization 1] to pay.');
  assert.equal(hide(t), 'This asks [organization 1] to pay.', 'unknown person: all of it is hidden together');
  assert.equal(hide('The Royal Borough of Alder Council wrote.', name('Ana Fox')), 'The [organization 1] wrote.');
});

test('a recent date or a price that the model took for an address or a number still shows, and a possible birth date does not', async () => {
  const year = new Date().getFullYear(), due = `15 March ${year}`, signal = new AbortController().signal;
  const run = async (text: string, found: [string, string][]) => {
    const model = { chat: async ({ system }: { system: string }) => ({ text: system.startsWith('You sort') ? '{}' : JSON.stringify({ found: found.map(([kind, t]) => ({ kind, text: t })) }), cut_off: false }) } as never;
    const { secrets } = await modelSecrets(text, model, 8192, signal);
    return createHider([...secrets, ...patternSecrets(text)]).hide(text);
  };
  const bill = `we will take £312.40 on ${due} for flat 77.`;
  assert.equal(await run(bill, [['address', due], ['number', '312.40']]), bill);
  // Filed as an ID, too old for a due date, or in a file about a birth: it may be somebody's date of birth.
  assert.doesNotMatch(await run(bill, [['id', due]]), /March/);
  assert.doesNotMatch(await run(`seen on ${due}.`, [['health', due]]), /March/);
  assert.doesNotMatch(await run('written for ana, 3 May 1988.', [['number', '3 May 1988']]), /1988/);
  assert.doesNotMatch(await run(`date of birth and start date: ${due}`, [['address', due]]), /March/);
  // The same digits are a price in one place and something else in another.
  assert.doesNotMatch(await run('pay £950 for account 950 now.', [['account', '950']]), /950/);
  // A date listed in pieces shows, unless a piece is somewhere else too, such as in a door number or a birth date.
  const pieces: [string, string][] = [['number', '15'], ['name', 'March'], ['number', String(year)]];
  assert.equal(await run(bill, pieces), bill);
  assert.doesNotMatch(await run(`flat 15, due on ${due}.`, pieces), /15/);
  assert.doesNotMatch(await run(`date of birth: ${due}\npayable by 2 April ${year}`, pieces), /March/);
  assert.doesNotMatch(await run('call box 312.40 please.', [['number', '312.40']]), /312/);
});

test('a word such as "energy" shows by itself, and the company it belongs to stays hidden', () => {
  const h = createHider([{ kind: 'organisation', value: 'Larkspur Energy' }]);
  assert.equal(h.hide('kind: energy, from Larkspur Energy, called Larkspur'), 'kind: energy, from [organization 1], called [organization 1]');
});

test('a file that mentions a birth date still shows payment and message dates, and hides every date that could be the birth', () => {
  const shows = (t: string) => hide(t);
  const invoice = shows('Child: Pip\nDate of birth: 14 June 2026\nSeen 9 May 2026\nPayable by 31 January 2027 by bank transfer.\nPayment due: 01/02/2027');
  assert.match(invoice, /Payable by 31 January 2027/); assert.match(invoice, /due: 01\/02\/2027/);
  assert.doesNotMatch(invoice, /14 June|9 May/);
  const chat = shows('[12/03/2026, 14:05] Ana: happy birthday!\n12/03/2026 14:06 - Bo: thanks\nDate: 13 March 2026');
  assert.equal(chat.match(/1[23](?:\/03\/| March )2026/g)?.length, 3);
  // A table that says it once, a baby that is due, a birth on the same line, and one date used both ways.
  for (const t of ['Name | DOB | Joined\nPip | 14/06/2016 | 01/02/2024', 'birth plan\nbaby due on 3 March 2027', 'Birthday and payment due 3 March 2027', 'Born: DOB below\n3 March 2027\npayment due 3 March 2027', 'DOB list\n12/03/2026 14:05 Pip Harrow'])
    assert.doesNotMatch(shows(t), /March|\/20[12]\d/, t);
});

test('a set answer of a ready-made task shows, and one Claude wrote itself does not', () => {
  const org = (value: string) => ({ kind: 'organisation' as const, value });
  assert.equal(hide('kind: rent_or_mortgage', org('rent_or_mortgage')), 'kind: rent_or_mortgage');
  assert.doesNotMatch(hide('kind: larkspur_or_fennimore', org('larkspur_or_fennimore')), /larkspur/);
});

test('a past date in a file that never says "birth" shows only when the words before it explain it', async () => {
  const now = new Date(2027, 5, 1), signal = new AbortController().signal;
  const run = async (text: string, date: string) => {
    const model = { chat: async ({ system }: { system: string }) => ({ text: system.startsWith('You sort') ? '{}' : JSON.stringify({ found: [{ kind: 'address', text: date }] }), cut_off: false }) } as never;
    const { secrets } = await modelSecrets(text, model, 8192, signal, now);
    return createHider([...secrets, ...patternSecrets(text)]).hide(text).includes(date);
  };
  for (const [text, date] of [['pip, 14 June 2026', '14 June 2026'], ['our daughter came on 14 June 2026.', '14 June 2026'], ['pip | 14/06/2026 | ducklings', '14/06/2026'], ['report on pip 2026-06-14', '2026-06-14'],
    ['baby due 3 August 2027', '3 August 2027'], ['pip starts, aged 1, 14 May 2026', '14 May 2026'], ['pip 05/07/2027', '05/07/2027']] as const) assert.equal(await run(text, date), false, text);
  for (const [text, date] of [['we took nothing, and will take £40 on 2 May 2027', '2 May 2027'], ['the cost is £9 per child. Please pay by **20 January 2027**', '20 January 2027'], ['Invoice date: 3 February 2027', '3 February 2027'],
    ['cover ends on 9 April 2027', '9 April 2027'], ['see you 9 August 2027', '9 August 2027'], ['see you 13/08/2027', '13/08/2027']] as const) assert.equal(await run(text, date), true, text);
});

test('health words are found without a model, and everyday meanings are left alone', async () => {
  const { healthWords } = await import('../src/private/health.ts');
  const hide = (t: string) => createHider([]).hide(t);
  assert.equal(hide('Priya takes sertraline for anxiety.').includes('sertraline'), false);
  for (const t of ['my knee is swollen', 'she had a stroke in May', 'he broke his left wrist', 'baby is due in June', 'HbA1c 58', 'BP was 152/94 mmHg', 'she is registered blind', "he hasn't been sleeping", 'allergic to penicillin', "he can't reach the top shelf", 'she cannot reach her feet'])
    assert.ok(healthWords(t).length, t);
  // None of these is about anybody's health.
  for (const t of ['Stoneground wholemeal, rye and spelt, 25 kg sacks at £18.', 'Almond flour, basil, pear and fish pie.', 'The operation of this clause survives termination.', 'We scan the invoices each month.', 'Due 09/12/2026, ref 26/12.',
    'The table leg is broken and the back door sticks.', 'Lithium batteries, injection moulding, oxygen cylinder rack.', 'Fire, flood or unusual weather.', 'The director signed off the accounts.', 'The heart of the problem is at the back of the store.', 'Seizure of goods by customs.',
    'If we cannot reach agreement, or cannot reach a final decision, tell us.', "You can't reach us by phone after six."])
    assert.deepEqual(healthWords(t), [], t);
  // The same words count once the text is clearly about health.
  const text = 'He has asthma. The scan is on Monday.';
  assert.deepEqual(healthWords(text).map(s => s.value), ['asthma', 'scan']);
  assert.ok(!createHider(patternSecrets(text)).hide('Scan on Monday').includes('Scan'));
});
test('a person who shows health details still sees them', () => {
  assert.equal(createHider(patternSecrets('He has asthma.'), { hides: k => k !== 'health' }).hide('He has asthma.'), 'He has asthma.');
});
test('no bracket is left behind when a detail was found with only one of the two', () => {
  const hide = (value: string, text: string) => createHider([{ kind: 'organization', value }]).hide(text);
  assert.equal(hide('Quillmere Trust (the Landlord', 'Quillmere Trust (the Landlord) and others agreed.'), '[organization 1] and others agreed.');
  assert.equal(hide('the Trust) Quillmere', 'see (the Trust) Quillmere, now'), 'see [organization 1], now');
  assert.equal(hide('Quillmere Trust', 'a deal (with Quillmere Trust) ended'), 'a deal (with [organization 1]) ended');
  assert.equal(hide('Quillmere Trust', '(Quillmere Trust)'), '([organization 1])');
});
test('the question about health alone does not hide fees, forms and contact lines', async () => {
  const text = 'He has asthma. He was up all night again. Fee $95 per session, 8 visits / yr. Mum contact below. Extension 120 in the left knee, contact dermatitis.';
  const all = ['up all night again', '$95 per session', '8 visits / yr', 'Mum contact', 'contact dermatitis'];
  const reply = (about: boolean) => ({ chat: async ({ system }: { system: string }) => ({ text: system.startsWith('You sort') ? '{}' : JSON.stringify({ found: system.startsWith('You mark private details about health') === about ? all.map(t => ({ kind: 'health', text: t })) : [] }), cut_off: false }) }) as never;
  const found = async (about: boolean) => (await modelSecrets(text, reply(about), 8192, new AbortController().signal)).secrets.map(s => s.value);
  assert.deepEqual(await found(true), ['up all night again', 'contact dermatitis']);
  // The first question's finds are never left out.
  assert.deepEqual(await found(false), all);
});
