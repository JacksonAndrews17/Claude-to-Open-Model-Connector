/** Serves the measuring page and saves what it reports: node bench/run.ts [port] [file to save to]. Then open /bench.html in a browser. */
import { appendFileSync, readFileSync } from 'node:fs';
import { buildSite } from '../build.ts';
import { serve } from '../serve.ts';
const [port = '8790', save = 'browser-results.jsonl'] = process.argv.slice(2), at = (p: string) => new URL(p, import.meta.url);
await buildSite({ bench: true });
const asks = JSON.parse(readFileSync(at('sets/first/questions.json'), 'utf8')) as { file: string; question: string; look_for: string[] }[];
const files = [...new Map(asks.map(a => [a.file, a])).values()].map(a => ({ file: a.file, text: readFileSync(at(`sets/first/files/${a.file}`), 'utf8'), asks: [a.question, ...a.look_for] }));
const { origin } = await serve({ port: Number(port), extra: async r => {
  const { pathname } = new URL(r.url);
  if (pathname === '/bench/files') return Response.json(files);
  if (pathname !== '/bench/result') return undefined;
  const line = JSON.stringify(await r.json());
  appendFileSync(save, `${line}\n`); console.log(line.slice(0, 300));
  return new Response(null, { status: 204 });
} });
console.log(`Open ${origin}/bench.html`);
