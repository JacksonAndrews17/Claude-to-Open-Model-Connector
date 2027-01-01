// Original drawings: wooden peg workers at plywood benches. Every function returns an SVG string.

const PAINT = { reader: '#ffcb2e', sorter: '#dfe8ec', summarizer: '#7cc6e6', checker: '#f0ad16', redactor: '#3d4d58', coder: '#5d87c9' };
const TOOLS = {
  reader: '<circle cx="150" cy="106" r="9" fill="#cfeaf6" stroke="#12222c" stroke-width="4"/><path d="M157 112l9 7" stroke="#12222c" stroke-width="5" stroke-linecap="round"/>',
  sorter: '<g stroke="#12222c" stroke-width="2"><path fill="#1d6f94" d="M137 97h34l2 7h-38z"/><path fill="#fff" d="M135 104h38l2 7h-42z"/><path fill="#4fb0d8" d="M133 111h42l2 7h-46z"/></g>',
  summarizer: '<g fill="none" stroke="#12222c" stroke-width="3.5" stroke-linecap="round"><path d="M146 97l18 15M164 97l-18 15"/><circle cx="143" cy="115" r="4"/><circle cx="167" cy="115" r="4"/></g>',
  checker: '<path d="M144 116h24v-6h-24z" fill="#12222c"/><path d="M151 110l2-9h6l2 9z" fill="#9c713c"/><circle cx="156" cy="97" r="6" fill="#b3261e"/>',
  redactor: '<path d="M138 115h34" stroke="#12222c" stroke-width="6"/><path d="M146 107l20-10 3 6-20 9z" fill="#1d6f94" stroke="#12222c" stroke-width="2"/>',
};
const PENCIL = '<path d="M140 113l24-11 3 5-24 11-6 0z" fill="#f3b61f" stroke="#12222c" stroke-width="2"/>';
const SHEET = '<path d="M84 96h32l5 22H79z" fill="#fff" stroke="#12222c" stroke-width="2"/>';
const LINES = '<path d="M89 102h22M88 107h24M87 112h16" stroke="#7b8d98" stroke-width="2"/>';

/** A peg person standing at (x), eyes set by mood: open, down or shut. */
function peg(x, paint, mood, id) {
  const eyes = { open: '<circle cx="-7" cy="33" r="2.6"/><circle cx="7" cy="33" r="2.6"/>', down: '<circle cx="-7" cy="38" r="2.6"/><circle cx="7" cy="38" r="2.6"/>', shut: '<path d="M-11 36q4 4 8 0M3 36q4 4 8 0" fill="none" stroke="#12222c" stroke-width="2.4"/>' }[mood];
  return `<g transform="translate(${x} ${mood === 'shut' ? 8 : 0})"><clipPath id="${id}"><path d="M-22 58q22-12 44 0l9 52h-62z"/></clipPath>
<g clip-path="url(#${id})"><path d="M-40 40h80v80h-80z" fill="${paint}"/><path d="M8 40h40v80H16z" fill="#12222c" opacity=".18"/><path d="M-40 88h80v7h-80z" fill="#fff" opacity=".85"/></g>
<circle cy="32" r="23" fill="#f0cf9d"/><path d="M8 10.5A23 23 0 0 1 0 55 30 30 0 0 0 8 10.5" fill="#d3a76c"/><path d="M-23 28a23 23 0 0 1 46 0q-23-9-46 0z" fill="${paint}"/><g fill="#12222c">${eyes}</g></g>`;
}
const bench = (l, r) => `<path d="M${l + 12} 92h${r - l - 24}l12 30H${l}z" fill="#e2bd85"/><path d="M${l} 122h${r - l}v9H${l}z" fill="#9c713c"/><path d="M${l + 9} 99h${r - l - 18}M${l + 4} 111h${r - l - 8}" stroke="#c3965a" stroke-width="1.5"/><path d="M${l + 8} 131h10v15h-10zM${r - 18} 131h10v15h-10z" fill="#7d5a2e"/>`;
const hands = (a, b, y) => `<g fill="#f0cf9d" stroke="#9c713c" stroke-width="1.5"><circle cx="${a}" cy="${y}" r="6.5"/><circle cx="${b}" cy="${y}" r="6.5"/></g>`;

