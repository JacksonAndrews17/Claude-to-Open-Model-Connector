/** Mailboxes end to end against stand-ins for Google and Microsoft: nothing read without the person, and nothing leaked. */
import assert from 'node:assert/strict';
import { existsSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Find, Steps } from '../src/contract/index.ts';
import { editConfig } from '../src/core/config.ts';
import { storedDir } from '../src/core/home.ts';
import { createGuide } from '../src/guide/guide.ts';
import type { GuideState } from '../src/guide/guide.ts';
import { changeFollow, changeLimit } from '../src/private/agreed.ts';
import { startPage } from '../src/private/page.ts';
import { BART, blindModel, code, FOLDERS, jobFor, me, OWNER, PRIYA, room, SEUN, until, yes } from './fake-mail.ts';
import type { Room } from './fake-mail.ts';
import { call, signIn } from './private-helpers.ts';

const BOTH = ['google', 'microsoft'] as const;
const PRIVATE = [OWNER, PRIYA[0], PRIYA[1], 'Raghunathan', BART[1], 'Bartholomew', SEUN[1], 'Adebayo', 'Pelican budget', 'Marmalade appointment'];
const reads = (r: Room) => r.fake.seen.filter(s => /\/messages/.test(s.path));

for (const provider of BOTH) {
  test(`${provider}: nothing is read until the person chooses, and only approved text reaches Claude`, async t => {
    const r = await room(t, { model: blindModel(u => `Summary. ${u.split('\n').filter(l => /^(From|To|Cc):/.test(l)).join(' | ')} walrus`) });
    await r.connect(provider);
    assert.deepEqual([(await r.status()).ready, (await r.status()).not_ready_reason], [false, 'needs_confirmation']);
    await assert.rejects(r.core.startJob(me, jobFor()), code('needs_confirmation'));
    assert.throws(() => r.mail.choose('mail-1', { folders: r.folders(provider, 'inbox') }), code('needs_confirmation'));
    assert.equal(reads(r).length, 0);
    const folders = await r.mail.folders('mail-1');
    assert.ok(folders.some(f => f.id === FOLDERS[provider].projects), 'folders and child folders are offered');
    r.choose(provider, { days: 5 });

    const listed = await r.core.listSources(me);
    assert.deepEqual([listed.sources[0]!.kind, listed.sources[0]!.mode, listed.sources[0]!.files, listed.sources[0]!.names], ['mail', 'private', 2, undefined]);
    const { job_id, units } = await r.core.startJob(me, jobFor());
    assert.equal(units, 2);
    await until(() => r.items().length === 2);
    assert.deepEqual((await r.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 })).results, []);
    assert.deepEqual(r.holding(['walrus', 'narwhal']), [], 'nothing of a message is on disk while it waits');
    assert.ok(r.model.requests.some(q => JSON.stringify(q).includes('walrus figures')), 'the local model gets the text');
    assert.ok(!JSON.stringify(r.model.requests).includes('ATTACHMENT-CONTENT'));

    const items = r.items();
    assert.deepEqual(items.map(i => i.sender).sort(), [`${SEUN[0]} <${SEUN[1]}>`, `${PRIYA[0]} <${PRIYA[1]}>`], 'the person sees who wrote');
    for (const name of [PRIYA[0], 'Priyanka', 'Raghunathan', PRIYA[1], 'Bartholomew', BART[1], 'Adebayo', SEUN[1], OWNER, 'Jo Tester']) {
      assert.ok(!items.some(i => i.text.includes(name)), `${name} is hidden though the model found nothing`);
    }
    r.core.desk.approve(items.map(i => ({ key: i.key, hash: i.hash })));
    const done = await r.core.checkJob(me, { job_id, after: 0, wait_seconds: 5 });
    assert.deepEqual([done.status, done.results.length], ['done', 2]);
    assert.match(JSON.stringify(done.results), /walrus/);
    assert.deepEqual(r.holding([...PRIVATE, ...r.fake.secrets], ['config.json', 'confirmed.json']), []);
    const out = JSON.stringify([listed, done]);
    for (const w of [...PRIVATE, ...r.fake.secrets]) assert.ok(!out.includes(w), w);
    assert.deepEqual(r.fake.complaints, []);
    assert.deepEqual(r.fake.seen.filter(s => s.method !== 'GET' && !/\/(token|revoke)$/.test(s.path)), []);
  });

  test(`${provider}: days, most, only and never decide what is read`, async t => {
    const r = await room(t);
    r.fake.options.pageSize = 1;
    await r.ready(provider);
    const chosen = async (change: Parameters<typeof r.choose>[1]) => {
      r.choose(provider, { days: 30, most: 100, only: [], never: [], ...change });
      return (await r.subjects()).map(s => s.split(' ')[0]);
    };
    assert.deepEqual(await chosen({}), ['Pelican', 'Marmalade', 'Weekly']);
    assert.deepEqual(await chosen({ days: 5 }), ['Pelican', 'Marmalade']);
    assert.deepEqual(await chosen({ days: 90, most: 1 }), ['Pelican']);
    assert.deepEqual(await chosen({ folders: r.folders(provider, 'inbox', 'starred', 'sent') }), ['Pelican', 'Turnip', 'Marmalade', 'Weekly'], 'newest first, once each');
    assert.deepEqual(await chosen({ folders: r.folders(provider, 'projects', 'sent'), most: 1 }), ['Turnip'], 'most counts across folders');
    assert.deepEqual(await chosen({ only: ['ACME.example.com'] }), ['Pelican']);
    assert.deepEqual(await chosen({ only: [BART[1]] }), ['Pelican'], 'a copy counts');
    assert.deepEqual(await chosen({ never: ['PRIYANKA@Acme.Example.com'] }), ['Marmalade', 'Weekly']);
    assert.deepEqual(await chosen({ never: [BART[1]] }), ['Marmalade', 'Weekly']);
    assert.deepEqual(await chosen({ never: ['Example.com'] }), ['Marmalade'], 'a domain takes its subdomains');
    assert.deepEqual(await chosen({ never: ['cme.example.com', 'letters.example.co'] }), ['Pelican', 'Marmalade', 'Weekly']);
    assert.deepEqual(await chosen({ only: [PRIYA[1]], never: [BART[1]] }), [], 'never wins');
  });

  test(`${provider}: details only never asks for the text`, async t => {
    const r = await room(t);
    await r.ready(provider, {}, { read: 'details' });
    const texts = await r.texts();
    assert.equal(texts.length, 3);
    assert.ok(!texts.join().includes('walrus'));
    assert.ok(!reads(r).some(s => s.query.get('format') === 'full' || s.query.get('$select') === 'body' || s.query.has('q')));
    assert.throws(() => r.mail.choose('mail-1', { read: 'full' }, yes), code('bad_input'));
  });
}

