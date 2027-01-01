import assert from 'node:assert/strict';
import { test } from 'node:test';
import { burn } from '@kenjiuno/msgreader/lib/Burner.js';
import { extractAll } from '../src/core/extract.ts';
import { eml, htmlText, mailText, msg } from '../src/core/email.ts';

// Everyone and everything here is invented.
const mime = (...lines: string[]) => Buffer.from(lines.join('\r\n'), 'latin1');
const b64 = (s: string) => Buffer.from(s).toString('base64');

test('encoded headers, quoted-printable Windows-1252 body and the sender\'s own clock', async () => {
  const text = await eml(mime(
    `From: =?utf-8?B?${b64('Zoë Example')}?= <zoe@example.com>`,
    'To: "Sample, Sam" <sam@example.com>, ann@example.com',
    'Cc: Team: bo@example.com, cy@example.com;',
    'Bcc: Di Example <di@example.com>',
    'Subject: =?iso-8859-1?Q?Caf=E9_plans?=',
    'Date: Tue, 5 Mar 2024 09:07:11 +0530 (IST)',
    'Content-Type: text/plain; charset=windows-1252',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'It=92s =93soon=94 =96 =8010 each, and a long li=',
    'ne.',
    '> quoted reply kept',
  ));
  assert.equal(text, [
    'From: Zoë Example <zoe@example.com>',
    'To: "Sample, Sam" <sam@example.com>, ann@example.com',
    'Cc: Team: bo@example.com, cy@example.com;',
    'Bcc: Di Example <di@example.com>',
    'Date: 2024-03-05 09:07 +0530',
    'Subject: Café plans',
    '',
    'It’s “soon” – €10 each, and a long line.',
    '> quoted reply kept',
  ].join('\n'));
});

test('dates that cannot be read are kept as written, and GMT is an offset', async () => {
  assert.match(await eml(mime('Date: next Tuesday', 'Subject: x', '', 'hi')), /^Date: next Tuesday$/m);
  assert.match(await eml(mime('Date: 5 Mar 24 23:59 GMT', 'Subject: x', '', 'hi')), /^Date: 2024-03-05 23:59 \+0000$/m);
});

test('alternative takes the plain text; HTML alone and an empty plain part use the HTML', async () => {
  const both = (plain: string) => mime(
    'Subject: Two ways', 'Content-Type: multipart/alternative; boundary=b', '',
    '--b', 'Content-Type: text/plain', '', plain,
    '--b', 'Content-Type: text/html', '', '<p>From the <b>HTML</b></p>', '--b--', '');
  assert.equal(await eml(both('From the plain part')), 'Subject: Two ways\n\nFrom the plain part');
  assert.equal(await eml(both('   ')), 'Subject: Two ways\n\nFrom the HTML');
  assert.equal(await eml(mime('Subject: h', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    b64('<html><head><style>p{}</style></head><body><p>Na&iuml;ve</p></body></html>'))), 'Subject: h\n\nNaïve');
});

test('attachments are named, pictures shown in the body are not, attached mail stays apart', async () => {
  const text = await eml(mime(
    'Subject: Files', 'Content-Type: multipart/mixed; boundary=m', '',
    '--m', 'Content-Type: multipart/related; boundary=r', '',
    '--r', 'Content-Type: text/html', '', '<p>See attached <img src="cid:logo@example.com"></p>',
    '--r', 'Content-Type: image/png', 'Content-ID: <logo@example.com>', 'Content-Disposition: inline; filename=logo.png', 'Content-Transfer-Encoding: base64', '', 'aGk=',
    '--r--',
    '--m', 'Content-Type: image/png', 'Content-ID: <p@example.com>', 'Content-Disposition: attachment; filename=photo.png', '', 'x',
    '--m', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="=?utf-8?Q?r=C3=A9sum=C3=A9.pdf?="', '', 'x',
    '--m', 'Content-Type: message/rfc822', '', 'From: old@example.com', 'Subject: Earlier note', '', 'Secret inner words',
    '--m--', ''));
  assert.equal(text, [
    'Subject: Files', '', 'See attached',
    '[Attachment not read: photo.png]',
    '[Attachment not read: résumé.pdf]',
    '[Attachment not read: Earlier note.eml]',
  ].join('\n'));
});

