/**
 * Measures the two small models the page uses, without a browser: node bench/measure.ts first|second|third|fourth|fifth|…|twelfth|contracts|health|health2|desktop [save.json]
 * `health` and `health2` are the 30 files each that the desktop version's health figures come from.
 * `desktop` is the files the desktop version's leak figures come from, so there only the hiding is measured
 * It runs the page's own code. Lines: is every passage the question needs among the lines picked? Details: what is still
 * readable in the whole document, and in the lines that would be sent, if the person changes nothing ("sent"), and after they
 * answer well when the page asks about doubtful words ("asked").
 *
 * What the models said is kept in build/bench, so a change to the rules can be measured again in seconds. Four copies
 * with PART=0/4 to PART=3/4 fill it faster. LEVEL=light, standard or strong chooses the finding model. CALM=1 lets a name the rules only guessed stay readable where the model
 * is sure it is an ordinary word. STORE=folder uses another folder, for example one filled with another model's marks.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import { makeContracts } from '../../src/fake-model/contracts.ts';
import type { Secret } from '../../src/private/redact.ts';
import { fromMarks } from '../../src/private/specialist.ts';
import type { Mark } from '../../src/private/specialist.ts';
import { pieces as parts } from '../../src/private/specialist-model.ts';
import { loadTagger } from '../../src/private/tagger-model.ts';
import { FILES } from '../build.ts';
import { aboutHealth, calm, gather, pieces, prepare, result } from '../src/details.ts';
import { doubts, FLOOR } from '../src/doubts.ts';
import { LEVELS, RANKER, START, WORDS } from '../src/files.ts';
import type { Level } from '../src/files.ts';
import { raised } from '../src/spot.ts';
import { around, join, offer, places, toLines } from '../src/lines.ts';
import { loadRanker } from '../src/ranker.ts';

const [set = 'first', save] = process.argv.slice(2), at = (p: string) => new URL(p, import.meta.url), file = (f: { name: string }) => readFileSync(`${FILES}${f.name}`), words = (f: { name: string }) => new Tokenizer(JSON.parse(file(f).toString('utf8')), {});
ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
const store = process.env.STORE ? pathToFileURL(`${process.env.STORE}/`) : new URL('../../build/bench/', import.meta.url), timing: Record<string, number> = {};
mkdirSync(store, { recursive: true });
async function kept<T>(kind: string, input: unknown, work: () => Promise<T>): Promise<T> {
  const f = new URL(`${kind}-${createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 24)}.json`, store);
  if (!existsSync(f)) { const t = performance.now(), value = await work(); writeFileSync(f, JSON.stringify({ value, ms: performance.now() - t })) }
  const { value, ms } = JSON.parse(readFileSync(f, 'utf8')) as { value: T; ms: number };
  timing[kind] = (timing[kind] ?? 0) + ms;
  return value;
}
const rank = await loadRanker(ort, file(RANKER.ranker), words(RANKER.rankerWords)), level = (process.env.LEVEL ?? START) as Level, MARKS = `marks-${level}`;
// Measured on the processor at every level. A graphics chip gives the same marks, only sooner.
const mark = await loadTagger(ort, Buffer.concat(LEVELS[level].finder.map(file)), words(WORDS), { least: FLOOR, sure: LEVELS[level].sure });
interface Ask { file: string; question: string; look_for: string[]; needed: string[] }
interface Known { file: string; secrets: { kind: string; value: string }[] }
const folder = at(set === 'desktop' ? '../../fixtures/private-fresh/' : set === 'health' ? '../../fixtures/health-fresh/' : set === 'health2' ? '../../fixtures/health-fresh-2/' : `sets/${set}/`);
const contracts = set === 'contracts' ? makeContracts(40) : undefined;
const asks: Ask[] = contracts ? contracts.map(c => ({ file: c.name, question: 'Which clauses let a party terminate or cancel the agreement with less than 30 days notice? Give the clause number and the notice period in days.', look_for: ['a party may terminate the agreement on notice', 'number of days notice to cancel or end the agreement'], needed: [] })) : set === 'desktop' || set === 'sixth' || set === 'eighth' ? [] : JSON.parse(readFileSync(new URL('questions.json', folder), 'utf8'));
const groups = new Set(['names', 'contact', 'numbers', 'health'] as const), known: Known[] = contracts ? [] : JSON.parse(readFileSync(new URL('secrets.json', folder), 'utf8'));
const [part, of] = (process.env.PART ?? '0/1').split('/').map(Number) as [number, number], names = [...new Set(asks.length ? asks.map(a => a.file) : known.map(k => k.file))].filter((_, i) => i % of === part), mine = asks.filter(a => names.includes(a.file));
const read = (f: string) => prepare(contracts ? contracts.find(c => c.name === f)!.text : readFileSync(new URL(`files/${f}`, folder), 'utf8')).trim();
const flat = (t: string) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const IDENTITY = new Set(['name', 'organisation', 'address', 'email', 'phone', 'account', 'id', 'dob', 'birthdate']);

const calmed = new Map<string, Set<string> | undefined>(), possible = new Map<string, Mark[]>(), found = new Map<string, Secret[]>(), count: Record<string, [left: number, all: number]> = {}, left: string[] = [];
const add = (k: string, bad: boolean) => { const c = count[k] ??= [0, 0]; c[1]++; if (bad) c[0]++ };
/** Left readable, but underlined on the page as something that might be private. */
const pointed = (value: string, list: ReturnType<typeof pieces>) => list.some(p => p.maybe && (flat(p.text).includes(flat(value)) || flat(value).includes(flat(p.text))));
let hinted = 0, hides = 0; const extra: string[] = [];
const show = (value: string, text: string, out: string) => flat(text).includes(flat(value)) ? flat(out).includes(flat(value)) : undefined;
let chars = 0;
for (const f of names) {
  const text = read(f), marks = await kept(MARKS, text, async () => { const all = []; for (const [a, b] of parts(text)) for (const m of await mark(text.slice(a, b))) all.push({ ...m, start: m.start + a, end: m.end + a }); return all });
  chars += text.length;
  const high = raised(text), more = high ? await kept(MARKS, high, async () => { const all = []; for (const [a, b] of parts(high)) for (const m of await mark(high.slice(a, b))) all.push({ ...m, start: m.start + a, end: m.end + a }); return all }) : [];
  possible.set(f, [...marks, ...more]);
  const quietNames = process.env.CALM === '1' && marks.some(m => m.own) ? calm(text, marks) : undefined; calmed.set(f, quietNames);
  found.set(f, [...gather(text, quietNames), ...fromMarks(text, marks), ...fromMarks(text, more)]);
  const all = pieces(text, { groups, words: [], shown: new Set(), found: found.get(f)!, calm: calmed.get(f) }), out = result(all), own = (known.find(k => k.file === f)?.secrets ?? []).map(x => flat(x.value));
  // Hidden although nobody listed it. Some of it is private all the same, so this is only for comparing two versions.
  for (const p of all) if (p.hidden) { hides++; if (!own.some(v => v.includes(flat(p.text)) || flat(p.text).includes(v))) extra.push(`${f}: ${p.label} ${p.text}`) }
  for (const s of known.find(k => k.file === f)?.secrets ?? []) { const r = show(s.value, text, out); if (r !== undefined) { const k = IDENTITY.has(s.kind) ? 'identity' : s.kind; add(`document ${k}`, r); if (r) left.push(`${f}: ${s.kind} ${s.value}`) } }
}
let asks_ = 0, useful = 0, most = 0, silent = 0; const quiet: string[] = [];
const pieces_ = [0, 0] as [number, number];
let whole = 0, share = 0, lines = 0; const sent: object[] = [], missed: string[] = [];
for (const a of mine) {
  a.look_for ??= [];
  const text = read(a.file), all = toLines(text), want = [a.question, ...a.look_for], near = all.map((_, i) => around(all, i)), picked = offer(all, await kept('pick', [want, near], () => rank(want, near)));
  // QUICK=1 is the page's "check only these lines": the model has read only the parts that hold a picked line. The rules still read everything.
  const spots = process.env.QUICK ? places(text, all) : [], read_ = process.env.QUICK ? parts(text).filter(([s, e]) => picked.some(i => spots[i]![0] < e && spots[i]![1] > s)) : [];
  const near_ = process.env.QUICK ? possible.get(a.file)!.filter(m => read_.some(([s, e]) => m.start >= s && m.end <= e)) : possible.get(a.file)!;
  const still_ = process.env.QUICK && calmed.get(a.file) ? calm(text, near_, read_) : calmed.get(a.file);
  const seen = process.env.QUICK ? [...gather(text, still_), ...fromMarks(text, near_)] : found.get(a.file)!;
  if (process.env.QUICK) { pieces_[0] += read_.length; pieces_[1] += parts(text).length }
  // For a question about health the page asks whether to show health details. This counts as a yes.
  const plain = join(all, picked), asked = aboutHealth(want), list = pieces(plain, { groups: asked ? new Set([...groups].filter(g => g !== 'health')) : groups, words: [], shown: new Set(), found: seen, calm: still_ }), out = result(list), miss = a.needed.filter(n => !flat(plain).includes(flat(n)));
  if (!miss.length) whole++; else missed.push(`${a.file}: ${a.question} | ${miss.join(' | ')}`);
  share += plain.length / text.length; lines += picked.length; sent.push({ ...a, lines: out, plain, asked });
  const on = asked ? new Set([...groups].filter(g => g !== 'health')) : groups, mineToo = known.find(k => k.file === a.file)?.secrets ?? [];
  // The page asks about doubtful words. Here the person hides each one that is, or is part of, a listed detail, and lets Claude see the rest.
  const asking = doubts(list, text, near_, on), right = asking.filter(d => mineToo.some(s => s.kind !== 'number' && s.kind !== 'description' && flat(plain).includes(flat(s.value)) && (flat(s.value).includes(flat(d.text)) || flat(d.text).includes(flat(s.value)))));
  const after = result(pieces(plain, { groups: on, words: right.map(d => d.text), shown: new Set(), found: seen, calm: still_ }));
  asks_ += asking.length; useful += right.length; most = Math.max(most, asking.length); if (!asking.length) silent++;
  Object.assign(sent.at(-1)!, { after, asking: asking.map(d => d.text), right: right.map(d => d.text) });
  for (const s of known.find(k => k.file === a.file)?.secrets ?? []) { const r = show(s.value, plain, out); if (r && IDENTITY.has(s.kind) && pointed(s.value, list)) hinted++; if (r !== undefined && !(asked && s.kind === 'health')) { const k = IDENTITY.has(s.kind) ? 'identity' : s.kind, still = flat(after).includes(flat(s.value)); add(`sent ${k}`, r); add(`asked ${k}`, still); if (still && IDENTITY.has(s.kind)) quiet.push(`${a.file}: ${s.kind} ${s.value}`) } }
}
if (mine.length) console.log(`${set}: everything needed was picked for ${whole} of ${mine.length} questions. ${(lines / mine.length).toFixed(1)} lines, ${Math.round(100 * share / mine.length)}% of the document on average.`);
console.log('Still readable:', Object.entries(count).map(([k, [l, n]]) => `${k} ${l} of ${n} (${(100 * l / n).toFixed(1)}%)`).join(', '), `Of the identifying ones in the lines, ${hinted} were underlined as maybe private.`);
console.log(`One core: ${Math.round((timing.pick ?? 0) / Math.max(1, mine.length))} ms to pick, ${Math.round((timing[MARKS] ?? 0) / chars * 3000)} ms a page to find details.`);
console.log(`Hidden without being on the list: ${extra.length} of ${hides}.`);
if (mine.length) console.log(`Asked about ${(asks_ / mine.length).toFixed(1)} words for each question, at most ${most}, none for ${silent}. ${useful} of ${asks_} were private. "asked" above is what is still readable after good answers.`);
if (process.env.QUICK) console.log(`Read ${pieces_[0]} of ${pieces_[1]} parts.`);
if (save) writeFileSync(save, JSON.stringify({ asks: asks_, useful, silent, quiet, sent, missed, left, extra, count, hides, whole, lines, share }, null, 1));
