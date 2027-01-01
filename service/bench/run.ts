/** Serves the measuring page and saves what it reports: node bench/run.ts [port] [file to save to]. Then open /bench.html in a browser. */
import { appendFileSync, readFileSync } from 'node:fs';
import { makeContracts } from '../../src/fake-model/contracts.ts';
import { buildSite } from '../build.ts';
import { serve } from '../serve.ts';
const [port = '8790', save = 'browser-results.jsonl'] = process.argv.slice(2), at = (p: string) => new URL(p, import.meta.url);
await buildSite({ bench: true });
const contracts = makeContracts(40), sets = ['first'].flatMap(set => (JSON.parse(readFileSync(at(`sets/${set}/secrets.json`), 'utf8')) as { file: string }[]).map(f => ({ set, file: f.file, text: readFileSync(at(`sets/${set}/files/${f.file}`), 'utf8') })));
/** Only counts whether every clause that matters was picked out. Whether Claude then answers rightly is a separate step. */
const total = { files: 0, all_there: 0, missing: 0, own_words: 0, ms: 0 };
const { origin } = await serve({ port: Number(port), extra: async r => {
  const { pathname } = new URL(r.url);
  if (pathname === '/bench/files') return Response.json({ contracts: contracts.map(c => ({ name: c.name, text: c.text })), sets });
  if (pathname !== '/bench/result') return undefined;
  const line = await r.json() as { contract?: string; notes?: string[]; own?: number; ms?: number; finished?: boolean; find?: string };
  const c = contracts.find(x => x.name === line.contract);
  if (c) {
    const missing = c.expected.filter(e => !line.notes?.some(n => new RegExp(`^(?:clause|section)?\\s*${parseInt(e.clause)}\\b`, 'i').test(n) && /day/i.test(n))).length;
    total.files++; total.missing += missing; total.own_words += line.own ?? 0; total.ms += line.ms ?? 0; if (!missing) total.all_there++;
  }
  appendFileSync(save, `${JSON.stringify(line)}\n`);
  console.log(JSON.stringify(c || line.finished ? { ...line, total } : line).slice(0, 400));
  if (line.finished) appendFileSync(save, `${JSON.stringify({ total })}\n`);
  return new Response(null, { status: 204 });
} });
console.log(`Open ${origin}/bench.html`);
