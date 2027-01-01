/** The server function, for hosts that call a function with Node's request and response. */
import { toNode } from './node.ts';
import { createService } from './server.ts';
import { redisStore } from './store.ts';
const need = (name: string): string => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set.`); return v };
const secret = need('HALFDOOR_SECRET');
if (secret.length < 32) throw new Error('HALFDOOR_SECRET is too short.');
export default toNode(createService({ origin: need('HALFDOOR_ORIGIN'), secret, store: redisStore(need('REDIS_URL'), need('REDIS_TOKEN')) }));