test('junk is refused and an empty message is empty', async () => {
  for (const junk of ['just some words\nand more', 'Shopping: eggs\n\nmilk', '', '\x00\x01\x02\xff']) {
    await assert.rejects(eml(Buffer.from(junk, 'latin1')), Error);
    assert.throws(() => msg(Buffer.from(junk, 'latin1')), Error);
  }
  assert.equal(await eml(mime('From: a@example.com', 'To: b@example.com', '', '')), '');
});

test('a header cannot add lines', () => {
  assert.equal(mailText({ subject: 'a\r\nFrom: fake@example.com', attachments: ['x\ny'] }),
    'Subject: a From: fake@example.com\n\n[Attachment not read: x y]');
});

test('HTML to text', () => {
  assert.equal(htmlText(`<!DOCTYPE html><head><title>t</title></head><!-- no --><script>var a = "<p>";</script>
    <div title="a>b">Total:&nbsp;&pound;5 &ndash; &#8364;6 &#x41; &#x110000; &#0; &bogus; AT&T</div>


    <br><br><br><table><tr><td></td><td>Tea</td><td>&eacute;2</td></tr></table>
    <ul><li><p>one</p></li><li>two</li></ul>if a < b`),
    'Total: £5 – €6 A \ufffd \ufffd &bogus; AT&T\n\nTea | é2\n- one\n- two\nif a < b');
  assert.equal(htmlText('<a href="https://example.com/x">here</a>, <a href="https://www.example.com/">example.com</a>, ' +
    '<a href=mailto:a@example.com>a@example.com</a>, <a href="javascript:alert(1)">no</a>'),
    'here (https://example.com/x), example.com, a@example.com, no');
  assert.equal(htmlText('<head><p>never closed'), 'never closed');
});

test('hostile HTML is handled in linear time', { timeout: 10_000 }, () => {
  const n = 3 * 1024 * 1024;
  for (const unit of ['<', '<a ', '<a b="', '<!--', '<!', '</', '<script>', '<style', '<head>', '<a href="x">', '<td>y', '&', '&#', ' \n', '<br> ', '<a href=', '<x b= ']) {
    const start = Date.now();
    htmlText(unit.repeat(Math.ceil(n / unit.length)));
    assert.ok(Date.now() - start < 3000, `slow on ${JSON.stringify(unit)}`);
  }
});

// ---------- .msg ----------

// A .msg is an OLE compound file of property streams. msgreader can write one.
type Value = string | number | boolean | Date | Uint8Array;
interface Store { props: Record<string, Value>; to?: Store[]; files?: Store[]; inner?: Store }

function compound(top: Store, ansi = false): Uint8Array {
  const entries: Parameters<typeof burn>[0] = [{ name: 'Root Entry', type: 5, children: [], length: 0 }];
  const add = (parent: number, name: string, data?: Uint8Array) => {
    entries[parent]!.children!.push(entries.length);
    // The writer copies a view's whole backing store, and Buffers share one.
    const own = data && new Uint8Array(data);
    entries.push(own ? { name, type: 2, length: own.length, binaryProvider: () => own } : { name, type: 1, length: 0, children: [] });
    return entries.length - 1;
  };
  const fill = (at: number, s: Store, header: number) => {
    const fixed: Buffer[] = [Buffer.alloc(header)];
    for (const [tag, v] of Object.entries(s.props)) {
      if (typeof v === 'string' || v instanceof Uint8Array) {
        const type = v instanceof Uint8Array ? '0102' : ansi ? '001E' : '001F';
        add(at, `__substg1.0_${tag}${type}`, typeof v !== 'string' ? v : Buffer.from(v, ansi ? 'latin1' : 'utf16le'));
        continue;
      }
      const row = Buffer.alloc(16);
      row.writeUInt32LE(parseInt(tag + (v instanceof Date ? '0040' : typeof v === 'boolean' ? '000B' : '0003'), 16), 0);
      if (v instanceof Date) row.writeBigUInt64LE(BigInt(v.getTime()) * 10_000n + 116444736000000000n, 8);
      else row.writeUInt32LE(Number(v), 8);
      fixed.push(row);
    }
    add(at, '__properties_version1.0', Buffer.concat(fixed));
    s.to?.forEach((r, i) => fill(add(at, `__recip_version1.0_#0000000${i}`), r, 8));
    s.files?.forEach((f, i) => fill(add(at, `__attach_version1.0_#0000000${i}`), f, 8));
    if (s.inner) fill(add(at, '__substg1.0_3701000D'), s.inner, 24);
  };
  fill(0, top, 32);
  return burn(entries);
}

const note = { '001A': 'IPM.Note' };

