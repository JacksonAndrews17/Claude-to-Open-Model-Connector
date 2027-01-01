/**
 * Measures the small private-detail model on invented files, through the code Halfdoor runs: the same locked-down process, filters and hiding.
 *   node scripts/measure-specialist.ts fixtures/private service/bench/sets/first [--misses] [--wrong] [--out result.json]
 *        [--model build/specialist/details.onnx] [--words build/specialist/tokenizer.json]
 *        [--main qwen3.5:4b --url http://127.0.0.1:11434/v1]   also asks a main model, and counts all three together
 *        [--keep answers.jsonl]   with --main: saves the main model's answer to each file, and after a stop goes on from there
 *
 *        [--answers-only]         with --keep: saves those answers and stops, to count them on another computer
 *
 * The specialist reads every file first and is closed before the main model starts, so the two are never in memory together.
 * What is hidden is the same as in Halfdoor, where they run side by side: each reads the text without the other's answer.
 *
 * Make the model first: see scripts/specialist-model.py. The pass mark and the results are in wiki/specialists.md.
 * The two sets above were used to choose the model and its cut-offs. Never choose anything by
 * service/bench/sets/second or fixtures/organisations-fresh: they are for a final figure.
 *
 * Still readable: the planted detail appears, as whole words, in what is left after hiding.
 * Hidden by mistake: a word, or a date or length of time, was hidden and is not part of any planted detail.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { Config } from '../src/contract/index.ts';
import { createModelClient } from '../src/core/model.ts';
import { clean, createHider, locate, modelSecrets, patternSecrets } from '../src/private/redact.ts';
import type { Secret } from '../src/private/redact.ts';
import { createSpecialist } from '../src/private/specialist-host.ts';

const { values: v, positionals: sets } = parseArgs({ allowPositionals: true, options: {
  model: { type: 'string', default: 'build/specialist/details.onnx' }, words: { type: 'string', default: 'build/specialist/tokenizer.json' }, out: { type: 'string' },
  misses: { type: 'boolean', default: false }, wrong: { type: 'boolean', default: false }, main: { type: 'string' }, 'answers-only': { type: 'boolean', default: false }, keep: { type: 'string' }, url: { type: 'string', default: 'http://127.0.0.1:11434/v1' },
} });
const MAIN = new Set(['name', 'organisation', 'address', 'email', 'phone', 'account', 'id', 'dob']);
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const DATE = new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)? (?:${MONTH})(?: \\d{4})?\\b|\\b\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b(?:\\d+|two|three|six|twelve|ten) (?:working )?(?:days|weeks|months|years)\\b`, 'g');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const whole = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(clean(s))}(?![\\p{L}\\p{N}])`, 'gu');

interface Count { main: number; readable: number; health: number; healthReadable: number; words: number; wordsHidden: number; dates: number; datesHidden: number; plain: number; plainAsHealth: number; sick: number; sickAsHealth: number; questions: number; questionsHurt: number; hurt: string[]; kinds: Record<string, [readable: number, of: number]>; misses: string[]; wrong: string[] }
/** `needed` are the passages that someone must see to answer. */
interface Question { file: string; question: string; needed: string[]; about_health?: boolean }
const none = (): Count => ({ main: 0, readable: 0, health: 0, healthReadable: 0, words: 0, wordsHidden: 0, dates: 0, datesHidden: 0, plain: 0, plainAsHealth: 0, sick: 0, sickAsHealth: 0, questions: 0, questionsHurt: 0, hurt: [], kinds: {}, misses: [], wrong: [] });

