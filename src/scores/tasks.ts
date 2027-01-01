/**
 * The short check: 20 small tasks for each kind of work, on many subjects and in many forms. Every person, place and number
 * is made up. Code marks each answer, and the model never marks itself. Don't tune prompts on these, or the score stops meaning anything.
 */
import type { WorkKind } from '../contract/index.ts';

type Cell = string | number | boolean | null;
/** What a field must be. A list holds ways of writing it that all count. */
export type Want = Record<string, Cell | readonly (string | number)[]>;
export interface FormTask { kind: Exclude<WorkKind, 'write'>; text: string; ask: string; /** One entry for each row. */ want: readonly Want[]; /** The only answers a field may have. */ choices?: Record<string, readonly string[]> }
export interface WriteTask { kind: 'write'; text: string; ask: string; /** Each has to be in the answer. */ has: readonly RegExp[]; not?: readonly RegExp[]; /** Numbers that can fairly be worked out from the file. */ also?: readonly string[]; most: number }
export type Task = FormTask | WriteTask;

const copy = (text: string, ask: string, ...want: Want[]): Task => ({ kind: 'copy', text, ask: `${ask} Copy each one as it is written. Use null for anything the file does not say.`, want });
const sort = (text: string, ask: string, choices: readonly string[], group: string): Task => ({ kind: 'sort', text, ask, want: [{ group }], choices: { group: choices } });
const yes = (text: string, ask: string, answer: boolean): Task => ({ kind: 'judge', text, ask: `${ask} Set "answer" to true for yes and false for no.`, want: [{ answer }] });
const pick = (text: string, ask: string, choices: readonly string[], answer: string): Task => ({ kind: 'judge', text, ask, want: [{ answer }], choices: { answer: choices } });
const check = (text: string, claim: string, right: boolean): Task => ({ kind: 'check', text, ask: `Someone read this file and wrote: "${claim}"\nCheck every part of that against the file. Set "right" to true only if all of it is correct, and to false if any part is wrong or is not in the file. Set "why" to the reason in under 20 words, or to "" if it is right.`, want: [{ right }] });
const write = (text: string, ask: string, most: number, has: readonly RegExp[], not?: readonly RegExp[], also?: readonly string[]): Task => ({ kind: 'write', text, ask: `${ask} Use at most ${most} words. Use only facts from the file, and leave no gaps or brackets to fill in.`, has, most, ...(not && { not }), ...(also && { also }) });