test('Gmail addresses written in older ways still count for never', async t => {
  const r = await room(t), [m] = r.fake.mail.google;
  await r.ready('google');
  const crowd = Array.from({ length: 1500 }, (_, i) => `person${i}@crowd.test`).join(', ');
  const ways: Record<string, string> = {
    'with a comment after it': 'seun@clinic.test (Oluwaseun Adebayo)',
    'in a group': 'Clinic: seun@clinic.test;',
    'late in a long list of recipients': `${crowd}, seun@clinic.test`,
  };
  const read: string[] = [];
  for (const [way, to] of Object.entries(ways)) {
    m!.raw = { From: 'a@ok.test', To: to, Subject: way };
    r.choose('google', { never: [SEUN[1]] });
    r.clock.ahead += 61_000;
    if ((await r.subjects()).includes(way)) read.push(way);
  }
  assert.deepEqual(read, [], 'read although the person said never');
});

test('subjects are shown only if the person shows file names, and addresses in them stay hidden', async t => {
  const r = await room(t);
  await r.ready('google');
  assert.equal((await r.status()).names, undefined);
  assert.throws(() => r.core.levels.changePrivacy('mail-1', { folder_name: 'shown' }, yes), code('bad_input'));
  r.core.levels.changePrivacy('mail-1', { file_names: 'shown' }, yes);
  const s = await r.status();
  assert.match(s.names!.join(), /Pelican budget.*Marmalade/);
  assert.ok(!JSON.stringify(s).includes('@'), 'no address gets through');
  assert.ok(!('folder_name' in s));
});

test('bypass and open mode are refused for a mailbox', async t => {
  const r = await room(t);
  await r.ready('google');
  assert.throws(() => r.core.levels.change('mail-1', 'bypass', { confirm: true }), code('bad_input'));
  assert.throws(() => r.core.levels.setMode('mail-1', 'open', yes), code('bad_input'));
});

