import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pieces, result } from '../service/src/details.ts';

const hide = (text: string) => result(pieces(text, { groups: new Set(['names', 'contact', 'numbers']), words: [], shown: new Set() }));

test('a relative without "my" before it is a person, also in small letters', () => {
  assert.equal(hide("please don't let mum see this, ask dad too"), "please don't let [name 1] see this, ask [name 2] too");
  for (const same of ['it was the best mum ever', 'bring a mum or a dad', 'every dad knows']) assert.equal(hide(same), same);
});
test('beds and rooms in notes are places, and a flat with 3 beds is not', () => {
  assert.equal(hide('at 03:05 rm 18 was warm, then bed 12'), 'at 03:05 [address 1] was warm, then [address 2]');
  assert.match(hide('a house with 3 bed 2 bath'), /3 bed 2 bath/);
});
test('the room of a tenant in a table is hidden, and a room without people is not', () => {
  const out = hide('| Room | Who | Rent |\n|---|---|---|\n| 1 (front, big) | Aoife Byrne | 610 |\n| 4 (box room) | Dara Quigley | 430 |\n| attic | Kacper Nowak | 400 |');
  assert.ok(!/front|box room|attic|Aoife/.test(out), out);
  const plan = '| Room | Paint | Cost |\n|---|---|---|\n| kitchen | blue | 20 |\n| hall | white | 30 |\n| attic | grey | 10 |';
  assert.equal(hide(plan), plan);
});
test('birthdays mentioned in passing are hidden, and other dates are not', () => {
  assert.match(hide('my birthday is still 2nd February, in case you forgot'), /still \[id 1\], in case/);
  const out = hide('-- bday list --\nme mar 11\njaden aug 2\n\nmeeting aug 3');
  assert.ok(!/mar 11|aug 2/.test(out), out); assert.match(out, /meeting aug 3/);
  assert.match(hide('we received 12 in March'), /12 in March/);
});
test('one letter on its own line is a signature', () => assert.equal(hide('All noted.\n\nR\n'), 'All noted.\n\n[name 1]\n'));