test('Outlook message: people, time, body and attachments', () => {
  const exchange = '/O=EXAMPLE/OU=GROUP/CN=RECIPIENTS/CN=ANN';
  const text = msg(compound({
    props: {
      ...note, '0037': 'Quarterly ünits', '0C1A': 'Ann Example', '0C1E': 'EX', '0C1F': exchange, '5D01': 'ann@example.com',
      '0039': new Date('2024-03-05T09:07:00Z'), '1000': 'Numbers attached.\r\nCall 01632 960000.',
    },
    to: [
      { props: { '3001': 'Bo Example', '3002': 'SMTP', '3003': 'bo@example.com', '0C15': 1 } },
      { props: { '3001': 'Cy Example', '3002': 'EX', '3003': exchange, '0C15': 2 } },
      { props: { '3001': 'Di', '39FE': 'di@example.com', '0C15': 3 } },
    ],
    files: [
      { props: { '3707': 'figures.xlsx' } },
      { props: { '3707': 'sig.png', '3712': 'sig@x', '7FFE': true } },
      { props: { '3001': 'Earlier note' }, inner: { props: { ...note, '0037': 'Earlier note', '1000': 'inner words' } } },
    ],
  }));
  assert.equal(text, [
    'From: Ann Example <ann@example.com>',
    'To: Bo Example <bo@example.com>',
    'Cc: Cy Example',
    'Bcc: Di <di@example.com>',
    'Date: 2024-03-05 09:07 UTC',
    'Subject: Quarterly ünits',
    '',
    'Numbers attached.\nCall 01632 960000.',
    '[Attachment not read: figures.xlsx]',
    '[Attachment not read: Earlier note]',
  ].join('\n'));
});

const rtfProperty = (rtf: string) => {
  const head = Buffer.alloc(16);
  head.writeUInt32LE(rtf.length + 12, 0);
  head.writeUInt32LE(rtf.length, 4);
  head.write('MELA', 8);
  return Buffer.concat([head, Buffer.from(rtf, 'latin1')]);
};

test('Outlook message: HTML bytes, code pages and RTF', () => {
  const html = Buffer.from('<p>Price \x96 \x805</p>', 'latin1');
  assert.equal(msg(compound({ props: { ...note, '1013': html, '3FDE': 1252 } })), 'Price – €5');
  assert.equal(msg(compound({ props: { ...note, '1000': '\xcf\xf0\xe8\xe2\xe5\xf2', '3FFD': 1251 } }, true)), 'Привет');
  assert.equal(msg(compound({ props: { ...note, '0037': 'It\x92s' } }, true)), 'Subject: It’s');
  assert.equal(msg(compound({ props: { ...note, '0037': '\x93\xfa\x96\x7b', '3FF1': 1041 } }, true)), 'Subject: 日本');
  const plain = '{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}{\\*\\generator X;}\\f0 It\\\'92s \\u8364?5\\par Bye\\par}';
  assert.equal(msg(compound({ props: { ...note, '1009': rtfProperty(plain) } })), 'It’s €5\nBye');
  const wrapped = '{\\rtf1\\ansi\\fromhtml1 {\\*\\htmltag64 <p>}\\htmlrtf {\\b \\htmlrtf0 Hello {\\*\\htmltag84 <b>}there{\\*\\htmltag92 </b>}\\htmlrtf }\\par\\htmlrtf0 {\\*\\htmltag72 </p>}}';
  assert.equal(msg(compound({ props: { ...note, '1009': rtfProperty(wrapped) } })), 'Hello there');
});

test('Outlook message: nothing to read is empty, and an OLE file that is not mail is refused', () => {
  assert.equal(msg(compound({ props: { ...note, '0C1A': 'Ann Example' } })), '');
  assert.throws(() => msg(compound({ props: {} })), /not an Outlook message/);
  assert.throws(() => msg(compound({ props: { ...note, '0037': 'cut' } }).subarray(0, 700)), Error);
});

test('both kinds read inside the locked-down process', async () => {
  const mail = await extractAll(mime('From: ann@example.com', 'Subject: Keys', '', 'Under the mat.'), { kind: 'eml' });
  assert.deepEqual(mail, { text: 'From: ann@example.com\nSubject: Keys\n\nUnder the mat.' });
  const rtf = compound({ props: { ...note, '0037': 'Keys', '1009': rtfProperty('{\\rtf1\\ansi Under the mat.}') } });
  assert.deepEqual(await extractAll(rtf, { kind: 'msg' }), { text: 'Subject: Keys\n\nUnder the mat.' });
});
