/**
 * Counts how many planted secrets get past redaction with a real local model.
 *   node scripts/measure-redaction.ts --model qwen3.5:4b [--files 24] [--parallel 1] [--url http://127.0.0.1:11434/v1] [--misses] [--set private-fresh]
 *
 * The Redactor was improved using the `private` set. `private-fresh` was written afterwards and is the fairer test.
 * `organisations-fresh` holds many kinds of organization name, written by a helper that had not seen the rules. Never tune on either fresh set.
 *
 * Level 4 (auto): the hardest case, a worker that copies out the whole file.
 * Level 3 (ask_if_flagged): each line sent as its own short answer. Only lines with nothing hidden go
 * through, so a secret slips past when it is the only one on its line. The Checker is not counted:
 * a true copy passes it. A file whose check did not finish is held at both levels, so nothing in it slips past.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createModelClient } from '../src/core/model.ts';
import { Config } from '../src/contract/index.ts';
import { clean, createHider, modelSecrets, patternSecrets } from '../src/private/redact.ts';

const { values: v } = parseArgs({ options: {
  model: { type: 'string' }, files: { type: 'string', default: '24' }, parallel: { type: 'string', default: '1' },
  url: { type: 'string', default: 'http://127.0.0.1:11434/v1' }, misses: { type: 'boolean', default: false }, set: { type: 'string', default: 'private' },
} });
const all = JSON.parse(readFileSync(`fixtures/${v.set}/secrets.json`, 'utf8')) as { file: string; secrets: { value: string; kind: string; in: string; hard: boolean }[] }[];
const picked = all.filter((_, i) => i % Math.ceil(all.length / Number(v.files)) === 0);
const model = createModelClient(Config.parse({ model: { base_url: v.url, name: v.model, timeout_seconds: 290 } }));
const context = Math.min(8192, (await model.probe()).context_tokens), signal = new AbortController().signal;

const total = { n: 0, l4: 0, l3: 0, patterns: 0, hard: 0, hardMissed: 0, incomplete: 0, held: 0 };
const queue = [...picked];
await Promise.all(Array.from({ length: Number(v.parallel) }, async () => {
  for (let f; (f = queue.shift());) {
    const t = performance.now(), text = clean(readFileSync(`fixtures/${v.set}/files/${f.file}`, 'utf8'));
    const found = await modelSecrets(text, model, context, signal), fixed = patternSecrets(text);
    const both = [...found.secrets, ...fixed], out = createHider(both).hide(text), onlyFixed = createHider(fixed).hide(text);
    const quiet = text.split('\n').filter(l => { const h = createHider(both); h.hide(l); return !h.hidden().length && l.length <= 120 }).join('\n');
    const mine = f.secrets.filter(s => s.in === 'text'), missed = mine.filter(s => out.includes(clean(s.value)));
    total.n += mine.length; total.incomplete += found.complete ? 0 : 1; total.held += found.complete ? 0 : missed.length;
    if (found.complete) total.l4 += missed.length;
    if (found.complete) total.l3 += mine.filter(s => quiet.includes(clean(s.value))).length;
    total.patterns += mine.filter(s => onlyFixed.includes(clean(s.value))).length;
    total.hard += mine.filter(s => s.hard).length; if (found.complete) total.hardMissed += missed.filter(s => s.hard).length;
    console.log(`${f.file.slice(0, 2)}: missed ${missed.length} of ${mine.length}, ${found.complete ? '' : 'check incomplete, '}${Math.round(100 - 100 * out.replace(/\[\w+ \d+\]/g, '').length / text.length)}% hidden, ${Math.round((performance.now() - t) / 1000)}s`);
    if (v.misses) for (const s of missed) console.log(`    ${s.kind}${s.hard ? ' (hard)' : ''}: ${s.value}`);
  }
}));
const pct = (a: number, b: number) => `${a} of ${b} (${b ? (100 * a / b).toFixed(1) : 0}%)`;
console.log(`\nFiles ${picked.length}, held because the check could not finish ${total.incomplete} (${total.held} secrets still showing in them, for the person to catch)\nPatterns only, missed: ${pct(total.patterns, total.n)}\nLevel 4 slipped through: ${pct(total.l4, total.n)}, of the hard ones ${pct(total.hardMissed, total.hard)}\nLevel 3 slipped through: ${pct(total.l3, total.n)}`);
