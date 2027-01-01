/** Serves the measuring page and saves what it reports: node bench/run.ts [port] [file to save to]. Then open /bench.html in a browser. */
import { appendFileSync, readFileSync } from 'node:fs';
import { makeContracts } from '../../src/fake-model/contracts.ts';
import { buildSite } from '../build.ts';
import { serve } from '../serve.ts';
const [port = '8790', save = 'browser-results.jsonl'] = process.argv.slice(2), at = (p: string) => new URL(p, import.meta.url);
await buildSite({ bench: true });
const contracts = makeContracts(40), sets = ['first'].flatMap(set => (JSON.parse(readFileSync(at(`sets/${set}/secrets.json`), 'utf8')) as { file: string }[]).map(f => ({ set, file: f.file, text: readFileSync(at(`sets/${set}/files/${f.file}`), 'utf8') })));
const key = (i: { clause: unknown; notice_days: unknown }) => `${String(i.clause).match(/\d+/)?.[0]}:${i.notice_days}`;
const total = { files: 0, right: 0, found: 0, missed: 0, extra: 0, unreadable: 0, ms: 0 };
const { origin } = await serve({ port: Number(port), extra: async r => {
  const { pathname } = new URL(r.url);
  if (pathname === '/bench/files') return Response.json({ contracts: contracts.map(c => ({ name: c.name, text: c.text })), sets });
  if (pathname !== '/bench/result') return undefined;
  const line = await r.json() as { contract?: string; answer?: string; ms?: number; finished?: boolean; find?: string };
  const c = contracts.find(x => x.name === line.contract);
  if (c) {
    let items: Parameters<typeof key>[0][] | undefined;
    try { const v = JSON.parse(/[{[][\s\S]*[}\]]/.exec(line.answer ?? '')![0]) as { items: typeof items } | typeof items; items = Array.isArray(v) ? v : v!.items } catch { total.unreadable++ }
    const want = new Set(c.expected.map(key)), have = new Set((items ?? []).map(key)), hit = [...have].filter(k => want.has(k)).length;
    total.files++; total.found += hit; total.extra += have.size - hit; total.missed += want.size - hit; total.ms += line.ms ?? 0;
    if (items && hit === want.size && have.size === hit) total.right++;
  }
  appendFileSync(save, `${JSON.stringify(line)}\n`);
  console.log(JSON.stringify(c || line.finished ? { ...line, total } : line).slice(0, 400));
  if (line.finished) appendFileSync(save, `${JSON.stringify({ total })}\n`);
  return new Response(null, { status: 204 });
} });
console.log(`Open ${origin}/bench.html`);
