/**
 * The card Claude can show in the chat (an MCP App). It opens the page, sees when the person has sent their lines, and
 * lets them carry on with one tap. It never gets the document or the lines: page_status only says whether something
 * was sent. Where a chat shows no cards, the link in Claude's message does the same.
 */
export const CARD_URI = 'ui://halfdoor/ask', CARD_MIME = 'text/html;profile=mcp-app';

const CSS = `:root{color-scheme:light dark;--ink:var(--color-text-primary,light-dark(#12222c,#eef4f7));--soft:var(--color-text-secondary,light-dark(#4a5b66,#a9bac4))}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:transparent;color:var(--ink);font:16px/1.45 var(--font-sans,system-ui,sans-serif)}#card{padding:16px;display:grid;gap:10px}
h1{margin:0;font-size:18px;line-height:1.3;font-weight:600;overflow-wrap:anywhere}p{margin:0}.soft{font-size:14px;color:var(--soft)}#acts{display:flex;flex-wrap:wrap;gap:8px}
button{font:600 16px/1.2 var(--font-sans,system-ui,sans-serif);min-height:44px;padding:10px 18px;border-radius:10px;border:1px solid var(--color-border-primary,light-dark(#12222c66,#eef4f766));background:transparent;color:var(--ink);cursor:pointer}
button.main{background:light-dark(#1d6f94,#8fd0ee);border-color:light-dark(#1d6f94,#8fd0ee);color:light-dark(#fff,#0b171e)}button:disabled{opacity:.55;cursor:default}:focus-visible{outline:3px solid light-dark(#1d6f94,#8fd0ee);outline-offset:2px}
button.link{all:unset;cursor:pointer;color:light-dark(#1d6f94,#8fd0ee);text-decoration:underline;padding:4px 0}button.link:focus-visible{outline:3px solid light-dark(#1d6f94,#8fd0ee);outline-offset:2px}
@media (max-width:420px){#acts button{flex:1 1 100%}}`;