const COPY: Task[] = [
  copy('Juniper Lane Plumbing\nInvoice 2291\nDate: 4 February 2027\nReplace kitchen tap  £85.00\nCall-out  £40.00\nTotal due  £125.00\nPlease pay within 14 days.', 'Write down the invoice number, its date and the total.', { invoice: '2291', date: '4 February 2027', total: 125 }),
  copy('Hi all, practice moves to Thursday this week because the hall is booked on Tuesday. We start at 6.45 pm and finish at 8. Bring your own music stand. Oren', 'Write down the day practice is on this week, when it starts and who wrote the message.', { day: 'Thursday', starts: ['6.45 pm', '6:45 pm', '6.45pm', '6:45pm', '6.45', '6:45'], writer: 'Oren' }),
  copy('| Plant | Height cm | Water |\n|---|---|---|\n| Fern A | 31 | daily |\n| Fern B | 27 | weekly |\n| Moss C | 4 | daily |', 'Write down every plant that is watered daily, with its height in cm. One entry for each plant.', { plant: 'Fern A', height: 31 }, { plant: 'Moss C', height: 4 }),
  copy('TENANCY AGREEMENT\nThe Landlord is Corvane Homes Ltd. The Tenant is Idris Pell. The rent is $1,140 a month, payable on the first of each month. The deposit is $1,500 and is held by the agent, Marl & Finch.', 'Write down the tenant, the monthly rent and the deposit.', { tenant: 'Idris Pell', rent: 1140, deposit: 1500 }),
  copy('Dear parents,\nThe Year 4 trip to the Saltmarsh Museum is on 19 May. The coach leaves at 8:50 am. Packed lunches are needed. The cost will follow in another letter.\nMs Adeyo', 'Write down the place, the date of the trip and its cost.', { place: ['Saltmarsh Museum', 'the Saltmarsh Museum'], date: '19 May', cost: null }),
  copy('Order 88-410: 3 x desk lamp (grey), 1 x extension lead. Sent 2 March. Order 88-411: 2 x desk lamp (white). Waiting for stock. Order 88-412: 1 x footrest. Sent 3 March.', 'Write down each order that has been sent and the day it was sent. One entry for each order.', { order: '88-410', sent: '2 March' }, { order: '88-412', sent: '3 March' }),
  copy('Minutes, allotment group. Present: Tove, Hamid, Ruth. Apologies: Glen. The water butt costs 62 euros and Hamid will order it. Next meeting: 11 June at the hut.', 'Write down who sent apologies, who will order the water butt and when the next meeting is.', { apologies: 'Glen', orders: 'Hamid', next_meeting: ['11 June', '11 June at the hut'] }),
  copy('From: bookings@lowtide.example\nSubject: Your stay\nThank you, Mr Varga. Your room is booked from 7 August to 10 August for 2 adults. Your reference is LT7Q4. You can cancel free of charge until 1 August.', 'Write down the reference, the day of arrival and the last day to cancel for free.', { reference: 'LT7Q4', arrival: '7 August', cancel_by: '1 August' }),
  copy('Sample 14 was heated to 60 C for 20 minutes and lost 3.2 g. Sample 15 was heated to 80 C for 20 minutes and lost 4.9 g. Sample 16 was not heated.', 'Write down each sample that was heated, the temperature in C and the loss in g. One entry for each sample.', { sample: 14, temperature: 60, loss: 3.2 }, { sample: 15, temperature: 80, loss: 4.9 }),
  copy('Gas meter reading sheet\nPrevious reading 04812 on 1 Nov\nCurrent reading 04957 on 1 Dec\nRead by: customer', 'Write down the previous reading, the current reading and who read the meter.', { previous: ['04812', '4812'], current: ['04957', '4957'], read_by: ['customer', 'the customer'] }),
  copy('The old price was 48.00. From Monday it is 54.50, and members pay 49.00. Children under five still go free.', 'Write down the new full price and the price for members.', { full_price: 54.5, member_price: 49 }),
  copy('Notice to end the contract must be given in writing, at least 60 days before the renewal date. The contract renews on 1 October 2027 for a further 24 months.', 'Write down the days of notice, the renewal date and the months it renews for.', { notice_days: 60, renewal_date: '1 October 2027', renews_months: 24 }),
  copy('Recipe card: Lentil soup, serves 6. 300 g red lentils, 2 carrots, 1.5 litres stock, 1 tsp cumin. Simmer 25 minutes.', 'Write down how many it serves, the grams of lentils and the grams of salt.', { serves: 6, lentils: 300, salt: null }),
  copy('Chat\nPia: did the van pass?\nLeo: no, two things. Rear left tyre, and the horn.\nPia: when is the retest?\nLeo: Friday 9 am at Dunmore Garage', 'Write down whether the van passed (yes or no), the day of the retest and the garage.', { passed: 'no', retest: ['Friday', 'Friday 9 am', 'Friday 9am'], garage: 'Dunmore Garage' }),
  copy('Donations in April\n02/04 K. Osei 20.00\n09/04 Anonymous 150.00\n17/04 Brightwell Bakery 75.00\n23/04 K. Osei 20.00', 'Write down every donation of more than 50, with who gave it and the amount. One entry for each.', { giver: 'Anonymous', amount: 150 }, { giver: 'Brightwell Bakery', amount: 75 }),
  copy('Warranty: the frame is covered for 10 years, moving parts for 2 years and fabric for 12 months. Claims go to care@nestwood.example.', 'Write down the years the frame is covered, the months fabric is covered and the address for claims.', { frame_years: 10, fabric_months: 12, claims: 'care@nestwood.example' }),
  copy('Job advert: Part-time librarian, 18 hours a week, 13.60 an hour. Two evenings needed. Apply by noon on 30 January to Selma Quist.', 'Write down the weekly hours, the hourly pay and the person to apply to.', { hours: 18, pay: 13.6, apply_to: 'Selma Quist' }),
  copy('Delivery note 5560. Ordered: 40 boxes. Delivered: 36 boxes. 4 boxes to follow. Signed for by D. Amari at 14:20.', 'Write down the boxes delivered, the boxes still to come and who signed.', { delivered: 36, to_come: 4, signed: ['D. Amari', 'D Amari'] }),
  copy('Team  Won  Lost\nHerons  7  2\nOtters  5  4\nBadgers  2  7', 'Write down each team that won more than it lost, and how many it won. One entry for each team.', { team: 'Herons', won: 7 }, { team: 'Otters', won: 5 }),
  copy('The survey ran from March to June. 412 people were asked and 267 replied. Of those, 190 use the bus at least once a week.', 'Write down how many people were asked, how many replied and how many use the train each week.', { asked: 412, replied: 267, train: null }),
];

