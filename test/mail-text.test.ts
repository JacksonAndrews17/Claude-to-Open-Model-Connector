/** Mail is written by strangers, so its parsing must be right and must stay quick whatever it is given. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compose, decode, headerText, htmlText, line, people, tidy } from '../src/mail/text.ts';

const addresses = (h: string) => people(h).map(p => p.address);

test('address lists with quoted commas and odd spacing', () => {
  assert.deepEqual(people('"Ruiz, Ana (Legal)" <Ana@Example.com>, sam@example.com,'), [{ name: 'Ruiz, Ana (Legal)', address: 'ana@example.com' }, { name: '', address: 'sam@example.com' }]);
  assert.deepEqual(people('"Ana \\"The, Boss\\"" <a@x.test>')[0], { name: 'Ana The, Boss', address: 'a@x.test' });
  assert.deepEqual(addresses('<a@x.test>,  Bo <b@x.test> , "c@y.test" <c@x.test>'), ['a@x.test', 'b@x.test', 'c@x.test']);
  assert.deepEqual(addresses(''), []);
  assert.deepEqual(addresses('=?utf-8?q?Ruiz=2C_Ana?= <a@x.test>'), ['a@x.test'], 'an encoded comma invents nobody');
});

test('encoded words and charsets', () => {
  assert.equal(headerText('=?UTF-8?B?Wm/Dqw==?= =?utf-8?Q?_Dub=C3=A9?='), 'Zoë Dubé');
  assert.equal(headerText('=?iso-8859-1*en?q?Jos=E9?= ok'), 'José ok');
  assert.equal(headerText('=?no-such-set?q?caf=E9?='), 'café');
  assert.equal(headerText('=?utf-8?x?abc?='), '=?utf-8?x?abc?=');
  assert.equal(decode(Buffer.from([0x93, 0x68, 0x69, 0x94]), 'windows-1252'), '“hi”');
  assert.equal(decode(Buffer.from('héllo'), 'iso-8859-1'), 'héllo', 'valid UTF-8 wins over a wrong label');
  assert.equal(decode(Buffer.from([0xe9]), 'nonsense'), 'é');
});

test('HTML becomes plain text', () => {
  const html = '<!DOCTYPE html><html><head><title>T</title><style>p{color:red}</style></head><body><p>Fish &amp; chips &pound;5 &#128512; &#x41; &unknown;</p><SCRIPT type="x">steal("a<b")</SCRIPT><!-- hidden --><div>two<br/>lines</div><table><tr><td>a</td><td>b</td></tr></table>1 < 2</body></html>';
  assert.equal(htmlText(html), 'Fish & chips £5 😀 A &unknown;\ntwo\nlines\na | b\n1 < 2');
  assert.equal(htmlText('ok<script>never closed'), 'ok');
  assert.equal(htmlText('ok<style>never closed'), 'ok');
  assert.equal(htmlText('ok <!-- never closed'), 'ok');
  assert.equal(htmlText('ok <a href="never closed'), 'ok');
  assert.equal(htmlText('a &#9999999; b'), 'a \ufffd b');
  assert.equal(htmlText('<svg/>kept'), 'kept');
});

test('a letter that grows when lowercased does not shift what is read as a tag', () => {
  assert.equal(htmlText(`${'İ'.repeat(12)}<script>steal()</script><p>after</p>`), `${'İ'.repeat(12)}\nafter`);
});

test('invisible characters are removed', () => {
  assert.equal(tidy('Pri\u200bya\u00ad\u2060 \u202eRag\u0000hu\r\n\r\n\r\n\r\nx\t  y  '), 'Priya Raghu\n\nx y');
  assert.equal(line('a\r\nb\u200b   c\n'), 'a b c');
  assert.deepEqual(people('A\u200bna <a\u200dna@x.test>'), [{ name: 'Ana', address: 'ana@x.test' }]);
});

test('a message is laid out with its headers', () => {
  const head = { id: '1', at: Date.parse('2027-01-02T03:04:05Z'), from: [{ name: 'Ana', address: 'a@x.test' }], to: [{ name: '', address: 'b@x.test' }], cc: [], bcc: [], subject: '' };
  assert.equal(compose(head), 'From: Ana <a@x.test>\nTo: b@x.test\nDate: 2 January 2027 at 03:04 UTC\nSubject: (none)');
  assert.match(compose(head, ''), /This message has no text/);
});

// Time that grows with the square of the length would take hours here, so a slow computer doesn't matter.
const ONE_MB = 1024 * 1024;
const fill = (s: string) => s.repeat(Math.ceil(ONE_MB / s.length));
const AWKWARD = ['<', '<a', '<a ', '<!', '<!--', '<script>', '<script></script>', '<p>', '</', '&', '&#', '&#x110000;', '<<<>', ' ', ' \n', '\u200b', '=?', '=?utf-8?b?', '?= ', '"', '",', '<,', '\\', ',', '\r', 'İ<b>', 'é\u0301'];

for (const [what, run] of Object.entries({ htmlText, tidy, people, headerText, line })) {
  test(`${what} stays quick on 1 MB of anything`, () => {
    for (const piece of what === 'htmlText' || what === 'tidy' ? AWKWARD : AWKWARD.slice(-14)) {
      const input = fill(piece), from = performance.now();
      run(input);
      const ms = performance.now() - from;
      assert.ok(ms < 5000, `${JSON.stringify(piece)} took ${Math.round(ms)} ms`);
    }
  });
}