test('editing the settings file never widens what is read', async t => {
  const r = await room(t);
  await r.ready('google', { days: 5, never: [SEUN[1]], only: [PRIYA[1]] });
  const good = r.config(), before = reads(r).length;
  const edits: Record<string, (s: any) => void> = {
    days: s => { s.mail.days = 3650 }, most: s => { s.mail.most = 500 }, folder: s => { s.mail.folders.push({ id: 'SENT', name: 'Sent' }) },
    never: s => { s.mail.never = [] }, only: s => { s.mail.only = [] }, address: s => { s.mail.address = 'other@mailbox.test'; s.path = 'mail:google:other@mailbox.test' },
    provider: s => { s.mail.provider = 'microsoft'; s.path = `mail:microsoft:${OWNER}` },
  };
  for (const [what, change] of Object.entries(edits)) {
    r.edit((_, all) => Object.assign(all, structuredClone(good)));
    r.edit(change);
    assert.equal((await r.status()).ready, false, what);
    await assert.rejects(r.core.startJob(me, jobFor()), (e: any) => ['needs_confirmation', 'sign_in_needed'].includes(e.code), what);
  }
  assert.equal(reads(r).length, before);
  r.edit((_, all) => Object.assign(all, structuredClone(good)));
  for (const level of ['auto', 'bypass']) {
    r.edit(s => { s.approval_level = level; s.mode = 'open'; s.privacy = { folder_name: 'shown', file_names: 'shown', hide: [], words: [] } });
    const s = await r.status();
    assert.deepEqual([s.mode, s.approval_level, s.file_names, s.folder_name], ['private', 'ask_every', 'hidden', undefined], level);
  }
  r.edit(s => { s.path = 'mail:google:someone@else.test' });
  await assert.rejects(r.status(), code('config_invalid'));
  r.edit(s => { s.path = 'mail:x'; delete s.mail });
  await assert.rejects(r.status(), code('config_invalid'));
});

test('choosing what to read does not also agree to a level or privacy that only the settings file asks for', async t => {
  const r = await room(t);
  await r.ready('google');
  r.edit(s => { s.approval_level = 'auto'; s.privacy = { file_names: 'shown', hide: [] } });
  r.mail.choose('mail-1', { days: 5 });
  assert.deepEqual([r.core.levels.of('mail-1'), r.core.levels.privacy('mail-1').file_names], ['ask_every', 'hidden']);
});

test('signing in again with another permission does not agree to what the settings file asks for', async t => {
  const r = await room(t);
  await r.ready('google');
  r.edit(s => { s.approval_level = 'auto'; s.privacy = { file_names: 'shown', hide: [] } });
  await r.connect('google', { source: 'mail-1', read: 'details' });
  assert.deepEqual([r.core.levels.of('mail-1'), r.core.levels.privacy('mail-1').file_names], ['ask_every', 'hidden']);
});

test('reading more needs confirming, reading less does not', async t => {
  const r = await room(t);
  await r.ready('google', { days: 5, most: 10, only: [PRIYA[1], SEUN[1]], never: [BART[1]] });
  const wider = [{ days: 6 }, { most: 11 }, { folders: r.folders('google', 'inbox', 'sent') }, { never: [] }, { only: [] }, { only: [PRIYA[1], SEUN[1], 'x@y.test'] }];
  for (const c of wider) assert.throws(() => r.mail.choose('mail-1', c), code('needs_confirmation'), JSON.stringify(c));
  assert.throws(() => r.mail.choose('mail-1', { folders: [] }, yes), code('bad_input'));
  for (const c of [{ days: 4 }, { most: 9 }, { only: [PRIYA[1]] }, { never: [BART[1], 'a@b.test'] }]) r.mail.choose('mail-1', c);
});

test('narrowing while a job runs stops it reading what is now left out', async t => {
  const r = await room(t, { parallel: 1, model: { ...blindModel(), delayMs: 60 } });
  await r.ready('google');
  const { job_id } = await r.core.startJob(me, jobFor());
  await until(() => r.model.requests.length > 0);
  r.mail.choose('mail-1', { never: [SEUN[1]] });
  await until(async () => (await r.core.floorStatus()).jobs[0]!.progress.queued + (await r.core.floorStatus()).jobs[0]!.progress.running === 0);
  assert.ok(!JSON.stringify(r.model.requests).includes('narwhal'), 'the excluded message never reached the model');
  assert.ok((await r.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 })).progress.failed >= 1);
});