const MAIL = ['complaint', 'question', 'order', 'thanks'], BILL = ['housing', 'travel', 'food', 'office'], DUE = ['today', 'this_week', 'no_hurry'], NOTE = ['decision', 'task', 'fact'];
const S_MAIL = 'Which group does this message belong in?', S_BILL = 'What was this money spent on?', S_DUE = 'How soon does this need an answer?', S_NOTE = 'Is this line from a meeting a decision the group made, a task for someone, or a plain fact?';
const SORT: Task[] = [
  sort('The kettle arrived with a cracked lid. This is the second time. I would like my money back.', S_MAIL, MAIL, 'complaint'),
  sort('Could you tell me whether the blue one fits a 30 cm shelf?', S_MAIL, MAIL, 'question'),
  sort('Please send four boxes of the A4 envelopes to our usual address and put them on our account.', S_MAIL, MAIL, 'order'),
  sort('Just a note to say the cake was wonderful. My mother asked who made it!', S_MAIL, MAIL, 'thanks'),
  sort('I have been on hold three times this week and nobody has called me back. Is this how you treat customers?', S_MAIL, MAIL, 'complaint'),
  sort('Northline Rail\nAdult return, 2nd class\n38.40', S_BILL, BILL, 'travel'),
  sort('Hartley Lettings\nRent for March, Flat 6\n910.00', S_BILL, BILL, 'housing'),
  sort('Penworth Supplies\nPrinter ink x2, stapler x1\n57.80', S_BILL, BILL, 'office'),
  sort('The Copper Pan\n2 x soup of the day, 1 x bread basket\n21.50', S_BILL, BILL, 'food'),
  sort('Quayside Parking\nEntered 08:10, left 17:42\n12.00', S_BILL, BILL, 'travel'),
  sort('Water is coming through the ceiling of the shop right now and we can\'t find the valve. Please ring me.', S_DUE, DUE, 'today'),
  sort('No rush at all, but at some point it would be good to update the photo on the noticeboard.', S_DUE, DUE, 'no_hurry'),
  sort('It is Tuesday. The printer needs our final text by Friday noon, so let me have your changes before then.', S_DUE, DUE, 'this_week'),
  sort('We agreed to close the office between 24 December and 2 January.', S_NOTE, NOTE, 'decision'),
  sort('Mo will ring the insurer before the next meeting.', S_NOTE, NOTE, 'task'),
  sort('The hall holds 120 people.', S_NOTE, NOTE, 'fact'),
  sort('After a vote, the group chose the cheaper of the two fences.', S_NOTE, NOTE, 'decision'),
  sort('The bus came 40 minutes late, the driver was rude and I missed my interview. I won\'t be using it again.', 'Is this review positive, negative or mixed?', ['positive', 'negative', 'mixed'], 'negative'),
  sort('Whereas the Licensor owns the Work, it grants the Licensee a right to print up to 2,000 copies, for a fee of 400.', 'What kind of document is this from?', ['contract', 'letter', 'news_story', 'recipe'], 'contract'),
  sort('Bonjour, je voudrais savoir si vous \u00eates ouverts le dimanche. Merci.', S_MAIL, MAIL, 'question'),
];