/** Runs in the card. Written as plain browser code, because the card is one file that loads nothing. */
function run(trial: boolean) {
  const at = (id: string) => document.getElementById(id)!, open = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>();
  let n = 0, info: { link: string; code: string; session: string } | undefined, can: any = {}, state = 'waiting', opened = false, asked = false, blind = false, timer = 0, busy = false, since = Date.now();
  const post = (m: object) => parent.postMessage({ jsonrpc: '2.0', ...m }, '*');
  const ask = (method: string, params: object) => new Promise<any>((yes, no) => { open.set(++n, { yes, no }); post({ id: n, method, params }) });
  const dress = (c: any) => {
    if (c?.theme) document.documentElement.dataset.theme = c.theme;
    for (const [k, v] of Object.entries(c?.styles?.variables ?? {})) if (/^--[\w-]+$/.test(k) && typeof v === 'string') document.documentElement.style.setProperty(k, v);
  };
  const say = (t: string) => { at('note').textContent = t; at('note').hidden = !t };
  function draw() {
    const ready = state === 'sent', gone = state === 'expired';
    at('title').textContent = asked ? 'Claude is reading your lines' : ready ? 'Your lines are ready for Claude' : gone ? 'This link has run out' : opened ? 'Waiting for you to send your lines' : 'Open your document in Halfdoor';
    at('line').textContent = asked ? 'Keep the Halfdoor page open to put the real names back later.' : ready ? 'Press Continue and Claude works out the answer.' : gone ? 'Ask Claude again for a new one.' : opened ? 'Check them on the Halfdoor page and press Send to Claude. Then come back here.' : 'It opens in your browser and isn\'t uploaded. You see what Claude gets before you send it.';
    at('code').textContent = info && !ready && !gone && !asked ? `The page should show the code ${info.code}.` : ''; at('code').hidden = !at('code').textContent;
    const go = at('go'), page = at('page');
    go.hidden = gone || asked || !(ready || (opened && blind)) || !can.message; page.hidden = gone || asked || ready || !info || !can.openLinks;
    at('more').hidden = !can.openLinks;
    page.textContent = opened ? 'Open the page again' : 'Open Halfdoor'; page.className = opened ? '' : 'main';
  }
  async function look() {
    clearTimeout(timer);
    if (!info || busy || document.hidden || asked || state === 'expired') return;
    busy = true;
    try {
      const r = await ask('tools/call', { name: 'page_status', arguments: { id: info.session.split('.')[0] } });
      if (r.isError) throw new Error('refused');
      const was = state; state = (r.structuredContent ?? JSON.parse(r.content[0].text)).status; blind = false;
      if (was !== state) draw();
    } catch { blind = true; draw() }
    busy = false;
    // Without news the person still has a Continue button once they have opened the page.
    timer = window.setTimeout(look, blind || Date.now() - since > 300_000 ? 15_000 : 3000);
  }
  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== parent || m?.jsonrpc !== '2.0') return;
    if (m.method === undefined) { const w = open.get(m.id); open.delete(m.id); return m.error ? w?.no(new Error(m.error.message)) : w?.yes(m.result) }
    if (m.id !== undefined) return post(m.method === 'ping' || m.method === 'ui/resource-teardown' ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: 'Not supported' } });
    if (m.method === 'ui/notifications/host-context-changed') dress(m.params);
    if (m.method === 'ui/notifications/tool-result') { const r = m.params?.structuredContent; if (typeof r?.link === 'string' && typeof r.session === 'string') { info = r; draw(); void look() } }
  });
  at('page').onclick = async () => { try { const r = await ask('ui/open-link', { url: info!.link }); if (r?.isError) throw new Error('refused'); opened = true; since = Date.now(); say(''); draw(); void look() } catch { say('The page didn\'t open. Use the link in Claude\'s message.') } };
  at('app').onclick = async () => { try { const r = await ask('ui/open-link', { url: 'https://halfdoor.app' }); if (r?.isError) throw new Error('refused') } catch { say('The page didn\'t open. The app is at halfdoor.app.') } };
  at('go').onclick = async () => {
    (at('go') as HTMLButtonElement).disabled = true;
    try { const r = await ask('ui/message', { role: 'user', content: [{ type: 'text', text: 'I\'ve sent the lines from my document. Please collect them and answer.' }] }); if (r?.isError) throw new Error('refused'); asked = true; say(''); draw() } catch { say('That didn\'t send. Type to Claude: "It\'s sent."') }
    (at('go') as HTMLButtonElement).disabled = false;
  };
  document.addEventListener('visibilitychange', () => void look());
  void ask('ui/initialize', { appInfo: { name: 'Halfdoor', version: '1' }, appCapabilities: { availableDisplayModes: ['inline'] }, protocolVersion: '2026-01-26' }).then(r => {
    can = r.hostCapabilities ?? {}; dress(r.hostContext); post({ method: 'ui/notifications/initialized' });
    new ResizeObserver(() => post({ method: 'ui/notifications/size-changed', params: { height: Math.ceil(at('card').getBoundingClientRect().height) } })).observe(at('card'));
    draw(); void look();
  }, () => {});
  if (trial) void (async () => {
    // Claude's documentation doesn't say whether a card may run the small models. This finds out, and is only in the trial.
    const wasm = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => 'yes', () => 'no');
    const worker = await new Promise<string>(yes => { try { const w = new Worker(URL.createObjectURL(new Blob(['postMessage(1)']))); w.onmessage = () => yes('yes'); w.onerror = () => yes('no'); setTimeout(() => yes('no'), 3000) } catch { yes('no') } });
    let keeps = 'yes'; try { localStorage.setItem('x', '1'); await caches.keys() } catch { keeps = 'no' }
    at('trial').hidden = false; at('trial').textContent = `Trial check, for the makers: models ${wasm}, worker ${worker}, storage ${keeps}, several cores ${self.crossOriginIsolated ? 'yes' : 'no'}.`;
  })();
}

export const card = (trial = false): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Halfdoor</title><style>${CSS}</style></head>
<body><main id="card"><h1 id="title" role="status">Getting your link</h1><p id="line"></p><p id="code" class="soft" hidden></p><div id="acts"><button id="go" class="main" type="button" hidden>Continue</button><button id="page" class="main" type="button" hidden>Open Halfdoor</button></div><p id="note" class="soft" role="status" hidden></p><p id="more" class="soft" hidden>Whole folders, mail or health documents? <button id="app" class="link" type="button">Get Halfdoor for your computer</button></p><p id="trial" class="soft" hidden></p></main>
<script>const __name=f=>f;(${run.toString()})(${trial})</script></body></html>`;
