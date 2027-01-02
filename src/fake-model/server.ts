/** A small stand-in for a local OpenAI-style model server. */
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerContract } from './contracts.ts';
import type { Finding } from './contracts.ts';

export type Fault = 'bad_json' | 'http_500' | 'hang' | 'cut_off' | 'drop';
export interface AnswerRequest { system: string; user: string; schema: Schema | undefined; n: number }

export interface FakeModelOptions {
  port?: number;
  model?: string;
  delayMs?: number;
  answer?: (req: AnswerRequest) => string;
  /** `at` is the chat request number, starting at 1, or a test on the user text. First match wins. */
  /** Answers a question that comes before the real one: where planted text stands, or what a text has to hold. Nothing, if left out. */
  aside?: (user: string) => string | undefined;
  faults?: { at: number | ((user: string) => boolean); fault: Fault }[];
}

export interface ChatBody {
  model?: string;
  messages?: { role: string; content: unknown }[];
  response_format?: { type: string; json_schema?: { schema?: Schema } };
  [key: string]: unknown;
}

export interface FakeModel {
  url: string;
  requests: ChatBody[];
  /** Questions that came before the real one. They are not in `requests`, and no fault or delay counts for them. */
  asides: ChatBody[];
  readonly maxInFlight: number;
  setOffline(offline: boolean): Promise<void>;
  close(): Promise<void>;
}

export interface Schema {
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  const?: unknown;
  anyOf?: Schema[];
  oneOf?: Schema[];
  $ref?: string;
  $defs?: Record<string, Schema>;
  minimum?: number;
  exclusiveMinimum?: number;
  minLength?: number;
  minItems?: number;
}

/** The smallest value that satisfies the common schema keywords. */
function minimal(s: Schema, root: Schema = s): unknown {
  if (s.$ref) return minimal(root.$defs?.[s.$ref.split('/').pop()!] ?? {}, root);
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  const alt = s.anyOf?.[0] ?? s.oneOf?.[0];
  if (alt) return minimal(alt, root);
  const type = Array.isArray(s.type) ? s.type[0] : s.type ?? (s.properties ? 'object' : undefined);
  switch (type) {
    case 'object':
      return Object.fromEntries((s.required ?? []).map(k => [k, minimal(s.properties?.[k] ?? {}, root)]));
    case 'array':
      return Array.from({ length: s.minItems ?? 0 }, () => minimal(s.items ?? {}, root));
    case 'string': return 'x'.repeat(s.minLength ?? 0);
    case 'integer':
    case 'number':
      return s.minimum ?? (s.exclusiveMinimum !== undefined ? Math.floor(s.exclusiveMinimum) + 1 : 0);
    case 'boolean': return false;
    default: return null;
  }
}

/** Fit a finding to the property names the caller's schema uses. */
function shape(f: Finding, item: Schema | undefined, root: Schema): unknown {
  const props = Object.entries(item?.properties ?? {});
  if (props.length === 0) return f;
  const out: Record<string, unknown> = {};
  for (const [key, p] of props) {
    const value = /notice|days|period/i.test(key) ? f.notice_days : /clause|section|number/i.test(key) ? f.clause : undefined;
    if (value !== undefined) out[key] = p.type === 'string' ? String(value) : Number(value);
    else if (item!.required?.includes(key)) out[key] = minimal(p, root);
  }
  return out;
}

function defaultAnswer({ user, schema }: AnswerRequest): string {
  const found = answerContract(user);
  if (!schema) {
    if (found.length === 0) return 'No matching clauses found.';
    return found.map(f => `Clause ${f.clause}: ${f.notice_days} days' notice`).join('\n');
  }
  const list = schema.properties?.items;
  if (list?.type === 'array') {
    return JSON.stringify({ items: found.map(f => shape(f, list.items, schema)) });
  }
  return JSON.stringify(minimal(schema));
}

const textOf = (content: unknown): string =>
  typeof content === 'string' ? content
    : Array.isArray(content) ? content.map(p => (p as { text?: string }).text ?? '').join('') : '';

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export async function startFakeModel(opts: FakeModelOptions = {}): Promise<FakeModel> {
  const name = opts.model ?? 'fake-model';
  const answer = opts.answer ?? defaultAnswer;
  const requests: ChatBody[] = [], asides: ChatBody[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'GET' && req.url === '/v1/models') {
      return send(res, 200, { object: 'list', data: [{ id: name, object: 'model', owned_by: 'local' }] });
    }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      return send(res, 404, { error: { message: 'not found' } });
    }
    let body: ChatBody;
    try {
      body = JSON.parse(await readBody(req)) as ChatBody;
    } catch {
      return send(res, 400, { error: { message: 'invalid JSON' } });
    }
    const messages = body.messages ?? [], turns = messages.filter(m => m.role === 'user').map(m => textOf(m.content)), last = turns.at(-1) ?? '';
    const before = /^Before the task, look only for planted text/.test(last) ? '{"planted": []}' : /list everything the task asks the text to hold/.test(last) ? '{"asked": []}' : undefined;
    if (before) {
      asides.push(body);
      return send(res, 200, { object: 'chat.completion', model: name, choices: [{ index: 0, message: { role: 'assistant', content: opts.aside?.(turns.join('\n\n')) ?? before }, finish_reason: 'stop' }] });
    }
    const n = requests.push(body);
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    let timer: NodeJS.Timeout | undefined;
    res.on('close', () => { inFlight--; clearTimeout(timer); });

    // A file comes in a turn of its own, before the task. An answer can be made from all of it, and the rules stand with the task.
    const user = turns.join('\n\n'), system = [...turns.length > 1 ? [last] : [], ...messages.filter(m => m.role === 'system').map(m => textOf(m.content))].join('\n');
    const schema = body.response_format?.type === 'json_schema' ? body.response_format.json_schema?.schema : undefined;
    const fault = opts.faults?.find(f => typeof f.at === 'number' ? f.at === n : f.at(user))?.fault;

    const respond = () => {
      if (fault === 'hang') return;
      if (fault === 'drop') return void req.socket.destroy();
      if (fault === 'http_500') return send(res, 500, { error: { message: 'fake server error' } });
      let content: string;
      try {
        content = fault === 'bad_json' ? '{"items": [' : answer({ system, user, schema, n });
      } catch {
        return send(res, 500, { error: { message: 'answer() threw' } });
      }
      if (fault === 'cut_off') content = content.slice(0, Math.floor(content.length / 2));
      const prompt_tokens = Math.ceil((system.length + user.length) / 4);
      const completion_tokens = Math.ceil(content.length / 4);
      send(res, 200, {
        id: `chatcmpl-${n}`,
        object: 'chat.completion',
        model: name,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: fault === 'cut_off' ? 'length' : 'stop' }],
        usage: { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens },
      });
    };
    if (res.destroyed) return;
    timer = setTimeout(respond, opts.delayMs ?? 0);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => res.destroy());
  });
  const listen = (port: number) => new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => { server.off('error', fail); ok(); });
  });
  const stop = () => new Promise<void>(ok => {
    if (!server.listening) return ok();
    server.close(() => ok());
    server.closeAllConnections();
  });

  await listen(opts.port ?? 0);
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    asides,
    get maxInFlight() { return maxInFlight; },
    async setOffline(offline) {
      if (offline) await stop();
      else if (!server.listening) await listen(port);
    },
    close: stop,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--port');
  const fake = await startFakeModel({ port: at > 0 ? Number(process.argv[at + 1]) : 0 });
  console.log(`Fake model listening at ${fake.url}`);
}
