// The workshop in 3D: painted wooden figures at plywood benches. Every shape is modelled here in code.
// It draws a frame only when something changed, so a quiet floor is a still picture.

const SCENE_PAINT = { reader: '#e2492b', sorter: '#f0ad16', summarizer: '#7454c4', checker: '#2b9470', redactor: '#3d4d58', coder: '#d1467f' };
const SCENE_LIGHT = { ground: '#2378a0', lines: '#4f9dc0', office: '#ffcb2e', back: '#ffe08a', wall: '#eef2f3', edge: '#12222c', sky: .55, sun: 1.75, env: .38 };
const SCENE_DARK = { ground: '#12435b', lines: '#235f7b', office: '#b98312', back: '#8f6f2c', wall: '#40525e', edge: '#050c10', sky: .4, sun: 1.0, env: .3 };
const BENCH_W = 2.5, GAP_X = 3.05, GAP_Z = 3.5;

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
  const ink = mat('#12222c'), white = mat('#ffffff', { roughness: .85 }), steel = mat('#9fb0ba', { metalness: .7, roughness: .3 }), red = mat('#d63a14');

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
    if (scarf) { mesh(geo('scarf', () => new T.TorusGeometry(.29, .095, 12, 32).rotateX(Math.PI / 2)), red, 0, 1.03, .02, g); mesh(slab(.17, .5, .07, .03), red, .16, .55, .4, g).rotation.x = .2; }
    return Object.assign(g, { head, eyes, hands, coat: [g.children[0], head.children[1], head.children[2]] });
  }
  const paperTop = new T.MeshStandardMaterial({ color: '#fff', roughness: .9, map: (() => {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 96; c.height = 128; g.fillStyle = '#fff'; g.fillRect(0, 0, 96, 128); g.fillStyle = '#8ea0ab';
    for (let i = 0; i < 7; i++) g.fillRect(14, 18 + i * 14, i === 6 ? 38 : 60 + (i * 11) % 10, 5);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  })() });
  const sheet = parent => {
    const g = new T.Group();
    mesh(slab(.5, .025, .66, .02), white, 0, 0, 0, g);
    const top = mesh(geo('sheet', () => new T.PlaneGeometry(.46, .62).rotateX(-Math.PI / 2)), paperTop, 0, .028, 0, g);
    top.castShadow = false;
    parent?.add(g);
    return g;
  };
  /** Marks are shapes, so none depends on color alone. */
  function mark(kind) {
    const g = new T.Group(), bar = (w, d, m, x, z, r) => { const o = mesh(slab(w, .05, d, .02), m, x, 0, z, g); o.rotation.y = r; };
    if (kind === 'approved' || kind === 'edited') { const m = mat('#1f7d56'); bar(.18, .08, m, -.09, .04, -.8); bar(.36, .08, m, .09, 0, .8); }
    else if (kind === 'auto') { const m = mat('#1d6d92'); mesh(slab(.24, .05, .24, .02), m, 0, 0, 0, g).rotation.y = Math.PI / 4; }
    else { bar(.4, .09, red, 0, 0, .8); bar(.4, .09, red, 0, 0, -.8); }
    return g;
  }
  const TOOL = {
    reader(g) { mesh(geo('ring', () => new T.TorusGeometry(.17, .035, 10, 28).rotateX(Math.PI / 2)), ink, 0, .05, 0, g); mesh(cyl(.16, .16, .015), mat('#bfe6f7', { roughness: .1, transparent: true, opacity: .6 }), 0, .04, 0, g); mesh(slab(.07, .06, .3, .02), oak, .17, .02, .26, g).rotation.y = .58; },
    sorter(g) { [['#e2492b', 0], ['#ffffff', .11], ['#49a9d2', .22]].forEach(([c, y]) => mesh(slab(.5, .08, .6, .04), mat(c), 0, y, 0, g)); },
    summarizer(g) { for (const s of [-1, 1]) { mesh(slab(.05, .03, .5, .02), steel, 0, .03, -.08, g).rotation.y = s * .3; mesh(geo('loop', () => new T.TorusGeometry(.075, .028, 8, 20).rotateX(Math.PI / 2)), mat('#7454c4'), s * .1, .05, .23, g); } },
    checker(g) { mesh(slab(.3, .12, .22, .03), ink, 0, 0, 0, g); mesh(cyl(.05, .08, .2), oak, 0, .12, 0, g); mesh(ball(.09), red, 0, .37, 0, g); },
    redactor(g) { mesh(cyl(.06, .06, .5), ink, -.2, .07, .1, g).rotation.z = -Math.PI / 2; mesh(cyl(.062, .062, .16), red, .12, .07, .1, g).rotation.z = -Math.PI / 2; },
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
    const shade = mesh(geo('shade', () => new T.CylinderGeometry(.09, .23, .24, 24, 1, true)), mat('#1d6d92', { side: 2 }), -.8, 1.6, .1, g);
    shade.rotation.z = .35;
    const bulb = mesh(ball(.09), bulbOff, -.77, 1.5, .1, g);
    const pool = mesh(geo('pool', () => new T.PlaneGeometry(1.5, 1.05).rotateX(-Math.PI / 2)), glow, -.25, .972, .36, g);
    pool.castShadow = pool.receiveShadow = false;
    top.position.set(0, .96, .4);
    g.add(top);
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
    if (busy || state === 'failed') sheet(s.top);
    if (state === 'failed') { mark('failed').position.y = 0; const m = mark('failed'); m.position.y = .04; m.scale.setScalar(1.15); s.top.add(m); who.head.rotation.z = .16; }
    if (state === 'retrying') { const m = mesh(geo('again', () => new T.TorusGeometry(.17, .035, 8, 24, Math.PI * 1.55).rotateX(-Math.PI / 2)), red, 0, .06, 0, s.top); mesh(geo('tip', () => new T.CylinderGeometry(0, .1, .17, 3).rotateZ(-Math.PI / 2)), red, .03, 0, .18, m); }
    if (state === 'waiting') {
      r.position.set(.56, 1.42, .16);
      mesh(cyl(.025, .025, .95, 10), oak, .56, 1.2, .2, who);
      mesh(slab(.5, .05, .34, .02), mat('#d63a14'), .82, 1.97, .2, who).rotation.x = Math.PI / 2;
    }
    if (off) { for (const e of who.eyes) e.scale.y = .25; who.head.rotation.set(.42, 0, .1); }
    return true;
  }

  // --- Furniture
  const ground = mesh(slab(1, .3, 1, .01), mat('#2378a0'), 0, -.3, 0), lines = new T.Group(), office = new T.Group(), wall = new T.Group(), shelf = new T.Group();
  root.add(ground, lines, office, wall, shelf);
  const boss = figure('#ffffff', { scarf: true });
  const desk = new T.Group(), inTray = new T.Group(), doorTray = new T.Group(), hatchTray = new T.Group(), books = new T.Group();
  const backMat = mat('#f7dd86', { roughness: .8 }), deckMat = mat('#ffcb2e', { roughness: .6 }), wallMat = mat('#eef2f3', { roughness: .8 }), groundMat = ground.material = mat('#2378a0', { roughness: .72 }), lineMat = mat('#4f9dc0', { roughness: .8 });
  boss.position.set(0, .25, -.75); boss.scale.setScalar(1.12);
  mesh(slab(3.6, .16, 1.35, .08), mat('#1d6d92', { roughness: .4 }), 0, .98, .3, desk);
  mesh(slab(3.3, .82, .1, .03), mat('#15506c'), 0, .2, .82, desk);
  for (const x of [-1.55, 1.55]) mesh(slab(.2, .84, 1.1, .04), mat('#15506c'), x, .18, .3, desk);
  mesh(slab(.86, .07, 1, .05), oak, -1.1, 1.14, .3, desk);
  inTray.position.set(-1.1, 1.22, .3); desk.add(inTray, boss);
  mesh(cyl(.13, .11, .28), mat('#e2492b'), 1.35, 1.14, -.05, desk);
  for (const [a, c] of [[.16, '#f0ad16'], [-.2, '#49a9d2']]) mesh(cyl(.025, .025, .5, 8), mat(c), 1.35, 1.2, -.05, desk).rotation.z = a;
  boss.hands[0].position.set(-.3, .9, .82); boss.hands[1].position.set(.34, .9, .82);

  const leaf = new T.Group(), flap = new T.Group();
  function buildWall(w, doorX, hatchX) {
    wall.clear();
    const h = 1.55, d = .28, dw = 1.3, hw = 1.5, pieces = [[-w / 2, doorX - dw / 2], [doorX + dw / 2, hatchX - hw / 2], [hatchX + hw / 2, w / 2]];
    for (const [a, b] of pieces) if (b - a > .05) { mesh(slab(b - a, h, d, .04), wallMat, (a + b) / 2, 0, 0, wall); mesh(slab(b - a + .02, .1, d + .1, .03), oak, (a + b) / 2, h, 0, wall); }
    // Door
    for (const s of [-1, 1]) mesh(slab(.16, 2.3, .4, .03), oak, doorX + s * dw / 2, 0, 0, wall);
    mesh(slab(dw + .34, .18, .44, .04), oak, doorX, 2.28, 0, wall);
    leaf.clear(); leaf.position.set(doorX - dw / 2 + .08, .04, 0);
    mesh(slab(dw - .18, 2.2, .1, .03), red, (dw - .18) / 2, 0, 0, leaf);
    for (const y of [.25, 1.25]) mesh(slab(.8, .72, .03, .02), mat('#b62f0e'), (dw - .18) / 2, y, .05, leaf);
    mesh(ball(.07), mat('#ffcb2e', { metalness: .5, roughness: .3 }), .95, 1.1, .12, leaf);
    // The tray where private results wait
    mesh(slab(1.3, .1, .9, .05), oak, doorX + 1.45, .62, .62, wall);
    for (const x of [-.5, .5]) mesh(slab(.1, .62, .7, .02), oak, doorX + 1.45 + x, 0, .62, wall);
    doorTray.position.set(doorX + 1.45, .73, .62);
    // Hatch
    mesh(slab(hw, .8, d, .03), wallMat, hatchX, 0, 0, wall);
    mesh(slab(hw + .1, .1, 1.1, .04), ply, hatchX, .8, .1, wall);
    for (const s of [-1, 1]) mesh(slab(.12, 1.3, .36, .03), oak, hatchX + s * hw / 2, .8, 0, wall);
    mesh(slab(hw + .3, .14, .4, .04), oak, hatchX, 2.05, 0, wall);
    flap.clear(); flap.position.set(hatchX, 2.02, 0);
    mesh(slab(hw - .14, .3, .07, .02), mat('#49a9d2'), 0, -.32, .05, flap);
    hatchTray.position.set(hatchX, .92, .2);
    wall.add(leaf, flap, doorTray, hatchTray);
  }
  mesh(slab(3.3, .12, .8, .04), oak, 0, 0, 0, shelf);
  for (const y of [.95, 1.9]) mesh(slab(3.1, .1, .8, .03), ply, 0, y, 0, shelf);
  for (const x of [-1.6, 1.6]) mesh(slab(.12, 2.7, .84, .03), oak, x, 0, 0, shelf);
  mesh(slab(3.3, .1, .84, .03), oak, 0, 2.7, 0, shelf);
  mesh(slab(3.1, 2.6, .05, .02), mat('#9a6b3c'), 0, .06, -.38, shelf);
  shelf.add(books);

  // --- Layout: as many benches in a row as the window has room for
  const stations = new Map();
  let shape = '', size = { w: 1, h: 1 }, bounds = [], yaw = 0, theme = SCENE_LIGHT;
  function layout() {
    const n = Math.max(1, stations.size), ratio = size.w / size.h, narrow = ratio < 1.05;
    const cols = Math.min(n, narrow ? 2 : ratio > 1.3 ? 4 : 3), rows = Math.ceil(n / cols), key = `${n}/${cols}/${narrow}`;
    if (key === shape) return;
    shape = key;
    const gapZ = narrow ? 4.4 : GAP_Z, side = narrow ? 0 : 3.5, floorW = Math.max(cols * GAP_X + .3, narrow ? 6.4 : 8.4), w = floorW + side, left = -w / 2;
    const wallZ = -2.2, front = wallZ + 2 + rows * gapZ + (narrow ? 2.7 : 0), back = wallZ - 3.7, depth = front - back;
    ground.scale.set(w, 1, depth); ground.position.set(0, -.3, (front + back) / 2);
    office.clear();
    mesh(slab(w - .3, .18, 3.25, .06), deckMat, 0, 0, back + 1.8, office);
    desk.position.set(narrow ? 0 : -.6, 0, back + 1.85); office.add(desk);
    mesh(slab(w - .3, 2.1, .2, .05), backMat, 0, .1, back + .22, office); mesh(slab(w - .26, .1, .28, .03), oak, 0, 2.18, back + .22, office);
    for (const [x, c, tall] of [[-2.5, '#ffffff', .62], [-1.9, '#e2492b', .42], [2.1, '#49a9d2', .5], [2.7, '#ffffff', .7]]) mesh(slab(.46, tall, .03, .01), mat(c), desk.position.x + x, 1.15, back + .34, office);
    buildWall(w, narrow ? -w / 2 + 1.05 : left + 1.9, narrow ? w / 2 - 1.1 : w / 2 - 4.5);
    wall.position.set(0, 0, wallZ);
    [...stations.values()].forEach((s, i) => {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols);
      s.group.position.set(left + floorW / 2 + (i % cols - (inRow - 1) / 2) * GAP_X, 0, wallZ + 3.3 + r * gapZ);
    });
    shelf.rotation.y = narrow ? 0 : -.3;
    shelf.position.set(narrow ? 0 : w / 2 - 1.85, 0, narrow ? front - 1.75 : wallZ + 1.5);
    lines.clear();
    for (const [lw, ld, x, z] of [[w - .7, .07, 0, front - .3], [.07, front - wallZ - .9, left + .35, (front + wallZ) / 2 + .15], [.07, front - wallZ - .9, -left - .35, (front + wallZ) / 2 + .15]]) mesh(slab(lw, .012, ld, .01), lineMat, x, 0, z, lines).castShadow = false;
    bounds = [];
    for (const x of [-w / 2, w / 2]) for (const z of [back, front]) bounds.push(new T.Vector3(x, -.3, z));
    for (const x of [-w / 2 + 1, w / 2 - 1]) bounds.push(new T.Vector3(x, 3.4, back + .5));
    const reach = Math.max(w, depth) * .62;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 60 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.target.position.set(0, 0, (front + back) / 2);
    sun.position.set(-9, 17, (front + back) / 2 + 9);
    frame();
  }
  /** Moves the camera back until everything fits. */
  function frame() {
    const mid = bounds.reduce((a, b) => a.add(b), new T.Vector3()).divideScalar(bounds.length || 1), narrow = size.w / size.h < 1.05;
    const pitch = narrow ? .72 : .8, turn = (narrow ? 0 : -.1) + yaw, dir = new T.Vector3(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
    camera.aspect = size.w / size.h;
    camera.clearViewOffset();
    let near = 5, far = 160;
    const fits = d => {
      camera.position.copy(mid).addScaledVector(dir, d); camera.lookAt(mid); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      const p = bounds.map(b => b.clone().project(camera)), xs = p.map(v => v.x), ys = p.map(v => v.y);
      return { ok: Math.max(...xs) - Math.min(...xs) < 1.94 && Math.max(...ys) - Math.min(...ys) < 1.92, x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
    };
    for (let i = 0; i < 18; i++) { const d = (near + far) / 2; fits(d).ok ? far = d : near = d; }
    const f = fits(far);
    camera.setViewOffset(size.w, size.h, f.x * size.w / 2, -f.y * size.h / 2, size.w, size.h);
    camera.updateMatrixWorld();
    wake();
  }

  // --- Moving things. Only events start a move.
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
  const tween = (ms, step, end) => { if (reduced()) { end?.(); return wake(); } tweens.add({ ms, step, end }); wake(); };
  const spot = name => {
    const v = new T.Vector3(), of = { desk: inTray, door: doorTray, hatch: hatchTray, shelf: books }[name] ?? stations.get(name)?.top;
    if (!of) return null;
    of.getWorldPosition(v);
    if (name === 'shelf') v.y += 1.4;
    return v;
  };
  const swing = (part, axis, to) => tween(1300, k => { part.rotation[axis] = to * Math.sin(Math.PI * Math.min(1, k * 1.15 > 1 ? 1 : k * 1.15)); }, () => { part.rotation[axis] = 0; });
  function move({ kind, from, to }) {
    if (document.hidden || reduced() || tweens.size > 40) return;
    const w = stations.get(from) ?? stations.get(to), head = w?.who.head;
    if (from === to) { if (head) { const y = head.rotation.y; tween(700, k => { head.rotation.y = y + Math.sin(k * Math.PI * 4) * .35 * (1 - k); }); } return; }
    const a = spot(from), b = to === 'bin' ? spot(from)?.add(new T.Vector3(1.2, -.9, 1.1)) : spot(to);
    if (!a || !b) return;
    const p = sheet(scene);
    if (['approved', 'edited', 'auto', 'rejected', 'expired', 'failed'].includes(kind)) { const m = mark(kind === 'expired' || kind === 'failed' ? 'rejected' : kind); m.position.y = .04; p.add(m); }
    const high = Math.max(a.y, b.y) + (to === 'bin' ? .5 : 1.3) - Math.max(a.y, b.y);
    if (kind === 'approved' || kind === 'edited') swing(leaf, 'y', 1.5);
    if (kind === 'auto') swing(leaf, 'y', .5);
    if (kind === 'received') swing(flap, 'x', -1.1);
    tween(to === 'bin' ? 800 : 1150, k => {
      const e = ease(k);
      p.position.lerpVectors(a, b, e); p.position.y += Math.sin(Math.PI * e) * high;
      p.rotation.set(Math.sin(Math.PI * e) * .35, e * (to === 'bin' ? 2 : .25), 0);
      p.scale.setScalar(to === 'bin' && k > .7 ? Math.max(.01, 1 - (k - .7) / .3) : 1);
    }, () => { scene.remove(p); wake(); });
    p.position.copy(a);
  }

  const pile = (group, n, most) => {
    n = Math.min(n, most);
    if (group.children.length === n) return;
    group.clear();
    for (let i = 0; i < n; i++) { const p = sheet(group); p.position.set(((i * 37) % 7 - 3) * .012, i * .045, ((i * 53) % 7 - 3) * .012); p.rotation.y = ((i * 29) % 9 - 4) * .025; }
  };
  let shelfKey = '';
  function stack(list) {
    const key = list.join();
    if (key === shelfKey) return;
    shelfKey = key;
    books.clear();
    list.slice(0, 48).forEach((mode, i) => mesh(slab(.13, .52 + (i * 7 % 4) * .03, .55, .02), mode === 'private' ? ink : i % 3 ? white : mat('#dfe9ee'), -1.42 + (i % 16) * .19, [2, 1.05, .12][Math.floor(i / 16)], .02, books));
  }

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
    layout(); frame();
  }
  /** Brings the picture in line with the floor's state. */
  function show(floor, { received = 0, open = 0 } = {}) {
    const ids = floor.workers.map(w => w.id);
    for (const [id, s] of stations) if (!ids.includes(id)) { root.remove(s.group); stations.delete(id); }
    for (const w of floor.workers) {
      if (!stations.has(w.id)) { const s = station(w.id); stations.set(w.id, s); root.add(s.group); }
      pose(stations.get(w.id), w);
    }
    pile(doorTray, floor.door.waiting, 14); pile(hatchTray, open, 10); pile(inTray, received, 10);
    const queue = [];
    for (const j of floor.jobs.values()) for (let i = 0; i < Math.min(j.queued, 48); i++) queue.push(j.mode);
    stack(queue);
    layout(); wake();
  }
  /** Where a label goes, in pixels from the canvas's corner. */
  function where(name) {
    let v;
    if (stations.has(name)) v = stations.get(name).group.localToWorld(new T.Vector3(0, .35, 1.02));
    else if (name === 'desk') v = desk.localToWorld(new T.Vector3(0, 2.75, -1.6));
    else if (name === 'door') v = leaf.getWorldPosition(new T.Vector3()).add(new T.Vector3(.55, 2.75, 0));
    else if (name === 'hatch') v = flap.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, .65, 0));
    else v = shelf.localToWorld(size.w / size.h < 1.05 ? new T.Vector3(0, -.05, .5) : new T.Vector3(0, 2.95, 0));
    v.project(camera);
    return { x: (v.x + 1) / 2 * size.w, y: (1 - v.y) / 2 * size.h };
  }
  const ray = new T.Raycaster();
  function pick(x, y) {
    ray.setFromCamera(new T.Vector2(x / size.w * 2 - 1, 1 - y / size.h * 2), camera);
    for (const hit of ray.intersectObject(root, true)) for (let o = hit.object; o; o = o.parent) {
      if (o === desk) return 'desk';
      if (o === shelf) return 'shelf';
      if (o === leaf || o === doorTray) return 'door';
      if (o === flap || o === hatchTray) return 'hatch';
      for (const s of stations.values()) if (s.group === o) return s.id;
    }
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
    const p = sheet(stage); p.position.set(-1.25, 3.3, -1.6); p.rotation.set(.8, .35, .15); p.scale.setScalar(1.15);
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
  return { show, move, resize, setTheme, where, pick, portrait, poster, wake, turn(by) { yaw = Math.max(-.55, Math.min(.55, yaw + by)); frame(); }, face() { yaw = 0; frame(); }, get turned() { return yaw !== 0; }, get moving() { return tweens.size; } };
}