test('people stay hidden if the person signs out while the model is answering', async t => {
  const r = await room(t, { parallel: 1, model: { ...blindModel(), delayMs: 100 } });
  await r.ready('google', { days: 2 });
  await r.core.startJob(me, jobFor());
  await until(() => r.model.requests.length > 0);
  await r.mail.signOut('mail-1');
  await until(() => r.items().length === 1);
  assert.ok(!r.items()[0]!.text.includes('Raghunathan'), 'the sender is still hidden');
});

test('only GET reaches the mail services, and the sign-in goes nowhere else', async t => {
  const r = await room(t), got: string[] = [];
  const other = createServer((req, res) => { got.push(req.headers.authorization ?? ''); res.end('{}') });
  await new Promise<void>(ok => other.listen(0, '127.0.0.1', ok));
  t.after(() => { other.close(); other.closeAllConnections() });
  const elsewhere = `http://127.0.0.1:${(other.address() as AddressInfo).port}/v1.0/me/messages`;
  await r.ready('microsoft');
  r.fake.options.pageSize = 1;
  r.fake.options.nextLink = elsewhere;
  await assert.rejects(r.subjects(), code('mail_unavailable'));
  // A redirect is not followed either.
  r.fake.fails.push({ path: /messages/, status: 302, times: 9, headers: { location: elsewhere } });
  r.clock.ahead += 61_000;
  await assert.rejects(r.subjects(), code('mail_unavailable'));
  assert.deepEqual(got, []);
});

