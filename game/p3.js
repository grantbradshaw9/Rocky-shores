/* ============================================================
   RENDERING — an illustrated harbour, seen from above.
   Light comes from the north-west, so every shadow falls to the south-east.
   Everything on the water that isn't a boat (ripples, whitecaps, soundings of colour) is fixed to the
   world, so it slides past you and shows that you're moving.
   ============================================================ */
const rootCss = getComputedStyle(document.documentElement);
const COL = {};
['chart-deep', 'chart-shoal', 'chart-shoal-2', 'chart-contour', 'chart-land', 'chart-sand', 'chart-bldg', 'chart-bldg-edge', 'chart-tree', 'chart-rock', 'chart-ink', 'wood', 'wood-edge', 'magenta', 'foam', 'night', 'console', 'console-2', 'bezel', 'face', 'readout', 'muted', 'lamp', 'port', 'stbd', 'ok', 'crit']
  .forEach(k => { COL[k.replace(/-(\w)/g, (m, c) => c.toUpperCase())] = rootCss.getPropertyValue('--' + k).trim() || '#888'; });
const F_DISPLAY = '"Barlow Condensed","Arial Narrow",sans-serif', F_MONO = '"IBM Plex Mono",ui-monospace,monospace', F_CHART = '"IBM Plex Serif",Georgia,serif';
const BOAT_COLS = ['#F6F4EE', '#EEF2F4', '#F4EFE4', '#E3ECF0', '#F7F2E8', '#E8EDE6', '#F1E9DC', '#F3F3EF', '#E6EAF1', '#E2ECE2'];
const ACCENTS = ['#2B4C7E', '#9C3B33', '#2E7D86', '#1F3B57', '#3D6B45', '#B5823A', '#5B4A7A', '#24575E', '#8A4B2E', '#40505C'];
const PAL = {
  grass: '#9DB86E', sand: '#E8D6A4', wetSand: '#CDBB89', quay: '#C2BBAA', quayEdge: '#76705F', road: '#C9C2B1', roadLine: 'rgba(255,255,255,.7)', plaza: '#D9D0BC',
  roofs: ['#C46A43', '#AD563B', '#71828D', '#D2A453', '#ECE5D4', '#8E5B45', '#5F707A', '#B9743F'],
  tree: '#4E8744', treeHi: '#77AB5B', rock: '#8F8A80', rockHi: '#B9B3A6', rockLo: '#67635B',
  wood: '#A87D4E', woodDark: '#6B4E31', pontoon: '#DEDAD0', pontoonEdge: '#8F8A7E',
  shadow: 'rgba(6,30,40,.3)',
};
const LIGHT = { x: -.6, y: -.8 }, SHADOW = { x: .62, y: .78 }; // unit vectors: toward the sun, and the way shadows fall

const cv = document.getElementById('world'), ctx = cv.getContext('2d');
const nightCv = document.createElement('canvas'), nctx = nightCv.getContext('2d');
const view = { w: 1, h: 1, dpr: 1, cx: 0, cy: 0 };
const cam = { x: 900, y: 900, zoom: 6, rot: 0, user: 1, lx: 0, ly: 0 };
let RT = 0; // render time (always runs)

function resize() {
  const r = cv.getBoundingClientRect();
  view.dpr = Math.min(2, window.devicePixelRatio || 1); view.w = Math.max(1, r.width); view.h = Math.max(1, r.height);
  cv.width = Math.round(view.w * view.dpr); cv.height = Math.round(view.h * view.dpr);
  nightCv.width = Math.max(1, Math.round(view.w / 2)); nightCv.height = Math.max(1, Math.round(view.h / 2));
  view.cx = view.w / 2; view.cy = view.h * .56;
  buildMinimapBase();
  if (typeof buildGaugeCanvases === 'function') buildGaugeCanvases();
}
function setWorld() {
  const d = view.dpr, z = cam.zoom, c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  ctx.setTransform(d * z * c, d * z * s, -d * z * s, d * z * c, d * (view.cx - z * (c * cam.x - s * cam.y)), d * (view.cy - z * (s * cam.x + c * cam.y)));
}
function w2s(x, y) { const dx = x - cam.x, dy = y - cam.y, c = Math.cos(cam.rot), s = Math.sin(cam.rot); return [view.cx + (dx * c - dy * s) * cam.zoom, view.cy + (dx * s + dy * c) * cam.zoom]; }
function s2w(sx, sy) { const dx = (sx - view.cx) / cam.zoom, dy = (sy - view.cy) / cam.zoom, c = Math.cos(-cam.rot), s = Math.sin(-cam.rot); return [cam.x + dx * c - dy * s, cam.y + dx * s + dy * c]; }
function visBounds() {
  const p = [s2w(0, 0), s2w(view.w, 0), s2w(0, view.h), s2w(view.w, view.h)];
  return { x0: Math.min(...p.map(q => q[0])), y0: Math.min(...p.map(q => q[1])), x1: Math.max(...p.map(q => q[0])), y1: Math.max(...p.map(q => q[1])) };
}
const inVB = (x, y, r, vb) => x + r > vb.x0 && x - r < vb.x1 && y + r > vb.y0 && y - r < vb.y1;