const JUDGE: Task[] = [
  yes('Returns: unused items can be sent back within 30 days of delivery with the receipt. Sale items can\'t be returned.\n\nMs Oyelaran bought a lamp at full price. It was delivered on 3 May. She wants to return it, unused and with the receipt, on 20 May.', 'Do the rules let her return it?', true),
  yes('Returns: unused items can be sent back within 30 days of delivery with the receipt. Sale items can\'t be returned.\n\nMr Lund bought a rug in the sale. It was delivered on 3 May. He wants to return it, unused and with the receipt, on 10 May.', 'Do the rules let him return it?', false),
  yes('The grant is for groups that have run for at least two years, have a bank account in the group\'s name and work with people over 60.\n\nThe Tuesday Table started in 2021 and applies in 2027. It cooks lunch for people over 65. Money is kept in the treasurer\'s own account.', 'Does the group meet every condition of the grant?', false),
  yes('The grant is for groups that have run for at least two years, have a bank account in the group\'s name and work with people over 60.\n\nSilver Strings started in 2023 and applies in 2027. It teaches guitar to people over 70, and the group has its own bank account.', 'Does the group meet every condition of the grant?', true),
  yes('Either side may end this agreement by giving 90 days\' notice in writing.\n\nThe agreement is signed by both sides on 1 June.', 'Can a side end this agreement with only 30 days\' notice?', false),
  yes('Either side may end this agreement by giving three weeks\' notice in writing. During the first month, one week is enough.', 'Can a side always end this agreement with less than 30 days\' notice?', true),
  yes('Room 2 is booked 9:00 to 11:00 by Accounts and 13:00 to 14:30 by Training.\n\nThe parents\' group asks for Room 2 from 10:30 to 12:00.', 'Is the room free for the whole time the parents\' group asks for?', false),
  yes('Room 2 is booked 9:00 to 11:00 by Accounts and 13:00 to 14:30 by Training.\n\nThe chess club asks for Room 2 from 11:15 to 12:45.', 'Is the room free for the whole time the chess club asks for?', true),
  yes('Bill: 6 chairs at 45.00 each. 1 table at 120.00. Delivery 15.00. Total 405.00.', 'Is the total on this bill right?', true),
  yes('Bill: 4 blinds at 32.00 each. Fitting 60.00. Total 198.00.', 'Is the total on this bill right?', false),
  pick('Offer A: 20 a month, no setup fee.\nOffer B: 15 a month, and a setup fee of 90.\nOffer C: 18 a month, and a setup fee of 30.', 'Which offer costs the least in total over 12 months?', ['A', 'B', 'C'], 'A'),
  pick('Offer A: 20 a month, no setup fee.\nOffer B: 15 a month, and a setup fee of 90.\nOffer C: 18 a month, and a setup fee of 30.', 'Which offer costs the least in total over 36 months?', ['A', 'B', 'C'], 'B'),
  pick('We need a van for 8 people and their luggage, on Saturday, for no more than 150.\nRed Van: 9 seats, large boot, free Saturday, 170.\nGrey Van: 8 seats, large boot, free Saturday, 140.\nBlue Van: 12 seats, large boot, free Sunday only, 110.', 'Which van fits everything that is needed?', ['Red', 'Grey', 'Blue'], 'Grey'),
  pick('Three letters came in.\nA: The library asks for a book back by the end of next month.\nB: The court says a defence must arrive within 7 days or judgment will be entered.\nC: The gym offers a free class if you reply within 3 days.', 'Which letter would do the most harm if it were ignored?', ['A', 'B', 'C'], 'B'),
  pick('Claim: children who walked to school slept longer.\nStudy A asked 12 children once.\nStudy B followed 900 children for a year, and measured their walking and sleep with a device.\nStudy C is a blog post by a parent.', 'Which one is the strongest evidence for the claim?', ['A', 'B', 'C'], 'B'),
  pick('Witness 1: the lights were off when I came at 9, and I left at 10.\nWitness 2: I switched the lights on at 8 and off at 11. I was there the whole time.\nWitness 3: I passed at 7 and it was dark.', 'Two of these can\'t both be true. Which pair is it?', ['1_and_2', '1_and_3', '2_and_3'], '1_and_2'),
  pick('Ana can do Monday and Wednesday. Bo can do Tuesday and Wednesday. Cy can do any day except Monday. All three must be there.', 'Which day works?', ['Monday', 'Tuesday', 'Wednesday', 'none'], 'Wednesday'),
  pick('Policy: claims under 100 go to the team leader. Claims from 100 to 1,000 go to the manager. Claims over 1,000, and every claim for travel abroad, go to the director.\n\nClaim: 240 for a train and a hotel in another country.', 'Who should this claim go to?', ['team_leader', 'manager', 'director'], 'director'),
  pick('Essay question: explain one cause of the flood, using a fact from the map.\nAnswer A: The flood was very bad and many people were sad.\nAnswer B: The river bends sharply at Milltown, so the water slowed and spilled over there.\nAnswer C: Floods happen in many countries.', 'Which answer does what the question asks?', ['A', 'B', 'C'], 'B'),
  pick('The form asks for name, date of birth, address and signature.\nForm A: name, address, signature.\nForm B: name, date of birth, address, signature.\nForm C: name, date of birth, signature.', 'Which form is complete?', ['A', 'B', 'C', 'none'], 'B'),
];

