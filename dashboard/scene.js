// The workshop in 3D: painted wooden figures at plywood benches. Every shape is modelled here in code.
// It draws a frame only when something changed, so a quiet floor is a still picture.

const SCENE_PAINT = { reader: '#ffcb2e', sorter: '#dfe8ec', summarizer: '#7cc6e6', checker: '#f0ad16', redactor: '#3d4d58', coder: '#5d87c9' };
const SCENE_LIGHT = { ground: '#2378a0', lines: '#4f9dc0', office: '#ffcb2e', back: '#ffe08a', wall: '#eef2f3', edge: '#12222c', sky: .55, sun: 1.75, env: .38 };
const SCENE_DARK = { ground: '#12435b', lines: '#235f7b', office: '#b98312', back: '#8f6f2c', wall: '#40525e', edge: '#050c10', sky: .4, sun: 1.0, env: .3 };
const BENCH_W = 2.5, GAP_X = 3.05, GAP_Z = 3.3, SHEET_W = .56, SHEET_D = .74;

export function createScene(canvas, { dark = false, reduced = () => false, onframe = () => {} } = {}) {
  const T = globalThis.THREE;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(22, 1, 1, 200), root = new T.Group();
  scene.add(root);
  const env = new T.PMREMGenerator(renderer);
  scene.environment = env.fromScene(new T.RoomEnvironment(), .04).texture;
  const sky = new T.HemisphereLight('#ffffff', '#7fa6b8', 1), sun = new T.DirectionalLight('#fff3dd', 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; sun.shadow.radius = 5;
  scene.add(sky, sun, sun.target);

  // --- Materials and shapes, shared by everything
  const grain = (base, dark2) => {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 256; c.height = 256;
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = dark2;
    for (let i = 0; i < 46; i++) {
      const y = (i * 37.7) % 256, a = 2 + (i * 7) % 5;
      g.globalAlpha = .1 + ((i * 13) % 10) / 40; g.lineWidth = .8 + (i % 3) * .7;
      g.beginPath();
      for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x / 40 + i) * a);
      g.stroke();
    }
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const mats = new Map();
  const mat = (color, more = {}) => {
    const key = color + JSON.stringify(more);
    if (!mats.has(key)) mats.set(key, new T.MeshStandardMaterial({ color, roughness: .55, metalness: 0, envMapIntensity: .45, ...more }));
    return mats.get(key);
  };
  const ply = new T.MeshStandardMaterial({ map: grain('#e6c48f', '#a9763c'), roughness: .7, envMapIntensity: .4 });
  const oak = new T.MeshStandardMaterial({ map: grain('#b98551', '#6f4620'), roughness: .7, envMapIntensity: .4 });
  const skin = new T.MeshStandardMaterial({ map: grain('#f2d2a2', '#d9ad72'), roughness: .5, envMapIntensity: .5 });
  const ink = mat('#12222c'), white = mat('#ffffff', { roughness: .85 }), steel = mat('#9fb0ba', { metalness: .7, roughness: .3 }), sunny = mat('#ffcb2e'), navy = mat('#1b3340');

  const geos = new Map();
  const geo = (key, make) => { if (!geos.has(key)) geos.set(key, make()); return geos.get(key); };
  /** A box with softened edges, centred, standing on y = 0. */
  const slab = (w, h, d, r = .05) => geo(`b${w}/${h}/${d}/${r}`, () => {
    const s = new T.Shape(), x = w / 2 - r, y = d / 2 - r, c = Math.max(.02, r);
    s.moveTo(-x, -y - c); s.lineTo(x, -y - c); s.quadraticCurveTo(x + c, -y - c, x + c, -y); s.lineTo(x + c, y); s.quadraticCurveTo(x + c, y + c, x, y + c);
    s.lineTo(-x, y + c); s.quadraticCurveTo(-x - c, y + c, -x - c, y); s.lineTo(-x - c, -y); s.quadraticCurveTo(-x - c, -y - c, -x, -y - c);
    const b = Math.min(r * .5, h * .3), g = new T.ExtrudeGeometry(s, { depth: h - b * 2, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 4 });
    g.rotateX(-Math.PI / 2); g.translate(0, b, 0);
    return g;
  });
  const cyl = (a, b, h, n = 28) => geo(`c${a}/${b}/${h}/${n}`, () => new T.CylinderGeometry(a, b, h, n).translate(0, h / 2, 0));
  const ball = r => geo('s' + r, () => new T.SphereGeometry(r, 28, 20));
  const mesh = (g, m, x = 0, y = 0, z = 0, parent) => {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent?.add(o);
    return o;
  };

  // --- Figures
  const bodyShape = geo('body', () => new T.LatheGeometry([[0, 0], [.5, 0], [.53, .04], [.52, .1], [.44, .55], [.36, .9], [.3, 1.02], [.16, 1.1], [0, 1.12]].map(p => new T.Vector2(...p)), 36));
  const capShape = geo('cap', () => new T.SphereGeometry(.405, 32, 14, 0, Math.PI * 2, 0, Math.PI * .47));
  function figure(paint, { scarf } = {}) {
    const g = new T.Group(), head = new T.Group(), coat = mat(paint, { roughness: .42 });
    mesh(bodyShape, coat, 0, 0, 0, g);
    mesh(cyl(.475, .5, .09, 36), white, 0, .2, 0, g);
    head.position.y = 1.36;
    mesh(ball(.38), skin, 0, 0, 0, head);
    mesh(capShape, coat, 0, .03, 0, head).rotation.x = -.16;
    mesh(ball(.07), coat, 0, .45, -.07, head);
    const eyes = [-1, 1].map(s => { const e = mesh(ball(.045), ink, s * .13, -.02, .355, head); e.scale.set(1, 1.25, .5); e.castShadow = false; return e; });
    g.add(head);
    const hands = [-1, 1].map(s => mesh(ball(.125), skin, s * .55, .62, .16, g));
    if (scarf) { mesh(geo('scarf', () => new T.TorusGeometry(.29, .095, 12, 32).rotateX(Math.PI / 2)), sunny, 0, 1.03, .02, g); mesh(slab(.17, .5, .07, .03), sunny, .16, .55, .4, g).rotation.x = .2; }
    return Object.assign(g, { head, eyes, hands, coat: [g.children[0], head.children[1], head.children[2]] });
  }
  /** A sheet of paper with its file number printed large, so each file can be told apart. */
  const papers = new Map();
  function paper(n) {
    if (papers.has(n)) return papers.get(n);
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 144; c.height = 192;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 144, 192);
    g.fillStyle = '#a9b8c1';
    for (let i = 0; i < 4; i++) g.fillRect(20, 122 + i * 16, i === 3 ? 56 : 92 + (i * 11) % 14, 6);
    g.fillStyle = '#12222c'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `600 ${n > 99 ? 66 : 92}px system-ui, sans-serif`;
    g.fillText(n, 72, 66);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    papers.set(n, new T.MeshStandardMaterial({ color: '#fff', roughness: .9, map: t }));
    return papers.get(n);
  }
  const gold = mat('#ffcb2e', { emissive: '#7a5600', emissiveIntensity: .5 });
  function sheet(n, parent) {
    const g = new T.Group();
    mesh(slab(SHEET_W, .03, SHEET_D, .02), white, 0, 0, 0, g);
    mesh(geo('sheet', () => new T.PlaneGeometry(SHEET_W - .03, SHEET_D - .03).rotateX(-Math.PI / 2)), paper(n), 0, .033, 0, g).castShadow = false;
    g.edge = mesh(slab(SHEET_W + .16, .025, SHEET_D + .16, .03), gold, 0, -.004, 0, g);
    g.edge.visible = false;
    parent?.add(g);
    return g;
  }
  /** Marks are shapes, so none depends on color alone. */
  function mark(kind) {
    const g = new T.Group(), bar = (w, d, m, x, z, r) => { const o = mesh(slab(w, .05, d, .02), m, x, 0, z, g); o.rotation.y = r; };
    if (kind === 'approved' || kind === 'edited') { const m = mat('#1d6f94'); bar(.18, .08, m, -.09, .04, -.8); bar(.36, .08, m, .09, 0, .8); }
    else if (kind === 'auto') { const m = mat('#1d6f94'); mesh(slab(.24, .05, .24, .02), m, 0, 0, 0, g).rotation.y = Math.PI / 4; }
    else { bar(.4, .09, sunny, 0, 0, .8); bar(.4, .09, sunny, 0, 0, -.8); }
    return g;
  }
  const TOOL = {
    reader(g) { mesh(geo('ring', () => new T.TorusGeometry(.17, .035, 10, 28).rotateX(Math.PI / 2)), ink, 0, .05, 0, g); mesh(cyl(.16, .16, .015), mat('#bfe6f7', { roughness: .1, transparent: true, opacity: .6 }), 0, .04, 0, g); mesh(slab(.07, .06, .3, .02), oak, .17, .02, .26, g).rotation.y = .58; },
    sorter(g) { [['#1d6f94', 0], ['#ffffff', .11], ['#49a9d2', .22]].forEach(([c, y]) => mesh(slab(.5, .08, .6, .04), mat(c), 0, y, 0, g)); },
    summarizer(g) { for (const s of [-1, 1]) { mesh(slab(.05, .03, .5, .02), steel, 0, .03, -.08, g).rotation.y = s * .3; mesh(geo('loop', () => new T.TorusGeometry(.075, .028, 8, 20).rotateX(Math.PI / 2)), mat('#7454c4'), s * .1, .05, .23, g); } },
    checker(g) { mesh(slab(.3, .12, .22, .03), ink, 0, 0, 0, g); mesh(cyl(.05, .08, .2), oak, 0, .12, 0, g); mesh(ball(.09), sunny, 0, .37, 0, g); },
    redactor(g) { mesh(cyl(.06, .06, .5), ink, -.2, .07, .1, g).rotation.z = -Math.PI / 2; mesh(cyl(.062, .062, .16), sunny, .12, .07, .1, g).rotation.z = -Math.PI / 2; },
    other(g) { mesh(cyl(.035, .035, .5), mat('#f0ad16'), -.2, .05, .1, g).rotation.z = -Math.PI / 2; },
  };
  const glow = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: (() => {
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128;
    const r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, 'rgba(255,226,140,.95)'); r.addColorStop(1, 'rgba(255,226,140,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  })() });
  const bulbOn = new T.MeshStandardMaterial({ color: '#fff0b8', emissive: '#ffd765', emissiveIntensity: 1.6 }), bulbOff = mat('#cfd8dc');

  function station(id) {
    const g = new T.Group(), top = new T.Group();
    mesh(slab(BENCH_W, .14, 1.15, .06), ply, 0, .82, .35, g);
    mesh(slab(BENCH_W - .3, .16, .08, .03), oak, 0, .64, .82, g);
    for (const x of [-1, 1]) for (const z of [-.1, .8]) mesh(slab(.15, .84, .15, .03), oak, x * (BENCH_W / 2 - .2), 0, z, g);
    mesh(slab(.9, .1, .9, .08), oak, 0, 0, -.68, g);
    mesh(cyl(.2, .22, .05), ink, -.95, .96, .02, g);
    mesh(cyl(.03, .03, .62, 12), ink, -.95, .98, .02, g);
    const shade = mesh(geo('shade', () => new T.CylinderGeometry(.09, .23, .24, 24, 1, true)), mat('#1d6f94', { side: 2 }), -.8, 1.6, .1, g);
    shade.rotation.z = .35;
    const bulb = mesh(ball(.09), bulbOff, -.77, 1.5, .1, g);
    const pool = mesh(geo('pool', () => new T.PlaneGeometry(1.5, 1.05).rotateX(-Math.PI / 2)), glow, -.25, .972, .36, g);
    pool.castShadow = pool.receiveShadow = false;
    top.position.set(0, .96, .4);
    g.add(top);
    g.userData.id = id;
    const s = { id, group: g, top, bulb, pool, who: null, tool: null, key: '' };
    pose(s, { role: null, state: 'idle' });
    return s;
  }
  function pose(s, { role, state }) {
    const key = `${role}/${state}`;
    if (s.key === key) return false;
    const off = state === 'offline';
    s.key = key;
    if (s.who) s.group.remove(s.who);
    if (s.tool) s.group.remove(s.tool);
    s.top.clear();
    const who = s.who = figure(off ? '#8d9ca5' : SCENE_PAINT[role] ?? '#49a9d2');
    who.position.set(0, .1, -.68);
    s.group.add(who);
    s.tool = new T.Group();
    s.tool.position.set(.82, .96, .36);
    if (role && !off) (TOOL[role] ?? TOOL.other)(s.tool);
    s.group.add(s.tool);
    const [l, r] = who.hands, busy = state === 'working' || state === 'retrying';
    s.bulb.material = busy ? bulbOn : bulbOff;
    s.pool.visible = busy;
    if (busy) { l.position.set(-.36, .95, .92); r.position.set(.36, .95, .92); who.head.rotation.x = .3; who.rotation.x = .07; }
    if (state === 'failed') { s.top.add(mark('failed')); who.head.rotation.z = .16; }
    if (state === 'retrying') { const m = mesh(geo('again', () => new T.TorusGeometry(.17, .035, 8, 24, Math.PI * 1.55).rotateX(-Math.PI / 2)), sunny, .52, .06, 0, s.top); mesh(geo('tip', () => new T.CylinderGeometry(0, .1, .17, 3).rotateZ(-Math.PI / 2)), sunny, .03, 0, .18, m); }
    if (state === 'waiting') {
      r.position.set(.56, 1.42, .16);
      mesh(cyl(.025, .025, .95, 10), oak, .56, 1.2, .2, who);
      mesh(slab(.5, .05, .34, .02), sunny, .82, 1.97, .2, who).rotation.x = Math.PI / 2;
    }
    if (off) { for (const e of who.eyes) e.scale.y = .25; who.head.rotation.set(.42, 0, .1); }
    return true;
  }

  // --- Furniture. Files travel from the folders at the front, over the benches, to Claude at the back.
  const ground = mesh(slab(1, .3, 1, .01), mat('#2378a0'), 0, -.3, 0), lines = new T.Group(), office = new T.Group(), wall = new T.Group(), shelves = new T.Group(), loose = new T.Group();
  root.add(ground, lines, office, wall, shelves, loose);
  const boss = figure('#ffffff', { scarf: true }), desk = new T.Group(), door = new T.Group(), hatch = new T.Group(), bin = new T.Group(), leaf = new T.Group(), flap = new T.Group();
  for (const [o, id] of [[desk, 'desk'], [door, 'door'], [hatch, 'hatch'], [bin, 'bin']]) o.userData.id = id;
  const backMat = mat('#f7dd86', { roughness: .8 }), deckMat = mat('#ffcb2e', { roughness: .6 }), wallMat = mat('#eef2f3', { roughness: .8 }), groundMat = ground.material = mat('#2378a0', { roughness: .72 }), lineMat = mat('#4f9dc0', { roughness: .8 });
  boss.position.set(0, .25, -.8); boss.scale.setScalar(1.12);
  mesh(slab(4.6, .16, 1.5, .08), mat('#1d6f94', { roughness: .4 }), 0, .98, .35, desk);
  mesh(slab(4.3, .82, .1, .03), mat('#15506c'), 0, .2, .95, desk);
  for (const x of [-2.05, 2.05]) mesh(slab(.2, .84, 1.2, .04), mat('#15506c'), x, .18, .35, desk);
  mesh(cyl(.13, .11, .28), mat('#1d6f94'), 1.95, 1.14, -.1, desk);
  for (const [a, c] of [[.16, '#f0ad16'], [-.2, '#49a9d2']]) mesh(cyl(.025, .025, .5, 8), mat(c), 1.95, 1.2, -.1, desk).rotation.z = a;
  boss.hands[0].position.set(-.42, .9, .62); boss.hands[1].position.set(.42, .9, .62);
  desk.add(boss);
  // Results that did not go to Claude end up in this box.
  mesh(slab(1.15, .06, 1.05, .04), ink, 0, .02, 0, bin);
  for (const s of [-1, 1]) { mesh(slab(1.15, .5, .07, .02), mat('#3d4d58'), 0, .04, s * .5, bin); mesh(slab(.07, .5, 1.05, .02), mat('#3d4d58'), s * .55, .04, 0, bin); }

  const table = (w, d, h, x, z, parent) => { mesh(slab(w, .1, d, .05), oak, x, h, z, parent); for (const a of [-1, 1]) for (const b of [-1, 1]) mesh(slab(.1, h, .1, .02), oak, x + a * (w / 2 - .12), 0, z + b * (d / 2 - .12), parent); };
  function buildWall(w, doorX, hatchX) {
    wall.clear(); door.clear(); hatch.clear(); leaf.clear(); flap.clear();
    const h = 1.35, d = .28, dw = 1.3, hw = 1.7, pieces = [[-w / 2, doorX - dw / 2], [doorX + dw / 2, hatchX - hw / 2], [hatchX + hw / 2, w / 2]];
    for (const [a, b] of pieces) if (b - a > .05) { mesh(slab(b - a, h, d, .04), wallMat, (a + b) / 2, 0, 0, wall); mesh(slab(b - a + .02, .1, d + .1, .03), oak, (a + b) / 2, h, 0, wall); }
    for (const s of [-1, 1]) mesh(slab(.16, 2.3, .4, .03), oak, doorX + s * dw / 2, 0, 0, door);
    mesh(slab(dw + .34, .18, .44, .04), oak, doorX, 2.28, 0, door);
    leaf.position.set(doorX - dw / 2 + .08, .04, 0);
    mesh(slab(dw - .18, 2.2, .1, .03), navy, (dw - .18) / 2, 0, 0, leaf);
    mesh(slab(.8, .72, .03, .02), mat('#284858'), (dw - .18) / 2, .25, .05, leaf);
    mesh(slab(.8, .78, .03, .02), sunny, (dw - .18) / 2, 1.22, .05, leaf);
    mesh(ball(.07), mat('#ffcb2e', { metalness: .5, roughness: .3 }), .95, 1.1, .12, leaf);
    table(2.5, .95, .62, doorX + 2, .72, door);
    door.add(leaf);
    mesh(slab(hw, .8, d, .03), wallMat, hatchX, 0, 0, hatch);
    mesh(slab(hw + .1, .1, 1.1, .04), ply, hatchX, .8, .1, hatch);
    for (const s of [-1, 1]) mesh(slab(.12, 1.3, .36, .03), oak, hatchX + s * hw / 2, .8, 0, hatch);
    mesh(slab(hw + .3, .14, .4, .04), oak, hatchX, 2.05, 0, hatch);
    flap.position.set(hatchX, 2.02, 0);
    mesh(slab(hw - .14, .3, .07, .02), mat('#49a9d2'), 0, -.32, .05, flap);
    hatch.add(flap);
    wall.add(door, hatch);
    spots.door = [doorX + 2, .73, .72]; spots.hatch = [hatchX, .91, .2];
  }
  /** One table per folder. A private folder is yellow with a padlock, an open one blue with an arrow. */
  function shelf({ id, mode }) {
    const g = new T.Group(), shut = mode === 'private', c = mat(shut ? '#ffcb2e' : '#7cc6e6');
    table(3.1, 1.9, .5, 0, 0, g);
    mesh(slab(3.1, .12, .1, .03), c, 0, .56, .92, g); mesh(slab(3.1, .3, .1, .03), c, 0, .56, -.92, g);
    for (const s of [-1, 1]) mesh(slab(.1, .12, 1.8, .03), c, s * 1.5, .56, 0, g);
    const sign = new T.Group(); sign.position.set(-1.22, .86, -.92); g.add(sign);
    if (shut) { mesh(slab(.42, .34, .16, .03), mat('#ffcb2e'), 0, 0, 0, sign); mesh(geo('loop2', () => new T.TorusGeometry(.13, .04, 8, 20, Math.PI)), steel, 0, .34, 0, sign); mesh(slab(.07, .14, .03, .01), ink, 0, .1, .08, sign); }
    else { mesh(slab(.1, .3, .1, .02), white, 0, 0, 0, sign); mesh(geo('up', () => new T.CylinderGeometry(0, .2, .28, 4).translate(0, .14, 0)), white, 0, .28, 0, sign); }
    g.userData.id = `folder:${id}`;
    return Object.assign(g, { mode });
  }

  // --- Layout: folders in front, benches in the middle, Claude at the back
  const stations = new Map(), folders = new Map(), spots = {};
  let shape = '', size = { w: 1, h: 1 }, bounds = [], yaw = 0, theme = SCENE_LIGHT;
  function layout() {
    const n = Math.max(1, stations.size), m = folders.size, ratio = size.w / size.h;
    const most = ratio < .8 ? 2 : ratio < 1.15 ? 3 : 4, cols = Math.min(n, most), rows = Math.ceil(n / cols), fcols = Math.max(1, Math.min(m, Math.max(most, 3))), frows = Math.ceil(m / fcols), key = [n, cols, fcols, [...folders.keys()]].join('/');
    if (key === shape) return false;
    shape = key;
    const w = Math.max(cols * GAP_X + .6, fcols * 3.45 + .5, 9.6), wallZ = -2.2, front = wallZ + 1.7 + rows * GAP_Z + frows * 2.7, back = wallZ - 3.5, depth = front - back;
    ground.scale.set(w, 1, depth); ground.position.set(0, -.3, (front + back) / 2);
    office.clear();
    mesh(slab(w - .3, .18, 3.05, .06), deckMat, 0, 0, back + 1.7, office);
    desk.position.set(0, 0, back + 1.7); office.add(desk);
    mesh(slab(w - .3, 2.1, .2, .05), backMat, 0, .1, back + .22, office); mesh(slab(w - .26, .1, .28, .03), oak, 0, 2.18, back + .22, office);
    for (const [x, c, tall] of [[-2.9, '#ffffff', .62], [-2.3, '#1d6f94', .42], [2.4, '#49a9d2', .5], [3, '#ffffff', .7]]) mesh(slab(.46, tall, .03, .01), mat(c), x, 1.15, back + .34, office);
    buildWall(w, -w / 2 + 1.1, w / 2 - 1.7);
    wall.position.set(0, 0, wallZ);
    bin.position.set(Math.min(w / 2 - 3.5, -w / 2 + 5.2), 0, wallZ + .75); root.add(bin);
    const row = (list, per, gap, z, step) => list.forEach((g, i) => { const r = Math.floor(i / per), inRow = Math.min(per, list.length - r * per); g.position.set((i % per - (inRow - 1) / 2) * gap, 0, z + r * step); });
    row([...stations.values()].map(s => s.group), cols, Math.min(GAP_X * 1.25, (w - .6) / cols), wallZ + 3.1, GAP_Z);
    row([...folders.values()], fcols, Math.min(4.3, (w - .5) / fcols), wallZ + 1.7 + rows * GAP_Z + 1.35, 2.7);
    lines.clear();
    for (const [lw, ld, x, z] of [[w - .7, .07, 0, front - .2], [.07, front - wallZ - .7, -w / 2 + .3, (front + wallZ) / 2 + .2], [.07, front - wallZ - .7, w / 2 - .3, (front + wallZ) / 2 + .2]]) mesh(slab(lw, .012, ld, .01), lineMat, x, 0, z, lines).castShadow = false;
    bounds = [];
    for (const x of [-w / 2, w / 2]) for (const z of [back, front]) bounds.push(new T.Vector3(x, -.3, z));
    for (const x of [-w / 2 + 1, w / 2 - 1]) bounds.push(new T.Vector3(x, 3.3, back + .5));
    const reach = Math.max(w, depth) * .62;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 60 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.target.position.set(0, 0, (front + back) / 2);
    sun.position.set(-9, 17, (front + back) / 2 + 9);
    root.updateMatrixWorld(true);
    frame();
    return true;
  }
  /** Moves the camera back until everything fits, then zooms the picture toward what is chosen. */
  let whole = { x: 0, y: 0 }, zoom = { x: .5, y: .5, k: 1 };
  function frame() {
    if (!bounds.length) return;
    const mid = bounds.reduce((a, b) => a.add(b), new T.Vector3()).divideScalar(bounds.length), pitch = size.w / size.h < 1.05 ? .86 : .82, turn = yaw;
    const dir = new T.Vector3(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
    camera.aspect = size.w / size.h;
    camera.clearViewOffset();
    let near = 5, far = 160;
    const fits = d => {
      camera.position.copy(mid).addScaledVector(dir, d); camera.lookAt(mid); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      const p = bounds.map(b => b.clone().project(camera)), xs = p.map(v => v.x), ys = p.map(v => v.y);
      return { ok: Math.max(...xs) - Math.min(...xs) < 1.95 && Math.max(...ys) - Math.min(...ys) < 1.9, x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
    };
    for (let i = 0; i < 18; i++) { const d = (near + far) / 2; fits(d).ok ? far = d : near = d; }
    const f = fits(far);
    whole = { x: f.x * size.w / 2, y: -f.y * size.h / 2 };
    aim();
  }
  function aim() {
    const w = size.w / zoom.k, h = size.h / zoom.k, x = Math.max(0, Math.min(size.w - w, zoom.x * size.w - w / 2)), y = Math.max(0, Math.min(size.h - h, zoom.y * size.h - h / 2));
    camera.setViewOffset(size.w, size.h, whole.x + x, whole.y + y, w, h);
    camera.updateMatrixWorld();
    wake();
  }
  /** Where a point is in the unzoomed picture, from 0 to 1. */
  function flat(v) {
    camera.setViewOffset(size.w, size.h, whole.x, whole.y, size.w, size.h);
    const p = v.clone().project(camera);
    aim();
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 };
  }
  let aimed = null;
  function lookAt(v, k) {
    const to = v ? { ...flat(v), k } : { ...zoom, k: 1 }, from = { ...zoom }, mine = aimed = {};
    if (Math.abs(to.x - from.x) + Math.abs(to.y - from.y) + Math.abs(to.k - from.k) < .01) return;
    tween(650, q => { if (aimed !== mine) return; const e = ease(q); zoom = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e }; aim(); }, () => { if (aimed === mine) { zoom = to; aim(); } });
  }

  // --- Moving things. Only a change in the floor's state starts a move.
  const tweens = new Set();
  let asked = false;
  const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  function wake() { if (!asked) { asked = true; requestAnimationFrame(render); } }
  function render(t) {
    asked = false;
    for (const w of tweens) {
      w.start ??= t;
      const k = Math.min(1, (t - w.start) / w.ms);
      w.step(k);
      if (k === 1) { tweens.delete(w); w.end?.(); }
    }
    renderer.render(scene, camera);
    onframe();
    if (tweens.size) wake();
  }
  const tween = (ms, step, end) => { if (reduced() || document.hidden) { end?.(); return wake(); } tweens.add({ ms, step, end }); wake(); };
  const swing = (part, axis, to) => { if (!part.busy) { part.busy = true; tween(1300, k => { part.rotation[axis] = to * Math.sin(Math.PI * Math.min(1, k * 1.15)); }, () => { part.rotation[axis] = 0; part.busy = false; }); } };

  // --- Files: one sheet each, always in exactly one place
  const files = new Map();
  let chosen = null, hovered = null, lit = new Set();
  const plate = (o, c) => { const p = mesh(slab(1, .03, 1, .02), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o }), 0, .005, 0, root); p.castShadow = p.receiveShadow = false; p.visible = false; return p; };
  const chosenPlate = plate(.95, '#ffd23f'), hoverPlate = plate(.35, '#ffffff');
  /** Lays `n` things in rows of `per`, then on top of each other. */
  const grid = (i, per, rows, gx, gz) => { const slot = i % (per * rows), up = Math.floor(i / (per * rows)); return [(slot % per - (per - 1) / 2) * gx + up * .05, up * .05, (Math.floor(slot / per) - (rows - 1) / 2) * gz + up * .03]; };
  function placeOf(f, rank, floor) {
    const v = new T.Vector3();
    if (f.at === 'worker') { const s = stations.get(f.workerId); return s ? { v: s.top.getWorldPosition(v), r: .04, s: 1.18 } : null; }
    if (f.at === 'folder') {
      const t = folders.get(floor.jobs.get(f.jobId)?.source), at = grid(f.of <= 10 && rank < 10 && f.alone ? f.index - 1 : rank, 5, 2, .59, .8);
      return t && rank < 10 ? { v: t.localToWorld(v.set(at[0], .63, at[2] + .02)), r: 0, s: .96 } : null;
    }
    if (rank > 23) return null;
    if (f.at === 'desk') { const at = grid(rank, 7, 1, .6, 1); return { v: desk.localToWorld(v.set(at[0] - .1, 1.16 + at[1], .72)), r: ((f.index * 7) % 5 - 2) * .03, s: .95 }; }
    if (f.at === 'bin') return { v: bin.localToWorld(v.set(((f.index * 5) % 5 - 2) * .06, .44 + Math.min(rank, 9) * .05, ((f.index * 3) % 5 - 2) * .04)), r: ((f.index * 11) % 7 - 3) * .16, s: .95 };
    const at = f.at === 'door' ? grid(rank, 4, 1, .61, 1) : grid(rank, 2, 1, .62, 1), base = spots[f.at];
    return base ? { v: wall.localToWorld(v.set(base[0] + at[0], base[1] + at[1], base[2])), r: 0, s: 1 } : null;
  }
  const MARKS = { approved: 'approved', edited: 'approved', auto: 'auto', rejected: 'rejected', expired: 'rejected', failed: 'rejected' };
  function lay(floor, shown, jump) {
    const ranks = {}, seen = new Set(), queueJobs = {};
    for (const f of shown) if (f.at === 'folder') (queueJobs[floor.jobs.get(f.jobId)?.source] ??= new Set()).add(f.jobId);
    const sorted = [...shown].sort((a, b) => a.at === 'folder' && b.at === 'folder' ? a.jobId.localeCompare(b.jobId) || a.index - b.index : a.at === 'door' && b.at === 'door' ? byFile(a, b) : a.order - b.order);
    for (const f of sorted) {
      if (!f.at) continue;
      const src = floor.jobs.get(f.jobId)?.source, group = f.at === 'folder' ? `folder:${src}` : f.at, rank = ranks[group] = (ranks[group] ?? -1) + 1;
      const to = placeOf({ ...f, alone: queueJobs[src]?.size === 1 }, f.at === 'worker' ? 0 : rank, floor);
      if (!to) continue;
      seen.add(f.key);
      let p = files.get(f.key);
      const fresh = !p;
      if (fresh) { p = sheet(f.index, loose); p.userData.id = `file:${f.key}`; files.set(f.key, p); }
      if (p.mark !== MARKS[f.state]) {
        if (p.sign) p.remove(p.sign);
        p.mark = MARKS[f.state]; p.sign = null;
        if (p.mark) { p.sign = mark(p.mark); p.sign.position.set(.13, .05, .2); p.sign.scale.setScalar(.9); p.add(p.sign); }
      }
      const spot = `${to.v.x.toFixed(2)}/${to.v.y.toFixed(2)}/${to.v.z.toFixed(2)}`, from = p.at;
      if (p.spot === spot) continue;
      p.spot = spot; p.at = f.at;
      if (!jump && !fresh && from !== f.at) {
        if (from === 'door' && f.at === 'desk') swing(leaf, 'y', 1.5);
        if (from === 'hatch' && f.at === 'desk') swing(flap, 'x', -1.1);
      }
      const a = p.position.clone(), r0 = p.rotation.y, s0 = p.scale.x, mine = p.going = {}, high = from === f.at ? .15 : f.at === 'bin' ? .9 : 1.5;
      const end = () => { if (p.going === mine) { p.position.copy(to.v); p.rotation.set(0, to.r, 0); p.scale.setScalar(to.s); } };
      if (jump || (fresh && jump !== false)) { end(); continue; }
      if (fresh) { p.position.copy(to.v); p.rotation.y = to.r; tween(300, k => { if (p.going === mine) p.scale.setScalar(Math.max(.01, to.s * ease(k))); }, end); continue; }
      tween(from === f.at ? 350 : 1100, k => {
        if (p.going !== mine) return;
        const e = ease(k), up = Math.sin(Math.PI * e);
        p.position.lerpVectors(a, to.v, e); p.position.y += up * high;
        p.rotation.set(up * .3, r0 + (to.r - r0) * e, 0); p.scale.setScalar(s0 + (to.s - s0) * e);
      }, end);
      if (chosen === p.userData.id) p.follow = to.v.clone();
    }
    for (const [key, p] of files) if (!seen.has(key)) { loose.remove(p); files.delete(key); }
  }

  /** The thing behind an id, with the floor area it covers and how far to zoom in. */
  function thing(id) {
    if (!id) return null;
    if (stations.has(id)) return { o: stations.get(id).group, w: 2.8, d: 2.7, z: -.1, y: 1, k: 1.5 };
    if (id === 'desk') return { o: desk, w: 5, d: 2.9, z: 0, y: 1.2, k: 1.45, lift: .18 };
    if (id === 'bin') return { o: bin, w: 1.6, d: 1.5, z: 0, y: .4, k: 1.6 };
    if (id === 'door') return { o: wall, x: spots.door?.[0] - .95, w: 4.3, d: 1.7, z: .75, y: 1, k: 1.5 };
    if (id === 'hatch') return { o: wall, x: spots.hatch?.[0], w: 2.1, d: 1.5, z: .55, y: 1, k: 1.5 };
    const f = id.startsWith('folder:') && folders.get(id.slice(7));
    return f ? { o: f, w: 3.4, d: 2.2, z: 0, y: .5, k: 1.45 } : null;
  }
  function mount(p, id) {
    const t = thing(id);
    p.visible = !!t;
    if (!t) return;
    t.o.localToWorld(p.position.set(t.x ?? 0, 0, t.z)); p.position.y = (t.lift ?? 0) + .012; p.scale.set(t.w, 1, t.d);
  }
  function light() {
    for (const [key, p] of files) p.edge.visible = lit.has(key) || hovered === p.userData.id;
    mount(chosenPlate, chosen); mount(hoverPlate, hovered === chosen ? null : hovered);
    wake();
  }
  /** Marks what is chosen, and which files belong to it, and moves closer. */
  function choose(id, keys = []) {
    const same = id === chosen;
    chosen = id; lit = new Set(keys);
    light();
    const p = id?.startsWith('file:') && files.get(id.slice(5)), t = thing(id), at = p?.follow ?? p?.position;
    if (same && !p?.follow) return;
    if (p) { p.follow = null; lookAt(at, 1.7); }
    else if (t) lookAt(t.o.localToWorld(new T.Vector3(t.x ?? 0, t.y, t.z)), t.k);
    else lookAt(null);
  }
  function hover(id) { if (id !== hovered) { hovered = id; light(); } }

  function setTheme(isDark) {
    theme = isDark ? SCENE_DARK : SCENE_LIGHT;
    groundMat.color.set(theme.ground); lineMat.color.set(theme.lines); deckMat.color.set(theme.office); backMat.color.set(theme.back); wallMat.color.set(theme.wall);
    sky.intensity = theme.sky; sun.intensity = theme.sun; scene.environmentIntensity = theme.env;
    glow.opacity = isDark ? .95 : .7;
    wake();
  }
  function resize(w, h) {
    if (!w || !h || (w === size.w && h === size.h)) return;
    size = { w, h };
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    if (last) { if (layout()) lay(...last, true); else frame(); light(); }
  }
  /** Brings the picture in line with the floor's state. `jump` skips the movement, as when seeking. */
  let last = null;
  function show(floor, shown, jump) {
    const ids = floor.workers.map(w => w.id), src = [...floor.sources.values()].slice(0, 6);
    for (const [id, s] of stations) if (!ids.includes(id)) { root.remove(s.group); stations.delete(id); }
    for (const w of floor.workers) {
      if (!stations.has(w.id)) { const s = station(w.id); stations.set(w.id, s); root.add(s.group); }
      pose(stations.get(w.id), w);
    }
    for (const [id, g] of folders) if (!src.some(s => s.id === id && s.mode === g.mode)) { shelves.remove(g); folders.delete(id); shape = ''; }
    for (const s of src) if (!folders.has(s.id)) { const g = shelf(s); folders.set(s.id, g); shelves.add(g); }
    last = [floor, shown];
    const moved = layout();
    root.updateMatrixWorld(true);
    lay(floor, shown, jump || moved);
    light();
  }
  /** Where a label goes, in pixels from the canvas's corner. */
  function where(name) {
    let v = new T.Vector3();
    if (stations.has(name)) stations.get(name).group.localToWorld(v.set(0, .4, 1.02));
    else if (name === 'desk') desk.localToWorld(v.set(0, 2.8, -1.4));
    else if (name === 'door') wall.localToWorld(v.set(spots.door[0] - 1.9, 2.55, 0));
    else if (name === 'hatch') wall.localToWorld(v.set(spots.hatch[0], 2.3, 0));
    else if (name === 'bin') bin.localToWorld(v.set(0, .6, -.5));
    else if (folders.has(name.slice(7))) folders.get(name.slice(7)).localToWorld(v.set(0, .5, 1.05));
    else if (files.has(name.slice(5))) v.copy(files.get(name.slice(5)).position).add(new T.Vector3(0, .3, -.3));
    else return null;
    v.project(camera);
    return { x: (v.x + 1) / 2 * size.w, y: (1 - v.y) / 2 * size.h };
  }
  const ray = new T.Raycaster();
  function pick(x, y) {
    ray.setFromCamera(new T.Vector2(x / size.w * 2 - 1, 1 - y / size.h * 2), camera);
    for (const hit of ray.intersectObject(root, true)) for (let o = hit.object; o; o = o.parent) if (o.userData.id) return o.userData.id;
    return null;
  }
  /** A small picture of one worker, for the guide. */
  function portrait(role, state, w = 300, h = 240) {
    const s = station('x'), stage = new T.Scene(), cam = new T.PerspectiveCamera(16.5, w / h, .1, 50), old = size;
    pose(s, { role, state });
    stage.environment = scene.environment; stage.environmentIntensity = .4;
    stage.add(s.group, new T.HemisphereLight('#fff', '#7fa6b8', .55), new T.DirectionalLight('#fff3dd', 1.75));
    stage.children[2].position.set(-4, 8, 6);
    cam.position.set(-1.6, 4.4, 8.2); cam.lookAt(.05, 1.12, 0);
    renderer.setPixelRatio(1); renderer.setSize(w, h, false);
    renderer.render(stage, cam);
    const url = canvas.toDataURL('image/png');
    size = { w: 0, h: 0 };
    resize(old.w, old.h);
    return url;
  }
  /** The landing page's picture. scripts/make-poster.ts saves it to a file. */
  function poster(w, h) {
    const stage = new T.Scene(), cam = new T.PerspectiveCamera(20, w / h, .1, 80), key = new T.DirectionalLight('#fff3dd', 1.9);
    stage.environment = scene.environment; stage.environmentIntensity = .42;
    [['reader', 'working', -1.75, .5], ['sorter', 'waiting', 1.7, .9], ['summarizer', 'working', .25, -2.6]].forEach(([role, state, x, z], i) => { const s = station('p' + i); pose(s, { role, state }); s.group.position.set(x, 0, z); s.group.rotation.y = -x * .09; stage.add(s.group); });
    const p = sheet(7, stage); p.position.set(-1.25, 3.3, -1.6); p.rotation.set(.8, .35, .15); p.scale.setScalar(1.15);
    const m = mark('approved'); m.position.y = .04; p.add(m);
    const floorShade = new T.Mesh(geo('shade-floor', () => new T.PlaneGeometry(14, 12).rotateX(-Math.PI / 2)), new T.ShadowMaterial({ opacity: .2 }));
    floorShade.receiveShadow = true;
    key.position.set(-6, 12, 8); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0006; key.shadow.normalBias = .03;
    Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7 });
    stage.add(floorShade, key, new T.HemisphereLight('#fff', '#c9b06a', .6));
    cam.position.set(-1.5, 6.4, 14.6); cam.lookAt(.02, 1.35, -.4);
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.render(stage, cam);
    return canvas.toDataURL('image/webp', .9);
  }
  canvas.addEventListener('webglcontextrestored', wake);
  setTheme(dark);
  return { show, choose, hover, resize, setTheme, where, pick, portrait, poster, wake, turn(by) { yaw = Math.max(-.6, Math.min(.6, yaw + by)); frame(); }, face() { yaw = 0; frame(); }, get turned() { return yaw !== 0; }, get moving() { return tweens.size; } };
}