test('a busy service is asked again, a broken one is reported', async t => {
  const r = await room(t);
  await r.ready('google');
  r.fake.fails.push({ path: /\/api\/messages$/, status: 429, times: 2, headers: { 'retry-after': '0.01' } });
  assert.equal((await r.subjects()).length, 3);
  r.clock.ahead += 61_000;
  r.fake.fails.push({ path: /\/api\//, status: 500, times: 99 });
  await assert.rejects(r.subjects(), (e: any) => e.code === 'mail_unavailable' && !e.message.includes(OWNER) && !e.message.includes('fake-'));
  r.fake.fails.length = 0;
  assert.equal((await r.subjects()).length, 3, 'a failed look is not remembered');
});

for (const provider of BOTH) {
  test(`${provider}: an expired pass is renewed once, and new refresh tokens are kept`, async t => {
    const r = await room(t);
    r.fake.options.rotate = true;
    await r.ready(provider, {}, { keep: true });
    const renewals = () => r.fake.seen.filter(s => s.path.endsWith('/token')).length - 1;
    const s = r.scope(), files = (await r.mail.list(s)).files;
    for (let n = 1; n <= 2; n++) {
      r.clock.ahead += 3_600_000;
      r.fake.expire();
      await Promise.all([...files, ...files, ...files].map(f => r.mail.read(s, f.rel)));
      assert.equal(renewals(), n);
    }
    await r.restart();
    assert.equal((await r.subjects()).length, 3, 'the newest refresh token was the one kept');
    r.clock.ahead += 61_000;
    r.fake.expire();
    assert.equal((await r.subjects()).length, 3, 'a pass refused before its time is renewed too');
  });

  test(`${provider}: access taken away gives sign_in_needed`, async t => {
    const r = await room(t);
    await r.ready(provider, {}, { keep: true });
    r.fake.revokeAll();
    assert.equal((await r.status()).not_ready_reason, 'sign_in_needed', 'what Claude is told on the first look');
    await assert.rejects(r.subjects(), code('sign_in_needed'));
    assert.equal((await r.mail.state()).boxes[0]!.signed_in, false);
    await assert.rejects(r.core.startJob(me, jobFor()), code('sign_in_needed'));
  });

  test(`${provider}: a sign-in that does not finish connects nothing`, async t => {
    const r = await room(t);
    const problem = async (o: typeof r.fake.options) => {
      Object.assign(r.fake.options, { refuse: false, untick: false, admin: false }, o);
      r.mail.connect({ provider });
      const s = await r.signedIn();
      assert.deepEqual(s.boxes, []);
      for (const w of [OWNER, ...r.fake.secrets]) assert.ok(!s.problem?.includes(w));
      return s.problem ?? '';
    };
    assert.match(await problem({ refuse: true }), /refused/);
    assert.match(await problem({ untick: true }), /did not allow/);
    assert.match(await problem({ admin: true }), /administrator/);

    Object.assign(r.fake.options, { admin: false, wrongStateFirst: true });
    // The stand-in notes an answer a moment after the app has it.
    await until(() => r.fake.callbacks.length === 3);
    r.fake.callbacks.length = 0;
    await r.connect(provider);
    await until(() => r.fake.callbacks.length >= 2);
    assert.deepEqual(r.fake.callbacks, [404, 200], 'a wrong state is ignored');
    const back = new URL(r.fake.opened.at(-1)!).searchParams.get('redirect_uri')!;
    await assert.rejects(fetch(back), 'the callback server is closed');

    r.fake.options.account = 'someone.else@mailbox.test';
    r.mail.connect({ provider, source: 'mail-1' });
    assert.match((await r.signedIn()).problem!, /different account/);
    assert.deepEqual(r.config().sources.map((s: any) => s.mail.address), [OWNER]);

    r.fake.options.away = true;
    r.mail.connect({ provider });
    await until(() => r.fake.opened.at(-1)!.includes('state='));
    const first = r.fake.opened.length;
    assert.equal(r.mail.holding(), true);
    r.mail.connect({ provider });
    await until(() => r.fake.opened.length > first);
    const [a, b] = r.fake.opened.slice(-2).map(u => new URL(u).searchParams.get('redirect_uri')!);
    await until(() => fetch(a!).then(() => false, () => true));
    r.mail.cancel();
    await until(() => fetch(b!).then(() => false, () => true));
    assert.deepEqual([(await r.mail.state()).signing_in, (await r.mail.state()).problem], [undefined, undefined]);
    assert.deepEqual(r.fake.complaints, []);
  });
}

test('the page calls need the token, and the first choice needs confirming', async t => {
  const r = await room(t), urls: string[] = [];
  await r.connect('google');
  const page = await startPage({ home: r.home, desk: r.core.desk, levels: r.core.levels, copies: r.core.copies, records: r.core.records, preview: r.core.preview, mail: r.mail, settings: r.core.settings, routes: () => [], openBrowser: u => { urls.push(u) }, stop: async () => {}, resume: async () => {} });
  t.after(() => page.close());
  const person = await signIn({ page, urls } as unknown as Parameters<typeof signIn>[0]);
  for (const [method, path] of [['GET', 'mail-folders?source=mail-1'], ['POST', 'mail-connect'], ['POST', 'mail-check-keep'], ['POST', 'mail-cancel'], ['POST', 'mail-choose'], ['POST', 'mail-signout'], ['POST', 'mail-disconnect']]) {
    assert.equal((await call(page.port, method!, `/api/${path}`, method === 'POST' ? { source: 'mail-1' } : undefined)).status, 401, path);
  }
  const change = { folders: r.folders('google', 'inbox') };
  assert.equal((await person.post('/api/mail-choose', { source: 'mail-1', change })).json.error.code, 'needs_confirmation');
  assert.equal((await person.post('/api/mail-choose', { source: 'mail-1', change, confirm: true })).status, 200);
  const state = (await person.get('/api/state')).json;
  assert.deepEqual([state.folders[0].kind, state.folders[0].warnings, state.mail.boxes[0].chosen], ['mail', [], true]);
  assert.ok(!r.fake.secrets.some(s => JSON.stringify(state).includes(s)));

  // The person can preview a message. Its people are hidden even though this model finds nobody.
  const { files } = (await person.get('/api/files?source=mail-1&find=pelican')).json;
  const preview = (await person.post('/api/preview', { source: 'mail-1', file: files[0] })).json;
  assert.equal(files.length, 1);
  assert.match(preview.text, /walrus/);
  for (const s of [OWNER, ...PRIYA, ...BART]) assert.ok(!preview.text.includes(s), s);
  assert.ok(!JSON.stringify(r.core.copies.list()).includes('mail'));
  assert.equal((await person.post('/api/mail-disconnect', { source: 'mail-1' })).status, 200);
});

test('the approval page does not wait for the key store, or touch it before someone signs in', async t => {
  let asked = 0, answer!: () => void;
  const held = new Promise<void>(ok => { answer = ok }), keys = new Map<string, Buffer>();
  const r = await room(t, { keys: { async save(key, id) { asked++; await held; keys.set(id, key); return undefined }, load: async id => keys.get(id)! } });
  const urls: string[] = [];
  const page = await startPage({ home: r.home, desk: r.core.desk, levels: r.core.levels, copies: r.core.copies, records: r.core.records, mail: r.mail, settings: r.core.settings, routes: () => [], openBrowser: u => { urls.push(u) }, stop: async () => {}, resume: async () => {} });
  t.after(() => { answer(); return page.close() });
  const person = await signIn({ page, urls } as unknown as Parameters<typeof signIn>[0]);
  const state = async () => (await person.get('/api/state')).json;
  assert.equal((await state()).mail.can_keep, undefined);
  assert.equal(asked, 0);
  const check = person.post('/api/mail-check-keep', {});
  await until(() => asked === 1);
  assert.equal((await state()).mail.can_keep, undefined, 'the page still works while the key store thinks');
  answer();
  assert.equal((await check).status, 200);
  assert.equal((await state()).mail.can_keep, true);
});

test('a mailbox is never taken for a folder inside a big one', async t => {
  const r = await room(t);
  await r.ready('google');
  const was = process.cwd();
  t.after(() => process.chdir(was));
  process.chdir('/');
  editConfig(r.home, raw => { raw.sources.push({ id: 'all', path: realpathSync.native('/'), mode: 'private', approval_level: 'ask_every', privacy: { folder_name: 'hidden', file_names: 'hidden', hide: [], words: ['gooseberry'] } } as never) });
  const box = r.core.levels.folders().find(f => f.source === 'mail-1')!;
  assert.equal(box.inside, undefined);
  assert.ok(!r.core.levels.privacy('mail-1').words.includes('gooseberry'), 'the words of a folder stay with that folder');
  r.core.levels.changeEverywhere(['pelican']);
  assert.ok(r.core.levels.privacy('mail-1').words.includes('pelican'), 'words for everywhere count for mail too');
  assert.throws(() => r.core.folders.remove('mail-1', { confirm: true }), code('bad_input'));
});

test('disconnecting ends the mailbox\'s jobs and forgets its people', async t => {
  const r = await room(t, { parallel: 1, model: { ...blindModel(), delayMs: 100 } });
  await r.ready('google');
  const { job_id } = await r.core.startJob(me, jobFor());
  await until(() => r.items().length > 0);
  await r.mail.disconnect('mail-1');
  assert.equal((await r.core.checkJob(me, { job_id, after: 0, wait_seconds: 0 })).status, 'cancelled');
  assert.equal(r.items().length, 0);
  assert.equal(r.core.desk.names('mail-1').size, 0);
});

test('words are looked for inside messages, the person picks, and a file type does not get in the way', async t => {
  const r = await room(t);
  await r.ready('google');
  const job = r.core.startJob(me, { ...jobFor(), find: { words: ['walrus'], match: 'any', look_in: 'text_and_names', file_types: ['pdf'], max_files: 200 } });
  await until(() => r.core.asks.waiting().length === 1);
  const { id } = r.core.asks.waiting()[0]!;
  await until(async () => (await r.core.asks.look(id, '')).search!.done);
  assert.equal(r.model.requests.length, 0, 'the model has read nothing');
  assert.equal(await r.core.asks.pick(id, [''], true), 1);
  assert.equal((await job).units, 1);
});

test('the setup page lists folders only, so it never writes a rule for a mailbox', async t => {
  const r = await room(t), urls: string[] = [];
  await r.ready('google');
  const server = createServer((req, res) => { if (!guide.handle(req, res)) res.writeHead(404).end() });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  const guide = createGuide({ home: r.home, core: r.core, port: () => port, userHome: r.home, apps: [], openApproval() {}, openFloor() {}, openBrowser: u => { urls.push(u) } });
  t.after(() => { guide.close(); server.close(); server.closeAllConnections() });
  guide.open();
  const { token } = (await call(port, 'POST', '/setup/api/session', { code: urls[0]!.split('#')[1] })).json as { token: string };
  const s = (await call(port, 'GET', '/setup/api/state', undefined, { 'x-lw-token': token })).json as GuideState;
  assert.deepEqual([s.folders, s.block.rules], [[], []]);
});

test('words from Gmail never go online, whatever anyone asks for', async t => {
  const r = await room(t, { model: blindModel(() => '{"items":[{"rate":"20"}]}') });
  await r.connect('google');
  r.choose('google', { days: 5 });
  const free = { level: 'allow' as const, own_addresses: true, home_network: true };
  assert.throws(() => r.core.online.setFolder('mail-1', free, true), code('unknown_source'));
  const { job_id } = await r.core.startJob(me, { ...jobFor(), instruction: undefined, output_schema: undefined, trial: undefined, steps: [{ id: 'a', title: 'A', kind: 'judge', look_up: true, instruction: 'What is the rate?', output_schema: { type: 'object', properties: { rate: { type: 'string' } } } }] } as never);
  const job = () => r.core.work.jobs().find(j => j.job_id === job_id)!;
  assert.equal(job().online, undefined, 'the app offers no choice that does nothing');
  assert.throws(() => r.core.work.goOnline(job_id, free), code('bad_input'));
  r.core.work.start(job_id);
  await until(() => job().state === 'done');
  assert.deepEqual([r.core.online.history(), r.core.online.waiting()], [[], []]);
  assert.ok(!r.model.requests.some(q => JSON.stringify(q).includes('You prepare')), 'nothing is even planned');
});

test('Outlook: lookups are off until the person chooses them, and then follow the same rules', async t => {
  const r = await room(t, { model: { answer: q => q.system.startsWith('You prepare') ? '{"searches":["current VAT rate"]}' : (blindModel(() => '{"items":[{"rate":"20"}]}').answer as (r: typeof q) => string)(q) } });
  await r.connect('microsoft'); r.choose('microsoft', { days: 5 });
  assert.equal(r.core.online.folder('mail-1').level, 'off');
  const ask = { level: 'ask_each' as const, own_addresses: false, home_network: false };
  assert.throws(() => r.core.online.setFolder('mail-1', ask, false), code('needs_confirmation'));
  await r.core.online.choose({ service: 'parallel' }, true);
  r.core.online.setFolder('mail-1', ask, true);
  const { job_id } = await r.core.startJob(me, { ...jobFor(), instruction: undefined, output_schema: undefined, trial: undefined, steps: [{ id: 'a', title: 'A', kind: 'judge', look_up: true, instruction: 'What is the rate?', output_schema: { type: 'object', properties: { rate: { type: 'string' } } } }] } as never);
  const job = () => r.core.work.jobs().find(j => j.job_id === job_id)!;
  void r.core.work.start(job_id);
  await until(() => r.core.online.waiting().length > 0);
  for (const a of r.core.online.waiting()) assert.equal(a.words, 'current VAT rate');
  await until(() => { for (const a of r.core.online.waiting()) r.core.online.answer(a.id, false); return job().state === 'done' });
  assert.deepEqual(r.core.online.history(), []);
});

test('the looser limits never reach mail: the person still picks, nothing is kept on the disk, and doubts stay here', async t => {
  const r = await room(t);
  await r.ready('google'); r.choose('google', { days: 30, most: 100, only: [], never: [] });
  changeLimit(r.home, 'picking', 'claude', true); changeLimit(r.home, 'keep_results', 'disk', true);
  const path = r.core.levels.folders().find(f => f.source === 'mail-1')!.path;
  assert.throws(() => changeFollow(r.home, 'mail-1', path, 'doubts', true), code('bad_input'));
  const waits = r.core.startJob(me, { ...jobFor(), find: Find.parse({ words: ['walrus'], look_in: 'text_and_names' }) }).catch(() => {});
  await until(() => r.core.asks.waiting().length === 1);
  r.core.asks.drop(); await waits;
  const { job_id } = await r.core.startJob(me, { source: 'mail-1', label: 'Mail', role: 'reader', split: 'per_file', steps: Steps.parse([{ id: 'a', title: 'Say who', kind: 'copy', instruction: 'Say who wrote.' }]) });
  await r.core.work.start(job_id);
  await until(() => !['to_start', 'running'].includes(r.core.work.jobs().find(j => j.job_id === job_id)!.state));
  await r.core.close();
  assert.ok(!existsSync(storedDir(r.home)));
});
