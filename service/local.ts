/**
 * Halfdoor online with nothing online: the same page and connector, run by the Claude app on this computer. For trying it
 * before it is published. `node service/pack-local.ts <folder>` makes the install file that holds this.
 */
import { fileURLToPath } from 'node:url';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { connector } from './src/server.ts';
import { serve } from './serve.ts';

const dir = fileURLToPath(new URL('./site/', import.meta.url));
// The same address each time, so the browser keeps what it downloaded. A second copy of the app gets another one.
const here = await serve({ port: 8791, dir }).catch(() => serve({ dir }));
serveStdio(() => connector({ ...here, trial: true }));