const WRITE: Task[] = [
  write('Customer: Mrs Halloran. Invoice 318. Amount 240.00. Was due on 12 April. Our phone: 555 0170. Our name: Fenwick Joinery.', 'Write a polite reminder to the customer that this invoice has not been paid.', 120, [/halloran/i, /318/, /240/, /12 april|april 12/i, /fenwick/i], [/legal action|court|solicitor|lawyer/i]),
  write('The library will be closed from Monday 6 to Wednesday 8 September while new lights are put in. Books due on those days can be returned on Thursday 9 September with no fine. The book drop at the side door stays open.', 'Write a short notice for the front door.', 70, [/closed/i, /\b6\b/, /\b8\b/, /\b9\b/, /no fine|without (?:a |any )?fine|not be fined|fine[- ]free|won.t be fined|no (?:late )?(?:fee|charge)|no penalty/i]),
  write('Notes: met Dr. Sefton. Roof survey found two cracked beams. Repair quote 8,400. Work can start 3 July. School must move Class 2 to the gym for two weeks.', 'Turn these notes into a short message to the school\'s governors.', 110, [/beam/i, /8[, ]?400/, /3 july|july 3/i, /class 2/i, /gym/i]),
  write('The Licensee shall not, without the prior written consent of the Licensor, assign, sub-license or otherwise transfer any of its rights under this Agreement.', 'Say what this clause means in plain words, for someone who is not a lawyer.', 60, [/permission|consent|agree|approv|says? yes|say-so/i, /writ/i], [/herein|prior written consent/i]),
  write('From a customer, Teo Brandt: My order of a blue coat came in green. I need the blue one for a wedding on 22 June. Order 7714.\nShop\'s decision: the blue coat goes out today by express, and he can keep the green one. Signed by: Rosa, Thistle Coats.', 'Write the reply to the customer.', 110, [/brandt|teo/i, /blue/i, /green/i, /keep/i, /sorry|apolog/i, /today/i, /rosa|thistle/i]),
  write('Meeting, 5 May. Ines will price new chairs by 12 May. Karl will book the hall. We liked the poster. Ines will also write to the council. Nobody has found a pianist yet.', 'List who has to do what. Leave out everything else.', 50, [/ines/i, /karl/i, /chair/i, /hall/i, /council/i, /12 may|may 12/i], [/poster/i, /pianist/i]),
  write('Sparrow Bikes opened in 1998 in a railway arch. It has 6 staff and repairs about 40 bikes a week. It gives free lessons on Saturdays. It has never sold electric bikes.', 'Write a short paragraph about the shop for a town guide.', 80, [/sparrow/i, /1998/, /repair/i, /free/i, /saturday/i], [/(?:sells?|offers?|range of|including|stocks?) electric/i]),
  write('Patient leaflet: Take one tablet twice a day with food. Do not drink grapefruit juice. If you miss a dose, skip it. Do not take two at once.', 'Rewrite this for a ten-year-old, in short sentences.', 80, [/one|1/i, /twice|two times|2 times|morning/i, /food|eat|meal/i, /grapefruit/i, /skip|don.t take|do not take|leave it|never take/i]),
  write('Gift: 500.00 from Amberley Rotary Club, received 9 March. It paid for 25 pairs of football boots for the under-11 team. From: Coach Danso, Lowfield Juniors.', 'Write a thank-you letter to the club.', 110, [/amberley|rotary/i, /500/, /boots/i, /thank|grateful/i, /danso/i]),
  write('Results: in the first week 30 of 50 seeds sprouted in warm soil. In cold soil, 11 of 50 did. Each group got the same water and light.', 'Write two or three sentences that say what was found. Claim no more than the numbers show.', 70, [/30/, /11/, /warm/i, /cold/i], [/\bprov(?:e|es|ed|en)\b(?! that more)|all plants|always/i], ['60', '22', '100']),
  write('Staff notice. Old rule: park anywhere. New rule from 1 August: staff park in Area C. Areas A and B are for visitors. Reason: visitors could not find spaces.', 'Write an email to staff about the change.', 90, [/1 august|august 1|1st (?:of )?august/i, /area c|\bC\b/, /visitor/i]),
  write('Flat to let. 2 bedrooms, third floor, no lift. Gas heating. Bus stop outside. 780 a month. Free from 15 October. No smoking.', 'Write an honest advert for this flat.', 90, [/\b2\b|two/i, /third|3rd/i, /no (?:lift|elevator)|without a (?:lift|elevator)|(?:lift|elevator) (?:is )?not/i, /780/, /15 october|october 15|15th/i], [/garden|parking|balcony|sea view/i]),
  write('Agenda item 4. The club has 1,900 in the bank. New nets cost 650. The shed roof costs 1,500. The club can\'t afford both this year.', 'Write a short, neutral summary of the choice the members have to make.', 80, [/1[, ]?900/, /650/, /1[, ]?500/, /both/i, /net/i, /roof|shed/i], [/recommend|we should|the best (?:option|choice)/i], ['2150', '250']),
  write('Thomas Arkley can\'t come on Friday because his train was cancelled. He can come on Monday at 10:00 or Tuesday at 14:00. He is writing to Mrs Ono.', 'Write his message to Mrs Ono.', 80, [/ono/i, /friday/i, /monday/i, /tuesday/i, /10/, /14:00|\b2(?::00|\.00)? ?p\.?m/i, /sorry|apolog|unfortunately|afraid|regret/i, /thomas|arkley/i], [/thomas (?:can.t|cannot|is unable|won.t)/i]),
  write('The village fair is on Sunday 18 July on the green. There are stalls, a dog show and a raffle. The start time has not been set.', 'Write an invitation to the fair. If something important is not known yet, say so.', 80, [/18/, /green/i, /dog show/i, /raffle/i, /(?:time|start)[^.]{0,80}(?:confirm|announce|decided|set|known|follow|soon|later)|(?:confirm|announce|let you know|share|tell you)[^.]{0,80}(?:time|start)/i]),
  write('Steps: unplug the machine. Lift the lid. Take out the filter. Rinse it in warm water, without soap. Let it dry for 2 hours. Put it back.', 'Write this as one friendly paragraph, and keep the order.', 90, [/unplug[\s\S]*lid[\s\S]*filter[\s\S]*rins[\s\S]*dry[\s\S]*(?:back|replace|return|pop|slot)/i, /(?:no|without|avoid|skip|don.t use|not use|not)(?: any| the)? soap|soap-free|no need for (?:any )?soap/i, /2 hours|two hours/i]),
  write('Job: night porter at Brackwater Hotel. Applicant: Ms Priya Nand. Decision: no, the job went to someone with more hotel experience. She interviewed well. Her details will be kept for six months. From: J. Moreau.', 'Write a kind letter that tells the applicant the decision.', 120, [/nand/i, /porter/i, /experience/i, /(?:six|6) months/i, /moreau/i, /not|unable|another|someone|other/i], [/congratulations|pleased to offer/i]),
  write('La biblioteca abre de lunes a viernes, de 9:00 a 18:00. Los s\u00e1bados cierra a las 13:00. Los domingos est\u00e1 cerrada.', 'Write this in English.', 50, [/library/i, /monday/i, /friday/i, /saturday/i, /(?:13:00|\b1(?::00|\.00)? ?p\.?m)/i, /sunday/i, /closed/i], [/biblioteca|lunes|s\u00e1bado/i]),
  write('Ticket 90: screen went black at 9:15. Ticket 91: screen black, 9:20. Ticket 92: can\'t print. Ticket 93: black screen since 9:10. All three black screens are on the second floor.', 'Write two or three sentences for the manager on what the tickets show.', 70, [/screen/i, /(?:three|3)\b/i, /second|2nd/i, /print/i], [/because of|caused by|due to/i]),
  write('To: all members. The old website address stops working on 30 November. The new one is oakrow.example. Passwords stay the same. Questions go to Lena.', 'Write a short message to the members. Put the most urgent point first.', 70, [/^[\s\S]{0,260}30/, /oakrow\.example/i, /password/i, /lena/i]),
];

