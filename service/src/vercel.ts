/** The server function, for hosts that call a function with Node's request and response. */
import { toNode } from './node.ts';
import { createService } from './server.ts';
import { redisStore } from './store.ts';
const need = (...names: string[]): string => { const v = names.map(n => process.env[n]).find(Boolean); if (!v) throw new Error(`${names[0]} is not set.`); return v };
// The names are the ones Upstash sets when it is added to a Vercel project. Its REDIS_URL is for another protocol.
const secret = need('HALFDOOR_SECRET');
if (secret.length < 32) throw new Error('HALFDOOR_SECRET is too short.');
export default toNode(createService({ origin: need('HALFDOOR_ORIGIN'), secret, store: redisStore(need('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL'), need('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN')) }));