/* ---------- colour helpers ---------- */
function hexRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function mix(a, b, t) { const A = typeof a === 'string' ? hexRgb(a) : a, B = typeof b === 'string' ? hexRgb(b) : b; return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`; }
const DEPTH_STOPS = [[0, '#A4D6C4'], [4, '#86C9BC'], [10, '#62B0B4'], [22, '#4596A8'], [45, '#337F98'], [80, '#296E8A'], [130, '#21627E'], [200, '#1B5671']];
function depthCol(d) { for (let i = 1; i < DEPTH_STOPS.length; i++) { const [d1, c1] = DEPTH_STOPS[i], [d0, c0] = DEPTH_STOPS[i - 1]; if (d <= d1) return mix(c0, c1, (d - d0) / (d1 - d0)); } return DEPTH_STOPS[DEPTH_STOPS.length - 1][1]; }
function polyPath(pts) { const p = new Path2D(); pts.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); p.closePath(); return p; }
function rectPath(path, x, y, w, h, ang) { // rotated rectangle, centred
  const c = Math.cos(ang), s = Math.sin(ang), a = w / 2, b = h / 2;
  path.moveTo(x + c * a - s * b, y + s * a + c * b); path.lineTo(x - c * a - s * b, y - s * a + c * b); path.lineTo(x - c * a + s * b, y - s * a - c * b); path.lineTo(x + c * a + s * b, y + s * a - c * b); path.closePath();
}

/* ---------- static world ---------- */
const BLD = [], TREES = [], TOWN_LIGHTS = [], WINDOWS = [], WHITECAPS = [], STONES = [];
let BLD_PATH, ROOF_PATHS, ROOF_SHADE, ROOF_RIDGE, TREE_PATH, TREE_HI, ROAD_PATH, PLAZA_PATH, LAND_CLIP, WT = null;
let rippleA, rippleB, rippleFar, grassPat;
const WT_K = .5, WT_PAD = 320;
const MARKS = [{ x: 2250, y: 330, r: 62 }, { x: 1600, y: 322, r: 42 }, { x: 248, y: 1250, r: 72 }, { x: 262, y: 900, r: 32 }, { x: 336, y: 602, r: 32 }, { x: 1925, y: 1160, r: 98 }, { x: 1000, y: 305, r: 28 }, { x: 1195, y: 314, r: 24 }, { x: 2146, y: 1112, r: 22 }];
// the coast road runs about 27 m inland behind the town and the west shore
const roadZone = (x, y) => (y < 445 && x > 560 && x < 2460) || (x < 470 && y > 430 && y < 1570);
function buildStatic() {
  for (const l of LAND) l.path = polyPath(l.pts);
  LAND_CLIP = new Path2D(); LAND_CLIP.addPath(LAND[0].path); LAND_CLIP.addPath(LAND[1].path);
  PIERS.forEach(p => {
    if (p.parallel) return; // floats along a wall come with their own tip and outward direction
    const ax = Math.cos(p.ang), ay = Math.sin(p.ang);
    const a = { x: p.x + ax * p.len / 2, y: p.y + ay * p.len / 2 }, b = { x: p.x - ax * p.len / 2, y: p.y - ay * p.len / 2 };
    const da = landDist(a.x, a.y), db = landDist(b.x, b.y);
    p.tip = da >= db ? a : b; p.root = da >= db ? b : a;
    p.out = { x: (p.tip.x - p.x) / (p.len / 2), y: (p.tip.y - p.y) / (p.len / 2) };
  });
  // buildings and trees
  const R = mulberry(42);
  for (let y = -60; y < 2100; y += 22) for (let x = -60; x < 2700; x += 22) {
    const jx = x + (R() - .5) * 11, jy = y + (R() - .5) * 11;
    const main = pip(jx, jy, LAND[0].pts), isl = !main && pip(jx, jy, LAND[1].pts);
    if (!main && !isl) continue;
    if (MARKS.some(m => Math.hypot(jx - m.x, jy - m.y) < m.r)) continue;
    const l = main ? LAND[0] : LAND[1], q = nearPoly(jx, jy, l.pts), d = q.d;
    if (main && roadZone(jx, jy) && d > 18 && d < 37) continue; // keep the road clear
    let dens;
    if (main) { if (d < 15 || d > 240) continue; const old = jy < 335 && jx > 650 && jx < 1500; dens = old ? .8 : (jy < 420 ? .55 : .3); if (d > 150) dens *= .45; }
    else { if (d < 22 || d > 110) continue; dens = .1; }
    if (R() > dens) { if (R() < (main ? .3 : .75)) TREES.push({ x: jx, y: jy, r: 2.6 + R() * 3.6 }); continue; }
    const a = l.pts[q.i], b = l.pts[(q.i + 1) % l.pts.length];
    const bd = { x: jx, y: jy, w: 9 + R() * 12, h: 7 + R() * 7, ang: Math.atan2(b[1] - a[1], b[0] - a[0]), roof: Math.floor(R() * PAL.roofs.length) };
    BLD.push(bd); if (R() < .45) WINDOWS.push({ x: jx + (R() - .5) * bd.w * .5, y: jy + (R() - .5) * bd.h * .5, r: 3 + R() * 3 });
  }
  for (let i = 0; i < 60; i++) { const a = R() * TAU, r = 30 + R() * 130; const x = 1960 + Math.cos(a) * r, y = 1160 + Math.sin(a) * r * .7; if (pip(x, y, LAND[1].pts) && nearPoly(x, y, LAND[1].pts).d > 12 && !MARKS.some(m => Math.hypot(x - m.x, y - m.y) < m.r * .8)) TREES.push({ x, y, r: 3 + R() * 3.5, palm: R() < .5 }); }
  BLD_PATH = new Path2D(); ROOF_PATHS = PAL.roofs.map(() => new Path2D()); ROOF_SHADE = new Path2D(); ROOF_RIDGE = new Path2D();
  for (const b of BLD) {
    rectPath(BLD_PATH, b.x, b.y, b.w, b.h, b.ang); rectPath(ROOF_PATHS[b.roof], b.x, b.y, b.w, b.h, b.ang);
    // hip roof: the half that faces away from the sun is in shade; ridge along the long side, hips to the corners
    const c = Math.cos(b.ang), s = Math.sin(b.ang), nx = -s, ny = c, shadeSide = nx * LIGHT.x + ny * LIGHT.y < 0 ? 1 : -1;
    rectPath(ROOF_SHADE, b.x + nx * shadeSide * b.h / 4, b.y + ny * shadeSide * b.h / 4, b.w, b.h / 2, b.ang);
    const r = Math.max(0, b.w / 2 - b.h / 2), e1 = [b.x + c * r, b.y + s * r], e0 = [b.x - c * r, b.y - s * r];
    ROOF_RIDGE.moveTo(e0[0], e0[1]); ROOF_RIDGE.lineTo(e1[0], e1[1]);
    for (const [ex, sx] of [[e1, 1], [e0, -1]]) for (const sy of [-1, 1]) { ROOF_RIDGE.moveTo(ex[0], ex[1]); ROOF_RIDGE.lineTo(b.x + c * sx * b.w / 2 + nx * sy * b.h / 2, b.y + s * sx * b.w / 2 + ny * sy * b.h / 2); }
  }
  TREE_PATH = new Path2D(); TREE_HI = new Path2D();
  for (const t of TREES) {
    TREE_PATH.moveTo(t.x + t.r, t.y); TREE_PATH.arc(t.x, t.y, t.r, 0, TAU);
    TREE_HI.moveTo(t.x - t.r * .25 + t.r * .55, t.y - t.r * .3); TREE_HI.arc(t.x - t.r * .25, t.y - t.r * .3, t.r * .55, 0, TAU);
  }
  // coast road and the small squares at the head of each pier
  ROAD_PATH = new Path2D();
  { const P = LAND[0].pts; let open = false;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 1) continue;
      let nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (!pip(mx + nx * 6, my + ny * 6, P)) { nx = -nx; ny = -ny; }
      for (let t = 0; t <= len; t += 8) {
        const x = a[0] + (b[0] - a[0]) * t / len + nx * 27, y = a[1] + (b[1] - a[1]) * t / len + ny * 27;
        if (roadZone(x, y) && pip(x, y, P)) { if (open) ROAD_PATH.lineTo(x, y); else { ROAD_PATH.moveTo(x, y); open = true; } } else open = false;
      }
    }
  }
  PLAZA_PATH = new Path2D();
  for (const p of PIERS) { if (!p.dock || DOCKS[p.dock].float) continue; rectPath(PLAZA_PATH, p.root.x - p.out.x * 7, p.root.y - p.out.y * 7, Math.abs(p.out.x) > .5 ? 14 : 26, Math.abs(p.out.x) > .5 ? 26 : 14, 0); }
  // rock armour along every breakwater and round the rock
  for (const l of LAND) {
    if (!l.thin) continue;
    const lo = new Path2D(), hi = new Path2D(), Rs = mulberry(l.pts.length * 31 + Math.round(l.bb.x0));
    for (let i = 0; i < l.pts.length; i++) {
      const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t < len; t += 2.1) for (const inset of [1.1, 3]) {
        const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; let x = a[0] + (b[0] - a[0]) * t / len, y = a[1] + (b[1] - a[1]) * t / len;
        const sg = pip(x + nx * 2, y + ny * 2, l.pts) ? 1 : -1; x += nx * sg * inset + (Rs() - .5) * .8; y += ny * sg * inset + (Rs() - .5) * .8;
        if (!pip(x, y, l.pts)) continue; const r = .5 + Rs() * .75, P = Rs() < .5 ? hi : lo; P.moveTo(x + r, y); P.arc(x, y, r, 0, TAU);
      }
    }
    STONES.push({ l, lo, hi });
  }
  for (const l of [LAND[0], LAND[1]]) for (let i = 0; i < l.pts.length; i++) {
    const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0; t < len; t += 60) { const x = a[0] + (b[0] - a[0]) * t / len, y = a[1] + (b[1] - a[1]) * t / len; if (x > -20 && x < 2620 && y > -20 && y < 2020 && R() < .8) TOWN_LIGHTS.push({ x, y }); }
  }
  // whitecaps live in open water; they show up when it blows
  const Rw = mulberry(5150);
  while (WHITECAPS.length < 520) { const x = -100 + Rw() * 2900, y = -100 + Rw() * 2300; if (openWater(x, y) && landDist(x, y) > 40) WHITECAPS.push({ x, y, k: Rw(), ph: Rw() * TAU, l: 2.5 + Rw() * 3.5 }); }
  // marinas: one path for every pontoon and finger, so a basin draws in a couple of calls
  for (const M of MARINAS) {
    M.pontoons = PONTOONS.filter(p => p.x > M.zone.x0 - 15 && p.x < M.zone.x1 + 15 && p.y > M.zone.y0 - 15 && p.y < M.zone.y1 + 15);
    M.path = new Path2D(); for (const p of M.pontoons) rectPath(M.path, p.x, p.y, p.L, p.W, p.ang);
    M.cx = (M.zone.x0 + M.zone.x1) / 2; M.cy = (M.zone.y0 + M.zone.y1) / 2; M.r = Math.hypot(M.zone.x1 - M.zone.x0, M.zone.y1 - M.zone.y0) / 2 + 20;
  }
  buildWaterTexture();
  rippleA = makeRipple(5, 150); rippleB = makeRipple(17, 150); rippleFar = makeRipple(29, 190, .3, .16); grassPat = makeGrass();
}
function buildWaterTexture() {
  const W = Math.round((WORLD.w + 2 * WT_PAD) * WT_K), H = Math.round((WORLD.h + 2 * WT_PAD) * WT_K);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.setTransform(WT_K, 0, 0, WT_K, WT_PAD * WT_K, WT_PAD * WT_K);
  g.fillStyle = depthCol(200); g.fillRect(-WT_PAD, -WT_PAD, WORLD.w + 2 * WT_PAD, WORLD.h + 2 * WT_PAD);
  // the Roads and the East Passage are deep water; the inner harbour a shade lighter
  const blob = (x, y, r, col, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = a; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; };
  blob(900, 1050, 520, '#2F7690', .55); blob(1500, 750, 380, '#2C728C', .4); blob(1800, 2000, 700, '#123F57', .5); blob(2700, 1200, 600, '#143F58', .45);
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    const d = 175 * Math.pow(1 - i / 30, 1.7) + 1.5; g.strokeStyle = depthCol(d); g.lineWidth = d * 2; g.globalAlpha = i < 4 ? .5 : 1;
    for (const l of LAND) { if (l.thin && d > (l.id === 'rock' ? 60 : 26)) continue; g.stroke(l.path); }
  }
  g.globalAlpha = 1; WT = c;
}
function makeRipple(seed, n, light = .26, dark = .14) {
  // little arched wavelets, the classic way to draw water from above: a lit crest over a shadowed trough
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), R = mulberry(seed); g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = R() * N, y = R() * N, r = 4 + R() * 6, span = .8 + R() * .7, a = .45 + R() * .55;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const cx = x + ox, cy = y + oy + r; if (cx + r < 0 || cx - r > N || cy - r - 4 > N || cy < -4) continue;
      g.lineWidth = 2.2; g.strokeStyle = `rgba(4,34,52,${dark * a})`; g.beginPath(); g.arc(cx, cy + 1.8, r, -Math.PI / 2 - span / 2, -Math.PI / 2 + span / 2); g.stroke();
      g.lineWidth = 1.6; g.strokeStyle = `rgba(255,255,255,${light * a})`; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2 - span / 2, -Math.PI / 2 + span / 2); g.stroke();
    }
  }
  return ctx.createPattern(c, 'repeat');
}
function makeGrass() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), R = mulberry(77);
  for (let i = 0; i < 260; i++) { const x = R() * N, y = R() * N, r = 4 + R() * 16; g.fillStyle = R() < .5 ? 'rgba(70,110,40,.16)' : 'rgba(210,220,140,.14)'; for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.beginPath(); g.arc(x + ox, y + oy, r, 0, TAU); g.fill(); } }
  return ctx.createPattern(c, 'repeat');
}

/* ---------- water ---------- */
function drawWater(vb) {
  const z = cam.zoom;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(WT, -WT_PAD, -WT_PAD, WORLD.w + 2 * WT_PAD, WORLD.h + 2 * WT_PAD);
  if (rippleA && rippleA.setTransform) {
    const W = vb.x1 - vb.x0, H = vb.y1 - vb.y0;
    const near = clamp((z - 1.4) / 2.2, 0, 1), far = clamp((5 - z) / 3, 0, 1), tw = .5 + .5 * Math.sin(RT * .9);
    if (near > 0) { // two sets that take turns to glint, so the water sparkles without drifting
      rippleA.setTransform(new DOMMatrix().scaleSelf(64 / 512)); rippleB.setTransform(new DOMMatrix().translateSelf(23, 41).scaleSelf(64 / 512));
      ctx.globalAlpha = near * (.35 + .65 * tw); ctx.fillStyle = rippleA; ctx.fillRect(vb.x0, vb.y0, W, H);
      ctx.globalAlpha = near * (1 - .65 * tw); ctx.fillStyle = rippleB; ctx.fillRect(vb.x0, vb.y0, W, H);
    }
    if (far > 0) { rippleFar.setTransform(new DOMMatrix().scaleSelf(260 / 512)); ctx.globalAlpha = far * .75; ctx.fillStyle = rippleFar; ctx.fillRect(vb.x0, vb.y0, W, H); }
    ctx.globalAlpha = 1;
  }
  // whitecaps when it blows: fixed spots that break and fade
  const k = clamp((ENV.ws - 6) / 7, 0, 1);
  if (k > 0) {
    // a breaking crest lies across the wind: a soft white smear with a brighter curl on its downwind edge
    const c = -Math.sin(ENV.wdir), s = Math.cos(ENV.wdir), dx = Math.cos(ENV.wdir) * .5, dy = Math.sin(ENV.wdir) * .5;
    ctx.strokeStyle = '#FFFFFF'; ctx.lineCap = 'round';
    for (const band of [0, 1, 2]) {
      const soft = new Path2D(), crest = new Path2D(); let any = false;
      for (const w of WHITECAPS) {
        if (w.k > k || !inVB(w.x, w.y, 6, vb)) continue;
        const ph = (Math.sin(RT * .55 + w.ph) + 1) / 2; if (Math.floor(ph * 3) !== band) continue;
        soft.moveTo(w.x - c * w.l / 2, w.y - s * w.l / 2); soft.quadraticCurveTo(w.x - dx, w.y - dy, w.x + c * w.l / 2, w.y + s * w.l / 2);
        crest.moveTo(w.x - c * w.l * .35 + dx, w.y - s * w.l * .35 + dy); crest.quadraticCurveTo(w.x + dx * 2, w.y + dy * 2, w.x + c * w.l * .35 + dx, w.y + s * w.l * .35 + dy); any = true;
      }
      if (!any) continue;
      const a = [.18, .45, .85][band];
      ctx.globalAlpha = a * .35; ctx.lineWidth = Math.max(1.6, 3.5 / z); ctx.stroke(soft);
      ctx.globalAlpha = a; ctx.lineWidth = Math.max(.45, 1.1 / z); ctx.stroke(crest);
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  }
}
function drawFoam() {
  const z = cam.zoom; ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 8 + Math.sin(RT * 1.1) * 2;
  for (const l of LAND) ctx.stroke(l.path);
  ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = Math.max(2.2 + Math.sin(RT * 1.4 + 1) * .6, 1.5 / z);
  for (const l of LAND) ctx.stroke(l.path);
}

/* ---------- land ---------- */
function drawLand(vb) {
  const z = cam.zoom;
  ctx.save(); ctx.clip(LAND_CLIP);
  ctx.fillStyle = PAL.grass; ctx.fillRect(vb.x0, vb.y0, vb.x1 - vb.x0, vb.y1 - vb.y0);
  if (grassPat && grassPat.setTransform) { grassPat.setTransform(new DOMMatrix().scaleSelf(120 / 256)); ctx.fillStyle = grassPat; ctx.fillRect(vb.x0, vb.y0, vb.x1 - vb.x0, vb.y1 - vb.y0); }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PAL.sand; ctx.lineWidth = 16; ctx.stroke(LAND[0].path); ctx.stroke(LAND[1].path);
  // beaches: Chapel Beach on the west shore and the resort's beach on the island
  for (const r of [[290, 500, 220, 260], [1700, 1050, 110, 240], [2050, 1280, 160, 120]]) { ctx.save(); ctx.beginPath(); ctx.rect(r[0] - r[2] / 2, r[1] - 20, r[2], r[3]); ctx.clip(); ctx.lineWidth = 46; ctx.stroke(LAND[0].path); ctx.stroke(LAND[1].path); ctx.restore(); }
  ctx.strokeStyle = PAL.wetSand; ctx.lineWidth = 5; ctx.stroke(LAND[0].path); ctx.stroke(LAND[1].path);
  // stone quays along the town front
  ctx.save(); ctx.beginPath(); ctx.rect(560, 200, 1900, 240); ctx.clip();
  ctx.strokeStyle = PAL.quay; ctx.lineWidth = 15; ctx.stroke(LAND[0].path);
  ctx.strokeStyle = PAL.quayEdge; ctx.lineWidth = 1.6; ctx.stroke(LAND[0].path); ctx.restore();
  ctx.fillStyle = PAL.plaza; ctx.fill(PLAZA_PATH);
  ctx.lineCap = 'round'; ctx.strokeStyle = '#B4AC99'; ctx.lineWidth = 8.4; ctx.stroke(ROAD_PATH);
  ctx.strokeStyle = PAL.road; ctx.lineWidth = 7; ctx.stroke(ROAD_PATH);
  if (z > 2.6) { ctx.setLineDash([3, 4]); ctx.strokeStyle = PAL.roadLine; ctx.lineWidth = .25; ctx.stroke(ROAD_PATH); ctx.setLineDash([]); }
  ctx.lineCap = 'butt';
  ctx.restore();
  // shadows first, then roofs and trees on top
  ctx.save(); ctx.translate(SHADOW.x * 2.6, SHADOW.y * 2.6); ctx.fillStyle = 'rgba(28,45,30,.24)'; ctx.fill(BLD_PATH); ctx.restore();
  ROOF_PATHS.forEach((p, i) => { ctx.fillStyle = PAL.roofs[i]; ctx.fill(p); });
  if (z > 1.1) { ctx.fillStyle = 'rgba(40,20,10,.17)'; ctx.fill(ROOF_SHADE); ctx.strokeStyle = 'rgba(60,35,25,.3)'; ctx.lineWidth = Math.max(.12, .7 / z); ctx.stroke(ROOF_RIDGE); }
  if (z > 2.2) { ctx.strokeStyle = 'rgba(70,50,40,.4)'; ctx.lineWidth = .9 / z; ctx.stroke(BLD_PATH); }
  drawLandmarks(z);
  ctx.save(); ctx.translate(SHADOW.x * 1.8, SHADOW.y * 1.8); ctx.fillStyle = 'rgba(25,45,25,.25)'; ctx.fill(TREE_PATH); ctx.restore();
  ctx.fillStyle = PAL.tree; ctx.fill(TREE_PATH); ctx.fillStyle = PAL.treeHi; ctx.globalAlpha = .55; ctx.fill(TREE_HI); ctx.globalAlpha = 1;
}
function drawRocks(vb) {
  const z = cam.zoom;
  for (const st of STONES) {
    const l = st.l; if (l.bb.x1 < vb.x0 || l.bb.x0 > vb.x1 || l.bb.y1 < vb.y0 || l.bb.y0 > vb.y1) continue;
    ctx.save(); ctx.translate(SHADOW.x * 1.2, SHADOW.y * 1.2); ctx.fillStyle = 'rgba(6,30,40,.3)'; ctx.fill(l.path); ctx.restore();
    ctx.fillStyle = PAL.rock; ctx.fill(l.path);
    if (z > 1.3) { ctx.fillStyle = PAL.rockLo; ctx.fill(st.lo); ctx.fillStyle = PAL.rockHi; ctx.fill(st.hi); }
    if (l.kind === 'breakwater' && z > .8) { ctx.strokeStyle = 'rgba(70,66,58,.6)'; ctx.lineWidth = Math.max(.15, .8 / z); ctx.stroke(l.path); }
  }
}
function roofBlock(x, y, w, h, ang, col, ht = 3) { // a building with shadow, roof shading and ridge
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(28,45,30,.25)'; ctx.save(); ctx.translate(SHADOW.x * ht, SHADOW.y * ht); ctx.rotate(ang); ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
  ctx.rotate(ang); ctx.fillStyle = col; ctx.fillRect(-w / 2, -h / 2, w, h);
  const nx = -Math.sin(ang), ny = Math.cos(ang), sd = nx * LIGHT.x + ny * LIGHT.y < 0 ? 1 : -1;
  ctx.fillStyle = 'rgba(40,20,10,.16)'; ctx.fillRect(-w / 2, sd > 0 ? 0 : -h / 2, w, h / 2);
  ctx.strokeStyle = 'rgba(60,35,25,.32)'; ctx.lineWidth = Math.max(.15, .7 / cam.zoom); const r = Math.max(0, w / 2 - h / 2);
  ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); for (const sx of [-1, 1]) for (const sy of [-1, 1]) { ctx.moveTo(sx * r, 0); ctx.lineTo(sx * w / 2, sy * h / 2); } ctx.stroke();
  ctx.restore();
}
function flatBlock(x, y, w, h, ang, col, ht = 3, edge) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(28,45,30,.25)'; ctx.save(); ctx.translate(SHADOW.x * ht, SHADOW.y * ht); ctx.rotate(ang); ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
  ctx.rotate(ang); ctx.fillStyle = col; ctx.fillRect(-w / 2, -h / 2, w, h);
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = Math.max(.2, .8 / cam.zoom); ctx.strokeRect(-w / 2 + .6, -h / 2 + .6, w - 1.2, h - 1.2); }
  ctx.restore();
}
function drawLandmarks(z) {
  // ferry terminal: glass-roofed hall and a canopy over the gangway
  flatBlock(2250, 330, 84, 32, 0, '#E3E5E3', 5, 'rgba(90,110,120,.6)');
  ctx.fillStyle = 'rgba(120,170,190,.65)'; ctx.fillRect(2214, 320, 72, 6);
  if (z > 1.5) { ctx.strokeStyle = 'rgba(80,100,110,.5)'; ctx.lineWidth = .3; ctx.beginPath(); for (let x = 2212; x < 2290; x += 4) { ctx.moveTo(x, 316); ctx.lineTo(x, 344); } ctx.stroke(); }
  flatBlock(2250, 352, 58, 7, 0, '#C9CDCB', 2);
  // fish market: long hall with a ribbed metal roof and boxes outside
  flatBlock(1600, 324, 58, 26, 0, '#9FAEB4', 4);
  if (z > 1.3) { ctx.strokeStyle = 'rgba(60,75,85,.45)'; ctx.lineWidth = .35; ctx.beginPath(); for (let x = 1574; x < 1628; x += 3) { ctx.moveTo(x, 312); ctx.lineTo(x, 336); } ctx.stroke(); }
  if (z > 2) for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#3E7FB0' : '#E0E3E2'; ctx.fillRect(1578 + i * 3.1, 341, 2.4, 1.8); }
  // harbour office with a flagpole
  roofBlock(1000, 303, 18, 24, 0, '#B85F3E', 4);
  // town marina office
  roofBlock(1195, 314, 20, 12, 0, '#ECE5D4', 3.5); ctx.fillStyle = '#2E7D86'; ctx.fillRect(1186, 309.5, 18, 2);
  // gannet marina office on the island
  roofBlock(2146, 1112, 14, 18, 0, '#ECE5D4', 3.5); ctx.fillStyle = '#2E7D86'; ctx.fillRect(2141, 1104, 2, 16);
  // boatyard: two sheds, a hardstand with boats on cradles, a travel lift
  roofBlock(238, 1222, 50, 30, 0, '#7D8B92', 6); roofBlock(238, 1280, 50, 30, 0, '#7D8B92', 6);
  ctx.fillStyle = '#CFC6B2'; ctx.fillRect(255, 1234, 40, 34);
  drawHull(268, 1246, -Math.PI / 2 + .1, 9, 3, { hull: '#F1EEE6', h: 1.6 }); drawHull(282, 1253, -Math.PI / 2 - .05, 10, 3.3, { hull: '#DCE6EA', h: 1.6 });
  ctx.strokeStyle = '#2B4C7E'; ctx.lineWidth = .8; ctx.strokeRect(290, 1241, 8, 12);
  // fuel tanks: round, white, with a highlight
  for (const y of [892, 910]) { ctx.fillStyle = 'rgba(28,45,30,.25)'; ctx.beginPath(); ctx.arc(262 + SHADOW.x * 3, y + SHADOW.y * 3, 7, 0, TAU); ctx.fill(); ctx.fillStyle = '#E8E6E0'; ctx.beginPath(); ctx.arc(262, y, 7, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.arc(259.5, y - 2.5, 2.6, 0, TAU); ctx.fill(); ctx.strokeStyle = '#B0453A'; ctx.lineWidth = .8; ctx.beginPath(); ctx.arc(262, y, 7, 0, TAU); ctx.stroke(); }
  // chapel: cross-shaped roof
  roofBlock(336, 603, 28, 9, 0, '#B9A99A', 5); roofBlock(330, 603, 9, 24, Math.PI / 2, '#B9A99A', 5);
  // island resort: hotel, pool, cabanas, umbrellas on the beach
  roofBlock(1905, 1150, 76, 22, .12, '#EFE9DC', 6);
  ctx.save(); ctx.translate(1952, 1190); ctx.rotate(.12); ctx.fillStyle = '#E4DCC8'; ctx.fillRect(-15, -9, 30, 18); ctx.fillStyle = '#5EC3D6'; ctx.fillRect(-10, -5, 20, 10); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-10, -5, 20, 2); ctx.restore();
  for (let i = 0; i < 6; i++) roofBlock(1850 + i * 18, 1222 + Math.sin(i) * 6, 7, 7, .3, '#C98B4F', 2);
  if (z > 1.6) for (let i = 0; i < 9; i++) { const x = 1772 + (i % 3) * 7, y = 1090 + Math.floor(i / 3) * 22 + (i % 2) * 4; ctx.fillStyle = ['#E0574A', '#F2C14E', '#3D8FC2'][i % 3]; ctx.beginPath(); ctx.arc(x, y, 1.4, 0, TAU); ctx.fill(); }
  // lighthouse at the breakwater head: white tower, red band
  ctx.fillStyle = 'rgba(6,30,40,.3)'; ctx.beginPath(); ctx.arc(1150 + SHADOW.x * 6, 1600 + SHADOW.y * 6, 5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#FBFAF6'; ctx.beginPath(); ctx.arc(1150, 1600, 5, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#C0392B'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(1150, 1600, 3.3, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#2D3B44'; ctx.beginPath(); ctx.arc(1150, 1600, 1.4, 0, TAU); ctx.fill();
}
function drawZones() {
  const z = cam.zoom;
  for (const w of WORKS) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(242,190,60,.13)'; ctx.lineWidth = w.r * 2;
    ctx.beginPath(); w.pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke();
    ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(242,190,60,.55)'; ctx.lineWidth = Math.max(.4, 1.2 / z); ctx.lineCap = 'butt';
    // outline of the capsule: offset both sides of each leg
    ctx.beginPath();
    for (let i = 0; i < w.pts.length - 1; i++) { const a = w.pts[i], b = w.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L * w.r, ny = (b[0] - a[0]) / L * w.r; for (const sd of [-1, 1]) { ctx.moveTo(a[0] + nx * sd, a[1] + ny * sd); ctx.lineTo(b[0] + nx * sd, b[1] + ny * sd); } }
    ctx.stroke(); ctx.setLineDash([]);
  }
}

/* ---------- piers, pontoons, people ---------- */
function localShadow(ang, h) { const c = Math.cos(ang), s = Math.sin(ang), x = SHADOW.x * h, y = SHADOW.y * h; return [x * c + y * s, -x * s + y * c]; }
function drawPiers(vb) {
  const z = cam.zoom;
  for (const p of PIERS) {
    if (!inVB(p.x, p.y, p.len / 2 + 5, vb)) continue;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
    const [sx, sy] = localShadow(p.ang, 1.1);
    ctx.fillStyle = PAL.shadow; ctx.fillRect(-p.len / 2 + sx, -p.wid / 2 + sy, p.len, p.wid);
    // pilings stick out a touch either side of the deck
    if (z > 1.2) { ctx.fillStyle = PAL.woodDark; ctx.beginPath(); for (let x = -p.len / 2 + 2; x < p.len / 2; x += 4) for (const y of [-p.wid / 2 - .1, p.wid / 2 + .1]) { ctx.moveTo(x + .38, y); ctx.arc(x, y, .38, 0, TAU); } ctx.fill(); }
    ctx.fillStyle = PAL.wood; ctx.fillRect(-p.len / 2, -p.wid / 2, p.len, p.wid);
    if (z > 2.2) {
      ctx.strokeStyle = 'rgba(70,48,26,.3)'; ctx.lineWidth = .08; ctx.beginPath();
      for (let x = -p.len / 2; x < p.len / 2; x += .9) { ctx.moveTo(x, -p.wid / 2); ctx.lineTo(x, p.wid / 2); } ctx.stroke();
      ctx.fillStyle = 'rgba(255,240,210,.12)'; ctx.fillRect(-p.len / 2, -p.wid / 2, p.len, p.wid * .35);
    }
    ctx.strokeStyle = PAL.woodDark; ctx.lineWidth = Math.max(.25, 1.1 / z); ctx.strokeRect(-p.len / 2, -p.wid / 2, p.len, p.wid);
    if (z > 1.8 && p.dock) {
      ctx.fillStyle = '#2A2A28'; ctx.beginPath();
      for (let x = -p.len / 2 + 4; x < p.len / 2 - 1; x += 9) for (const y of [-p.wid / 2 + .55, p.wid / 2 - .55]) { ctx.moveTo(x + .35, y); ctx.arc(x, y, .35, 0, TAU); }
      ctx.fill();
      ctx.fillStyle = '#F4E9C8'; for (let x = -p.len / 2 + 10; x < p.len / 2; x += 22) { ctx.beginPath(); ctx.arc(x, 0, .32, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
    const D = p.dock && DOCKS[p.dock];
    if (D && D.fuel && z > 1.2) {
      const ax = Math.cos(p.ang), ay = Math.sin(p.ang), par = p.parallel;
      const tx = par ? p.x + ax * 3 : p.tip.x - p.out.x * (D.float ? 4 : 6), ty = par ? p.y + ay * 3 : p.tip.y - p.out.y * (D.float ? 4 : 6), dx = par ? ax : p.out.x, dy = par ? ay : p.out.y;
      for (const k of (D.float ? [0] : [0, 6])) { ctx.save(); ctx.translate(tx - dx * k, ty - dy * k); ctx.rotate(p.ang); ctx.fillStyle = 'rgba(6,30,40,.3)'; ctx.fillRect(-1.0, -.6, 2.4, 1.6); ctx.fillStyle = '#D0453A'; ctx.fillRect(-1.2, -.8, 2.4, 1.6); ctx.fillStyle = '#F7E9C8'; ctx.fillRect(-.6, -.3, 1.2, .6); ctx.restore(); }
    }
    if (D && D.pax) drawCrowd(p.dock, p.tip.x - p.out.x * 5, p.tip.y - p.out.y * 5, Math.atan2(-p.out.y, -p.out.x), p.wid);
  }
}
function drawMarinas(vb) {
  const z = cam.zoom;
  for (const M of MARINAS) {
    if (!inVB(M.cx, M.cy, M.r, vb)) continue;
    ctx.save(); ctx.translate(SHADOW.x * .9, SHADOW.y * .9); ctx.fillStyle = PAL.shadow; ctx.fill(M.path); ctx.restore();
    ctx.fillStyle = PAL.pontoon; ctx.fill(M.path);
    ctx.strokeStyle = PAL.pontoonEdge; ctx.lineWidth = Math.max(.12, .7 / z); ctx.stroke(M.path);
    if (z > 2.6) { // cleats at finger tips, power posts along the main pontoons
      ctx.fillStyle = '#3A3F42';
      for (const p of M.pontoons) {
        const ax = Math.cos(p.ang), ay = Math.sin(p.ang);
        if (p.sub === 'finger') { ctx.beginPath(); ctx.arc(p.x1 - ax * .5, p.y1 - ay * .5, .22, 0, TAU); ctx.arc(p.x + ax * .5, p.y + ay * .5, .22, 0, TAU); ctx.fill(); }
        else for (let s = -p.L / 2 + 6; s < p.L / 2; s += 12) { ctx.fillStyle = '#F2F0EA'; ctx.fillRect(p.x + ax * s - .4, p.y + ay * s - .4, .8, .8); ctx.fillStyle = '#2E7D86'; ctx.fillRect(p.x + ax * s - .4, p.y + ay * s - .4, .8, .3); }
      }
    }
    // visitor berths are painted on the pontoon; yours is lit up
    const mine = G.mb && BERTH_BY_ID[G.mb[M.id]];
    for (const b of M.berths) { if (b === mine) continue; berthOutline(b, 'rgba(255,255,255,.55)', [1.2, 1.2], Math.max(.15, .9 / z)); }
    if (mine) {
      berthOutline(mine, COL.magenta, [2, 1.4], Math.max(.25, 2 / z), .14 + .08 * Math.sin(RT * 3));
      if (z > 1.4) { const c = berthCenter(mine), [sx, sy] = w2s(c.x, c.y); ctx.save(); ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; haloText(mine.label, sx, sy, `700 ${z > 3 ? 13 : 11}px ${F_DISPLAY}`, '#FFFFFF', 'rgba(120,20,70,.85)', 4); ctx.restore(); }
    }
    drawCrowd(M.id, M.wait.x + Math.cos(M.wait.ang) * 6, M.wait.y + Math.sin(M.wait.ang) * 6, M.wait.ang + Math.PI, M.wait.wid);
  }
}
function berthRect(b) { // the water a berth occupies, in its own frame: along (s) and out from the pontoon (t)
  if (b.kind === 'slip') return { s0: -b.len / 2 - 1, s1: b.len / 2 + 1, t0: b.wid / 2, t1: b.wid / 2 + b.room };
  return { s0: -b.len / 2, s1: b.len / 2, t0: b.wid / 2, t1: b.wid / 2 + 6.5 };
}
function berthCenter(b) { const r = berthRect(b), ax = Math.cos(b.ang), ay = Math.sin(b.ang), nx = -ay * b.side, ny = ax * b.side, s = (r.s0 + r.s1) / 2, t = (r.t0 + r.t1) / 2; return { x: b.x + ax * s + nx * t, y: b.y + ay * s + ny * t }; }
function berthOutline(b, col, dash, lw, fillA) {
  const r = berthRect(b);
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.ang); if (b.side < 0) ctx.scale(1, -1);
  if (fillA) { ctx.fillStyle = col; ctx.globalAlpha = fillA; ctx.fillRect(r.s0, r.t0, r.s1 - r.s0, r.t1 - r.t0); ctx.globalAlpha = 1; }
  ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(r.s0, r.t0, r.s1 - r.s0, r.t1 - r.t0); ctx.setLineDash([]);
  ctx.restore();
}
const CLOTHES = ['#3F5E8C', '#B5523B', '#E0B341', '#4E7D5B', '#7C4E8C', '#D9D4C7', '#2C3A44', '#C27C9C', '#E2805A', '#5A8FBF'];
const SKIN = ['#F0CDA8', '#D9A47A', '#A86F4B', '#7A4D33', '#EBC29B'];
function drawCrowd(id, x0, y0, ang, wid) {
  const q = G.docks[id]; if (!q) return;
  let n = q.queue.reduce((a, g) => a + g.size, 0);
  for (const op of (V ? V.xfer : [])) if (op.kind === 'on' && op.g.from === id) n += op.g.size - op.g.n;
  for (const op of (V ? V.xfer : [])) if (op.kind === 'off' && op.g.dest === id) n += op.g.size - op.g.n;
  n = Math.min(n, 40); if (!n) return;
  const ax = Math.cos(ang), ay = Math.sin(ang), nx = -ay, ny = ax, z = cam.zoom, cols = wid > 5 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    const along = row * 1.25 + (col % 2) * .35, across = (col - (cols - 1) / 2) * Math.min(1.1, (wid - 1) / cols);
    const x = x0 + ax * along + nx * across, y = y0 + ay * along + ny * across, bob = Math.sin(RT * 2 + i) * .04;
    ctx.fillStyle = CLOTHES[(i * 7 + id.length) % CLOTHES.length]; ctx.beginPath(); ctx.ellipse(x + bob, y, .42, .3, ang, 0, TAU); ctx.fill();
    if (z > 3) { ctx.fillStyle = SKIN[(i * 3 + id.length) % SKIN.length]; ctx.beginPath(); ctx.arc(x + bob, y, .17, 0, TAU); ctx.fill(); }
  }
}
function drawBuoys(vb) {
  const z = cam.zoom, r = Math.max(1.2, 3.2 / z), pr = Math.max(.6, 2.2 / z);
  for (const p of POTS) {
    if (!inVB(p.x, p.y, 4, vb)) continue; const bob = Math.sin(RT * 1.7 + p.ph) * .08;
    ctx.globalAlpha = p.under > 0 ? .3 + .7 * clamp(1 - p.under / 1.6, 0, 1) : 1;
    ctx.fillStyle = 'rgba(6,30,40,.3)'; ctx.beginPath(); ctx.arc(p.x + bob + SHADOW.x * .5, p.y + SHADOW.y * .5, pr, 0, TAU); ctx.fill();
    ctx.fillStyle = '#F08A24'; ctx.beginPath(); ctx.arc(p.x + bob, p.y, pr, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(p.x + bob - pr * .3, p.y - pr * .3, pr * .35, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const b of BUOYS) {
    if (!inVB(b.x, b.y, 6, vb)) continue; const bob = Math.sin(RT * 1.3 + b.ph) * .1;
    const x = b.x + bob, y = b.y;
    if (b.under > 0) ctx.globalAlpha = .3 + .7 * clamp(1 - b.under / 1.6, 0, 1); // shoved under, bobbing back up
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, TAU); ctx.fill(); // a ring of foam where it bobs
    ctx.fillStyle = 'rgba(6,30,40,.35)'; ctx.beginPath(); ctx.arc(x + SHADOW.x * r * .6, y + SHADOW.y * r * .6, r, 0, TAU); ctx.fill();
    ctx.fillStyle = b.k === 'g' ? '#2E9E5F' : b.k === 'r' ? '#D2443A' : '#1F2A30'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    if (b.k === 'd') { ctx.strokeStyle = '#D2443A'; ctx.lineWidth = r * .35; ctx.beginPath(); ctx.arc(x, y, r * .55, 0, TAU); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(x - r * .32, y - r * .32, r * .35, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/* ---------- boats ---------- */
function hullPath(L, B, cat) {
  const p = new Path2D();
  if (cat) {
    const hw = B * .24;
    for (const sg of [-1, 1]) { const yc = sg * (B / 2 - hw / 2); p.moveTo(L / 2, yc); p.quadraticCurveTo(L * .36, yc + hw / 2, L * .2, yc + hw / 2); p.lineTo(-L / 2, yc + hw / 2); p.lineTo(-L / 2, yc - hw / 2); p.lineTo(L * .2, yc - hw / 2); p.quadraticCurveTo(L * .36, yc - hw / 2, L / 2, yc); p.closePath(); }
    p.rect(-L / 2 + .4, -B / 2 + hw * .6, L * .74, B - hw * 1.2);
    return p;
  }
  p.moveTo(L / 2, 0);
  p.bezierCurveTo(L * .42, B * .3, L * .24, B / 2, L * .04, B / 2);
  p.lineTo(-L / 2 + .3, B * .46); p.quadraticCurveTo(-L / 2, B * .46, -L / 2, B * .38);
  p.lineTo(-L / 2, -B * .38); p.quadraticCurveTo(-L / 2, -B * .46, -L / 2 + .3, -B * .46);
  p.lineTo(L * .04, -B / 2); p.bezierCurveTo(L * .24, -B / 2, L * .42, -B * .3, L / 2, 0);
  p.closePath(); return p;
}
const HPATH_CACHE = new Map();
function hp(L, B, cat) { const k = L + ':' + B + ':' + (cat ? 1 : 0); let p = HPATH_CACHE.get(k); if (!p) { p = hullPath(L, B, cat); HPATH_CACHE.set(k, p); } return p; }
const SHADE_CACHE = new Map();
function hullShades(hex) { let s = SHADE_CACHE.get(hex); if (!s) { const c = hexRgb(hex); s = [mix(c, [255, 255, 255], .35), mix(c, [20, 40, 55], .22), mix(c, [20, 30, 40], .55)]; SHADE_CACHE.set(hex, s); } return s; }
function drawHull(x, y, psi, L, B, o = {}) {
  const z = cam.zoom, path = hp(L, B, o.cat), c = Math.cos(psi), s = Math.sin(psi);
  ctx.save(); ctx.translate(x, y); ctx.rotate(psi);
  const h = o.h ?? (.45 + L * .025), sx = SHADOW.x * h, sy = SHADOW.y * h;
  ctx.save(); ctx.translate(sx * c + sy * s, -sx * s + sy * c); ctx.fillStyle = 'rgba(4,26,38,.32)'; ctx.fill(path); ctx.restore();
  if (o.under) o.under(L, B, z);
  const hull = o.hull || '#F2F0EA', [lite, dark, edge] = hullShades(hull);
  if (z > 1.2) { // sunlit side brighter: the light direction, turned into the boat's frame
    const lx = LIGHT.x * c + LIGHT.y * s, ly = -LIGHT.x * s + LIGHT.y * c, g = ctx.createLinearGradient(lx * B * .6, ly * B * .6, -lx * B * .6, -ly * B * .6);
    g.addColorStop(0, lite); g.addColorStop(.45, hull); g.addColorStop(1, dark); ctx.fillStyle = g;
  } else ctx.fillStyle = hull;
  ctx.fill(path);
  ctx.strokeStyle = edge; ctx.lineWidth = Math.max(.07, .9 / z); ctx.stroke(path);
  if (o.draw) o.draw(L, B, z);
  else if (o.style) drawDeckStyle(o.style, L, B, z, o);
  else { ctx.fillStyle = o.deck || 'rgba(34,49,58,.12)'; ctx.fillRect(-L * .32, -B * .3, L * .45, B * .6); }
  ctx.restore();
}
// deck layouts for the boats you share the harbour with
function drawDeckStyle(style, L, B, z, o) {
  const acc = o.accent || '#2B4C7E';
  if (style === 'sail') {
    ctx.fillStyle = '#C9A26B'; ctx.beginPath(); ctx.ellipse(-L * .05, 0, L * .4, B * .36, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#F4F2EC'; ctx.fillRect(-L * .1, -B * .24, L * .3, B * .48);
    ctx.fillStyle = 'rgba(120,170,190,.8)'; ctx.fillRect(L * .16, -B * .18, L * .03, B * .36);
    ctx.fillStyle = acc; ctx.fillRect(-L * .36, -B * .07, L * .48, B * .14); // sail cover on the boom
    ctx.fillStyle = '#2D3B44'; ctx.beginPath(); ctx.arc(L * .12, 0, Math.max(.12, B * .06), 0, TAU); ctx.fill();
  } else if (style === 'rib') {
    ctx.strokeStyle = acc === '#ECE5D4' ? '#5F6B70' : '#4A5358'; ctx.lineWidth = B * .22; ctx.stroke(hp(L * .92, B * .78)); ctx.fillStyle = '#3A4246'; ctx.fillRect(-L * .3, -B * .16, L * .5, B * .32);
    ctx.fillStyle = '#E9E6DE'; ctx.fillRect(-L * .02, -B * .13, L * .12, B * .26);
  } else if (style === 'yacht') {
    ctx.fillStyle = '#C9A26B'; ctx.fillRect(-L * .49, -B * .4, L * .16, B * .8);
    ctx.fillStyle = '#F7F7F4'; ctx.fillRect(-L * .32, -B * .41, L * .62, B * .82);
    ctx.fillStyle = '#24394B'; ctx.fillRect(-L * .3, -B * .41, L * .56, B * .07); ctx.fillRect(-L * .3, B * .34, L * .56, B * .07);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-L * .24, -B * .28, L * .36, B * .56);
    ctx.fillStyle = 'rgba(30,50,65,.55)'; ctx.fillRect(L * .08, -B * .24, L * .04, B * .48);
    if (z > 2) { ctx.fillStyle = '#E6E2D6'; for (let i = 0; i < 3; i++) ctx.fillRect(-L * .44 + i * L * .045, -B * .12, L * .03, B * .24); }
  } else { // motor cruiser
    ctx.fillStyle = '#E9E3D3'; ctx.fillRect(-L * .46, -B * .36, L * .26, B * .72);
    ctx.fillStyle = '#FBFBF8'; ctx.fillRect(-L * .2, -B * .32, L * .38, B * .64);
    ctx.fillStyle = 'rgba(30,50,65,.6)'; ctx.fillRect(L * .14, -B * .28, L * .04, B * .56);
    ctx.fillStyle = acc; ctx.globalAlpha = .85; ctx.fillRect(-L * .2, -B * .32, L * .06, B * .64); ctx.globalAlpha = 1;
  }
  if (o.fishing) { ctx.fillStyle = '#E07A3A'; ctx.fillRect(-L * .45, -B * .25, L * .12, B * .5); }
}
function drawStaticBoats(vb) {
  for (const m of MOORED) if (inVB(m.x, m.y, m.L, vb)) drawHull(m.x, m.y, m.ang, m.L, m.W, { hull: m.style === 'rib' ? '#5B6469' : BOAT_COLS[m.hue % BOAT_COLS.length], style: m.style || 'motor', accent: ACCENTS[m.hue % ACCENTS.length], fishing: m.fishing, h: .4 + m.L * .02 });
  for (const a of ANCHORED) if (inVB(a.x, a.y, a.L + 12, vb)) {
    if (cam.zoom > 2) { ctx.strokeStyle = 'rgba(20,30,35,.45)'; ctx.lineWidth = .12; ctx.beginPath(); ctx.moveTo(a.x + Math.cos(a.ang) * a.L / 2, a.y + Math.sin(a.ang) * a.L / 2); ctx.lineTo(a.ax, a.ay); ctx.lineTo(a.ax + Math.cos(a.ang) * 9, a.ay + Math.sin(a.ang) * 9); ctx.stroke(); }
    drawHull(a.x, a.y, a.ang, a.L, a.W, { hull: BOAT_COLS[a.hue % BOAT_COLS.length], style: a.hue % 2 ? 'sail' : 'motor', accent: ACCENTS[a.hue % ACCENTS.length] });
  }
}
function drawAI(vb) {
  for (const a of AIB) {
    if (!inVB(a.x, a.y, a.L, vb)) continue;
    if (V.traffic && V.traffic.a === a) { ctx.strokeStyle = COL.crit; ctx.lineWidth = 2.5 / cam.zoom; ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]); ctx.beginPath(); ctx.arc(a.x, a.y, a.L * .7 + 8, 0, TAU); ctx.stroke(); ctx.setLineDash([]); }
    if (a.boatKind === 'taxi') drawHull(a.x, a.y, a.psi, a.L, a.B, {
      hull: '#FBF5E4', draw: (L, B) => {
        ctx.fillStyle = '#D9A72F'; ctx.fillRect(-L * .2, -B * .34, L * .4, B * .68);
        ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(-L * .2, -B * .34, L * .4, B * .12);
        ctx.fillStyle = 'rgba(30,50,65,.6)'; ctx.fillRect(L * .17, -B * .3, L * .03, B * .6);
        ctx.fillStyle = '#E8E1CF'; ctx.fillRect(-L * .46, -B * .36, L * .24, B * .72);
      }
    });
    else if (a.boatKind === 'dredger') drawHull(a.x, a.y, a.psi, a.L, a.B, {
      hull: '#8A6248', draw: (L, B) => {
        ctx.fillStyle = '#6A5244'; ctx.fillRect(-L * .46, -B * .42, L * .86, B * .84);
        ctx.fillStyle = '#4A3A32'; ctx.fillRect(-L * .2, -B * .3, L * .45, B * .6);
        ctx.fillStyle = '#E2B53B'; ctx.fillRect(-L * .44, -B * .12, L * .14, B * .24);
        ctx.strokeStyle = '#E2B53B'; ctx.lineWidth = .5; ctx.beginPath(); ctx.moveTo(-L * .05, 0); ctx.lineTo(L * .48, B * .1 * Math.sin(RT * .3)); ctx.stroke();
        ctx.fillStyle = '#3A2E28'; ctx.beginPath(); ctx.arc(L * .48, B * .1 * Math.sin(RT * .3), 1, 0, TAU); ctx.fill();
      }
    });
    else if (a.boatKind === 'kayak') drawHull(a.x, a.y, a.psi, a.L, a.B, {
      hull: a.back ? (a.back > 10 ? '#3D8FC2' : '#E2C23A') : '#E8853A', h: .2, draw: (L, B) => {
        ctx.fillStyle = '#2D3B44'; ctx.beginPath(); ctx.arc(0, 0, .32, 0, TAU); ctx.fill();
        const sw = Math.sin(RT * 3 + (a.back || 0)) * .5; ctx.strokeStyle = '#2D3B44'; ctx.lineWidth = .1; ctx.beginPath(); ctx.moveTo(sw, -1.1); ctx.lineTo(-sw, 1.1); ctx.stroke();
      }
    });
    else if (a.boatKind === 'ferry') drawHull(a.x, a.y, a.psi, a.L, a.B, {
      hull: '#F5F3EC', h: 1.6, draw: (L, B, z) => {
        ctx.fillStyle = '#E2DED2'; ctx.fillRect(-L * .42, -B * .38, L * .72, B * .76);
        ctx.fillStyle = '#F8F7F2'; ctx.fillRect(-L * .3, -B * .3, L * .5, B * .6);
        ctx.fillStyle = 'rgba(30,50,65,.55)'; ctx.fillRect(-L * .3, -B * .34, L * .5, B * .04); ctx.fillRect(-L * .3, B * .3, L * .5, B * .04);
        ctx.fillStyle = '#C24A3A'; ctx.fillRect(-L * .1, -B * .14, L * .08, B * .28);
        ctx.fillStyle = '#2D3B44'; ctx.fillRect(L * .2, -B * .32, L * .06, B * .64);
        if (z > 2) { ctx.fillStyle = '#D9A72F'; for (let i = 0; i < 4; i++) ctx.fillRect(-L * .4, -B * .3 + i * B * .18, L * .05, B * .1); }
      }
    });
    else if (a.boatKind === 'fish') drawHull(a.x, a.y, a.psi, a.L, a.B, {
      hull: '#3F6E54', draw: (L, B) => {
        ctx.fillStyle = '#E6E1D3'; ctx.fillRect(L * .02, -B * .3, L * .22, B * .6);
        ctx.fillStyle = 'rgba(30,50,65,.6)'; ctx.fillRect(L * .2, -B * .26, L * .03, B * .52);
        ctx.fillStyle = '#E07A3A'; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-L * .3 + i * .9, (i % 2 ? .6 : -.6), .35, 0, TAU); ctx.fill(); }
        ctx.strokeStyle = '#2D3B44'; ctx.lineWidth = .12; ctx.beginPath(); ctx.moveTo(-L * .1, 0); ctx.lineTo(-L * .5, 0); ctx.stroke();
      }
    });
    else drawHull(a.x, a.y, a.psi, a.L, a.B, {
      hull: '#F7F5EE', draw: (L, B) => {
        ctx.fillStyle = '#C9A26B'; ctx.beginPath(); ctx.ellipse(-L * .08, 0, L * .36, B * .32, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(34,49,58,.14)'; ctx.fillRect(-L * .35, -B * .2, L * .28, B * .4);
        // sail: boom swings to leeward; the sail itself throws a soft shadow
        const rel = wrapPi(ENV.wdir - a.psi); const side = rel > 0 ? 1 : -1;
        const boom = clamp(Math.abs(rel) * .5, .2, 1.2) * side;
        const sail = new Path2D(); sail.moveTo(L * .12, 0); sail.quadraticCurveTo(L * .12 - Math.cos(boom) * L * .3, Math.sin(boom) * L * .45 + side * 1.2, L * .12 - Math.cos(boom) * L * .55, Math.sin(boom) * L * .55); sail.closePath();
        ctx.save(); ctx.translate(1.2, 1.6); ctx.fillStyle = 'rgba(4,26,38,.18)'; ctx.fill(sail); ctx.restore();
        ctx.strokeStyle = '#2D3B44'; ctx.lineWidth = .14; ctx.fillStyle = 'rgba(252,250,244,.97)'; ctx.fill(sail); ctx.stroke(sail);
        ctx.fillStyle = '#2D3B44'; ctx.beginPath(); ctx.arc(L * .12, 0, .22, 0, TAU); ctx.fill();
      }
    });
  }
}
function drawPlayerBoat() {
  const H = S.H, L = S.L, B = S.B, z = cam.zoom;
  const boarded = G.aboard.reduce((a, g) => a + (g.boarding ? g.n : g.n || g.size), 0);
  drawHull(V.x, V.y, V.psi, L, B, {
    cat: S.cat, hull: H.kind === 'limo' ? '#94602F' : '#FBFAF5', h: .5 + L * .03,
    // Steering gear, drawn so it swings the way the real thing does. Local +y is starboard and V.rudder > 0 is
    // starboard helm, so every blade or leg turns by -V.rudder: wheel to starboard puts the trailing edge (or the
    // prop) out to starboard, which kicks the stern to port and the bow to starboard.
    under: (L, B, z) => {
      const w = Math.max(.6 / z, .08);
      if (S.drive === 'sterndrive') { // drive leg under the swim platform, prop behind it
        ctx.save(); ctx.translate(-L / 2 + .15, 0); ctx.rotate(-V.rudder);
        ctx.fillStyle = '#2D3B44'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-1.05, -.2, 1.05, .4, .18) : ctx.rect(-1.05, -.2, 1.05, .4); ctx.fill();
        ctx.fillStyle = '#7C8A90'; ctx.fillRect(-1.05, -.42, .16, .84); ctx.restore();
      } else if (S.drive === 'inboard' || S.drive === 'twin') { // rudder blades just aft of the transom
        const len = clamp(L * .085, .9, 1.7), ys = S.drive === 'twin' ? [-B * .28, B * .28] : [0];
        ctx.fillStyle = '#2D3B44'; ctx.strokeStyle = '#2D3B44'; ctx.lineWidth = w;
        for (const y of ys) {
          ctx.save(); ctx.translate(-L / 2 + len * .18, y); ctx.rotate(-V.rudder);
          ctx.beginPath(); ctx.moveTo(.08, 0); ctx.lineTo(-len * .25, -.14); ctx.lineTo(-len, -.06); ctx.lineTo(-len, .06); ctx.lineTo(-len * .25, .14); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      }
    },
    draw: (L, B, z) => {
      if (S.drive === 'outboard') { // the outboard swings with the wheel: you can see where the thrust points
        ctx.save(); ctx.translate(-L / 2 + .1, 0); ctx.rotate(-V.rudder);
        ctx.fillStyle = '#2D3B44'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-1.15, -.32, 1.15, .64, .25) : ctx.rect(-1.15, -.32, 1.15, .64); ctx.fill();
        ctx.fillStyle = '#5E6E76'; ctx.fillRect(-1, -.18, .5, .36); ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(-1.05, -.3, .9, .12); ctx.restore();
      }
      ctx.fillStyle = H.accent; ctx.globalAlpha = .92;
      if (!S.cat) { ctx.beginPath(); ctx.moveTo(L * .5 - .2, 0); ctx.bezierCurveTo(L * .42, B * .28, L * .26, B * .46, L * .1, B * .47); ctx.lineTo(L * .1, B * .4); ctx.bezierCurveTo(L * .24, B * .38, L * .38, B * .22, L * .44, 0); ctx.bezierCurveTo(L * .38, -B * .22, L * .24, -B * .38, L * .1, -B * .4); ctx.lineTo(L * .1, -B * .47); ctx.bezierCurveTo(L * .26, -B * .46, L * .42, -B * .28, L * .5 - .2, 0); ctx.fill(); }
      ctx.globalAlpha = 1;
      const glass = 'rgba(70,110,130,.85)', glint = 'rgba(255,255,255,.45)';
      ctx.fillStyle = '#E8E4D8';
      if (H.kind === 'launch') {
        ctx.fillRect(-L * .46, -B * .38, L * .62, B * .76);
        ctx.fillStyle = H.accent; ctx.fillRect(L * .02, -B * .24, L * .14, B * .48);
        ctx.fillStyle = glass; ctx.fillRect(L * .14, -B * .22, L * .03, B * .44); ctx.fillStyle = glint; ctx.fillRect(L * .14, -B * .22, L * .03, B * .1);
      } else if (H.kind === 'taxi') {
        ctx.fillRect(-L * .46, -B * .38, L * .66, B * .76);
        ctx.fillStyle = H.accent; ctx.fillRect(-L * .18, -B * .34, L * .38, B * .68);
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(-L * .18, -B * .34, L * .38, B * .14);
        ctx.fillStyle = glass; ctx.fillRect(L * .17, -B * .3, L * .03, B * .6); ctx.fillStyle = glint; ctx.fillRect(L * .17, -B * .3, L * .03, B * .14);
      } else if (H.kind === 'ferry') {
        ctx.fillRect(-L * .47, -B * .4, L * .72, B * .8);
        ctx.fillStyle = '#F4F1E8'; ctx.fillRect(-L * .34, -B * .36, L * .56, B * .72);
        ctx.fillStyle = 'rgba(30,50,65,.5)'; ctx.fillRect(-L * .34, -B * .36, L * .56, B * .05); ctx.fillRect(-L * .34, B * .31, L * .56, B * .05);
        ctx.fillStyle = H.accent; ctx.fillRect(L * .1, -B * .3, L * .1, B * .6);
        ctx.fillStyle = glass; ctx.fillRect(L * .2, -B * .26, L * .02, B * .52);
      } else if (H.kind === 'limo') { // varnished-wood water limousine
        if (z > 2) { ctx.strokeStyle = 'rgba(60,35,15,.4)'; ctx.lineWidth = Math.max(.03, .6 / z); ctx.beginPath(); for (let k = -3; k <= 3; k++) { ctx.moveTo(-L * .48, k * B * .07); ctx.lineTo(L * .36, k * B * .07); } ctx.stroke(); }
        ctx.fillStyle = '#EFE6D2'; ctx.fillRect(-L * .47, -B * .36, L * .25, B * .72);
        ctx.fillStyle = '#6A3F1C'; ctx.fillRect(-L * .21, -B * .38, L * .42, B * .76);
        ctx.fillStyle = 'rgba(255,230,190,.18)'; ctx.fillRect(-L * .21, -B * .38, L * .42, B * .16);
        ctx.fillStyle = glass; ctx.fillRect(L * .2, -B * .33, L * .03, B * .66);
        ctx.strokeStyle = '#D8D8D2'; ctx.lineWidth = Math.max(.05, .9 / z); ctx.beginPath(); ctx.moveTo(L * .23, -B * .35); ctx.quadraticCurveTo(L * .42, 0, L * .23, B * .35); ctx.stroke();
      } else { // luxury motor yacht: teak aft deck, saloon with a dark window band, flybridge
        ctx.fillStyle = '#C9A06A'; ctx.fillRect(-L * .49, -B * .42, L * .19, B * .84);
        if (z > 2) { ctx.strokeStyle = 'rgba(90,60,30,.35)'; ctx.lineWidth = .05; ctx.beginPath(); for (let k = -5; k <= 5; k++) { ctx.moveTo(-L * .49, k * B * .08); ctx.lineTo(-L * .3, k * B * .08); } ctx.stroke(); }
        ctx.fillStyle = '#F2F2EE'; ctx.fillRect(-L * .3, -B * .43, L * .62, B * .86);
        ctx.fillStyle = '#26394A'; ctx.fillRect(-L * .27, -B * .43, L * .56, B * .07); ctx.fillRect(-L * .27, B * .36, L * .56, B * .07);
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-L * .22, -B * .3, L * .4, B * .6);
        ctx.fillStyle = H.accent; ctx.fillRect(L * .04, -B * .2, L * .1, B * .4);
        ctx.strokeStyle = '#9AA3A8'; ctx.lineWidth = Math.max(.08, 1.2 / z); ctx.beginPath(); ctx.moveTo(-L * .06, -B * .3); ctx.lineTo(-L * .06, B * .3); ctx.stroke();
      }
      if (z > 2) {
        ctx.strokeStyle = 'rgba(34,49,58,.3)'; ctx.lineWidth = Math.max(.05, .8 / z);
        if (H.kind !== 'launch') ctx.strokeRect(-L * .34, -B * .36, L * .56, B * .72);
        const n = Math.min(boarded, H.kind === 'launch' ? 6 : 12);
        for (let i = 0; i < n; i++) { const col = i % 2, row = Math.floor(i / 2), x = -L * .38 + row * Math.min(1.1, L * .1), y = (col ? 1 : -1) * B * .2; ctx.fillStyle = CLOTHES[(i * 3) % CLOTHES.length]; ctx.beginPath(); ctx.arc(x, y, Math.min(.38, B * .12), 0, TAU); ctx.fill(); if (z > 3.5) { ctx.fillStyle = SKIN[i % SKIN.length]; ctx.beginPath(); ctx.arc(x, y, Math.min(.16, B * .05), 0, TAU); ctx.fill(); } }
      }
      if (V.tied && z > 2.2) { // fenders on the pier side
        const sd = sideToText(V.tied.pier, V.tied.side) === 'starboard' ? 1 : -1;
        ctx.fillStyle = '#26323A';
        for (const fx of [-.3, 0, .25]) { ctx.beginPath(); ctx.ellipse(L * fx, sd * (B / 2 + .12), .45, .16, 0, 0, TAU); ctx.fill(); }
      }
    }
  });
  if (V.tied && V.tied.k > .6) drawLines();
}
function drawLines() {
  const t = V.tied, p = t.pier, c = Math.cos(V.psi), s = Math.sin(V.psi);
  const sd = sideToText(p, t.side) === 'starboard' ? 1 : -1;
  const edge = (x, y) => { const ax = Math.cos(p.ang), ay = Math.sin(p.ang), dx = x - p.x, dy = y - p.y; const along = clamp(dx * ax + dy * ay, -p.len / 2 - (p.kind ? 1 : 0), p.len / 2 + (p.kind ? 1 : 0)); const off = Math.sign(-dx * ay + dy * ax) * p.wid / 2 * .9; return [p.x + ax * along - ay * off, p.y + ay * along + ax * off]; };
  ctx.strokeStyle = '#F3E9CF'; ctx.lineWidth = Math.max(.1, 1.4 / cam.zoom);
  ctx.beginPath();
  for (const [bx, ex] of [[S.L * .4, S.L * .55 + 2], [-S.L * .45, -S.L * .55 - 2], [S.L * .05, -S.L * .25]]) {
    const ox = V.x + c * bx - s * sd * S.B * .45, oy = V.y + s * bx + c * sd * S.B * .45;
    const [qx, qy] = edge(V.x + c * ex - s * sd * S.B, V.y + s * ex + c * sd * S.B);
    ctx.moveTo(ox, oy); ctx.lineTo(qx, qy);
  }
  ctx.stroke();
}

/* ---------- wakes: drawn from each boat's recent track ----------
   The turbulent wash follows the track; the two Kelvin arms spread out sideways at about 19.5°. */
const TRAILS = new Map();
function trackBoat(key, x, y, psi, sp, L, B) {
  let T = TRAILS.get(key); if (!T) { T = { pts: [], L, B }; TRAILS.set(key, T); }
  T.L = L; T.B = B; const P = T.pts, last = P[P.length - 1];
  while (P.length && RT - P[0].t > 9) P.shift();
  if (sp < .4) return;
  const sx = x - Math.cos(psi) * L * .48, sy = y - Math.sin(psi) * L * .48;
  if (!last || RT - last.t > .09) P.push({ x: sx, y: sy, t: RT, psi, v: sp });
}
function drawWakes(vb) {
  if (!V.tied) trackBoat(V, V.x, V.y, V.psi, Math.hypot(V.vx, V.vy), S.L, S.B); else trackBoat(V, V.x, V.y, V.psi, 0, S.L, S.B);
  for (const a of AIB) trackBoat(a, a.x, a.y, a.speed >= 0 ? a.psi : a.psi + Math.PI, Math.abs(a.speed), a.L, a.B);
  const z = cam.zoom, BINS = 7, life = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [key, T] of TRAILS) {
    const P = T.pts; if (P.length < 2) continue;
    const h = P[P.length - 1]; if (!inVB(h.x, h.y, 120, vb)) continue;
    for (let b = 0; b < BINS; b++) {
      const wash = new Path2D(), arms = new Path2D(); let any = false;
      for (let i = P.length - 1; i > 0; i--) {
        const p = P[i], q = P[i - 1], age = RT - p.t; if (Math.floor(age / life * BINS) !== b) continue;
        const sp = (a) => T.B / 2 + p.v * a * .34, n = [-Math.sin(p.psi), Math.cos(p.psi)], nq = [-Math.sin(q.psi), Math.cos(q.psi)], aq = RT - q.t;
        wash.moveTo(p.x, p.y); wash.lineTo(q.x, q.y);
        for (const sd of [-1, 1]) { arms.moveTo(p.x + n[0] * sd * sp(age), p.y + n[1] * sd * sp(age)); arms.lineTo(q.x + nq[0] * sd * (T.B / 2 + q.v * aq * .34), q.y + nq[1] * sd * (T.B / 2 + q.v * aq * .34)); }
        any = true;
      }
      if (!any) continue;
      const k = 1 - (b + .5) / BINS, vk = clamp(P[P.length - 1].v / 4 + .25, .3, 1);
      ctx.strokeStyle = `rgba(255,255,255,${.42 * k * vk})`; ctx.lineWidth = T.B * (.6 + (1 - k) * 1.6); ctx.stroke(wash);
      ctx.strokeStyle = `rgba(235,250,252,${.16 * k * vk})`; ctx.lineWidth = Math.max(1.6 + (1 - k) * 3, 3 / z); ctx.stroke(arms);
      ctx.strokeStyle = `rgba(255,255,255,${.62 * k * vk})`; ctx.lineWidth = Math.max(.45 + (1 - k) * 1.1, 1.3 / z); ctx.stroke(arms);
    }
  }
  ctx.lineCap = 'butt';
  if (TRAILS.size > 40) for (const k of TRAILS.keys()) if (k !== V && !AIB.includes(k)) TRAILS.delete(k);
}
function drawParticles(vb) {
  ctx.fillStyle = '#FFFFFF';
  for (const p of FX) {
    if (p.kind === 'wake' || !inVB(p.x, p.y, 4, vb)) continue;
    const k = p.t / p.life, r = lerp(p.r0, p.r1, k);
    ctx.globalAlpha = (1 - k) * (p.kind === 'wash' ? .5 : .8);
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* ---------- navigation overlays ---------- */
function drawRoute() {
  const R = V.route, dst = nextDest(); if (!R || !dst || (V.tied && V.tied.pier.dock === dst.id)) return;
  const z = cam.zoom, ap = V.ap.mode === 'nav';
  ctx.lineJoin = 'round';
  const line = () => { ctx.beginPath(); ctx.moveTo(R[0].x, R[0].y); for (let i = 1; i < R.length; i++) ctx.lineTo(R[i].x, R[i].y); };
  ctx.globalAlpha = .5; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 4.4 / z; line(); ctx.stroke();
  ctx.globalAlpha = .95; ctx.strokeStyle = COL.magenta; ctx.lineWidth = (ap ? 3 : 2.4) / z;
  if (!ap) ctx.setLineDash([10 / z, 7 / z]); line(); ctx.stroke();
  // last leg: dotted into the pier, or through the marina to your berth
  const tail = [{ x: R[R.length - 1].x, y: R[R.length - 1].y }, { x: dst.p.tip.x, y: dst.p.tip.y }];
  const M = dst.p.marina, mb = M && G.mb && BERTH_BY_ID[G.mb[M.id]];
  if (M) { tail.push(M.inner); if (mb) { tail.push(mb.app); tail.push(berthCenter(mb)); } }
  ctx.setLineDash([3 / z, 5 / z]); ctx.lineWidth = 1.8 / z; ctx.beginPath(); tail.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = COL.magenta;
  for (let i = 1; i < R.length - 1; i++) { ctx.beginPath(); ctx.arc(R[i].x, R[i].y, 3.5 / z, 0, TAU); ctx.fill(); }
  const e = R[R.length - 1]; ctx.lineWidth = 1.8 / z; ctx.beginPath(); ctx.arc(e.x, e.y, 6 / z, 0, TAU); ctx.stroke();
  if (!M) { ctx.beginPath(); ctx.arc(dst.p.tip.x, dst.p.tip.y, 16 + Math.sin(RT * 3) * 2, 0, TAU); ctx.lineWidth = 2 / z; ctx.stroke(); }
  ctx.globalAlpha = 1;
}
// a marina you sail into without a course still shows the way to your berth
function drawMarinaGuide() {
  const M = !V.tied && marinaAt(V.x, V.y, 60), mb = M && G.mb && BERTH_BY_ID[G.mb[M.id]]; if (!mb) return;
  const dst = nextDest(); if (dst && dst.id === M.id && V.route) return; // the course line already leads in
  const z = cam.zoom, c = berthCenter(mb);
  ctx.strokeStyle = COL.magenta; ctx.globalAlpha = .85; ctx.setLineDash([3 / z, 5 / z]); ctx.lineWidth = 1.8 / z;
  ctx.beginPath(); ctx.moveTo(V.x, V.y); ctx.lineTo(mb.app.x, mb.app.y); ctx.lineTo(c.x, c.y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
}
function drawGhost() {
  const b = V.berth; if (!b || V.tied || b.gap > 30) return;
  const t = berthTarget(b.p, b.side, b.flip, b.s);
  ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(t.psi);
  ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]); ctx.lineWidth = 2 / cam.zoom;
  ctx.strokeStyle = b.ok ? '#6CF0A4' : '#FF7AC2'; ctx.globalAlpha = b.ok ? .95 : .8;
  ctx.stroke(hp(S.L, S.B, S.cat)); ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.restore();
}
function haloText(t, x, y, font, fill, halo, lw = 3) { ctx.font = font; ctx.lineJoin = 'round'; ctx.strokeStyle = halo; ctx.lineWidth = lw; ctx.strokeText(t, x, y); ctx.fillStyle = fill; ctx.fillText(t, x, y); }
const AREA_NAMES = [
  { t: 'Gullhaven Harbour', x: 860, y: 1000, s: 22 }, { t: 'The Roads', x: 1750, y: 1750, s: 20 }, { t: 'East Passage', x: 2390, y: 760, s: 17 },
  { t: 'Gannet Island', x: 1965, y: 1095, s: 15, land: true }, { t: 'GULLHAVEN', x: 1150, y: 200, s: 26, land: true, caps: true }, { t: 'Anchorage', x: 720, y: 1180, s: 14, mag: true },
];
const SIGN_HALO = 'rgba(12,38,52,.82)', LAND_HALO = 'rgba(250,246,232,.85)';
function drawLabels(vb) {
  const z = cam.zoom; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const a of AREA_NAMES) {
    if (!inVB(a.x, a.y, 200, vb)) continue; if (a.mag && z < 1) continue;
    const [sx, sy] = w2s(a.x, a.y);
    const sz = Math.round(clamp(a.s * (.75 + z * .06), 11, a.s * 1.15));
    if (a.caps) { ctx.globalAlpha = .7; ctx.font = `600 ${sz}px ${F_DISPLAY}`; ctx.fillStyle = '#3A4A3A'; ctx.letterSpacing = '6px'; ctx.fillText(a.t, sx, sy); ctx.letterSpacing = '0px'; }
    else if (a.land) { ctx.globalAlpha = .75; haloText(a.t, sx, sy, `italic 500 ${sz}px ${F_CHART}`, '#34452F', LAND_HALO, 3); }
    else { ctx.globalAlpha = .6; ctx.font = `italic 400 ${sz}px ${F_CHART}`; ctx.fillStyle = a.mag ? '#FFC2E3' : '#E4F3F5'; ctx.fillText(a.t, sx, sy); }
    ctx.globalAlpha = 1;
  }
  if (z > .9) for (const w of WORKS) { const m = w.pts[1]; if (!inVB(m[0], m[1], 200, vb)) continue; const [sx, sy] = w2s(m[0] - w.r - 6, m[1]); ctx.textAlign = 'right'; haloText('DREDGING · KEEP CLEAR', sx, sy, `600 10.5px ${F_DISPLAY}`, '#FFD86B', SIGN_HALO, 3); ctx.textAlign = 'center'; }
  if (z > 1.6) {
    for (const b of BUOYS) { if (!inVB(b.x, b.y, 10, vb)) continue; const [sx, sy] = w2s(b.x, b.y); ctx.textAlign = 'left'; haloText(b.k === 'd' ? 'Gull Rock' : `${b.k.toUpperCase()} “${b.n}”`, sx + 8, sy - 8, `italic 11px ${F_CHART}`, '#F2F7F7', SIGN_HALO, 3); }
    ctx.textAlign = 'center';
  }
  // stop names, like signs on the water
  const sign = (id, lx, ly) => {
    const D = DOCKS[id], [sx, sy] = w2s(lx, ly);
    ctx.letterSpacing = '1.5px'; haloText(D.name.toUpperCase(), sx, sy, `700 ${z > 2 ? 13 : 11.5}px ${F_DISPLAY}`, '#FFFFFF', SIGN_HALO, 4); ctx.letterSpacing = '0px';
    let sub = ''; const n = D.pax ? G.docks[id].queue.reduce((a, g) => a + g.size, 0) : 0;
    if (D.pax) sub = n ? `${n} waiting` : '';
    if (D.marina) sub = (sub ? sub + ' · ' : '') + 'marina';
    if (D.fuel) sub = (sub ? sub + ' · ' : '') + `fuel $${D.fuel.toFixed(2)}`;
    const vipHere = G.bookings && G.bookings.find(b => b.status === 'accepted' && b.from === id);
    if (vipHere) sub = `★ VIP ${hhmm(vipHere.pickupAt)}` + (sub ? ' · ' + sub : '');
    if (D.yard) sub = 'repairs · upgrades · boats';
    if (sub) haloText(sub, sx, sy + 13, `500 10.5px ${F_MONO}`, n ? '#FFD27A' : '#D5E3E6', SIGN_HALO, 3);
  };
  for (const p of PIERS) {
    if (!p.dock || !inVB(p.x, p.y, p.len, vb)) continue;
    if (DOCKS[p.dock].float) { if (z < 1.1) continue; const [sx, sy] = w2s(p.tip.x + p.out.x * (5 + 10 / z), p.tip.y + p.out.y * (5 + 10 / z)); haloText(`FUEL $${DOCKS[p.dock].fuel.toFixed(2)}`, sx, sy, `700 10.5px ${F_DISPLAY}`, '#FFB4A8', SIGN_HALO, 3); continue; }
    sign(p.dock, p.tip.x + p.out.x * (10 + 18 / z), p.tip.y + p.out.y * (10 + 18 / z));
  }
  for (const M of MARINAS) { const p = PIER_BY_DOCK[M.id]; if (!inVB(p.x, p.y, 200, vb)) continue; sign(M.id, p.tip.x + p.out.x * (10 + 18 / z), p.tip.y + p.out.y * (10 + 18 / z)); }
  if (z > 2.4) for (const a of AIB) { if (a.back || !inVB(a.x, a.y, 40, vb)) continue; const [sx, sy] = w2s(a.x, a.y); haloText(a.name, sx, sy + a.B * z * .5 + 12, `italic 11px ${F_CHART}`, '#F2F7F7', SIGN_HALO, 3); }
}
function drawEdgeArrow() {
  const dst = nextDest(); if (!dst || (V.tied && V.tied.pier.dock === dst.id)) return;
  if (dst.p.marina && marinaAt(V.x, V.y, 8) === dst.p.marina) return;
  const [sx, sy] = w2s(dst.p.tip.x, dst.p.tip.y), m = 46;
  if (sx > m && sx < view.w - m && sy > 70 && sy < view.h - m) return;
  const dx = sx - view.cx, dy = sy - view.cy, k = Math.min((view.cx - m) / Math.abs(dx || 1e-6), (view.cy - 70) / Math.abs(dy || 1e-6), (view.h - view.cy - m) / Math.abs(dy || 1e-6));
  const ex = view.cx + dx * k, ey = view.cy + dy * k, a = Math.atan2(dy, dx);
  ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
  ctx.fillStyle = COL.magenta; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-6, -9); ctx.lineTo(-2, 0); ctx.lineTo(-6, 9); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const nm = (dst.d / 1852).toFixed(2);
  haloText(`${destName(dst)} · ${nm} nm`, ex - Math.cos(a) * 34, ey - Math.sin(a) * 22, `600 11.5px ${F_DISPLAY}`, '#FFFFFF', 'rgba(120,20,70,.85)', 4);
}

/* ---------- night ---------- */
function nightAlpha() { const h = hourNow(); if (h >= 7 && h < 18.5) return 0; if (h >= 18.5 && h < 20.5) return (h - 18.5) / 2 * .66; if (h >= 20.5 || h < 5) return .66; return (1 - (h - 5) / 2) * .66; }
function drawNight(vb) {
  const a = nightAlpha(); if (a <= .01) return;
  const W = nightCv.width, H = nightCv.height, k = W / view.w;
  nctx.setTransform(1, 0, 0, 1, 0, 0); nctx.globalCompositeOperation = 'source-over'; nctx.clearRect(0, 0, W, H);
  nctx.fillStyle = `rgba(6,16,36,${a})`; nctx.fillRect(0, 0, W, H);
  nctx.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r, al) => { if (!inVB(x, y, r, vb)) return; const [sx, sy] = w2s(x, y); const rr = r * cam.zoom * k; const g = nctx.createRadialGradient(sx * k, sy * k, 0, sx * k, sy * k, rr); g.addColorStop(0, `rgba(0,0,0,${al})`); g.addColorStop(1, 'rgba(0,0,0,0)'); nctx.fillStyle = g; nctx.fillRect(sx * k - rr, sy * k - rr, rr * 2, rr * 2); };
  for (const p of PIERS) { hole(p.tip.x, p.tip.y, 24, .85); hole(p.root.x, p.root.y, 20, .7); }
  for (const M of MARINAS) for (const p of M.pontoons) if (p.sub !== 'finger') hole(p.x, p.y, Math.min(40, p.L * .5), .55);
  for (const t of TOWN_LIGHTS) hole(t.x, t.y, 34, .5);
  hole(1150, 1600, 26, .9);
  hole(V.x, V.y, S.L * 1.3 + 4, .55);
  for (const b of AIB) hole(b.x, b.y, b.L * .9, .45);
  const beam = (x, y, ang, len, spread, al) => { const [sx, sy] = w2s(x, y), d = cam.rot; nctx.save(); nctx.translate(sx * k, sy * k); nctx.rotate(ang + d); const g = nctx.createLinearGradient(0, 0, len * cam.zoom * k, 0); g.addColorStop(0, `rgba(0,0,0,${al})`); g.addColorStop(1, 'rgba(0,0,0,0)'); nctx.fillStyle = g; nctx.beginPath(); nctx.moveTo(0, 0); nctx.arc(0, 0, len * cam.zoom * k, -spread, spread); nctx.closePath(); nctx.fill(); nctx.restore(); };
  beam(1150, 1600, RT * .9, 420, .05, .55);
  if (V.eng.some(e => e.on)) beam(V.x + Math.cos(V.psi) * S.L * .3, V.y + Math.sin(V.psi) * S.L * .3, V.psi, 70, .22, .6);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true;
  ctx.drawImage(nightCv, 0, 0, cv.width, cv.height);
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); ctx.globalCompositeOperation = 'lighter';
  const glow = (x, y, r, col) => { if (!inVB(x, y, 5, vb)) return; const [sx, sy] = w2s(x, y); const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(sx - r, sy - r, r * 2, r * 2); };
  const wz = clamp(cam.zoom / 4, .5, 1.6) * a / .66;
  for (const w of WINDOWS) glow(w.x, w.y, w.r * wz * 1.6, 'rgba(255,196,110,.55)');
  const c = Math.cos(V.psi), s = Math.sin(V.psi), L = S.L, B = S.B;
  glow(V.x + c * L * .3 + s * B * .5, V.y + s * L * .3 - c * B * .5, 9, 'rgba(255,60,50,.9)');
  glow(V.x + c * L * .3 - s * B * .5, V.y + s * L * .3 + c * B * .5, 9, 'rgba(60,255,120,.85)');
  glow(V.x - c * L * .5, V.y - s * L * .5, 8, 'rgba(255,250,230,.9)');
  for (const b of BUOYS) { const on = ((RT + b.ph) % 4) < (b.k === 'd' ? .5 : .9); if (on) glow(b.x, b.y, 12, b.k === 'g' ? 'rgba(60,255,120,.9)' : b.k === 'r' ? 'rgba(255,70,60,.9)' : 'rgba(255,255,255,.9)'); }
  if ((RT % 5) < .6) glow(1150, 1600, 22, 'rgba(255,240,200,1)');
  for (const p of PIERS) glow(p.tip.x, p.tip.y, 7, 'rgba(255,214,140,.7)');
  for (const M of MARINAS) { for (const p of M.pontoons) if (p.sub !== 'finger') for (let t = -p.L / 2 + 6; t < p.L / 2; t += 12) glow(p.x + Math.cos(p.ang) * t, p.y + Math.sin(p.ang) * t, 5, 'rgba(255,230,170,.6)'); glow(M.entrance.x - 14, M.entrance.y, 9, 'rgba(255,70,60,.85)'); glow(M.entrance.x + 14, M.entrance.y, 9, 'rgba(60,255,120,.85)'); }
  ctx.globalCompositeOperation = 'source-over';
}
function render() {
  const d = view.dpr;
  ctx.setTransform(d, 0, 0, d, 0, 0); ctx.fillStyle = depthCol(200); ctx.fillRect(0, 0, view.w, view.h);
  setWorld();
  const vb = visBounds();
  drawWater(vb); drawZones(); drawWakes(vb); drawParticles(vb); drawFoam(); drawLand(vb); drawRocks(vb);
  drawPiers(vb); drawMarinas(vb); drawBuoys(vb);
  drawStaticBoats(vb); drawTurbineBases(vb); drawCasualty(vb); drawAI(vb); drawRoute(); drawMarinaGuide(); drawGhost(); drawTowline(); drawPlayerBoat(); drawTurbineRotors(vb);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  drawFog(); drawNight(vb); drawLabels(vb); drawEdgeArrow();
}
function updateCamera(dt) {
  const sog = Math.hypot(V.vx, V.vy);
  const near = (V.berth && V.berth.gap < 30) || V.tied || marinaAt(V.x, V.y, 20);
  const span = near ? S.L * 6 + 90 : S.L * 7 + 110 + sog * 45;
  const z = clamp(Math.min(view.w, view.h * 1.5) / span, .5, 14) * cam.user;
  cam.zoom += (z - cam.zoom) * clamp(dt * 1.4, 0, 1);
  const la = clamp(sog * 3.4, 0, 70), ux = sog > .3 ? V.vx / sog * la : 0, uy = sog > .3 ? V.vy / sog * la : 0;
  cam.lx += (ux - cam.lx) * clamp(dt * .8, 0, 1); cam.ly += (uy - cam.ly) * clamp(dt * .8, 0, 1);
  cam.x = V.x + cam.lx; cam.y = V.y + cam.ly;
  const rt = G.northUp ? 0 : -(V.psi + Math.PI / 2);
  cam.rot = wrapPi(cam.rot + wrapPi(rt - cam.rot) * clamp(dt * 3, 0, 1));
}

/* ---------- minimap ---------- */
const mm = document.getElementById('minimap'), mctx = mm.getContext('2d');
let mmBase = null;
const MARINA_COL = '#2E7D86';
function chartBase(g, k) { // shared by the minimap and the big chart: a clean nautical chart
  g.fillStyle = COL.chartDeep; g.fillRect(0, 0, WORLD.w, WORLD.h);
  g.lineJoin = 'round'; g.strokeStyle = COL.chartShoal; g.lineWidth = 80; for (const l of LAND) if (!l.thin) g.stroke(l.path);
  g.strokeStyle = COL.chartShoal2; g.lineWidth = 34; for (const l of LAND) if (!l.thin) g.stroke(l.path);
  g.fillStyle = COL.chartLand; g.fill(LAND[0].path); g.fill(LAND[1].path); g.fillStyle = COL.chartRock; for (const l of LAND) if (l.thin) g.fill(l.path);
  g.strokeStyle = COL.chartInk; g.lineWidth = Math.max(1, 1.2 / k); for (const l of LAND) g.stroke(l.path);
  g.fillStyle = COL.woodEdge; for (const p of PIERS) { g.save(); g.translate(p.x, p.y); g.rotate(p.ang); g.fillRect(-p.len / 2, -Math.max(p.wid, 2.5 / k) / 2, p.len, Math.max(p.wid, 2.5 / k)); g.restore(); }
  g.fillStyle = '#9A958A'; for (const p of PONTOONS) { if (p.sub === 'finger' && k < .3) continue; g.save(); g.translate(p.x, p.y); g.rotate(p.ang); g.fillRect(-p.L / 2, -Math.max(p.W, 1.6 / k) / 2, p.L, Math.max(p.W, 1.6 / k)); g.restore(); }
  chartTurbines(g, k);
}
function buildMinimapBase() {
  const r = mm.getBoundingClientRect(); if (r.width < 10) return;
  const d = view.dpr; mm.width = Math.round(r.width * d); mm.height = Math.round(r.height * d);
  mmBase = document.createElement('canvas'); mmBase.width = mm.width; mmBase.height = mm.height;
  const g = mmBase.getContext('2d'), k = mm.width / WORLD.w;
  g.setTransform(k, 0, 0, k * (mm.height / mm.width) / (WORLD.h / WORLD.w), 0, 0);
  chartBase(g, k);
}
function drawMinimap() {
  if (!mmBase) { buildMinimapBase(); if (!mmBase) return; }
  const W = mm.width, H = mm.height, kx = W / WORLD.w, ky = H / WORLD.h, d = view.dpr;
  mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.drawImage(mmBase, 0, 0);
  const P = (x, y) => [x * kx, y * ky];
  const dst = nextDest();
  mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
  for (const id in DOCKS) {
    const p = PIER_BY_DOCK[id], D = DOCKS[id];
    if (D.float) { const [fx, fy] = P(p.tip.x, p.tip.y); mctx.fillStyle = dst && dst.id === id ? COL.magenta : COL.port; mctx.beginPath(); mctx.arc(fx, fy, 2.6 * d, 0, TAU); mctx.fill(); continue; }
    const [x, y] = P(p.tip.x + p.out.x * 40, p.tip.y + p.out.y * 40);
    const q = G.docks[id], n = q ? q.queue.reduce((a, g) => a + g.size, 0) : 0;
    const isDst = dst && dst.id === id;
    if (G.bookings && G.bookings.some(b => b.status === 'accepted' && b.from === id)) { mctx.strokeStyle = COL.lamp; mctx.lineWidth = 2.5 * d; mctx.beginPath(); mctx.arc(x, y, 12 * d, 0, TAU); mctx.stroke(); }
    mctx.fillStyle = isDst ? COL.magenta : D.marina ? (n ? MARINA_COL : 'rgba(46,125,134,.55)') : D.pax ? (n ? COL.chartInk : 'rgba(34,49,58,.5)') : D.fuel ? COL.port : COL.lamp;
    mctx.beginPath(); mctx.arc(x, y, (isDst ? 9 : 7.5) * d, 0, TAU); mctx.fill();
    mctx.fillStyle = D.yard ? COL.chartInk : '#FFFFFF'; mctx.font = `600 ${9.5 * d}px ${F_MONO}`;
    mctx.fillText(D.pax ? String(n) : D.fuel ? 'F' : 'Y', x, y + .5 * d);
  }
  for (const a of AIB) { const [x, y] = P(a.x, a.y); mctx.fillStyle = 'rgba(34,49,58,.75)'; mctx.fillRect(x - 2 * d, y - 2 * d, 4 * d, 4 * d); }
  drawMiniJob(mctx, P, d);
  const [bx, by] = P(V.x, V.y);
  mctx.save(); mctx.translate(bx, by); mctx.rotate(V.psi); mctx.fillStyle = COL.magenta; mctx.strokeStyle = '#FFFFFF'; mctx.lineWidth = 1.5 * d;
  mctx.beginPath(); mctx.moveTo(9 * d, 0); mctx.lineTo(-6 * d, -5 * d); mctx.lineTo(-3 * d, 0); mctx.lineTo(-6 * d, 5 * d); mctx.closePath(); mctx.stroke(); mctx.fill(); mctx.restore();
  const wx = W - 22 * d, wy = 22 * d;
  mctx.fillStyle = 'rgba(23,32,38,.8)'; mctx.beginPath(); mctx.arc(wx, wy, 15 * d, 0, TAU); mctx.fill();
  mctx.save(); mctx.translate(wx, wy); mctx.rotate(ENV.wdir); mctx.strokeStyle = COL.readout; mctx.fillStyle = COL.readout; mctx.lineWidth = 1.6 * d;
  mctx.beginPath(); mctx.moveTo(-10 * d, 0); mctx.lineTo(6 * d, 0); mctx.stroke(); mctx.beginPath(); mctx.moveTo(10 * d, 0); mctx.lineTo(4 * d, -4 * d); mctx.lineTo(4 * d, 4 * d); mctx.closePath(); mctx.fill(); mctx.restore();
}

/* ---------- full harbour chart (modal) ---------- */
const CHART_HITS = [];
function dockAnchor(id, dist) { const p = PIER_BY_DOCK[id]; return { x: p.tip.x + p.out.x * dist, y: p.tip.y + p.out.y * dist }; }
function drawChart(cvs) {
  const r = cvs.getBoundingClientRect(); if (r.width < 40) return;
  const d = view.dpr, W = r.width, H = r.height;
  if (cvs.width !== Math.round(W * d)) { cvs.width = Math.round(W * d); cvs.height = Math.round(H * d); }
  const g = cvs.getContext('2d'), k = Math.min(W / WORLD.w, H / WORLD.h), ox = (W - WORLD.w * k) / 2, oy = (H - WORLD.h * k) / 2;
  const P = (x, y) => [ox + x * k, oy + y * k];
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
  g.setTransform(d * k, 0, 0, d * k, d * ox, d * oy);
  g.save(); g.beginPath(); g.rect(0, 0, WORLD.w, WORLD.h); g.clip();
  chartBase(g, k);
  g.strokeStyle = 'rgba(80,120,140,.18)'; g.lineWidth = 1 / k; g.beginPath();
  for (let x = 250; x < WORLD.w; x += 250) { g.moveTo(x, 0); g.lineTo(x, WORLD.h); } for (let y = 250; y < WORLD.h; y += 250) { g.moveTo(0, y); g.lineTo(WORLD.w, y); } g.stroke();
  g.fillStyle = COL.chartBldg; g.globalAlpha = .7; g.fill(BLD_PATH); g.globalAlpha = 1;
  for (const w of WORKS) { g.lineCap = 'round'; g.strokeStyle = 'rgba(176,51,126,.16)'; g.lineWidth = w.r * 2; g.beginPath(); w.pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); }
  for (const b of BUOYS) { g.fillStyle = b.k === 'g' ? COL.stbd : b.k === 'r' ? COL.port : COL.chartInk; g.beginPath(); g.arc(b.x, b.y, 2.6 / k, 0, TAU); g.fill(); }
  g.fillStyle = '#EE9A2E'; for (const p of POTS) { g.beginPath(); g.arc(p.x, p.y, 1.4 / k, 0, TAU); g.fill(); }
  g.fillStyle = 'rgba(34,49,58,.55)'; for (const m of MOORED.concat(ANCHORED)) { g.beginPath(); g.arc(m.x, m.y, Math.max(1.2 / k, m.W / 2), 0, TAU); g.fill(); }
  for (const a of AIB) { if (a.x > WORLD.w || a.y > WORLD.h) continue; g.save(); g.translate(a.x, a.y); g.rotate(a.psi); g.fillStyle = 'rgba(34,49,58,.75)'; g.fillRect(-Math.max(a.L, 4 / k) / 2, -Math.max(a.B, 2.5 / k) / 2, Math.max(a.L, 4 / k), Math.max(a.B, 2.5 / k)); g.restore(); }
  if (V.route) { g.strokeStyle = COL.magenta; g.lineWidth = 2.6 / k; g.setLineDash([7 / k, 5 / k]); g.beginPath(); V.route.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)); g.stroke(); g.setLineDash([]); }
  g.restore();
  g.setTransform(d, 0, 0, d, 0, 0); g.textBaseline = 'middle';
  const text = (t, x, y, font, fill, align = 'left') => { g.font = font; g.textAlign = align; g.lineJoin = 'round'; g.strokeStyle = 'rgba(244,240,226,.92)'; g.lineWidth = 4; g.strokeText(t, x, y); g.fillStyle = fill; g.fillText(t, x, y); };
  for (const a of [['Gullhaven Harbour', 830, 1000], ['The Roads', 1750, 1760], ['East Passage', 2400, 760], ['Gannet Island', 1965, 1240], ['Anchorage', 720, 1185]]) { const [x, y] = P(a[1], a[2]); g.globalAlpha = .6; text(a[0], x, y, `italic 500 ${Math.round(clamp(W / 70, 11, 16))}px ${F_CHART}`, a[0] === 'Anchorage' ? COL.magenta : COL.chartInk, 'center'); g.globalAlpha = 1; }
  { const [x, y] = P(1300, 1640); text('BREAKWATER', x - 140, y, `600 10px ${F_DISPLAY}`, 'rgba(34,49,58,.7)', 'center'); }
  { const [x, y] = P(1362, 1040); text('Gull Rock', x + 8, y + 10, `italic 11px ${F_CHART}`, COL.chartInk); }
  { const [x, y] = P(1080, 1030); text('DREDGING', x - 8, y, `600 10px ${F_DISPLAY}`, COL.magenta, 'right'); }
  CHART_HITS.length = 0;
  const dests = new Set(G.aboard.map(q => q.dest));
  const target = nextDest();
  for (const id in DOCKS) {
    const D = DOCKS[id];
    if (D.float) { const p = PIER_BY_DOCK[id], [fx, fy] = P(p.tip.x, p.tip.y); g.fillStyle = target && target.id === id ? COL.magenta : COL.port; g.beginPath(); g.arc(fx, fy, 4.5, 0, TAU); g.fill(); g.strokeStyle = '#FFFFFF'; g.lineWidth = 1.2; g.stroke(); CHART_HITS.push({ id, x: fx, y: fy, r: 6 }); continue; }
    const a = dockAnchor(id, 46), [x, y] = P(a.x, a.y);
    const n = G.docks[id] ? G.docks[id].queue.reduce((s, q) => s + q.size, 0) : 0;
    const isT = target && target.id === id, isD = dests.has(id);
    const fill = isT ? COL.magenta : D.marina ? MARINA_COL : D.pax ? COL.chartInk : D.fuel ? COL.port : COL.lamp;
    g.fillStyle = fill; g.beginPath(); g.arc(x, y, 11, 0, TAU); g.fill();
    if (isD && !isT) { g.strokeStyle = COL.magenta; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 14, 0, TAU); g.stroke(); }
    g.fillStyle = D.yard ? COL.chartInk : '#FFFFFF'; g.font = `700 11px ${F_MONO}`; g.textAlign = 'center';
    g.fillText(D.pax ? String(n) : D.fuel ? 'F' : 'Y', x, y + .5);
    if (D.pax && D.fuel) { g.fillStyle = COL.port; g.beginPath(); g.arc(x + 9, y - 9, 5.5, 0, TAU); g.fill(); g.fillStyle = '#FFFFFF'; g.font = `700 8px ${F_MONO}`; g.fillText('F', x + 9, y - 8.5); }
    const below = id === 'ft' || id === 'gm' || id === 'tm', right = id !== 'otq' && x < W * .72, lx = below ? x : right ? x + 17 : x - 17, al = below ? 'center' : right ? 'left' : 'right', ly = below ? y + 24 : y - 6;
    text(D.name.toUpperCase(), lx, ly, `700 13px ${F_DISPLAY}`, COL.chartInk, al);
    const sub = D.yard ? 'Repairs · upgrades · boats' : [D.pax ? (n ? `${n} waiting` : 'nobody waiting') : '', D.marina ? 'marina' : '', D.fuel ? `fuel $${D.fuel.toFixed(2)}/L` : ''].filter(Boolean).join(' · ');
    text(sub + (isD ? ' · drop-off' : ''), lx, ly + 14, `500 10.5px ${F_MONO}`, isD || isT ? COL.magenta : 'rgba(34,49,58,.8)', al);
    const vb = G.bookings && G.bookings.find(b => (b.status === 'accepted') && b.from === id);
    if (vb) { g.strokeStyle = COL.lamp; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 17, 0, TAU); g.stroke(); text(`★ VIP pickup ${hhmm(vb.pickupAt)}`, lx, ly + 28, `700 11px ${F_MONO}`, '#9A6A10', al); }
    CHART_HITS.push({ id, x, y, r: 18 });
  }
  drawChartJobs(g, P, text);
  const [bx, by] = P(V.x, V.y);
  g.save(); g.translate(bx, by); g.rotate(V.psi); g.fillStyle = COL.magenta; g.strokeStyle = '#FFFFFF'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(12, 0); g.lineTo(-8, -7); g.lineTo(-4, 0); g.lineTo(-8, 7); g.closePath(); g.stroke(); g.fill(); g.restore();
  text('YOU', bx, by + 18, `700 11px ${F_DISPLAY}`, COL.magenta, 'center');
  const sx = ox + 16, sy = oy + WORLD.h * k - 18, len = 500 * k;
  g.strokeStyle = COL.chartInk; g.lineWidth = 2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + len, sy); g.moveTo(sx, sy - 4); g.lineTo(sx, sy + 4); g.moveTo(sx + len, sy - 4); g.lineTo(sx + len, sy + 4); g.stroke();
  text('500 m · 0.27 nm', sx + len / 2, sy - 10, `500 10.5px ${F_MONO}`, COL.chartInk, 'center');
  const nx = ox + WORLD.w * k - 26, ny = oy + 30;
  g.fillStyle = COL.chartInk; g.beginPath(); g.moveTo(nx, ny - 14); g.lineTo(nx - 7, ny + 8); g.lineTo(nx, ny + 3); g.lineTo(nx + 7, ny + 8); g.closePath(); g.fill();
  text('N', nx, ny + 20, `700 12px ${F_DISPLAY}`, COL.chartInk, 'center');
}