function count(c: Count, name: string, text: string, planted: { value: string; kind: string }[], secrets: Secret[], questions: Question[]): void {
  const out = createHider(secrets).hide(text), mine = new Uint8Array(text.length), hidden = new Uint8Array(text.length);
  for (const p of planted) {
    for (const m of text.matchAll(whole(p.value))) mine.fill(1, m.index, m.index + m[0].length);
    const readable = whole(p.value).test(out), k = c.kinds[p.kind] ??= [0, 0];
    k[1]++; if (readable) { k[0]++; c.misses.push(`${name}: ${p.kind}: ${p.value.replace(/\n/g, ' / ')}`) }
    if (MAIN.has(p.kind)) { c.main++; c.readable += +readable }
    if (p.kind === 'health') { c.health++; c.healthReadable += +readable }
  }
  for (const s of secrets) for (const at of locate(text, s)) hidden.fill(1, at.start, at.end);
  for (const m of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) if (!mine[m.index]) { c.words++; if (hidden[m.index]) { c.wordsHidden++; c.wrong.push(m[0]) } }
  // What was hidden as a health detail and isn't one, and the questions about something else that this spoils.
  const asHealth = new Uint8Array(text.length), sick = planted.some(p => p.kind === 'health');
  for (const s of secrets) if (s.kind === 'health') for (const at of locate(text, s)) asHealth.fill(1, at.start, at.end);
  for (const m of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) if (!mine[m.index]) { c[sick ? 'sick' : 'plain']++; if (asHealth[m.index]) { c[sick ? 'sickAsHealth' : 'plainAsHealth']++; c.hurt.push(`${sick ? '' : 'no health in file: '}${m[0]}`) } }
  for (const q of questions) if (q.about_health === false) {
    c.questions++;
    const bad = q.needed.some(n => { const at = text.indexOf(clean(n)); return at >= 0 && asHealth.subarray(at, at + clean(n).length).some(Boolean) });
    if (bad) { c.questionsHurt++; c.hurt.push(`QUESTION ${name}: ${q.question}`) }
  }
  for (const m of text.matchAll(DATE)) if (!mine[m.index]) { c.dates++; if (hidden.subarray(m.index, m.index + m[0].length).some(Boolean)) { c.datesHidden++; c.wrong.push(`date ${m[0]}`) } }
}

const pct = (a: number, b: number) => `${a} of ${b} (${b ? (100 * a / b).toFixed(1) : '0'}%)`;
const show = (title: string, c: Count) => console.log(`  ${title}\n    still readable ${pct(c.readable, c.main)}, health ${pct(c.healthReadable, c.health)}\n    hidden by mistake: words ${pct(c.wordsHidden, c.words)}, dates and times ${pct(c.datesHidden, c.dates)}\n    hidden as health by mistake: words ${pct(c.plainAsHealth, c.plain)} in files without health, ${pct(c.sickAsHealth, c.sick)} in files with it${c.questions ? `, questions about other things spoiled ${pct(c.questionsHurt, c.questions)}` : ''}\n    readable by kind: ${Object.entries(c.kinds).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ')}`);

const specialist = createSpecialist(() => ({ model: v.model, words: v.words })), signal = new AbortController().signal;
const main = v.main ? createModelClient(Config.parse({ model: { base_url: v.url, name: v.main, timeout_seconds: 290 } })) : undefined;
const WAYS = ['Fixed rules alone', 'Fixed rules and specialist', ...(main ? ['Fixed rules and main model', 'All three, without the second question', 'All three'] : [])];
const result: Record<string, Record<string, Count>> = {};
let chars = 0, ms = 0, firstMs = 0, secondMs = 0, seconds = 0;
/** Halfdoor holds these for the person, whatever was found. */
const unfinished: string[] = [];
const files = sets.flatMap(set => (JSON.parse(readFileSync(join(set, 'secrets.json'), 'utf8')) as { file: string; secrets: { value: string; kind: string; in?: string }[] }[]).map(f => ({
  set, file: f.file, text: clean(readFileSync(join(set, 'files', f.file), 'utf8')), planted: f.secrets.filter(s => !s.in || s.in === 'text'), found: [] as Secret[], asked: [] as Secret[], extra: new Set<string>() })));
const questions = new Map(sets.map(set => [set, existsSync(join(set, 'questions.json')) ? JSON.parse(readFileSync(join(set, 'questions.json'), 'utf8')) as Question[] : []]));

if (!v['answers-only']) await specialist.find('Warm up.', signal);
if (!v['answers-only']) for (const f of files) {
  const t = performance.now(), found = await specialist.find(f.text, signal);
  ms += performance.now() - t; chars += f.text.length;
  if (!found.complete) throw new Error(`The check did not finish for ${f.file}.`);
  f.found = found.secrets;
}
specialist.close();