let artId = 0;
export function workerArt(role, state) {
  const off = state === 'offline', paint = off ? '#8b9aa3' : PAINT[role] ?? '#4fb0d8';
  const on = {
    working: SHEET + LINES + hands(76, 124, 104),
    retrying: SHEET + '<path d="M108 103a9 8 0 1 0 2 7" fill="none" stroke="#b3261e" stroke-width="3.5"/><path d="M112 98v9h-9z" fill="#b3261e"/>' + hands(76, 124, 104),
    failed: SHEET + '<path d="M92 101l16 13M108 101l-16 13" stroke="#b3261e" stroke-width="4.5"/>',
    waiting: '<path d="M66 100V66" stroke="#9c713c" stroke-width="4"/><path d="M66 66h-26l7 8-7 8h26z" fill="#ffcb2e" stroke="#12222c" stroke-width="2"/>',
  }[state] ?? '';
  return `<svg viewBox="0 0 200 150" aria-hidden="true"><ellipse cx="100" cy="145" rx="96" ry="5" fill="#0a2230" opacity=".35"/>${peg(100, paint, off ? 'shut' : on && state !== 'waiting' ? 'down' : 'open', 'peg' + ++artId)}${bench(4, 196)}${off ? '' : role ? TOOLS[role] ?? PENCIL : ''}${on}</svg>`;
}
/** Small signs. Each has its own shape, so none depends on color. */
export function sign(name) {
  const s = {
    approved: '<circle cx="10" cy="10" r="9" fill="#1d6f94"/><path d="M5 10.5l3.5 3.5L15 7" fill="none" stroke="#fff" stroke-width="2.5"/>',
    edited: '<circle cx="10" cy="10" r="9" fill="#1d6f94"/><path d="M6 14l1-3 6-6 2 2-6 6z" fill="#fff"/>',
    auto: '<path d="M10 0l10 10-10 10L0 10z" fill="#1d6f94"/><path d="M5.500 7l3.500 3-3.500 3zM10.500 7l3.500 3-3.500 3z" fill="#fff"/>',
    rejected: '<path d="M2 2h16v16H2z" fill="#12222c"/><path d="M6 6l8 8M14 6l-8 8" stroke="#fff" stroke-width="2.500"/>',
    expired: '<path d="M3 1h14l-5 9 5 9H3l5-9z" fill="none" stroke="currentColor" stroke-width="2"/>',
    idle: '<circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="2.500"/>',
    working: '<path d="M4 2l14 8-14 8z" fill="currentColor"/>',
    retrying: '<path d="M16 6a7.500 7.500 0 1 0 1.500 6" fill="none" stroke="currentColor" stroke-width="2.500"/><path d="M18 1v7h-7z" fill="currentColor"/>',
    failed: '<path d="M3 3l14 14M17 3L3 17" stroke="currentColor" stroke-width="3.500"/>',
    waiting: '<path d="M4 1v18" stroke="currentColor" stroke-width="2.500"/><path d="M5 2h13l-4 4.500 4 4.500H5z" fill="currentColor"/>',
    offline: '<path d="M2 10h16" stroke="currentColor" stroke-width="4"/>',
    claude: '<path d="M2 3h16v11H9l-5 4v-4H2z" fill="currentColor"/>',
    queued: '<path d="M10 3a7 7 0 1 0 .1 0M10 6v5h4" fill="none" stroke="currentColor" stroke-width="2"/>',
    work: '<path d="M4 1h9l4 4v14H4z" fill="none" stroke="currentColor" stroke-width="2"/>',
    door: '<path d="M4 1h12v18H4z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12.500" cy="10" r="1.500" fill="currentColor"/>',
    problem: '<path d="M10 1l9.500 18H.5z" fill="var(--bad)"/><path d="M10 7v6M10 15v2" stroke="var(--bg)" stroke-width="2.200"/>',
    system: '<circle cx="10" cy="10" r="4" fill="currentColor"/>',
  }[name] ?? '';
  return `<svg viewBox="0 0 20 20" aria-hidden="true">${s}</svg>`;
}
/** The stops a file passes, for the card in the chat and the website. */
export const PICTURES = {
  stack: '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M12 14h30l8 8v32H12z" fill="#b8cdd8"/><path d="M8 8h30l8 8v34H8z" fill="#fff"/><path d="M38 8v8h8z" fill="#b8cdd8"/><path d="M15 24h22M15 31h24M15 38h18" stroke="#7b8d98" stroke-width="3"/></svg>',
  door: '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M10 58V24a20 20 0 0 1 40 0v34z" fill="#fff"/><path d="M15 31v-7a15 15 0 0 1 30 0v7z" fill="#ffd23f"/><path d="M15 34h30v24H15z" fill="#12222c"/><circle cx="39" cy="44" r="2.500" fill="#ffd23f"/></svg>',
  desk: '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M6 8h48v34H30L18 54V42H6z" fill="#fff"/><path d="M15 20h30M15 29h22" stroke="#1d6f94" stroke-width="4"/></svg>',
};