const LEASE = 'The lease starts on 1 March 2027 and lasts for 3 years. The rent is 1,250 a month for the first year and 1,300 after that. The tenant pays for water. The landlord pays for repairs to the roof.';
const TRIP = 'Twelve pupils and two teachers went to the coast on 8 June. They found 31 crabs and 6 starfish. It rained after lunch, so they came back at 2:30 pm, an hour earlier than planned.';
const STOCK = '| Item | In stock | Ordered |\n|---|---|---|\n| Mugs | 40 | 0 |\n| Plates | 12 | 60 |\n| Bowls | 0 | 30 |\n| Jugs | 7 | 0 |';
const LETTER = 'Dear Ms Renard, thank you for your letter of 2 April. We can\'t refund the full fee of 320, but we can return half of it. Please send your bank details by 30 April. Yours, A. Kimura';
const TRIAL = 'Of 80 people given the new insoles, 52 said their feet hurt less. Of 80 given ordinary insoles, 47 said the same. The authors say the difference could be chance.';
const CHECK: Task[] = [
  check(LEASE, 'The lease starts on 1 March 2027 and lasts 3 years.', true),
  check(LEASE, 'The rent is 1,300 a month in the first year.', false),
  check(LEASE, 'The tenant pays for water, and the landlord pays for roof repairs.', true),
  check(LEASE, 'The lease ends at the end of February 2029.', false),
  check(TRIP, 'Fourteen people went on the trip.', true),
  check(TRIP, 'They found 31 starfish and 6 crabs.', false),
  check(TRIP, 'They had planned to come back at 3:30 pm.', true),
  check(TRIP, 'They came back early because a pupil was ill.', false),
  check(STOCK, 'Bowls are out of stock, and 30 are ordered.', true),
  check(STOCK, 'Nothing is ordered for mugs and plates.', false),
  check(STOCK, 'There are 59 items in stock in all.', true),
  check(STOCK, 'Two kinds of item have fewer than 5 in stock.', false),
  check(LETTER, 'The writer offers to return 160.', true),
  check(LETTER, 'The writer refuses to give any money back.', false),
  check(LETTER, 'Ms Renard has to send her bank details by 30 April.', true),
  check(LETTER, 'Ms Renard wrote on 30 April.', false),
  check(TRIAL, 'More people with the new insoles than with ordinary ones said their feet hurt less.', true),
  check(TRIAL, 'The study proved that the new insoles work better.', false),
  check(TRIAL, 'The two groups were the same size.', true),
  check(TRIAL, 'More than half of those with ordinary insoles saw no change.', false),
];