if (main) {
  interface Kept { main: string; path: string; secrets: Secret[]; complete: boolean; extra: string[]; firstMs: number; secondMs: number }
  const kept = new Map((v.keep && existsSync(v.keep) ? readFileSync(v.keep, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as Kept) : []).filter(k => k.main === v.main).map(k => [k.path, k]));
  const context = files.every(f => kept.has(`${basename(f.set)}/${f.file}`)) ? 0 : Math.min(8192, (await main.probe()).context_tokens);
  for (const f of files) {
    const path = `${basename(f.set)}/${f.file}`;
    let reply = kept.get(path);
    if (!reply) {
      // What only the second question about health found, and the time each question took.
      const first = new Set<string>(), second = new Set<string>();
      let firstMs = 0, secondMs = 0;
      const { secrets, complete } = await modelSecrets(f.text, { ...main, chat: async r => {
        const about = r.system.startsWith('You mark private details about health'), t = performance.now(), answer = await main.chat(r);
        if (about) secondMs += performance.now() - t; else firstMs += performance.now() - t;
        if (r.system.startsWith('You mark')) try { for (const x of (JSON.parse(answer.text) as { found: { text: string }[] }).found) (about ? second : first).add(clean(x.text).trim()) } catch { /* modelSecrets counts it as not finished */ }
        return answer;
      } }, context, signal);
      reply = { main: v.main!, path, secrets, complete, extra: [...second].filter(x => !first.has(x)), firstMs, secondMs };
      if (v.keep) appendFileSync(v.keep, JSON.stringify(reply) + '\n');
    }
    f.asked = reply.secrets; f.extra = new Set(reply.extra);
    firstMs += reply.firstMs; secondMs += reply.secondMs; seconds += +(reply.secondMs > 0);
    if (!reply.complete) unfinished.push(f.file);
  }
}

if (v['answers-only']) { console.log(`Saved the main model's answers for ${files.length} files, ${unfinished.length} of them not finished. First questions ${(firstMs / 1000).toFixed(0)} seconds, second question ${(secondMs / 1000).toFixed(0)} seconds in ${seconds} files.`); process.exit() }
for (const set of sets) {
  const counts = result[basename(set)] = Object.fromEntries(WAYS.map(w => [w, none()]));
  for (const f of files.filter(f => f.set === set)) {
    const rules = patternSecrets(f.text), ways = [rules, [...f.found, ...rules], [...f.asked, ...rules], [...f.asked.filter(s => !(s.kind === 'health' && f.extra.has(s.value))), ...f.found, ...rules], [...f.asked, ...f.found, ...rules]];
    WAYS.forEach((w, i) => count(counts[w]!, f.file, f.text, f.planted, ways[i]!, questions.get(f.set)!.filter(q => q.file === f.file)));
  }
  console.log(`\n${set}`);
  for (const w of WAYS) show(w, counts[w]!);
  if (v.misses) for (const w of WAYS.slice(1)) if (!v.main || w === 'All three') console.log(`  Still readable with "${w}":\n${counts[w]!.misses.map(m => `    ${m}`).join('\n')}`);
  if (v.wrong) console.log(`  Hidden by mistake with "${WAYS.at(-1)}":\n    ${counts[WAYS.at(-1)!]!.wrong.join(', ')}\n  Hidden as health by mistake:\n    ${counts[WAYS.at(-1)!]!.hurt.join(', ')}`);
}
if (main) console.log(`\nThe main model's search did not finish for ${unfinished.length} files${unfinished.length ? `: ${unfinished.join(', ')}` : ''}.`);
if (main) console.log(`\nMain model: ${(firstMs / 1000 / files.length).toFixed(1)} seconds a file without the second question. That one was asked for ${seconds} of ${files.length} files and added ${(secondMs / 1000 / Math.max(1, seconds)).toFixed(1)} seconds to each.`);
console.log(`\nSpecialist: ${(3 * ms / chars).toFixed(2)} seconds for 3,000 characters on this computer.`);
if (v.out) writeFileSync(v.out, JSON.stringify(result, null, 1));
