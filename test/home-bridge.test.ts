import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SHOW } from '../src/private/page.ts';
// @ts-expect-error plain JavaScript
import { folderWords, nameFolders } from '../dashboard/floor.js';

test('the Home screen can be shown by name, and nothing else new can', () => {
  assert.ok(SHOW.test('tab:home'));
  for (const bad of ['tab:homes', 'home', 'tab:home&x', 'tab:']) assert.ok(!SHOW.test(bad), bad);
});

test('the floor on Home is sandboxed, and is given only counts and folder names', () => {
  const part = readFileSync(new URL('../pages/approval/26-home.js', import.meta.url), 'utf8');
  assert.match(part, /sandbox: 'allow-scripts',/);
  assert.doesNotMatch(part, /'iframe', \{[^}]*src:/, 'the floor loads only after the page is drawn');
  assert.match(part, /e\.source !== view\.frame\.contentWindow/);
  assert.deepEqual([...part.matchAll(/call\('(\w+)', '([^'?]+)/g)].map(m => `${m[1]} ${m[2]}`), ['GET /floor/events', 'GET /floor/status']);
});

test('the floor uses the person\'s own folder names once the app gives them', () => {
  assert.equal(folderWords('private-1'), 'Private folder');
  nameFolders({ 'private-1': 'Client letters' });
  assert.deepEqual([folderWords('private-1'), folderWords('private-2'), folderWords('toString')], ['Client letters', 'Private folder 2', 'ToString']);
});