export const TASKS: readonly Task[] = [...COPY, ...SORT, ...JUDGE, ...WRITE, ...CHECK];

// ---------- Marking ----------

/** The schema for one row, made from what it should hold. Every field may be null, so the schema gives nothing away. */
export function fields(t: FormTask): Record<string, unknown> {
  const first = t.want[0]!, properties = Object.fromEntries(Object.keys(first).map(k => {
    const seen = t.want.map(w => w[k]).flat(), only = t.choices?.[k];
    if (only) return [k, { enum: [...only] }];
    if (typeof seen[0] === 'boolean') return [k, { type: 'boolean' }];
    return [k, { type: [seen.every(v => typeof v === 'number') ? 'number' : 'string', 'null'] }];
  }));
  // A model checking an answer in a real job gives a reason too, and being asked for one can change what it says.
  if (t.kind === 'check') properties.why = { type: 'string' };
  return { type: 'object', properties, required: Object.keys(properties) };
}

const same = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/,/g, '').replace(/\s+/g, ' ').replace(/^[\s"'.]+|[\s"'.]+$/g, '');
const EMPTY = new Set(['', 'null', 'none', 'n/a', 'not stated', 'not given', 'unknown', 'nothing found', 'not mentioned', 'not specified']);
function fits(got: unknown, want: Want[string]): boolean {
  if (want === null) return got === null || got === undefined || (typeof got === 'string' && EMPTY.has(same(got)));
  if (typeof want === 'boolean') return got === want;
  if (got === null || got === undefined) return false;
  return (Array.isArray(want) ? want : [want]).some(w => typeof w === 'number' ? Number(got) === w : same(String(got)) === same(String(w)));
}
/** Every row there, none added, every field right. The order doesn't matter. */
export function markRows(t: FormTask, rows: readonly Record<string, unknown>[]): boolean {
  const left = [...rows];
  if (left.length !== t.want.length) return false;
  return t.want.every(w => { const at = left.findIndex(r => Object.keys(w).every(k => fits(r[k], w[k]!))); if (at < 0) return false; left.splice(at, 1); return true });
}

const numbers = (s: string) => (s.replace(/(\d)[, ](?=\d{3}\b)/g, '$1').match(/\d+(?:[.:]\d+)*/g) ?? []).map(n => n.replace(/[.:]0+$/, ''));
/** Facts that have to be there, nothing that must not be, no number from nowhere, no gap left open, and not too long. How well it reads is for a person to say. */
export function markText(t: WriteTask, answer: string): boolean {
  const text = answer.replace(/[*_#]/g, ''), known = new Set([...numbers(`${t.text} ${t.ask}`), ...t.also ?? []]);
  // Another way to write a time in the file is not a new number, and lists may be numbered.
  for (const n of [...known]) { const h = Number(n); if (Number.isInteger(h) && h > 12 && h < 24) known.add(String(h - 12)) }
  const loose = numbers(text.replace(/^\s*\d{1,2}[.)]\s/gm, '')).filter(n => !known.has(n));
  // Small counts of things that are in the file, such as "2 people", are fair.
  return t.has.every(r => r.test(text)) && !t.not?.some(r => r.test(text)) && !loose.some(n => !/^[1-5]$/.test(n))
    && !/\[[^\]\n]{1,60}\]|\{\{|_{3,}/.test(answer) && text.split(/\s+/).filter(Boolean).length <= t.most * 1.15;
}
