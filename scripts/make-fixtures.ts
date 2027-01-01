/** Writes the invented contracts to fixtures/, or to the folder named after the command. Same output every run. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeContracts } from '../src/fake-model/contracts.ts';

const root = process.argv[2] ?? join(import.meta.dirname, '..', 'fixtures');
mkdirSync(join(root, 'contracts'), { recursive: true });
const contracts = makeContracts();
for (const c of contracts) writeFileSync(join(root, 'contracts', `${c.name}.md`), c.text);
const expected = Object.fromEntries(contracts.map(c => [`${c.name}.md`, c.expected]));
writeFileSync(join(root, 'contracts-expected.json'), JSON.stringify(expected, null, 2) + '\n');
