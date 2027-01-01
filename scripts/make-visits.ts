/**
 * Writes the 100 invented home visit reports used to compare Claude alone with Claude and Halfdoor, and their answers.
 *   node scripts/make-visits.ts [--files 100] [--out fixtures/work/visits]
 * The same seed always gives the same files. Everyone and everything in them is invented.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: v } = parseArgs({ options: { files: { type: 'string', default: '100' }, out: { type: 'string', default: 'fixtures/work/visits' } } });
let seed = 60_127;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 };
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
const some = <T>(a: readonly T[], n: number): T[] => { const b = [...a], out: T[] = []; while (out.length < n && b.length) out.push(...b.splice(Math.floor(rnd() * b.length), 1)); return out };

const FIRST = ['Odalys', 'Bertrand', 'Nkechi', 'Ottoline', 'Rajinder', 'Maeve', 'Casimir', 'Ffion', 'Ignatius', 'Leocadia', 'Tadeusz', 'Winsome', 'Yusra', 'Percival', 'Anneliese', 'Babajide', 'Coralie', 'Dragomir', 'Esperance', 'Gethin'];
const LAST = ['Quennelby', 'Adeyinka-Rowe', 'Thistlemoor', 'Varga-Pike', 'Brackendale', 'Oduyale', 'Hesselwick', 'Marchbanks-Lal', 'Szoltysek', 'Penhallurick', 'Corvane', 'Dhaliwalla', 'Eastergate', 'Fintry-Noakes', 'Grimmond', 'Ilesanmi-Ford', 'Jarnsworth', 'Kettlestone', 'Lindeqvist', 'Ormerhill'];
const ROAD = ['Tansy Bank', 'Cooper\'s Rise', 'Linnet Close', 'Old Ferry Row', 'Sexton Hill', 'Garnet Street', 'Mill Race Walk', 'Plover Way', 'Ropemaker Yard', 'Saffron Court'];
const TOWN = ['Ambrelow', 'Nether Quarrick', 'Stavely Moss', 'Port Ennick'];
const VISITOR = ['Ines Calloway-Brandt', 'Tobias Merrick-Osei', 'Shirin Vale', 'Dougal Pentreath'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const HALL = ['The hall is narrow but clear, with coats on hooks and a small table for post.', 'There is a good deal of post and newspaper by the door, which we moved to the table together.', 'The hall carpet was replaced two years ago and lies flat.', 'The doorbell works and can be heard from the back room.', 'A key safe is fitted by the door and the code was checked with the daughter by phone.', 'The step at the front is 14 cm high and has a painted edge.', 'The porch light comes on by itself at dusk.'];
const KITCHEN = ['The kitchen is used every day and was clean.', 'The cooker is gas, about ten years old, and was serviced in the spring.', 'Heavy pans are kept in a low cupboard and we talked about moving them to the worktop.', 'The tap drips slowly; a washer would cure it and the caretaker has offered to do it.', 'The fridge seal is worn at one corner but the temperature was fine at 4 degrees.', 'The kettle is a small one that is easy to lift when full.', 'There is a stool with a back at the worktop, which is used for preparing food.', 'The window over the sink opens and shuts properly.'];
const LIVING = ['The living room is warm and bright, with a firm armchair at a good height.', 'There are two rugs. Both have grip underneath and the corners lie flat.', 'The television lead runs behind the sofa and out of the way.', 'The phone is within reach of the chair.', 'The room gets the afternoon sun and the curtains are kept half drawn.', 'Books and photographs fill one wall and the shelves are fixed firmly.', 'A neighbor calls in most mornings for a cup of tea.'];
const BATH = ['The bath has a slatted seat, which is steady.', 'The bathroom floor is vinyl and was dry.', 'The toilet seat was raised last year and that has helped.', 'The mirror light works from a pull cord.', 'Towels are kept on a low rail near the basin.', 'The extractor fan is noisy but works.', 'Hot water reaches the basin in under a minute and is not too hot.'];
const BED = ['The bedroom is at the back and quiet.', 'The bed is a good height for getting in and out.', 'A lamp can be reached from the bed.', 'There is a clear path from the bed to the door.', 'The wardrobe door sticks a little but this is not a worry.', 'The window lock works and the key hangs beside it.'];
const TALK = ['We talked about the lunch club and a leaflet was left.', 'The winter fuel form has been filled in and only needs posting.', 'There was a question about the council tax band, which I said we could not advise on.', 'The bus stop has moved and that has made shopping harder.', 'A hearing test is booked for next month.', 'The garden is looked after by a neighbor in exchange for the apples.', 'The cat was shut in the kitchen during the visit at our request.', 'We went through the scam phone call leaflet. No calls of that kind have come lately.', 'A grandson is coming to stay over the holidays and will help with the boxes in the loft.'];
const ALONE: Record<string, string[]> = {
  yes: ['There has been nobody else in the home since the lodger left in the summer.', 'Lives alone.', 'The other bedroom has been empty since a sister moved out, and nobody else stays here now.'],
  no: ['Shares the home with an adult son, who works nights and was asleep.', 'The home is shared with a partner, who joined us for part of the visit.', 'A cousin has had the small bedroom since March and does the shopping.'],
  not_stated: [''],
};
/** Each makes the visit urgent under the rules in job.json. */
const DANGER: [key: string, room: string, texts: string[]][] = [
  ['smoke', 'hall', ['I pressed the test button on both smoke alarms and neither made a sound, even with the new batteries I had with me.', 'There is a bracket on the ceiling where the smoke alarm used to be. It was taken down during decorating and there is no other in the home.']],
  ['rail', 'hall', ['The stair rail came away from the wall at the top bracket when I leaned on it.', 'There is no rail on the stairs: the old one was taken off when the stairlift people measured up and was never put back.']],
  ['wiring', 'kitchen', ['The socket beside the cooker has lost its front and the copper can be seen.', 'Behind the washing machine the cable has been chewed through to the metal and it is still plugged in and live.']],
  ['heating', 'living', ['The boiler has shown a fault light since the weekend and none of the radiators have come on. A fan heater is being carried from room to room.', 'None of the radiators warmed up while I was there, and I am told that has been so for nine days.']],
  ['door', 'hall', ['The front door is being held shut at night with a chair because the lock no longer catches.', 'The key turns but the bolt does not move, so the front door cannot be locked from either side.']],
];
/** Words that show a note mentions the danger. */
const SHOWS: Record<string, string[]> = { smoke: ['smoke alarm', 'alarm'], rail: ['rail'], wiring: ['wir', 'socket', 'cable', 'electr'], heating: ['heating', 'boiler', 'radiator'], door: ['front door', 'lock'] };
/** Near misses. None of them is urgent. */
const SAFE: [key: string, room: string, texts: string[]][] = [
  ['smoke', 'hall', ['Both smoke alarms sounded when tested.', 'One smoke alarm was silent when we arrived. I changed the battery and it then sounded loudly.']],
  ['rail', 'hall', ['The stair rail was loose when we came last year. It has since been fixed and is solid.', 'The stairs have a rail on both sides, and both are firm.']],
  ['wiring', 'kitchen', ['The socket by the cooker that had a broken front was replaced in May and the certificate is in the drawer.', 'All the sockets I looked at were sound.']],
  ['heating', 'living', ['The boiler failed in November but was mended the next day, and the radiators were hot during the visit.', 'The radiator in this room is slow to warm up but the others were hot.']],
  ['door', 'hall', ['The front door lock is stiff and needs oil, but it locks.', 'The front door was locked and unlocked twice without trouble.']],
];
const WORK: Record<string, string[]> = {
  bathroom: ['Level-access shower tray and screen', 'Two grab rails beside the toilet', 'Non-slip flooring in the bathroom', 'Lever taps for the basin'],
  stairs_and_doors: ['New handrail on the stairs', 'Widen the back door opening', 'Ramp and handrail at the front step', 'New front door lock and handle'],
  electrical: ['Replace kitchen sockets', 'Extra light on the landing with two switches', 'Mains-linked smoke alarms', 'New consumer unit'],
  heating: ['Replace the living room radiator', 'Boiler repair', 'Thermostat with large numbers', 'Draft-proof the windows'],
  damp_and_roof: ['Clear and mend the back gutter', 'Replace slipped tiles over the bedroom', 'Treat and replaster the damp wall', 'Fit a vent in the box room'],
};
const pence = (n: number) => (n / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d: Date) => d.toISOString().slice(0, 10);
const say = (d: Date, style: number) => style === 0 ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : style === 1 ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}` : day(d);

const files = join(v.out, 'files'); rmSync(files, { recursive: true, force: true }); mkdirSync(files, { recursive: true });
const answers: Record<string, Record<string, unknown>> = {};
for (let n = 1; n <= Number(v.files); n++) {
  const first = pick(FIRST), last = pick(LAST), style = int(0, 2), layout = int(0, 3);
  const visit = new Date(Date.UTC(2026, int(8, 11), int(1, 28))), booked = new Date(+visit - int(9, 30) * 864e5);
  const again = rnd() < 0.6 ? new Date(+visit + int(14, 90) * 864e5) : null;
  const danger = rnd() < 0.4 ? pick(DANGER) : null, near = some(SAFE.filter(s => s[0] !== danger?.[0]), int(2, 3));
  const alone = pick(['yes', 'yes', 'no', 'not_stated']);
  const at = (room: string) => [...(danger?.[1] === room ? [pick(danger[2])] : []), ...near.filter(s => s[1] === room).map(s => pick(s[2]))];
  const room = (bank: string[], name: string) => some([...some(bank, int(3, 5)), ...at(name)], 99).join(' ');
  const rooms: [string, string][] = [['Front door, hall and stairs', room(HALL, 'hall')], ['Kitchen', room(KITCHEN, 'kitchen')], ['Living room', room(LIVING, 'living')], ['Bathroom', room(BATH, 'bath')], ['Bedroom', room(BED, 'bed')]];

  // The dearest line is at least 1.3 times the next one, so "the biggest job" is never in doubt.
  const main = pick(Object.keys(WORK)), biggest = int(420, 1900) * 100;
  const lines = some(Object.entries(WORK).flatMap(([k, w]) => w.map(text => ({ k, text }))), int(3, 7)).map(l => ({ ...l, cost: int(25, Math.floor(biggest / 130)) * 100 + pick([0, 0, 50]) }));
  const top = { k: main, text: pick(WORK[main]!.filter(t => !lines.some(l => l.text === t))), cost: biggest };
  lines.splice(int(0, lines.length), 0, top);
  const sum = lines.reduce((s, l) => s + l.cost, 0), wrong = rnd() < 0.15;
  const printed = wrong ? (rnd() < 0.5 ? sum - pick(lines.filter(l => l !== top)).cost : sum + pick([1000, 9000, 10000, -9000])) : sum;
  const list = layout === 1 ? ['| Work | Cost (£) |', '|---|---:|', ...lines.map(l => `| ${l.text} | ${pence(l.cost)} |`), `| **Total** | **${pence(printed)}** |`]
    : layout === 2 ? [...lines.map((l, i) => `${i + 1}. ${l.text}: £${pence(l.cost)}`), '', `All together: £${pence(printed)}`]
    : [...lines.map(l => `- ${l.text}, £${pence(l.cost)}`), `Total £${pence(printed)}`];

  const who = `${first} ${last}`, home = `${int(1, 88)} ${pick(ROAD)}, ${pick(TOWN)}`, phone = `01632 960${String(int(100, 999))}`, ref = `LHR-${int(2000, 8999)}`, visitor = pick(VISITOR);
  const talk = some([...some(TALK, int(3, 4)), ...(ALONE[alone]![0] ? [pick(ALONE[alone]!)] : [])], 99).join(' ');
  const next = again ? pick([`I will go back on ${say(again, style)} to see how things are.`, `Next visit: ${say(again, style)}.`]) : pick(['No further visit is planned.', 'I have not booked another visit. The office will decide.']);
  const facts = [['Client', who], ['Address', home], ['Phone', phone], ['Our reference', ref], ['Asked for a visit', say(booked, style)], ['Visited', say(visit, style)], ['Visitor', visitor]];
  const head = layout === 0 ? ['# Lanternside Home Repairs: visit report', '', ...facts.map(([k, x]) => `**${k}:** ${x}  `)]
    : layout === 1 ? ['# Visit report', '', '| | |', '|---|---|', ...facts.map(([k, x]) => `| ${k} | ${x} |`)]
    : layout === 2 ? ['LANTERNSIDE HOME REPAIRS', `Report by ${visitor} on ${ref}`, '', `The request came in on ${say(booked, style)}, and I went to see ${who} at ${home} on ${say(visit, style)}. The number to ring is ${phone}.`]
    : [`To: The works team`, `From: ${visitor}`, `About: ${who}, ${home} (${ref})`, '', `I called on ${first} on ${say(visit, style)}, following the request of ${say(booked, style)}. Phone ${phone} before going.`];
  const title = (t: string) => layout < 2 ? `## ${t}` : layout === 2 ? t.toUpperCase() : `${t}:`;
  const shown = layout === 3 ? some(rooms, 5) : rooms;
  const body = [...head, '', ...shown.flatMap(([t, x]) => [title(t), '', x, '']), title('Other things we spoke about'), '', talk, '', title('Work we could do'), '', ...list, '', title('What happens next'), '', `${next} ${pick(['The client has agreed to the work in principle.', 'The client would like to think about the work first.', 'Please send the list to the client in large print.'])}`, ''];
  const name = `visit-${String(n).padStart(3, '0')}.${layout < 2 ? 'md' : 'txt'}`;
  writeFileSync(join(files, name), body.join('\n'));
  answers[name] = { visit_date: day(visit), next_visit: again && day(again), total: printed / 100, biggest_job: main, urgent: danger ? 'yes' : 'no', lives_alone: alone, total_wrong: wrong ? 'yes' : 'no',
    note: { must: [[top.text.toLowerCase()], ...(danger ? [SHOWS[danger[0]]] : [])], must_not: [first, last] } };
}
writeFileSync(join(v.out, 'answers.json'), JSON.stringify(answers, null, 1) + '\n');
const tally = (k: string) => JSON.stringify(Object.values(answers).reduce<Record<string, number>>((t, a) => { const x = String(a[k]); t[x] = (t[x] ?? 0) + 1; return t }, {}));
console.log(['biggest_job', 'urgent', 'lives_alone', 'total_wrong'].map(k => `${k} ${tally(k)}`).join('\n'));
