'use strict';
/* ============================================================
   GULLHAVEN WATER TAXI — simulation core
   Units: metres, real seconds, radians. Screen y grows south.
   Heading psi: 0 = east, +PI/2 = south. Compass bearing = psi + 90°.
   Body frame: u = ahead, v = to starboard. Positive yaw rate = turning to starboard.
   ============================================================ */
const TAU = Math.PI * 2, DEG = Math.PI / 180, KN = 1.943844;
const TS = 20; // game clock runs 20x real time (a 3-minute crossing is an hour on the clock)
// Boats move at real speed while the clock runs 20x, so burning fuel at the full clock rate made every trip cost
// 20x the real amount and fuel ate a third of the Petrel's income. Engines burn on a 14x clock instead.
const FUEL_TS = 14;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const wrapPi = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const rand = (a, b) => a + (b - a) * Math.random();
const randi = (a, b) => Math.floor(rand(a, b + 1));
function mulberry(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function pickW(o) { let tot = 0; for (const k in o) tot += o[k]; let r = Math.random() * tot; for (const k in o) { r -= o[k]; if (r <= 0) return k; } return Object.keys(o)[0]; }
const money = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const hhmm = s => { const m = Math.floor(s / 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const compassDeg = psi => ((psi / DEG + 90) % 360 + 360) % 360;
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const cardinal = d => CARD[Math.round((((d % 360) + 360) % 360) / 45) % 8];
function beaufort(kn) { const t = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64]; let f = 0; while (f < t.length && kn >= t[f]) f++; return f; }
const capFirst = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- geometry ---------- */
function pip(x, y, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function nearSeg(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; return [ax + dx * t, ay + dy * t]; }
function nearPoly(px, py, p) { let bd = 1e18, bx = 0, by = 0, bi = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const q = nearSeg(px, py, p[j][0], p[j][1], p[i][0], p[i][1]); const d = (q[0] - px) ** 2 + (q[1] - py) ** 2; if (d < bd) { bd = d; bx = q[0]; by = q[1]; bi = j; } } return { x: bx, y: by, d: Math.sqrt(bd), i: bi }; }
function bbox(p) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of p) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); } return { x0: a, y0: b, x1: c, y1: d }; }
function ring(cx, cy, r, n, jit, seed) { const R = mulberry(seed), p = []; for (let i = 0; i < n; i++) { const a = i / n * TAU, rr = r * (1 + (R() - .5) * jit); p.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); } return p; }
// point inside oriented box → push-out normal (pointing from box toward the point) and depth
function ptInObb(px, py, o) {
  const c = Math.cos(o.ang), s = Math.sin(o.ang), dx = px - o.x, dy = py - o.y;
  const lx = dx * c + dy * s, ly = -dx * s + dy * c, hl = o.L / 2, hw = o.W / 2;
  if (lx <= -hl || lx >= hl || ly <= -hw || ly >= hw) return null;
  const pxd = hl - Math.abs(lx), pyd = hw - Math.abs(ly);
  if (pxd < pyd) { const sx = lx < 0 ? -1 : 1; return { nx: c * sx, ny: s * sx, d: pxd }; }
  const sy = ly < 0 ? -1 : 1; return { nx: -s * sy, ny: c * sy, d: pyd };
}
function obbCorners(o) { const c = Math.cos(o.ang), s = Math.sin(o.ang), hl = o.L / 2, hw = o.W / 2; return [[o.x + c * hl - s * hw, o.y + s * hl + c * hw], [o.x + c * hl + s * hw, o.y + s * hl - c * hw], [o.x - c * hl + s * hw, o.y - s * hl - c * hw], [o.x - c * hl - s * hw, o.y - s * hl + c * hw]]; }

/* ---------- the harbour ---------- */
const WORLD = { w: 2600, h: 2000 };
const LAND = [
  { id: 'main', kind: 'shore', pts: [[-300, -300], [2900, -300], [2900, 296], [2700, 318], [2600, 330], [2480, 342], [2350, 360], [2150, 390], [2040, 392], [1950, 380], [1850, 368], [1750, 350], [1550, 360], [1450, 356], [1350, 340], [1150, 330], [950, 330], [860, 338], [760, 350], [680, 368], [600, 400], [530, 438], [480, 480], [425, 535], [380, 600], [320, 760], [306, 860], [300, 950], [292, 1060], [290, 1150], [300, 1350], [296, 1420], [280, 1500], [262, 1580], [240, 1650], [200, 1800], [150, 2000], [100, 2300], [-300, 2300]] },
  { id: 'island', kind: 'shore', name: 'Gannet Island', pts: [[1780, 1020], [1840, 980], [1900, 960], [1970, 962], [2040, 980], [2100, 1012], [2150, 1060], [2172, 1120], [2180, 1180], [2160, 1245], [2120, 1300], [2060, 1335], [1990, 1350], [1920, 1342], [1860, 1320], [1805, 1282], [1770, 1230], [1756, 1180], [1752, 1150], [1750, 1120], [1760, 1066]] },
  { id: 'rock', kind: 'rock', pts: ring(1360, 1040, 26, 9, .4, 7) },
  { id: 'breakwater', kind: 'breakwater', pts: [[200, 1586], [1146, 1586], [1158, 1591], [1164, 1600], [1158, 1609], [1146, 1614], [200, 1614]] },
  // Town Marina: an L-shaped wall from the shore with the entrance at its south-east corner
  { id: 'tmW', kind: 'breakwater', marina: 'tm', pts: [[1118, 324], [1130, 324], [1130, 480], [1298, 480], [1304, 486], [1298, 492], [1118, 492]] },
  { id: 'tmE', kind: 'breakwater', marina: 'tm', pts: [[1351, 480], [1393, 480], [1393, 338], [1405, 338], [1405, 492], [1351, 492], [1345, 486]] },
  // Gannet Marina: walled basin on the island's exposed east side, narrow entrance facing south
  { id: 'gmN', kind: 'breakwater', marina: 'gm', pts: [[2126, 1046], [2342, 1046], [2342, 1262], [2336, 1270], [2330, 1262], [2330, 1058], [2126, 1058]] },
  { id: 'gmS', kind: 'breakwater', marina: 'gm', pts: [[2138, 1256], [2298, 1256], [2304, 1262], [2298, 1268], [2138, 1268]] },
];
LAND.forEach(l => { l.bb = bbox(l.pts); l.thin = l.kind !== 'shore'; });

const PIERS = [
  { id: 'otq', dock: 'otq', x: 1000, y: 392, len: 140, wid: 8, ang: Math.PI / 2 },
  { id: 'fm', dock: 'fm', x: 1600, y: 410, len: 120, wid: 7, ang: Math.PI / 2, tieSide: 1 },
  { id: 'ft', dock: 'ft', x: 2250, y: 443, len: 150, wid: 10, ang: Math.PI / 2, tieSide: 1 },
  { id: 'cb', dock: 'cb', x: 426, y: 620, len: 120, wid: 6, ang: 0 },
  { id: 'fuel', dock: 'fuel', x: 350, y: 900, len: 104, wid: 7, ang: 0 },
  { id: 'yard', dock: 'yard', x: 345, y: 1250, len: 114, wid: 8, ang: 0 },
  { id: 'lh', dock: 'lh', x: 1050, y: 1550, len: 80, wid: 6, ang: Math.PI / 2 },
  { id: 'isl', dock: 'isl', x: 1691, y: 1150, len: 142, wid: 8, ang: 0 },
  // fuel floats: a short pump jetty near every stop, so topping up is a hop rather than a trip across the harbour
  { id: 'otqF', dock: 'otqF', x: 935, y: 350, len: 40, wid: 4, ang: Math.PI / 2 },
  { id: 'fmF', dock: 'fmF', x: 1660, y: 374.5, len: 40, wid: 4, ang: Math.PI / 2 },
  { id: 'ftF', dock: 'ftF', x: 2180, y: 405.5, len: 40, wid: 4, ang: Math.PI / 2 },
  { id: 'cbF', dock: 'cbF', x: 368, y: 685, len: 40, wid: 4, ang: 0 },
  { id: 'lhF', dock: 'lhF', x: 975, y: 1566, len: 40, wid: 4, ang: Math.PI / 2 },
  { id: 'islF', dock: 'islF', x: 1738, y: 1088, len: 40, wid: 4, ang: 0 },
  // the marinas' pumps sit on the outside of their walls, just along from the entrance
  { id: 'tmF', dock: 'tmF', x: 1250, y: 493.5, len: 26, wid: 3, ang: 0, tieSide: 1, parallel: true, out: { x: 0, y: 1 }, tip: { x: 1250, y: 495 }, root: { x: 1250, y: 492 } },
  { id: 'gmF', dock: 'gmF', x: 2245, y: 1269.5, len: 26, wid: 3, ang: 0, tieSide: 1, parallel: true, out: { x: 0, y: 1 }, tip: { x: 2245, y: 1271 }, root: { x: 2245, y: 1268 } },
];
const PIER_BY_DOCK = {}; PIERS.forEach(p => { if (p.dock) PIER_BY_DOCK[p.dock] = p; });

const PUMP_PRICE = 2.9; // fuel floats at the stops; Gullhaven Fuel is $1.85
const DOCKS = {
  otq: { name: 'Old Town Quay', short: 'OLD TOWN', pax: true, types: { commuter: 3, tourist: 3, guests: 1, school: 1, wedding: .4, owls: 2, beach: 1 } },
  fm: { name: 'Fish Market', short: 'FISH MKT', pax: true, types: { crew: 4, commuter: 2, tourist: 1, owls: .5 } },
  ft: { name: 'Ferry Terminal', short: 'FERRY', pax: true, types: { commuter: 4, tourist: 2, guests: 2, school: 1 } },
  cb: { name: 'Chapel Beach', short: 'CHAPEL', pax: true, types: { beach: 4, tourist: 1, commuter: 1, wedding: .8 } },
  lh: { name: 'Lighthouse Steps', short: 'LIGHT', pax: true, types: { tourist: 4, beach: 1, wedding: .3, school: .6 } },
  isl: { name: 'Island Resort', short: 'RESORT', pax: true, types: { guests: 4, tourist: 2, owls: 1.2, crew: .8 } },
  tm: { name: 'Town Marina', short: 'T MARINA', pax: true, marina: true, types: { yacht: 3, tourist: 1, owls: 1, commuter: .6 } },
  gm: { name: 'Gannet Marina', short: 'G MARINA', pax: true, marina: true, types: { yacht: 3, guests: 1.5, tourist: .8 } },
  fuel: { name: 'Gullhaven Fuel', short: 'FUEL', fuel: 1.85 },
  otqF: { name: 'Old Town fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'otq' },
  fmF: { name: 'Fish Market fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'fm' },
  ftF: { name: 'Ferry Terminal fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'ft' },
  cbF: { name: 'Chapel Beach fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'cb' },
  lhF: { name: 'Lighthouse fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'lh' },
  islF: { name: 'Island Resort fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'isl' },
  tmF: { name: 'Town Marina fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'tm' },
  gmF: { name: 'Gannet Marina fuel float', short: 'FUEL', fuel: PUMP_PRICE, float: true, near: 'gm' },
  yard: { name: 'Halyard Boatyard', short: 'YARD', yard: true },
};
const PAX = {
  commuter: { label: 'Commuters', min: 1, max: 3, mult: 1, pat: [70, 110], sens: .6, hours: [[5.5, 10.5], [15.5, 20.5]], dest: { otq: 3, ft: 3, fm: 1, isl: 1, cb: 1, tm: .6 } },
  tourist: { label: 'Tourists', min: 2, max: 6, mult: 1.2, pat: [100, 150], sens: 1.3, hours: [[8.5, 19.5]], dest: { lh: 3, isl: 3, otq: 2, cb: 1, fm: 1, tm: 1 } },
  guests: { label: 'Hotel guests', min: 2, max: 5, mult: 1.45, pat: [80, 120], sens: 1.5, hours: [[7, 22]], dest: { isl: 5, ft: 2, otq: 1, gm: 1.5 } },
  yacht: { label: 'Boat owners', min: 1, max: 4, mult: 1.5, pat: [80, 130], sens: 1.2, hours: [[6.5, 22]], dest: { otq: 3, isl: 2, fm: 1, ft: 1, cb: 1, tm: 1, gm: 1 } },
  crew: { label: 'Market crew', min: 3, max: 8, mult: .85, pat: [60, 90], sens: .4, hours: [[4.5, 12]], dest: { fm: 3, otq: 1, ft: 1, isl: 1 } },
  school: { label: 'School trip', min: 10, max: 22, mult: .8, pat: [90, 130], sens: .9, hours: [[9, 15]], dest: { lh: 3, isl: 2, otq: 1 } },
  wedding: { label: 'Wedding party', min: 12, max: 30, mult: 1.9, pat: [110, 160], sens: 1.6, hours: [[13, 22]], dest: { isl: 3, cb: 2, lh: 1, otq: 1 } },
  owls: { label: 'Night owls', min: 1, max: 4, mult: 1.6, pat: [50, 80], sens: .7, hours: [[19.5, 24], [0, 2.5]], dest: { otq: 3, isl: 2, ft: 1, fm: .5, tm: 1 } },
  beach: { label: 'Beachgoers', min: 2, max: 6, mult: 1, pat: [80, 120], sens: 1, hours: [[8.5, 18.5]], dest: { cb: 3, isl: 2, otq: 1, lh: 1 } },
};
const ZONES = []; // no speed zones: going fast is risky because of what you can hit, not because of tickets
const BUOYS = [
  { k: 'g', n: '1', x: 1250, y: 1820 }, { k: 'r', n: '2', x: 1400, y: 1800 },
  { k: 'g', n: '3', x: 1225, y: 1500 }, { k: 'r', n: '4', x: 1365, y: 1490 },
  { k: 'g', n: '5', x: 1120, y: 1250 }, { k: 'r', n: '6', x: 1262, y: 1232 },
  { k: 'g', n: '7', x: 1030, y: 1000 }, { k: 'r', n: '8', x: 1172, y: 985 },
  { k: 'g', n: '9', x: 960, y: 760 }, { k: 'r', n: '10', x: 1100, y: 748 },
  { k: 'd', n: 'Gull Rk', x: 1362, y: 986 },
];
BUOYS.forEach((b, i) => { b.r = 1.1; b.ph = i * 1.7; });
const MOORED = [];
MOORED.push({ x: 1605.7, y: 452, L: 10, W: 3.6, ang: -Math.PI / 2, hue: 9, fishing: true });
const ANCHORED = [{ x: 690, y: 1120, L: 11, W: 3.6, hue: 2 }, { x: 770, y: 1215, L: 9, W: 3, hue: 5 }, { x: 650, y: 1300, L: 13, W: 4, hue: 7 }];
ANCHORED.forEach(a => { a.ang = -Math.PI / 2; a.ax = a.x; a.ay = a.y; });
const AI_DEF = [
  { name: 'Island Queen', kind: 'ferry', L: 28, B: 8.5, vmax: 6.5, pingpong: true, route: [{ x: 2259.8, y: 470, pause: 45, psi: -Math.PI / 2 }, { x: 2264, y: 600, asternOut: true }, { x: 2360, y: 760 }, { x: 2430, y: 1150 }, { x: 2480, y: 1550 }, { x: 2720, y: 2160, pause: 50 }] },
  { name: 'Marlene', kind: 'fish', L: 12, B: 4, vmax: 5, pingpong: true, route: [{ x: 1606.1, y: 404, pause: 35, psi: -Math.PI / 2 }, { x: 1609, y: 520, asternOut: true }, { x: 1520, y: 760 }, { x: 1320, y: 1280 }, { x: 1325, y: 1700 }, { x: 1420, y: 2160, pause: 40 }] },
  { name: 'Wren', kind: 'sail', L: 9, B: 3, vmax: 2.6, loop: true, route: [{ x: 560, y: 760 }, { x: 800, y: 650 }, { x: 900, y: 880 }, { x: 830, y: 1040 }, { x: 600, y: 1000 }] },
  { name: 'Puffin', kind: 'taxi', L: 10, B: 3.4, vmax: 7, loop: true, start: 2, route: [{ x: 1050, y: 560 }, { x: 1250, y: 760 }, { x: 1530, y: 960 }, { x: 1560, y: 1250 }, { x: 1250, y: 1420 }, { x: 1080, y: 1430 }, { x: 900, y: 1200 }, { x: 880, y: 800 }] },
  { name: 'Mudlark', kind: 'dredger', L: 32, B: 11, vmax: 1.1, pingpong: true, route: [{ x: 1095, y: 900, pause: 90 }, { x: 1110, y: 1020 }, { x: 1180, y: 1180, pause: 90 }] },
  { name: 'Kayaks', kind: 'kayak', L: 4.6, B: 1, vmax: 1.1, loop: true, start: 1, route: [{ x: 500, y: 690 }, { x: 620, y: 700 }, { x: 640, y: 800 }, { x: 520, y: 800 }] },
  { name: 'Kayaks', kind: 'kayak', L: 4.6, B: 1, vmax: 1.1, loop: true, start: 1, back: 9, route: [{ x: 500, y: 690 }, { x: 620, y: 700 }, { x: 640, y: 800 }, { x: 520, y: 800 }] },
  { name: 'Kayaks', kind: 'kayak', L: 4.6, B: 1, vmax: 1.1, loop: true, start: 1, back: 18, route: [{ x: 500, y: 690 }, { x: 620, y: 700 }, { x: 640, y: 800 }, { x: 520, y: 800 }] },
];
// lobster-pot floats: small, easy to miss, annoying to hit
const POTS = [];
(() => { const R = mulberry(77); for (const [cx, cy] of [[620, 1420], [1450, 690], [1900, 1500], [2300, 1000], [790, 520], [1620, 1780]]) for (let i = 0; i < 6; i++) POTS.push({ x: cx + (R() - .5) * 130, y: cy + (R() - .5) * 130, r: .6, k: 'pot', n: '', ph: R() * 6 }); })();
const FLOATS = BUOYS.concat(POTS);
// Floating things have mass and ride on a chain: a channel buoy is ~450 kg, a pot float a few kilos. Hit one and it's
// shoved aside (the chain hauls it back), and only your share of the collision energy goes into the hull.
BUOYS.forEach(b => { b.m = b.k === 'd' ? 900 : 450; }); POTS.forEach(p => { p.m = 4; });
FLOATS.forEach(f => { f.x0 = f.x; f.y0 = f.y; f.vx = 0; f.vy = 0; });
function floatsTick(dt) {
  for (const f of FLOATS) {
    if (f.under > 0) { f.under -= dt; if (f.under <= 0 && V && ptInObb(f.x, f.y, { x: V.x, y: V.y, L: S.L + 2, W: S.B + 2, ang: V.psi })) f.under = .25; } // stays down until the hull has passed over it
    const dx = f.x - f.x0, dy = f.y - f.y0; if (!f.vx && !f.vy && !dx && !dy) continue;
    f.vx += (-1.1 * dx - 1.6 * f.vx) * dt; f.vy += (-1.1 * dy - 1.6 * f.vy) * dt; // chain pulls it home, water drag soaks up the speed
    f.x += f.vx * dt; f.y += f.vy * dt;
    const d = Math.hypot(f.x - f.x0, f.y - f.y0); if (d > 7) { f.x = f.x0 + (f.x - f.x0) * 7 / d; f.y = f.y0 + (f.y - f.y0) * 7 / d; f.vx *= .3; f.vy *= .3; }
    if (Math.abs(f.vx) + Math.abs(f.vy) < .004 && d < .02) { f.x = f.x0; f.y = f.y0; f.vx = f.vy = 0; }
  }
}
// charted works area: the dredger operates inside it, so courses are planned around it
const WORKS = [{ name: 'Dredging', pts: [[1095, 900], [1110, 1020], [1180, 1180]], r: 26 }];
function worksDist(x, y) { let d = 1e9; for (const w of WORKS) for (let i = 0; i < w.pts.length - 1; i++) { const q = nearSeg(x, y, w.pts[i][0], w.pts[i][1], w.pts[i + 1][0], w.pts[i + 1][1]); d = Math.min(d, Math.hypot(q[0] - x, q[1] - y) - w.r); } return d; }
// static obstacles (piers + moored + anchored); AI boats are added each frame
const OBST = [];
PIERS.forEach(p => OBST.push({ x: p.x, y: p.y, L: p.len, W: p.wid, ang: p.ang, kind: 'pier', ref: p }));
MOORED.filter(m => !m.marina).forEach(m => OBST.push(Object.assign(m, { kind: 'boat' })));
ANCHORED.forEach(a => OBST.push(Object.assign(a, { kind: 'boat' })));

/* ---------- marinas ----------
   Pontoons and fingers are solid, every other slip holds somebody's boat, and the harbourmaster assigns you one
   guest berth. A berth looks like a short pier to the berthing code (x, y, ang, len, wid) with a fixed side. */
const PONTOONS = [], BERTHS = [], MARINAS = [];
function addPontoon(x0, y0, x1, y1, w, sub) {
  const p = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, L: Math.hypot(x1 - x0, y1 - y0), W: w, ang: Math.atan2(y1 - y0, x1 - x0), kind: 'pontoon', sub: sub || 'main', x0, y0, x1, y1 };
  PONTOONS.push(p); return p;
}
const MR = mulberry(2024);
function mooredAt(M, pont, s, side, L, B, bowSign, style) { // a boat lying alongside a pontoon or finger
  const ax = Math.cos(pont.ang), ay = Math.sin(pont.ang), nx = -ay, ny = ax, off = side * (pont.W / 2 + B / 2 + .4);
  const m = { x: pont.x + ax * s + nx * off, y: pont.y + ay * s + ny * off, L, W: B, ang: wrapPi(pont.ang + (bowSign > 0 ? 0 : Math.PI)), hue: Math.floor(MR() * 10), style: style || (MR() < .3 ? 'sail' : MR() < .5 ? 'rib' : 'motor'), marina: M.id };
  MOORED.push(m); return m;
}
function slipBerth(M, f, side, label, room, opts) { // tie to finger f on `side`; `room` = clear water from the finger to the next obstacle
  const ax = Math.cos(f.ang), ay = Math.sin(f.ang);
  const b = Object.assign({ id: M.id + '-' + label, label, dock: M.id, marina: M, kind: 'slip', x: f.x + ax, y: f.y + ay, ang: f.ang, len: f.L, wid: f.W, side, open: { x: ax, y: ay }, room, maxL: f.L + .5, maxB: room - .45 - .3, minL: 0 }, opts || {});
  b.tip = { x: f.x1, y: f.y1 }; BERTHS.push(b); M.berths.push(b); return b;
}
function gapBerth(M, pont, s0, s1, side, label) { // alongside a pontoon, between two moored boats
  const ax = Math.cos(pont.ang), ay = Math.sin(pont.ang), sm = (s0 + s1) / 2;
  const b = { id: M.id + '-' + label, label, dock: M.id, marina: M, kind: 'gap', x: pont.x + ax * sm, y: pont.y + ay * sm, ang: pont.ang, len: s1 - s0, wid: pont.W, side, maxL: s1 - s0 - 2, maxB: 9, minL: 13 };
  BERTHS.push(b); M.berths.push(b); return b;
}
// a row of fingers off one side of a main pontoon; fingers are listed root → tip
function fingers(main, from, step, n, len, dir) {
  const ax = Math.cos(main.ang), ay = Math.sin(main.ang), nx = -ay * dir, ny = ax * dir, out = [];
  for (let k = 0; k < n; k++) {
    const s = from + k * step - main.L / 2, rx = main.x + ax * s + nx * main.W / 2, ry = main.y + ay * s + ny * main.W / 2;
    out.push(addPontoon(rx, ry, rx + nx * len, ry + ny * len, 1, 'finger'));
  }
  return out;
}
const sideToward = (f, tx, ty) => { const nx = -Math.sin(f.ang), ny = Math.cos(f.ang); return (tx - f.x) * nx + (ty - f.y) * ny > 0 ? 1 : -1; };
(() => {
  // ---- Town Marina: single slips (one boat between each pair of fingers), wide fairways, 41 m entrance
  const T = { id: 'tm', name: 'Town Marina', zone: { x0: 1130, y0: 326, x1: 1393, y1: 481 }, base: .15, berths: [], entrance: { x: 1324.5, y: 486 }, inner: { x: 1324, y: 452 }, wait: null };
  MARINAS.push(T);
  const A = addPontoon(1195, 328, 1195, 430, 3), B = addPontoon(1300, 334, 1300, 420, 3), TH = addPontoon(1160, 432, 1240, 432, 3, 'thead');
  T.wait = { x: 1195, y: 340, ang: Math.PI / 2, len: 16, wid: 3 };
  const rows = [[A, 1, 'A', 13, 22], [A, -1, 'A', 13, 22], [B, 1, 'B', 12, 16], [B, -1, 'B', 12, 16]];
  const guest = { 'A1:4': 1, 'B-1:2': 1, 'B1:7': 1 };
  for (const [main, dir, letter, n, from] of rows) {
    const F = fingers(main, from, 6, n, 12, dir);
    for (let k = 0; k < F.length - 1; k++) {
      const f = F[k], g = F[k + 1], side = sideToward(f, g.x, g.y), num = 2 * k + (dir > 0 ? 2 : 1);
      if (guest[`${letter}${dir}:${k}`]) { slipBerth(T, f, side, `${letter}${num}`, 5); continue; }
      if (MR() < .1) continue; // the odd empty slip
      const L = 7 + MR() * 4.5, Bm = clamp(L * .33, 2.5, 3.5); mooredAt(T, f, (L - f.L) / 2 + 1, side, L, Bm, MR() < .75 ? -1 : 1);
    }
  }
  // T-head: big boats lie alongside its south face between two yachts
  mooredAt(T, TH, -40 + 2 + 8, 1, 16, 4.6, 1, 'yacht'); mooredAt(T, TH, 12 + 13, 1, 26, 6.2, -1, 'yacht');
  gapBerth(T, TH, -20, 10, 1, 'T1');
  // ---- Gannet Marina: double slips (two boats between fingers), a 26 m entrance and the open sea outside
  const Gm = { id: 'gm', name: 'Gannet Marina', zone: { x0: 2160, y0: 1058, x1: 2330, y1: 1256 }, base: .2, berths: [], entrance: { x: 2317, y: 1262 }, inner: { x: 2310, y: 1228 }, wait: null };
  MARINAS.push(Gm);
  // two T-heads with a 22 m gap between them: the only way into the middle fairway
  const Q1 = addPontoon(2160, 1110, 2271.5, 1110, 3), Q2 = addPontoon(2166, 1180, 2271.5, 1180, 3), TGa = addPontoon(2273, 1080, 2273, 1140, 3, 'thead'), TGb = addPontoon(2273, 1162, 2273, 1215, 3, 'thead');
  Gm.wait = { x: 2178, y: 1110, ang: 0, len: 14, wid: 3 };
  const grows = [[Q1, -1, 'C', 26], [Q1, 1, 'D', 26], [Q2, -1, 'E', 24], [Q2, 1, 'F', 24]];
  // guest slip: [row letter, pair index, which half (0 = tie to the first finger), neighbour beam]
  const gg = { 'C:3': [0, 2.5], 'D:5': [1, 3.1], 'F:2': [0, 2.8] };
  for (const [main, dir, letter, from] of grows) {
    const F = fingers(main, from, 8.8, 9, 11, dir);
    for (let k = 0; k < F.length - 1; k++) {
      const f = F[k], g = F[k + 1], sf = sideToward(f, g.x, g.y), sg = sideToward(g, f.x, f.y), num = 2 * k + 1, spec = gg[`${letter}:${k}`];
      const clearW = 8.8 - 1;
      if (spec) {
        const [half, nb] = spec, mine = half ? g : f, other = half ? f : g, ms = half ? sg : sf, os = half ? sf : sg;
        mooredAt(Gm, other, (9 - other.L) / 2 + 1, os, 9, nb, -1);
        slipBerth(Gm, mine, ms, `${letter}${num + half}`, clearW - nb - .4);
        continue;
      }
      for (const [fx, sd, i] of [[f, sf, 0], [g, sg, 1]]) { if (MR() < .08) continue; const L = 7 + MR() * 3.5, Bm = clamp(L * .33, 2.4, 3.3); mooredAt(Gm, fx, (L - fx.L) / 2 + 1, sd, L, Bm, MR() < .7 ? -1 : 1); }
    }
  }
  // T-head east faces: a 26 m gap between two yachts on the north one, more yachts on the south one
  mooredAt(Gm, TGa, -30 + 1 + 7, -1, 14, 4.4, 1, 'yacht'); mooredAt(Gm, TGa, -30 + 45 + 7, -1, 14, 4.5, -1, 'yacht');
  gapBerth(Gm, TGa, -30 + 17, -30 + 43, -1, 'T1');
  mooredAt(Gm, TGb, -26.5 + 1 + 8, -1, 16, 4.6, 1, 'yacht'); mooredAt(Gm, TGb, -26.5 + 19 + 16, -1, 32, 6.8, -1, 'yacht');
  for (const M of MARINAS) {
    PIER_BY_DOCK[M.id] = { id: M.id + '-entrance', dock: M.id, marina: M, x: M.entrance.x, y: M.entrance.y, len: 12, wid: 20, ang: Math.PI / 2, tip: { x: M.entrance.x, y: M.entrance.y + 6 }, out: { x: 0, y: 1 }, root: { x: M.inner.x, y: M.inner.y } };
    for (const b of M.berths) { // a point in the fairway in front of the berth, for the dotted line in
      const ax = Math.cos(b.ang), ay = Math.sin(b.ang), nx = -Math.sin(b.ang) * b.side, ny = Math.cos(b.ang) * b.side;
      b.app = b.kind === 'slip' ? { x: b.tip.x + ax * 14, y: b.tip.y + ay * 14 } : { x: b.x + nx * 16, y: b.y + ny * 16 };
    }
  }
})();
PONTOONS.forEach(p => OBST.push(p));
MOORED.filter(m => m.marina).forEach(m => OBST.push(Object.assign(m, { kind: 'boat' })));
const BERTH_BY_ID = {}; BERTHS.forEach(b => { BERTH_BY_ID[b.id] = b; });
const pierById = id => PIERS.find(q => q.id === id) || BERTH_BY_ID[id];
const marinaAt = (x, y, pad = 0) => MARINAS.find(M => x > M.zone.x0 - pad && x < M.zone.x1 + pad && y > M.zone.y0 - pad && y < M.zone.y1 + pad);
OBST.forEach(o => { o.r = Math.hypot(o.L, o.W) / 2; });

function landDist(x, y) {
  let d = 1e9;
  for (const l of LAND) {
    const bx = Math.max(l.bb.x0 - x, 0, x - l.bb.x1), by = Math.max(l.bb.y0 - y, 0, y - l.bb.y1);
    if (Math.hypot(bx, by) > d) continue;
    if (bx === 0 && by === 0 && pip(x, y, l.pts)) return 0;
    d = Math.min(d, nearPoly(x, y, l.pts).d);
  }
  return d;
}
// marina basins and the water beside every pier are dredged
const depthAt = (x, y) => { const d = clamp(1.1 + landDist(x, y) * .065, .4, 24); return marinaAt(x, y, 0) ? Math.max(d, 3.4) : PIERS.some(p => Math.hypot(x - p.x, y - p.y) < p.len / 2 + 14) ? Math.max(d, 2.8) : d; };
const openWater = (x, y) => y > 1625 || x > 2420 || (x > 2200 && y > 1250);

/* ---------- boats & upgrades ---------- */
// Each boat has a displacement (tonnes) and a Crouch hull constant C, so any engine gives a believable top speed:
// V (knots) = C / sqrt(weight in lb / shaft horsepower). The drive type decides how she steers, ahead and astern.
const HULLS = {
  petrel: { upk: 1, name: 'Petrel', cls: '8 m harbour launch', price: 3000, L: 8, B: 2.8, pax: 6, engines: 1, drive: 'outboard', hp: 90, tons: 3.5, C: 135, maxRpm: 5800, idle: 750, a0: 1.1, cl: .08, rev: .55, sv1: .9, sv2: .7, cR: .012, kw: 0, yl: .15, yq: 2.5, thrF: .24, walk: .015, windK: .0045, windArm: .035, steady: 1, fuelCap: 80, burnIdle: 1.2, burnFull: 26, scale: 1, rpmUp: 2600, rpmDown: 3000, bow: 0, stern: 0, ap: 0, comfort: 0, vip: false, kind: 'launch', accent: '#2E7D86' },
  tern: { upk: 2.2, name: 'Tern', cls: '11 m water taxi', price: 5500, L: 11, B: 3.6, pax: 12, engines: 1, drive: 'inboard', hp: 300, tons: 7, C: 145, maxRpm: 3200, idle: 650, a0: 1.3, cl: .07, rev: .5, sv1: .85, sv2: .7, cR: .024, kw: 40, yl: .15, yq: 2.8, thrF: .2, walk: .04, windK: .004, windArm: .035, steady: .95, fuelCap: 200, burnIdle: 1.6, burnFull: 45, scale: 1.8, rpmUp: 1600, rpmDown: 1800, bow: 1, stern: 0, ap: 0, comfort: 0, vip: false, kind: 'taxi', accent: '#2B4C7E' },
  kingfisher: { upk: 3.2, name: 'Kingfisher', cls: '10 m water limousine', price: 12000, L: 10, B: 3, pax: 8, engines: 1, drive: 'sterndrive', hp: 330, tons: 5, C: 150, maxRpm: 3800, idle: 650, a0: 1.45, cl: .065, rev: .55, sv1: .85, sv2: .7, cR: .012, kw: 0, yl: .15, yq: 2.6, thrF: .22, walk: .015, windK: .0032, windArm: .03, steady: .9, fuelCap: 220, burnIdle: 1.6, burnFull: 50, scale: 2.4, rpmUp: 1900, rpmDown: 2100, bow: 0, stern: 0, ap: 0, comfort: 1, vip: true, kind: 'limo', accent: '#7A4A22' },
  cormorant: { upk: 3.9, name: 'Cormorant', cls: '15 m twin-screw fast ferry', price: 19000, L: 15, B: 4.8, pax: 36, engines: 2, drive: 'twin', hp: 420, tons: 16, C: 150, maxRpm: 2800, idle: 600, a0: 1.2, cl: .06, rev: .55, sv1: .8, sv2: .7, cR: .018, kw: 36, yl: .16, yq: 3, thrF: .17, walk: 0, windK: .0036, windArm: .035, steady: .85, fuelCap: 480, burnIdle: 1.6, burnFull: 44, scale: 3.4, rpmUp: 1300, rpmDown: 1500, bow: 1, stern: 0, ap: 0, comfort: 0, vip: false, kind: 'ferry', accent: '#B4483B' },
  albatross: { upk: 5.5, name: 'Albatross', cls: '20 m luxury motor yacht', price: 50000, L: 20, B: 5.6, pax: 14, engines: 2, drive: 'twin', hp: 600, tons: 32, C: 145, maxRpm: 2400, idle: 600, a0: .75, cl: .05, rev: .55, sv1: .72, sv2: .65, cR: .015, kw: 34, yl: .16, yq: 3.4, thrF: .13, walk: 0, windK: .0052, windArm: .06, steady: .7, fuelCap: 1000, burnIdle: 2, burnFull: 62, scale: 6, rpmUp: 1000, rpmDown: 1200, bow: 1, stern: 1, joy: 1, ap: 1, comfort: 2, vip: true, kind: 'yacht', accent: '#1F3B57' },
};
const HULL_ORDER = ['petrel', 'tern', 'kingfisher', 'cormorant', 'albatross'];
const DRIVE_TEXT = { outboard: 'Outboard', inboard: 'Inboard, rudder', sterndrive: 'Sterndrive', twin: 'Twin inboards' };
// Engine ratings, as marine diesel makers sell them: the same engine is rated for more power when it works less hard.
const RATINGS = [
  { name: 'Heavy duty', mult: 1, heat: 0, tau: 0, fuel: 1, full: 'all day', note: 'Stock. Built to run flat out all day.' },
  { name: 'Medium duty', mult: 1.15, heat: 20, tau: 190, fuel: 1.05, full: 'about 3 min', note: 'Same engine, rated harder. Runs hot after about 3 minutes flat out.' },
  { name: 'High output', mult: 1.3, heat: 34, tau: 140, fuel: 1.12, full: 'about 1 min', note: 'The highest rating for this engine. Full throttle in short bursts only.' },
  { name: 'Repower', mult: 1.6, heat: 0, tau: 0, fuel: 1.28, full: 'all day', note: 'A bigger engine on a heavy-duty rating: the most power, and it can run flat out all day. Thirstier.' },
];
const UPGRADES = [
  { id: 'engine', name: 'Engine rating', max: 3, cost: [180, 400, 900], ladder: true, desc: '' },
  { id: 'autopilot', name: 'Autopilot (heading hold)', max: 1, cost: [300], desc: "Keeps the bow on a compass heading so gusts can't swing her around. It doesn't correct for drift: in a crosswind you still crab sideways. A/D nudges the set heading." },
  { id: 'bow', name: 'Bow thruster', max: 2, cost: [450, 400], desc: 'Stage 1 fits a tunnel thruster in the bow. Stage 2 swaps in a high-output motor with 45% more push.' },
  { id: 'stern', name: 'Stern thruster', max: 1, cost: [700], desc: 'Push the stern sideways as well, so you can walk the boat flat onto a pier.' },
  { id: 'tank', name: 'Long-range tanks', max: 2, cost: [150, 300], desc: 'Each stage adds 35% fuel capacity.' },
  { id: 'fenders', name: 'Heavy fenders', max: 1, cost: [150], desc: 'Halves the damage from bumps and hard landings.' },
  { id: 'comfort', name: 'Cabin comfort', max: 2, cost: [250, 450], desc: 'Better seats and a canopy. Rough handling eats less of the smooth-ride bonus, and the bonus gets bigger, VIP fees included.' },
  { id: 'coating', name: 'Hull coating', max: 1, cost: [300], desc: 'Foul-release coating: 8% less drag and 10% less fuel.' },
  { id: 'battery', name: 'Lithium house bank', max: 1, cost: [250], desc: 'Twice the thruster endurance and faster charging.' },
  { id: 'nav', name: 'Route autopilot', max: 1, cost: [1200], hulls: ['albatross'], needs: 'autopilot', desc: 'Follows the magenta line from stop to stop (L). It steers, holds the cruise speed you set with W/S, slows for corners and traffic, and stops off the next stop. Docking is still yours.' },
  { id: 'joy', name: 'Docking joystick', max: 1, cost: [450], twin: true, needs: 'stern', desc: 'One stick that works both engines and both thrusters for you (J): push to creep ahead, slide sideways or spin on the spot, let go and she drifts. Below 5 knots only, and sideways it is only as strong as the thrusters. Runs the thrusters off the engines, so the battery lasts.' },
];
function crouchKn(H, mult) { return H.C / Math.sqrt(H.tons * 2204.6 / (H.hp * H.engines * mult * .95)); }
function topSpeedKn(H, lvl = 0) { return crouchKn(H, RATINGS[lvl].mult); }
function spec(boat) {
  const H = HULLS[boat.hull] || HULLS.petrel, u = boat.up, L = H.L, B = H.B, invI = 12 / (L * L + B * B);
  const R = RATINGS[clamp(u.engine || 0, 0, 3)];
  const cond = .6 + .4 * boat.cond.engine / 100, coat = u.coating ? .92 : 1;
  const vmax = crouchKn(H, 1) / KN, nmax = Math.pow((H.maxRpm - 35) / H.maxRpm, 1.4);
  const cq = (H.a0 * nmax - H.cl * vmax) / (vmax * vmax);
  // a re-rate or repower adds horsepower; Crouch says what top speed that buys, and the thrust is set to reach exactly that
  const vR = crouchKn(H, R.mult) / KN, thrMult = (H.cl * vR + cq * vR * vR) / (H.a0 * nmax);
  const pts = [[L / 2, 0], [L * .3, B * .4], [L * .3, -B * .4], [L * .02, B / 2], [L * .02, -B / 2], [-L * .3, B / 2], [-L * .3, -B / 2], [-L / 2, B * .44], [-L / 2, -B * .44]];
  return {
    H, L, B, cat: false, pax: H.pax, engines: H.engines, maxRpm: H.maxRpm, idle: H.idle, drive: H.drive, vector: H.drive === 'outboard' || H.drive === 'sterndrive',
    a0e: H.a0 * thrMult * cond / H.engines, rev: H.rev, cl: H.cl * coat, cq: cq * coat, sv1: H.sv1, sv2: H.sv2, cR: H.cR, kw: H.kw, yl: H.yl, yq: H.yq,
    invI, armStern: .45 * L * invI, armBow: .42 * L * invI, armWind: H.windArm * L * invI,
    bowF: u.bow ? H.thrF * (u.bow > 1 ? 1.45 : 1) : 0, sternF: u.stern ? H.thrF * .9 : 0, joy: !!(u.joy || H.joy), nav: !!u.nav && !!(u.autopilot || H.ap),
    kTwin: H.engines > 1 ? .7 * B * invI : 0, walk: H.walk, windK: H.windK,
    fuelCap: H.fuelCap * (1 + .35 * u.tank), burnIdle: H.burnIdle, burnFull: H.burnFull * R.fuel * (u.coating ? .9 : 1),
    rating: R, heat: R.heat, heatTau: R.tau,
    dmgK: u.fenders ? .5 : 1, comfortK: (1 - .28 * u.comfort) * H.steady, bonusK: .2 + .08 * u.comfort, battK: (u.battery ? .5 : 1) * ((u.joy || H.joy) && H.engines > 1 ? .3 : 1), chargeK: u.battery ? 1.6 : 1,
    rpmUp: H.rpmUp, rpmDown: H.rpmDown, scale: H.scale, pts, ap: !!u.autopilot, vip: !!H.vip,
  };
}
function newBoat(hull) {
  const H = HULLS[hull];
  return { hull, up: { engine: 0, autopilot: H.ap, bow: H.bow, stern: H.stern, tank: 0, fenders: 0, comfort: H.comfort, coating: 0, battery: 0, joy: H.joy || 0 }, spent: 0, cond: { hull: 100, gear: 100, engine: 100 }, fuel: H.fuelCap * .5, batt: 95, hours: hull === 'petrel' ? 1312 : 40 };
}

/* ---------- game state ---------- */
let G = null, V = null, S = null;
const AIB = [], FX = [];
const ENV = { wx: 0, wy: 0, ws: 0, wdir: 0, cx: 0, cy: 0, cs: 0, flood: true, kind: 'fair', vis: 1e4, swell: 0 };
const SAVE_KEY = 'gullhaven-water-taxi-v1';
const newStats = () => ({ fares: 0, tips: 0, fuel: 0, fuelL: 0, repairs: 0, fines: 0, upgrades: 0, tow: 0, delivered: 0, trips: 0, dockings: 0, smooth: 0, impacts: 0 });
// Each day has a kind of weather. The first draws are the same as before kinds existed, so a day's wind doesn't change.
function makeWeather(day) {
  const r = mulberry(day * 7919 + 13); const base = 1.4 + Math.pow(r(), 1.25) * 8.6; const W = { base, dir: r() * TAU, seed: r() * 100, kind: 'fair' };
  if (day <= 2) return W; // a gentle start
  const k = r();
  if (k < .12) { W.kind = 'calm'; W.base = .3 + r() * 1.3; }
  else if (k < .30) { W.kind = 'breezy'; W.base = 7 + r() * 3.5; }
  else if (k < .50) { W.kind = 'fog'; W.base = .6 + r() * 2.6; W.fogVis = 70 + r() * 70; W.fogTo = r() < .2 ? 26 : 10 + r() * 4; }
  else if (k < .66) { W.kind = 'gale'; W.base = 5 + r() * 2.5; W.galeFrom = 9.5 + r() * 4.5; W.galePeak = 13 + r() * 4; W.galeTo = W.galeFrom + 6 + r() * 4; }
  return W;
}
function newGame() {
  const boat = newBoat('petrel'); boat.fuel = 24;
  G = {
    ver: 1, money: 1200, rep: 3, day: 1, time: 7 * 3600, clock: 0, boat, weather: makeWeather(1), docks: {}, aboard: [], tut: 0, tutDone: false,
    stats: newStats(), life: { delivered: 0, earned: 0 }, nextId: 1, northUp: true, startPos: null,
    pos: { tied: { pier: 'fuel', side: -1, flip: 0, along: 22 } }, speedT: 0, warned: false, fineCD: 0, flags: { repV2: 1 }, settings: { selfCenter: true }, navTarget: null, bookings: [], bookT: 60, mb: {},
    lic: { xp: 0 }, jobs: { offers: [], active: null, t: 40, done: 0, n: {} },
  };
  for (const id in DOCKS) if (DOCKS[id].pax) G.docks[id] = { queue: [], spawnT: rand(4, 20) };
  S = spec(G.boat);
  G.docks.otq.queue.push(makeGroup('otq', 'tourist', 2, 'isl'));
  G.docks.otq.queue[0].patience = 900;
  G.docks.otq.spawnT = 45;
}
const hourNow = () => (G.time / 3600) % 24;
const inHours = (h, rs) => rs.some(([a, b]) => h >= a && h < b);
function demandMult(h) { if (h < 4.5) return .06; if (h < 6) return .4; if (h < 9.5) return 1.35; if (h < 16) return 1; if (h < 19) return 1.3; if (h < 21.5) return .8; if (h < 23) return .45; return .15; }
// Overnight almost nobody travels. The game says so, because a silent empty harbour looks like a bug.
const isQuiet = (h = hourNow()) => h >= 23 || h < 5.5;
const nightKey = () => G.day + ':' + Math.floor((G.time - 5.5 * 3600) / 86400);
const autoEndDue = () => { const h = hourNow(); return !G.challenge && h >= 1 && h < 5 && canEndDay() && G.flags.keepWorking !== nightKey(); };
function nightTick() {
  const h = hourNow(), key = G.day + ':' + Math.floor((G.time - 5.5 * 3600) / 86400);
  if (h >= 21.5 && h < 23 && G.flags.eveWarn !== key) { G.flags.eveWarn = key; radio('Evening trade is thinning out and it stops around 23:00. When you are done, tie up at any dock and press End shift.', 'info', 'Dispatch'); }
  if (isQuiet(h) && G.flags.nightWarn !== key) { G.flags.nightWarn = key; G.flags.eveWarn = key; radio('Quiet hours: almost nobody travels between 23:00 and 05:30. Tie up at any dock and press End shift to start the next day.', 'warn', 'Dispatch'); }
  if (h >= 1 && h < 5 && !V.tied && G.flags.lateWarn !== key) { G.flags.lateWarn = key; radio('It is past one in the morning. Tie up at any dock and your shift ends there.', 'warn', 'Dispatch'); }
}
function routeDist(a, b) { const A = PIER_BY_DOCK[a], B = PIER_BY_DOCK[b]; return Math.hypot(A.x - B.x, A.y - B.y) * 1.2; }
function makeGroup(from, type, size, dest) {
  const T = PAX[type], dist = routeDist(from, dest);
  return { id: G.nextId++, type, size, from, dest, each: Math.round((8 + dist * .04) * T.mult), born: G.clock, patience: rand(T.pat[0], T.pat[1]) * 60 / TS, comfort: 100, n: 0, boardedAt: 0, boarding: false, expected: dist / 6 + 45 + size * .9 };
}
const PAX_ONE = { commuter: 'Commuter', tourist: 'Tourist', guests: 'Hotel guest', crew: 'Market porter', school: 'Pupil', wedding: 'Wedding guest', owls: 'Night owl', beach: 'Beachgoer', yacht: 'Boat owner' };
const paxLabel = (g) => g.size === 1 ? PAX_ONE[g.type] : PAX[g.type].label;
const seatsUsed = () => G.aboard.reduce((a, g) => a + g.size, 0);
const seatsFree = () => S.pax - seatsUsed();

/* ---------- vessel runtime ---------- */
function makeVessel() {
  S = spec(G.boat);
  const eng = []; for (let i = 0; i < S.engines; i++) eng.push({ on: false, rpm: 0, crank: 0, gear: 0, want: 0, shiftT: 0, temp: 24, derate: false, thr: 0, T: 0 });
  V = {
    x: 0, y: 0, psi: 0, vx: 0, vy: 0, r: 0, helm: 0, rudder: 0, levers: new Array(S.engines).fill(0), eng,
    thr: { pwr: false, bowCmd: 0, sternCmd: 0, bow: 0, stern: 0, heatB: 0, heatS: 0, cutB: false, cutS: false },
    tied: null, berth: null, pvx: 0, pvy: 0, aL: 0, aT: 0, burn: 0, depth: 12, lastImpact: -99, lastImpactSpeed: 0, impMsgT: -99, impMax: 0, impWhat: null,
    detent: new Array(S.engines).fill(false), xfer: [], pump: null, wakeAcc: 0, strainT: 0, limitsT: -99, depthT: 0,
    ap: { mode: 'off', set: 0 }, route: null, routeKey: '', routeT: 0, joy: null,
  };
  buildNavGrid();
}
function berthTarget(p, side, flip, along) {
  const ax = Math.cos(p.ang), ay = Math.sin(p.ang), nx = -ay, ny = ax;
  const off = side * (p.wid / 2 + S.B / 2 + .45);
  const lim = Math.max(0, p.len / 2 - S.L / 2 - 1), s = clamp(along, -lim, lim);
  return { x: p.x + ax * s + nx * off, y: p.y + ay * s + ny * off, psi: wrapPi(p.ang + flip) };
}
function tieUp(p, side, flip, along, instant) {
  if (V.joy) joyOff();
  const to = berthTarget(p, side, flip, along);
  V.tied = { pier: p, side, flip, along, from: { x: V.x, y: V.y, psi: V.psi }, to, k: instant ? 1 : 0 };
  if (instant) { V.x = to.x; V.y = to.y; V.psi = to.psi; }
  V.vx = V.vy = V.r = 0; V.berth = null;
}
function sideToText(p, side) {
  const nx = -Math.sin(p.ang), ny = Math.cos(p.ang);
  const sx = -Math.sin(V.psi), sy = Math.cos(V.psi);
  return (sx * (-side * nx) + sy * (-side * ny)) > 0 ? 'starboard' : 'port';
}
function checkBerth() {
  let best = null;
  const cands = PIERS.filter(p => p.dock);
  for (const M of MARINAS) { const b = G.mb && G.mb[M.id] && BERTH_BY_ID[G.mb[M.id]]; if (b && marinaAt(V.x, V.y, 30) === M) cands.push(b); }
  for (const p of cands) {
    const ax = Math.cos(p.ang), ay = Math.sin(p.ang), dx = V.x - p.x, dy = V.y - p.y;
    const s = dx * ax + dy * ay, t = -dx * ay + dy * ax;
    if (Math.abs(s) > p.len / 2 + 40) continue;
    const gap = Math.abs(t) - p.wid / 2 - S.B / 2;
    if (gap > 32 || gap < -p.wid) continue;
    const d1 = wrapPi(V.psi - p.ang), d2 = wrapPi(V.psi - p.ang - Math.PI);
    const near = Math.abs(d1) < Math.abs(d2);
    if (p.side && (t < 0 ? -1 : 1) !== p.side) continue; // a marina berth is on one side of its finger only
    const score = Math.max(0, gap) + Math.max(0, Math.abs(s) - p.len / 2);
    if (!best || score < best.score) best = { p, s, side: t < 0 ? -1 : 1, gap, ang: near ? d1 : d2, flip: near ? 0 : Math.PI, score };
  }
  if (!best) return null;
  const sog = Math.hypot(V.vx, V.vy);
  const inLen = Math.abs(best.s) <= best.p.len / 2 - Math.min(S.L * .25, best.p.len * .3);
  const R = [];
  if (best.gap > 2.4) R.push('close the gap');
  if (Math.abs(best.ang) > 14 * DEG) R.push('straighten up');
  if (!inLen) R.push('come further alongside');
  if (sog > .62) R.push('slow down');
  if (Math.abs(V.r) > .07) R.push('stop the swing');
  best.ok = !R.length; best.reasons = R; best.sog = sog;
  best.sideTxt = sideToText(best.p, best.side);
  return best;
}

/* ---------- environment ---------- */
function updateEnv() {
  const W = G.weather, t = G.clock, hr = hourNow();
  let base = W.base, gk = 1;
  if (W.kind === 'gale') { const ramp = sstep(W.galeFrom - 2, W.galeFrom + 1, hr) * (1 - sstep(W.galeTo - 1, W.galeTo + 2, hr)); base = W.base + (W.galePeak - W.base) * ramp; gk = 1 + ramp; }
  const gust = 1 + gk * (.12 * Math.sin(t / 17 + W.seed) + .07 * Math.sin(t / 5.3 + W.seed * 2)) + .03 * Math.sin(t / 2.1);
  const dir = W.dir + .12 * Math.sin(t / 41 + W.seed);
  ENV.ws = Math.max(0, base * gust); ENV.kind = W.kind || 'fair';
  ENV.vis = W.kind === 'fog' ? W.fogVis + (2500 - W.fogVis) * sstep(W.fogTo - .8, W.fogTo + .6, hr) : 1e4;
  ENV.swell = clamp((base - 4) / 10, 0, 1); ENV.wdir = dir; ENV.wx = Math.cos(dir) * ENV.ws; ENV.wy = Math.sin(dir) * ENV.ws;
  const ph = Math.sin(TAU * (G.time / 3600) / 12.42 + 1.1), sp = .28 * ph;
  ENV.cs = Math.abs(sp); ENV.flood = sp > 0; ENV.cx = -.6 * sp; ENV.cy = -.8 * sp;
}

/* ---------- controls → actuators ---------- */
const keys = new Set();
const hold = { helm: 0, tHelm: 0, bow: 0, stern: 0, wheel: false, joyX: 0, joyY: 0, joyR: 0, padHelm: 0, padLev: 0, padLevP: 0, padLevS: 0, padBow: 0, padStern: 0, padJX: 0, padJY: 0, padJR: 0 }; // pad*: a game controller
function moveLever(i, d) {
  if (V.detent[i]) return;
  const o = V.levers[i]; let n = clamp(o + d, -1, 1);
  if ((o > 0 && n <= 0) || (o < 0 && n >= 0)) { n = 0; V.detent[i] = true; }
  V.levers[i] = n;
}
function controls(dt) {
  const k = keys;
  if (V.joy) { joyStep(dt, k); return; }
  const lv = clamp((k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) + (hold.padLev || 0), -1, 1);
  const hmK = clamp((k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0) + hold.helm, -1, 1);
  const padH = hold.padHelm || hold.tHelm || 0, hm = clamp(hmK + (Math.abs(padH) > .35 ? padH : 0), -1, 1); // a controller stick is the wheel itself; pushed hard it also overrides an autopilot
  if (V.ap.mode === 'nav') navStep(dt, k, lv, hm);
  if (V.ap.mode !== 'nav') {
    if (lv) for (let i = 0; i < V.levers.length; i++) moveLever(i, lv * .75 * dt);
    if (V.levers.length > 1) {
      const p = (k.has('r') ? 1 : 0) - (k.has('f') ? 1 : 0) + (hold.padLevP || 0), s = (k.has('t') ? 1 : 0) - (k.has('g') ? 1 : 0) + (hold.padLevS || 0);
      if (p) moveLever(0, p * .75 * dt); if (s) moveLever(1, s * .75 * dt);
    }
  }
  if (V.ap.mode === 'hdg' && hold.wheel) V.ap.mode = 'off';
  if (V.ap.mode === 'hdg' && hm) V.ap.set = wrapPi(V.ap.set + hm * 30 * DEG * dt);
  const steering = autopilot(dt);
  if (!steering) {
    if (padH) V.helm += clamp(padH * 35 * DEG - V.helm, -110 * DEG * dt, 110 * DEG * dt);
    else if (hmK) V.helm = clamp(V.helm + hmK * 48 * DEG * dt, -35 * DEG, 35 * DEG);
    else if (!hold.wheel && G.settings.selfCenter) V.helm -= clamp(V.helm, -80 * DEG * dt, 80 * DEG * dt);
  }
  V.rudder += clamp(V.helm - V.rudder, -40 * DEG * dt, 40 * DEG * dt);
  if (!(V.ap.mode === 'nav' && (V.ap.pivot || V.ap.guard))) { // the route autopilot works the thrusters itself when it turns her on the spot
    V.thr.bowCmd = clamp((k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0) + hold.bow + (hold.padBow || 0), -1, 1);
    V.thr.sternCmd = clamp((k.has('c') ? 1 : 0) - (k.has('z') ? 1 : 0) + hold.stern + (hold.padStern || 0), -1, 1);
  }
}
/* ---------- route autopilot (Albatross option) ----------
   Follows the magenta line from stop to stop: it steers the course, keeps to the cruise speed you set, slows for sharp
   corners and for traffic it's closing on, and coasts down to a stop off the next stop. Then it hands her over (with
   the joystick on, if fitted). It never docks, and it won't start inside a marina. Touch the wheel or a lever, or
   press X, and you have her. */
const NAV_HAND = 1.0; // m/s, roughly 2 knots, when it hands over
// how fast she can be going d metres before a point where she must be doing v1, coasting in neutral
// (fitted to the Albatross coasting down: about 0.05 v + 0.004 v² m/s² of drag)
const coastV = (v1, d) => d <= 0 ? v1 : ((.05 + .004 * v1) * Math.exp(.004 * d) - .05) / .004;
function navEngage() {
  const ap = V.ap;
  if (ap.mode === 'nav') { navOff('Route autopilot off. You have her; the levers stay where they are.'); sfx.click(); return; }
  if (!S.nav && !V.ap.skip) { radio(S.H === HULLS.albatross ? 'No route autopilot fitted. Halyard Boatyard can install one.' : 'The route autopilot is an Albatross option.', 'info', 'Autopilot'); return; }
  if (V.tied) { radio('Cast off and get clear first, then L.', 'info', 'Autopilot'); return; }
  if (G.jobs && G.jobs.active && G.jobs.active.cas && G.jobs.active.cas.towed) { radio('Not with a tow astern: steer her yourself.', 'info', 'Autopilot'); return; }
  if (!V.eng.every(e => e.on)) { radio('Start the engines first (I).', 'info', 'Autopilot'); return; }
  if (marinaAt(V.x, V.y, -4)) { radio('Take her out through the entrance first. The route autopilot works between stops.', 'info', 'Autopilot'); return; }
  routeTick(0, true);
  const dst = nextDest();
  if (!V.route || !dst) { radio('No course to follow. Pick a stop on the chart (M), or take passengers aboard.', 'info', 'Autopilot'); return; }
  if (routeLen(V.route) < S.L + 15) { radio(`You're already off ${destName(dst)}. Docking is yours.`, 'info', 'Autopilot'); return; }
  if (V.joy) joyOff();
  const top = Math.floor(topSpeedKn(S.H, G.boat.up.engine || 0));
  ap.mode = 'nav'; ap.set = V.psi; ap.i = 0; ap.li = 0; ap.trafT = 0; ap.trafMsg = ''; ap.aroundT = 0; ap.around = ''; ap.pivot = false; ap.dw = [0, 0]; ap.rref = null; ap.kn = clamp(Math.round(ap.kn || top * .9), 4, top);
  sfx.click();
  if (ap.skip) { radio(`Skipping the crossing to ${destName(dst)}. Touch the wheel or throttle to take over.`, 'info', 'Autopilot'); return; }
  radio(`Route autopilot: ${destName(dst)} at ${ap.kn} kn. W/S sets the speed. Touch the wheel or a lever, or press X, to take over.`, 'info', 'Autopilot');
}
// where a boat sits relative to the course line: distance along it, metres to starboard of it, and the line's direction there
function navLane(R) {
  return o => {
    let best = null, acc = 0;
    for (let i = 0; i < R.length - 1; i++) {
      const ax = R[i].x, ay = R[i].y, dx = R[i + 1].x - ax, dy = R[i + 1].y - ay, l = Math.hypot(dx, dy) || .01;
      const t = clamp(((o.x - ax) * dx + (o.y - ay) * dy) / (l * l), i ? 0 : -2, 1), qx = ax + dx * t, qy = ay + dy * t, d = Math.hypot(o.x - qx, o.y - qy);
      if (!best || d < best.d - .01) best = { d, along: acc + t * l, lat: (-(o.x - ax) * dy + (o.y - ay) * dx) / l, dir: Math.atan2(dy, dx) };
      acc += l;
    }
    return best && best.d < 70 ? best : null;
  };
}
const laneAlong = (R, o) => { const g = navLane(R)(o); return g ? g.along : -1e9; };
// last line of defence: would her hull touch another boat in the next few seconds, on her present speed and swing?
function navGuard() {
  for (const a of AIB) {
    if (Math.hypot(a.x - V.x, a.y - V.y) > S.L / 2 + a.L / 2 + 40) continue;
    const avx = Math.cos(a.psi) * a.speed, avy = Math.sin(a.psi) * a.speed, clear = S.B / 2 + a.L / 2 + 2.5;
    for (let t = 0; t <= 8; t += .5) {
      const ps = V.psi + V.r * Math.min(t, 4), cx = V.x + V.vx * t, cy = V.y + V.vy * t, hx = Math.cos(ps) * S.L / 2, hy = Math.sin(ps) * S.L / 2;
      const ax = a.x + avx * t, ay = a.y + avy * t, q = nearSeg(ax, ay, cx - hx, cy - hy, cx + hx, cy + hy);
      if (Math.hypot(q[0] - ax, q[1] - ay) < clear) return a;
    }
  }
  return null;
}
// a fresh course to the stop that keeps well clear of these boats (null if there's no way round right now)
function navAround(list, dst) {
  const c = NAV.cell, grid = NAV.grid, saved = [];
  for (const a of list) {
    const r = a.L / 2 + S.B / 2 + 10 + c * .5;
    for (let j = Math.floor((a.y - r) / c); j <= Math.floor((a.y + r) / c); j++) for (let i = Math.floor((a.x - r) / c); i <= Math.floor((a.x + r) / c); i++) {
      if (i < 0 || j < 0 || i >= NAV.w || j >= NAV.h || Math.hypot((i + .5) * c - a.x, (j + .5) * c - a.y) > r) continue;
      const k = j * NAV.w + i; if (!grid[k]) { grid[k] = 1; saved.push(k); }
    }
  }
  const g = approachPoint(dst.p), R = planRoute(V.x, V.y, g.x, g.y);
  const ok = R && (R.length > 2 || navLOS(R[0].x, R[0].y, R[1].x, R[1].y));
  for (const k of saved) grid[k] = 0;
  return ok ? R : null;
}
// the autopilot's hand on a lever: through neutral with a beat there before changing gear, revs down first, and the
// throttle eased open so nobody's thrown about
function navLever(i, L, dt) {
  const ap = V.ap, now = V.levers[i], e = V.eng[i];
  ap.dw = ap.dw || [0, 0]; ap.dw[i] -= dt;
  if (now && L && Math.sign(now) !== Math.sign(L)) L = 0;
  if (!now && L && (e.rpm > 1000 || ap.dw[i] > 0)) L = 0;
  if (now && !L) ap.dw[i] = .6;
  if (now > 0 && L > 0) L = clamp(L, now - .6 * dt, now + .15 * dt);
  V.levers[i] = clamp(L, -1, 1);
}
function navOff(msg, neutral) {
  V.ap.skip = false; V.ap.mode = 'off'; V.ap.pivot = false; V.ap.guard = null; V.thr.bowCmd = V.thr.sternCmd = 0; if (neutral) V.levers.fill(0);
  if (msg) radio(msg, 'info', 'Autopilot');
}
function navArrive(dst) {
  V.ap.skip = false; V.ap.mode = 'off'; V.ap.pivot = false; V.ap.guard = null; V.thr.bowCmd = V.thr.sternCmd = 0; V.levers.fill(0); V.helm = 0;
  const sog = Math.hypot(V.vx, V.vy);
  if (joyFitted() && sog <= JOY.on && V.eng.every(e => e.on)) joyStart();
  radio(`${dst ? 'Off ' + destName(dst) + '. ' : ''}You have her${V.joy ? ', on the joystick' : ', levers in neutral'}.`, 'good', 'Autopilot'); sfx.ding();
}
function navStep(dt, k, lv, hm) {
  const ap = V.ap, KNS = 1.943844;
  if (hm || hold.wheel) { navOff('You have the wheel. Route autopilot off; the levers stay where they are.'); return; }
  if (V.levers.length > 1 && ['r', 'f', 't', 'g'].some(x => k.has(x))) { navOff('You have the levers. Route autopilot off.'); return; }
  if (!V.eng.every(e => e.on)) { navOff('Route autopilot off: an engine has stopped.', true); return; }
  const top = topSpeedKn(S.H, G.boat.up.engine || 0);
  if (lv) ap.kn = clamp(ap.kn + lv * 4 * dt, 4, Math.floor(top));
  const R = V.route, dst = nextDest();
  if (!R || !dst || dst.id !== V.routeKey) { navArrive(dst && R ? null : dst); return; }
  const c = Math.cos(V.psi), s = Math.sin(V.psi), sog = Math.hypot(V.vx, V.vy), u = V.vx * c + V.vy * s;
  // her own copy of the course line. (The route on the chart drops each waypoint well before she reaches it and its
  // first point rides along with the boat, so it can't be steered along or measured from.)
  if (ap.rref !== R) { ap.rref = R; ap.path = [{ x: V.x, y: V.y }].concat(R.slice(1).map(q => ({ x: q.x, y: q.y }))); ap.seg = 0; }
  const PP = ap.path;
  { let best = 1e9, bi = ap.seg; // where she is on it: nearest segment from the last one onward, never backward
    for (let i = ap.seg, acc = 0; i < PP.length - 1 && acc < 300; i++) {
      const q = nearSeg(V.x, V.y, PP[i].x, PP[i].y, PP[i + 1].x, PP[i + 1].y), d = Math.hypot(q[0] - V.x, q[1] - V.y);
      if (d <= best + .25) { best = Math.min(best, d); bi = i; } acc += Math.hypot(PP[i + 1].x - PP[i].x, PP[i + 1].y - PP[i].y); // on a corner, count her on the next leg
    }
    ap.seg = bi; }
  const P = PP.slice(ap.seg), me = navLane(P)(V);
  if (!me || Math.abs(me.lat) > 40) { routeTick(0, true); ap.rref = null; return; } // well off her line: plot a fresh one from here
  let total = 0; for (let i = 0; i < P.length - 1; i++) total += Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y);
  const xte = me ? me.lat : 0, s0 = me ? me.along : 0, Ld = Math.max(clamp(12 + sog * 1.8, 18, 45), Math.abs(xte) * 1.4), rem = Math.max(0, total - s0);
  let look = P[P.length - 1];
  for (let i = 0, acc = 0; i < P.length - 1; i++) {
    const sl = Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y);
    if (acc + sl >= s0 + Ld) { const f = (s0 + Ld - acc) / Math.max(sl, .01); look = { x: P[i].x + (P[i + 1].x - P[i].x) * f, y: P[i].y + (P[i + 1].y - P[i].y) * f }; break; }
    acc += sl;
  }
  if (rem < Math.max(12, S.L * .6) || (rem < 30 && sog < NAV_HAND + .3)) { navArrive(dst); return; }
  // traffic. Anything going her way at a decent speed: follow it. Anything crossing ahead: give way, stop short if
  // need be, and let it clear. Anything slow, stopped or coming at her down the lane: plot a fresh course round it.
  const lane = navLane(P), blockers = [], tGo = t => t / Math.max(sog, 1.5);
  let follow = 99, yieldTo = null;
  for (const a of AIB) {
    const g0 = lane(a); if (!g0) continue;
    const g = Object.assign({}, g0, { along: g0.along - s0 }), rel = a.psi - g.dir, cr = Math.abs(Math.sin(rel)), vlat = a.speed * Math.sin(rel), va = a.speed * Math.cos(rel);
    const half = a.L / 2 * cr + a.B / 2 * Math.abs(Math.cos(rel)), sep = S.B / 2 + half + 8;
    if (g.along < -(S.L + a.L) / 2 || g.along > 200) continue;
    const gap = g.along - S.L / 2 - half;
    const latThen = g.lat + vlat * Math.min(tGo(Math.max(gap, 0)), 12); // where it'll be when she gets there
    const inLane = Math.abs(g.lat) < sep, willBe = Math.abs(latThen) < sep;
    if (!inLane && !willBe) continue;
    if (va > 2.4 && cr < .4) { if (g.along > 0) follow = Math.min(follow, Math.max(0, va + (gap - 25) * .08)); continue; }
    if (Math.abs(a.speed) > .6 && Math.abs(vlat) > .6) { if (g.along > 0) { follow = Math.min(follow, Math.max(0, (gap - 18) * .1)); yieldTo = a; } continue; }
    if (!inLane || g.along < 0) continue;
    blockers.push(a); follow = Math.min(follow, Math.max(0, (gap - 12) * .1)); // close on it slowly until she has a way round
  }
  ap.aroundT = (ap.aroundT || 0) - dt;
  if (blockers.length && ap.aroundT <= 0) {
    ap.aroundT = 2.5;
    const R2 = navAround(blockers, dst);
    if (R2) { V.route = R2; V.routeKey = dst.id; V.routeT = 2.5; ap.around = blockers[0].name; }
    else ap.around = '';
  }
  // steer: the set heading swings no faster than passengers find comfortable (about 1 m/s² sideways)
  const want = Math.atan2(look.y - V.y, look.x - V.x), rmax = clamp(1 / Math.max(sog, .5), 3 * DEG, 12 * DEG);
  // a big turn at low speed: a twin-screw skipper turns her on the spot, one engine ahead and one astern, thrusters helping
  const hNow = wrapPi(want - V.psi);
  const near = m => AIB.some(a => Math.hypot(a.x - V.x, a.y - V.y) < S.L / 2 + a.L / 2 + m);
  if (!ap.pivot && Math.abs(hNow) > 55 * DEG && u < 2.2 && S.engines > 1 && !near(20)) ap.pivot = true;
  if (ap.pivot && near(6)) { ap.pivot = false; V.levers.fill(0); ap.set = V.psi; } // something close: hold off turning until it's clear
  const guard = navGuard();
  ap.guard = guard;
  if (guard) { // she'd touch something in the next few seconds: stop, and stop her swinging
    ap.pivot = false; const tw = clamp(-V.r * 12, -1, 1); V.thr.pwr = true; V.thr.bowCmd = tw; V.thr.sternCmd = S.sternF ? -tw : 0;
  }
  if (ap.pivot && (Math.abs(hNow) < 15 * DEG || u > 3)) { ap.pivot = false; V.thr.bowCmd = V.thr.sternCmd = 0; ap.set = V.psi; ap.i = 0; }
  if (ap.pivot && !guard) {
    const sg = Math.sign(hNow), rWant = sg * Math.min(7 * DEG, Math.abs(hNow) * .4 + DEG), tw = clamp((rWant - V.r) * 9, -1, 1);
    V.thr.pwr = true; V.thr.bowCmd = tw; V.thr.sternCmd = S.sternF ? -tw : 0;
    const fx = clamp(-u * .25, -.12, .12), sp = clamp(tw * .3, -.3, .3);
    navLever(0, fx + sp, dt); navLever(1, fx - sp, dt);
    ap.set = V.psi; V.helm = sg * 28 * DEG; ap.vt = 0; return;
  }
  ap.set = wrapPi(ap.set + clamp(wrapPi(want - ap.set), -rmax * dt, rmax * dt));
  // speed: the cruise you set, less for corners ahead, a big heading change, traffic, and coasting down to the stop
  let vt = ap.kn / KNS;
  let d = (P.length > 1 ? Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y) : 0) - s0;
  for (let i = 1; i < P.length - 1 && d < 450; i++) {
    const a1 = Math.atan2(P[i].y - P[i - 1].y, P[i].x - P[i - 1].x), a2 = Math.atan2(P[i + 1].y - P[i].y, P[i + 1].x - P[i].x);
    const th = Math.abs(wrapPi(a2 - a1));
    // she turns no tighter than about 70 m on the rudders: gentle corners at speed, sharp ones at a crawl and turned on the spot
    if (th > 20 * DEG) vt = Math.min(vt, coastV(th > 55 * DEG ? 1.3 : th > 38 * DEG ? 5 : 7.5, d - (th > 55 * DEG ? 6 : 25)));
    d += Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y);
  }
  const herr = Math.abs(wrapPi(want - V.psi));
  vt = Math.min(vt, 2.6 + 9 * Math.max(0, 1 - herr / (70 * DEG)));
  vt = Math.min(vt, coastV(NAV_HAND, rem - 18));
  // crossing traffic on a collision course: ease off and let it go by
  const tr = V.traffic;
  if (tr && !blockers.includes(tr.a)) { const bx = tr.a.x - V.x, by = tr.a.y - V.y; if ((bx * c + by * s) / (Math.hypot(bx, by) || 1) > .3) ap.trafT = 5; }
  ap.trafT = Math.max(0, (ap.trafT || 0) - dt);
  if (ap.trafT > 0) vt = Math.min(vt, 2.2);
  vt = Math.min(vt, follow);
  if (guard) vt = 0;
  const why = yieldTo ? 'yield' : blockers.length ? (ap.around ? 'round' : 'wait') : ap.trafT > 0 || follow < 4 ? 'slow' : '';
  if (why && why !== ap.trafMsg) radio(why === 'round' ? `Going round the ${ap.around}.` : why === 'wait' ? `Waiting for the ${blockers[0].name} to clear.` : why === 'yield' ? `Giving way to the ${yieldTo.name}.` : 'Traffic ahead: easing off to let it clear.', 'warn', 'Autopilot');
  ap.trafMsg = why;
  ap.vt = vt;
  // throttle: steady-speed lever from her speed curve, plus a little proportional and integral trim
  const ff = clamp((vt * KNS / top) * 1.09 - .09, 0, 1), e = vt - u;
  ap.li = clamp((ap.li || 0) + e * dt * .02, -.15, .15);
  let L = ff + .06 * e + ap.li;
  const now = V.levers[0];
  if (e < (now > 0 ? -.4 : -.1) || vt < 2.1 && u > vt + .2) { L = 0; ap.li = Math.min(ap.li, 0); } // too fast: neutral and coast
  else if (L < .1) L = u < vt - .3 ? .1 : 0; // below idle ahead: in and out of gear at tickover
  if (L === 0 && u < 3.6 && u > vt + (now < 0 ? .1 : .4)) L = -.12; // slow and still too fast: a touch astern at tickover
  if (guard) L = u > .05 ? -.45 : 0; // about to touch: real astern power, even against a slow drift
  for (let i = 0; i < V.levers.length; i++) navLever(i, clamp(L, guard ? -.45 : -.12, 1), dt);
}
/* ---------- joystick docking ----------
   Big yachts dock with a joystick. Push it and the boat's computer works both engines and both thrusters to move her
   gently ahead, sideways or round on the spot, holding her heading with a gyro while it does. Let go and everything
   goes to neutral: she drifts with the wind and tide like any other boat, so you still have to judge the gap, the
   angle and when to stop. Sideways it gives what the thrusters give (about half a knot), they still overheat after
   half a minute flat out, and it switches itself off above 5 knots. */
const JOY = { u: 1.0, r: 6 * DEG, off: 2.6, on: 2.1, lever: .5 };
const JOY_GAIN = { u: .9, ui: .35, rt: 6, r: 3, ri: 1, hold: .8 };
const joyFitted = () => !G.challenge && !!S.joy && S.engines > 1 && S.bowF > 0 && S.sternF > 0;
function joyToggle() {
  if (V.joy) { joyOff('Joystick off. The levers are yours again, in neutral.'); sfx.click(); return; }
  if (!joyFitted()) { radio(S.engines < 2 ? 'A docking joystick needs twin engines and both thrusters.' : !S.joy ? 'No docking joystick fitted. Halyard Boatyard can install one.' : 'The joystick needs both thrusters working.', 'info', 'Joystick'); return; }
  if (V.tied) { radio('Cast off first.', 'info', 'Joystick'); return; }
  if (!V.eng.every(e => e.on)) { radio('Start both engines first (I).', 'info', 'Joystick'); return; }
  if (Math.hypot(V.vx, V.vy) > JOY.on) { radio('Slow below 4 knots to take the joystick.', 'info', 'Joystick'); return; }
  joyStart(); sfx.click();
  radio('Joystick on. W/S ahead and astern, A/D sideways, Q/E round on the spot. Let go and she drifts. J hands the levers back.', 'info', 'Joystick');
}
function joyStart() { V.joy = { hdg: null, iu: 0, ir: 0, last: [0, 0], dwell: [0, 0] }; V.ap.mode = 'off'; V.thr.pwr = true; V.levers.fill(0); }
function joyOff(msg) { V.joy = null; V.levers.fill(0); V.helm = 0; V.thr.bowCmd = V.thr.sternCmd = 0; if (msg) radio(msg, 'info', 'Joystick'); }
function joyStep(dt, k) {
  const J = V.joy, c = Math.cos(V.psi), s = Math.sin(V.psi), sog = Math.hypot(V.vx, V.vy);
  if (sog > JOY.off) { joyOff('Joystick off above 5 knots. The levers are yours, in neutral.'); return; }
  if (!V.eng.every(e => e.on)) { joyOff('Joystick off: an engine has stopped.'); return; }
  V.helm = 0; V.rudder += clamp(V.helm - V.rudder, -40 * DEG * dt, 40 * DEG * dt);
  const ax = clamp((k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) + (hold.joyX || 0) + (hold.padJX || 0), -1, 1);
  const ay = clamp((k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0) + (hold.joyY || 0) + (hold.padJY || 0), -1, 1);
  const ar = clamp((k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0) + (hold.joyR || 0) + (hold.padJR || 0), -1, 1);
  if (!ax && !ay && !ar) { // stick centred: everything to neutral
    V.thr.bowCmd = V.thr.sternCmd = 0; J.hdg = null; J.iu = J.ir = 0;
    for (let i = 0; i < 2; i++) { V.levers[i] = 0; J.dwell[i] -= dt; }
    return;
  }
  if (ar || J.hdg == null) J.hdg = V.psi; // the gyro holds whatever heading you had when you pushed, unless you turn
  const u = V.vx * c + V.vy * s, G_ = JOY_GAIN;
  const rWant = ar ? ar * JOY.r : clamp(wrapPi(J.hdg - V.psi) * G_.hold, -JOY.r, JOY.r), er = rWant - V.r;
  const eu = ax * JOY.u - u; // ahead/astern: a slow creep; pushing sideways only, it keeps her from creeping
  J.iu = clamp(J.iu + eu * dt, -1.5, 1.5); J.ir = clamp(J.ir + er * dt, -.4, .4);
  // sideways: both thrusters push the same way; to turn or hold the heading they push opposite ways
  const twist = clamp(G_.rt * er, -.6, .6), bow = ay + twist, stern = ay - twist;
  V.thr.bowCmd = clamp(bow, -1, 1); V.thr.sternCmd = clamp(stern, -1, 1);
  const spill = Math.max(Math.abs(bow), Math.abs(stern)) > 1 ? twist * .5 : 0; // thrusters maxed out: the engines help turn
  const fx = G_.u * eu + G_.ui * J.iu, nz = G_.r * er + G_.ri * J.ir + spill;
  const want = [fx + nz, fx - nz];
  for (let i = 0; i < 2; i++) {
    let L = clamp(want[i], -JOY.lever, JOY.lever);
    if (Math.abs(L) < .1) L = 0; // a deadband, so it isn't forever clunking in and out of gear
    const sg = Math.sign(L); J.dwell[i] -= dt;
    if (sg && J.last[i] && sg !== J.last[i] && J.dwell[i] > 0) L = 0; // through neutral, then a beat before reversing
    if (sg && sg !== J.last[i]) { J.dwell[i] = .7; J.last[i] = sg; }
    V.levers[i] = L;
  }
}
const engName = i => S.engines > 1 ? (i ? 'Starboard engine' : 'Port engine') : 'Engine';
function ignition(which) {
  const list = which == null ? V.eng.map((e, i) => i) : [which];
  const anyOn = list.some(i => V.eng[i].on || V.eng[i].crank > 0);
  if (anyOn) { list.forEach(i => { V.eng[i].on = false; V.eng[i].crank = 0; }); sfx.click(); return; }
  if (list.some(i => Math.abs(V.levers[i]) > .06)) { radio('Neutral safety switch: bring the lever back to neutral to start.', 'warn', 'Engineer'); return; }
  if (V.pump) { radio('Not while the nozzle is in the tank.', 'warn', 'Fuel dock'); return; }
  if (G.boat.batt < 8) { radio('Battery too flat to crank. Call a tow from the pause menu.', 'bad', 'Engineer'); return; }
  list.forEach((i, n) => { V.eng[i].crank = 1.0 + n * .8; });
  sfx.click();
}
function engines(dt) {
  let burn = 0;
  V.eng.forEach((e, i) => {
    const L = V.levers[i];
    const want = L > .06 ? 1 : L < -.06 ? -1 : 0;
    if (want !== e.want) {
      e.want = want;
      if (want === 0) { e.gear = 0; e.shiftT = 0; }
      else {
        e.gear = 0; e.shiftT = .35;
        if (e.on && e.rpm > 1150) {
          const sev = (e.rpm - 1150) / 1500; G.boat.cond.gear = Math.max(0, G.boat.cond.gear - sev * 7);
          radio(`Gearbox shock on the ${engName(i).toLowerCase()} (${Math.round(e.rpm)} rpm). Pause in neutral and let the revs drop before shifting.`, 'warn', 'Engineer');
          sfx.clunk(1);
        } else if (e.on) sfx.clunk(.35);
      }
    }
    if (e.shiftT > 0) { e.shiftT -= dt; if (e.shiftT <= 0) e.gear = e.want; }
    let thr = want > 0 ? clamp((L - .14) / .86, 0, 1) : want < 0 ? clamp((-L - .14) / .86, 0, 1) * .8 : 0;
    if (e.derate) thr = Math.min(thr, .55);
    e.thr = thr;
    if (e.crank > 0) {
      e.crank -= dt; e.rpm = 170 + 60 * Math.sin(G.clock * 38 + i);
      G.boat.batt = Math.max(0, G.boat.batt - 2.5 * dt);
      if (e.crank <= 0) {
        if (G.boat.fuel <= 0) { e.rpm = 0; radio("The engine turns over but won't catch: the tank is dry.", 'bad', 'Engineer'); }
        else { e.on = true; e.rpm = S.idle * 1.45; if (!G.flags.started) G.flags.started = true; }
      }
    } else if (e.on) {
      let tgt = S.idle + thr * (S.maxRpm - S.idle); if (e.gear) tgt -= 35;
      if (G.boat.fuel < 1.5 && Math.random() < dt * 3) e.rpm *= .8;
      const rate = tgt > e.rpm ? S.rpmUp : S.rpmDown; e.rpm += clamp(tgt - e.rpm, -rate * dt, rate * dt);
      if (G.boat.fuel <= 0) { e.on = false; radio(`${engName(i)} starved of fuel and stopped. Call a tow from the pause menu.`, 'bad', 'Engineer'); }
      const n = e.rpm / S.maxRpm; burn += S.burnIdle + (S.burnFull - S.burnIdle) * Math.pow(n, 2.2) * (e.gear ? 1 : .45);
      G.boat.hours += dt * TS / 3600;
    } else e.rpm = Math.max(0, e.rpm - 2200 * dt);
    // heavy-duty engines can run flat out; re-rated ones build heat above 85% throttle
    const over = e.on && S.heat ? Math.max(0, thr - .85) / .15 : 0;
    const tt = e.on ? 74 + 14 * thr * thr + S.heat * over : 20;
    e.temp += (tt - e.temp) * dt / (e.on ? (tt > e.temp ? (over > 0 ? S.heatTau : 70) : 30) : 90);
    if (e.temp >= 100 && !e.hotWarned) { e.hotWarned = true; radio(`${engName(i)} overheating (${Math.round(e.temp)}°C). Ease off the throttle or it will cut power at 105°C.`, 'bad', 'Engineer'); }
    if (e.temp < 95) e.hotWarned = false;
    if (e.temp >= 105 && !e.derate) { e.derate = true; radio(`${engName(i)} has limited its power until it cools below 95°C.`, 'warn', 'Engineer'); }
    if (e.derate && e.temp < 95) e.derate = false;
    if (e.temp > 103) G.boat.cond.engine = Math.max(10, G.boat.cond.engine - .4 * dt);
    if (e.temp > 116 && e.on) { e.on = false; radio('High-temperature shutdown.', 'bad', 'Engineer'); }
    let T = 0;
    if (e.on && e.gear) { const n = e.rpm / S.maxRpm; T = S.a0e * Math.pow(n, 1.4) * (e.gear > 0 ? 1 : -S.rev); if (G.boat.cond.gear < 25) T *= .55 + .45 * Math.abs(Math.sin(G.clock * 3.1 + i)); }
    e.T = T;
  });
  V.burn = burn;
  const used = burn * FUEL_TS / 3600 * dt;
  G.boat.fuel = Math.max(0, G.boat.fuel - used); G.stats.fuelL += used;
  let dB = 0; for (const e of V.eng) if (e.on) dB += (e.rpm > 900 ? .6 : .3) * S.chargeK;
  dB -= (Math.abs(V.thr.bow) + Math.abs(V.thr.stern)) * 2.4 * S.battK;
  G.boat.batt = clamp(G.boat.batt + dB * dt, 0, 100);
}
function thrusters(dt) {
  const t = V.thr, ok = G.boat.batt > 6;
  for (const w of ['bow', 'stern']) {
    const has = w === 'bow' ? S.bowF > 0 : S.sternF > 0, hk = w === 'bow' ? 'heatB' : 'heatS', ck = w === 'bow' ? 'cutB' : 'cutS';
    let cmd = t[w + 'Cmd']; if (!has || !t.pwr || t[ck] || !ok) cmd = 0;
    t[w] += clamp(cmd - t[w], -4 * dt, 4 * dt);
    t[hk] = clamp(t[hk] + Math.abs(t[w]) * 6.5 * dt - 3 * dt, 0, 100);
    if (t[hk] >= 100 && !t[ck]) { t[ck] = true; radio(`${capFirst(w)} thruster thermal cut-out. It resets once the motor cools.`, 'warn', 'Engineer'); }
    if (t[ck] && t[hk] < 35) t[ck] = false;
  }
  if (t.pwr && !ok && !G.flags.battWarn) { G.flags.battWarn = true; radio('House battery is flat: thrusters offline until the engine charges it.', 'warn', 'Engineer'); }
  if (ok) G.flags.battWarn = false;
}

/* ---------- hydrodynamics ---------- */
function physics(h) {
  const c = Math.cos(V.psi), s = Math.sin(V.psi);
  const cf = clamp(V.depth / 9, .35, 1), cx = ENV.cx * cf, cy = ENV.cy * cf;
  const wx = V.vx - cx, wy = V.vy - cy;
  const u = wx * c + wy * s, v = -wx * s + wy * c;
  let ax = 0, ay = 0, ar = 0, Tf = 0, Tr = 0;
  for (const e of V.eng) { if (e.T > 0) Tf += e.T; else Tr -= e.T; }
  const T = Tf - Tr, U = Math.abs(u);
  if (S.vector) {
    // outboard or sterndrive: the whole drive swings with the wheel, so the thrust itself steers, ahead or astern
    const d = V.rudder, side = T * Math.sin(d);
    ax += T * Math.cos(d); ay -= side; ar += side * S.armStern;
  } else ax += T;
  const Td = V.eng.length > 1 ? V.eng[0].T - V.eng[1].T : 0;
  ax -= S.cl * u + S.cq * u * Math.abs(u);
  // the hull acts like a keel: its grip grows with speed, and it turns sideslip into forward motion instead of killing it
  const Fy = -((S.sv1 + .05 * U) * v + S.sv2 * v * Math.abs(v));
  ay += Fy;
  if (u > .3) ax += .75 * clamp(-Fy * v / Math.max(u, 1.5), 0, 2);
  // rudder (or the drive leg acting as one): water past the blade, plus prop wash ahead.
  // Astern there's no wash over it, only the sternway flow and a little suction from the reversing prop.
  const flow = clamp((u >= 0 ? u * u : -(.9 * u * u + .4 * S.kw * Tr)) + S.kw * Tf, -60, 140);
  const Fr = S.cR * V.rudder * flow;
  ay -= Fr * .35; ar += Fr * S.armStern;
  // thrusters lose bite above ~5 knots
  const eff = clamp(1 - Math.abs(u) / 2.6, .08, 1);
  const fb = V.thr.bow * S.bowF * eff, fs = V.thr.stern * S.sternF * eff;
  ay += fb + fs; ar += fb * S.armBow - fs * S.armStern;
  // twin screws split apart
  ar += Td * S.kTwin;
  // prop walk: right-handed prop kicks the stern to port astern
  if (S.walk) ar += S.walk * (Tr - .25 * Tf) * clamp(1 - Math.abs(u) / 2.5, 0, 1) * 3;
  // windage
  const awx = ENV.wx - V.vx, awy = ENV.wy - V.vy, aw = Math.hypot(awx, awy);
  const awu = awx * c + awy * s, awv = -awx * s + awy * c;
  ax += S.windK * .08 * aw * awu; ay += S.windK * aw * awv; ar += S.windK * aw * awv * S.armWind;
  // swell outside the breakwaters shoves her to and fro along the way the waves run, and tries to slew her
  const sw = swellAcc(V.x, V.y);
  if (sw) { const a = sw * 1.6 / Math.pow(S.H.tons, .35), wc = Math.cos(ENV.wdir), wsn = Math.sin(ENV.wdir); ax += a * (wc * c + wsn * s); ay += a * (-wc * s + wsn * c); ar += a * .05 * Math.sin(2 * (V.psi - ENV.wdir)); }
  // directional stability grows with speed: a hull tracks straighter the faster water flows past it
  ar -= (S.yl + .09 * U) * V.r + S.yq * V.r * Math.abs(V.r);
  V.vx += (ax * c - ay * s) * h; V.vy += (ax * s + ay * c) * h; V.r += ar * h;
  V.x += V.vx * h; V.y += V.vy * h; V.psi = wrapPi(V.psi + V.r * h);
  // harbour limits (open sea beyond)
  const m = 25;
  if (V.x > WORLD.w - m) { V.vx -= (V.x - (WORLD.w - m)) * .05 * h * 60; outOfBounds(); }
  if (V.y > WORLD.h - m) { V.vy -= (V.y - (WORLD.h - m)) * .05 * h * 60; outOfBounds(); }
  if (V.x < m) { V.vx += (m - V.x) * .05 * h * 60; }
  if (V.y < m) { V.vy += (m - V.y) * .05 * h * 60; }
}
function outOfBounds() { if (G.clock - V.limitsT > 12) { V.limitsT = G.clock; radio('You are leaving the harbour limits. Your licence covers Gullhaven waters only.', 'warn', 'Harbour Control'); } }
function contact(px, py, nx, ny, depth, ovx, ovy, mu = .35) {
  V.x += nx * depth; V.y += ny * depth;
  const rx = px - V.x, ry = py - V.y;
  const vpx = V.vx - V.r * ry - ovx, vpy = V.vy + V.r * rx - ovy;
  const vn = vpx * nx + vpy * ny;
  if (vn >= 0) return 0;
  const rn = rx * ny - ry * nx, j = -1.3 * vn / (1 + rn * rn * S.invI);
  V.vx += j * nx; V.vy += j * ny; V.r += rn * j * S.invI;
  const tx = -ny, ty = nx, vt = vpx * tx + vpy * ty, rt = rx * ty - ry * tx;
  const jt = clamp(-vt / (1 + rt * rt * S.invI), -mu * j, mu * j);
  V.vx += jt * tx; V.vy += jt * ty; V.r += rt * jt * S.invI;
  return -vn;
}
function hit(imp, what) { if (imp > V.impMax) { V.impMax = imp; V.impWhat = what; } }
// Against a float: the overlap and the impulse are shared by mass, so a 7-tonne boat barely slows while the buoy is
// knocked aside. Returns the impact speed that carries the same energy into the hull as hitting something solid.
function contactFloat(f, px, py, nx, ny, depth) {
  const mu = S.H.tons * 1000 / f.m, share = 1 / (1 + mu);
  V.x += nx * depth * share; V.y += ny * depth * share; f.x -= nx * depth * (1 - share); f.y -= ny * depth * (1 - share);
  const rx = px - V.x, ry = py - V.y, vpx = V.vx - V.r * ry - f.vx, vpy = V.vy + V.r * rx - f.vy, vn = vpx * nx + vpy * ny;
  if (vn >= 0) return 0;
  const rn = rx * ny - ry * nx, j = -1.2 * vn / (1 + rn * rn * S.invI + mu);
  V.vx += j * nx; V.vy += j * ny; V.r += rn * j * S.invI;
  f.vx -= j * mu * nx; f.vy -= j * mu * ny;
  if (-vn > 1.5) f.under = 1.6; // hit hard, it's driven under the bow and bobs up astern a moment later
  V.jolt = Math.max(V.jolt || 0, j / 1.3); // what the passengers feel, in the same terms as a bump against a pier
  return -vn * Math.sqrt(share);
}
function collisions() {
  const c = Math.cos(V.psi), s = Math.sin(V.psi), R = Math.max(S.L, S.B) / 2 + 2;
  for (const bp of S.pts) {
    const px = V.x + c * bp[0] - s * bp[1], py = V.y + s * bp[0] + c * bp[1];
    for (const l of LAND) {
      if (px < l.bb.x0 || px > l.bb.x1 || py < l.bb.y0 || py > l.bb.y1 || !pip(px, py, l.pts)) continue;
      const q = nearPoly(px, py, l.pts); if (q.d < 1e-6) continue;
      hit(contact(px, py, (q.x - px) / q.d, (q.y - py) / q.d, q.d + .02, 0, 0), l.kind);
    }
    for (const o of ALLOBST) {
      if (Math.abs(px - o.x) > o.r || Math.abs(py - o.y) > o.r) continue;
      const k = ptInObb(px, py, o); if (k) hit(contact(px, py, k.nx, k.ny, k.d + .02, o.vx || 0, o.vy || 0, o.mu), o.kind === 'ai' || o.kind === 'cas' || o.kind === 'turbine' ? o : o.kind);
    }
    for (const b of FLOATS) {
      if (b.under > 0 || Math.abs(px - b.x) > 2 || Math.abs(py - b.y) > 2) continue;
      const dx = px - b.x, dy = py - b.y, d = Math.hypot(dx, dy);
      if (d < b.r && d > 1e-6) hit(contactFloat(b, px, py, dx / d, dy / d, b.r - d + .02), b);
    }
  }
  const me = { x: V.x, y: V.y, L: S.L, W: S.B, ang: V.psi };
  for (const o of ALLOBST) {
    if (Math.hypot(o.x - V.x, o.y - V.y) > o.r + R) continue;
    for (const k of obbCorners(o)) { const h = ptInObb(k[0], k[1], me); if (h) hit(contact(k[0], k[1], -h.nx, -h.ny, h.d + .02, o.vx || 0, o.vy || 0, o.mu), o.kind === 'ai' || o.kind === 'cas' || o.kind === 'turbine' ? o : o.kind); }
  }
  for (const b of FLOATS) {
    if (b.under > 0 || Math.hypot(b.x - V.x, b.y - V.y) > R + 2) continue;
    const h = ptInObb(b.x, b.y, { x: V.x, y: V.y, L: S.L + b.r * 2, W: S.B + b.r * 2, ang: V.psi });
    if (h) hit(contactFloat(b, b.x, b.y, -h.nx, -h.ny, h.d + .02), b);
  }
  for (const l of LAND) {
    if (!l.thin) continue;
    if (V.x < l.bb.x0 - R || V.x > l.bb.x1 + R || V.y < l.bb.y0 - R || V.y > l.bb.y1 + R) continue;
    for (const k of l.pts) { const h = ptInObb(k[0], k[1], me); if (h) hit(contact(k[0], k[1], -h.nx, -h.ny, h.d + .02, 0, 0), l.kind); }
  }
}
function onImpact(imp, what) {
  V.lastImpact = G.clock; V.lastImpactSpeed = imp;
  if (imp < .28) return;
  if (V.ap.mode === 'nav') navOff('Bump. Route autopilot off, levers to neutral.', true);
  const mz = marinaAt(V.x, V.y, 8); if (mz && (!V.mTouch || V.mTouch.id !== mz.id)) V.mTouch = { id: mz.id, hit: false, what: '' };
  if (V.mTouch && mz) { V.mTouch.hit = true; V.mTouch.what = what === 'boat' ? 'a moored boat' : what === 'pontoon' ? 'a pontoon' : what === 'breakwater' ? 'the wall' : 'something'; }
  if (G.clock - (V.repHitT || -99) > 6) { // one complaint per incident, not per frame of scraping
    const r = what && what.kind === 'ai' && imp > .6 ? .15 : what === 'boat' && imp > .5 ? .1 : 0;
    if (r) { V.repHitT = G.clock; G.rep = clamp(G.rep - r, 0, 5); }
  }
  sfx.thud(Math.min(1, imp / 2)); if (typeof padRumble === 'function') padRumble(Math.min(1, imp / 2));
  // energy-based: a 2-knot nudge is free, 5 knots dents the paint, 15 knots is a trip to the boatyard
  const dmg = Math.max(0, imp * imp - 1.21) * S.dmgK / Math.pow(S.scale, .15);
  if (dmg > 0) { G.boat.cond.hull = Math.max(0, G.boat.cond.hull - dmg); G.stats.impacts++; }
  const felt = what && what.m ? Math.min(imp, V.jolt || imp) : imp; // a buoy shoves aside: a jolt, not a wall
  for (const g of G.aboard) if (!g.boarding) g.comfort = Math.max(0, g.comfort - felt * 22 * PAX[g.type].sens * S.comfortK);
  const c = Math.cos(V.psi), s = Math.sin(V.psi);
  for (let i = 0; i < 8; i++) emit(V.x + c * S.L * .4, V.y + s * S.L * .4, rand(-2, 2), rand(-2, 2), 1.2, .5, 2.5, 'splash');
  if ((dmg > .05 || (what && what.kind === 'ai' && imp > .6)) && G.clock - V.impMsgT > 2.5) {
    V.impMsgT = G.clock; const d = dmg > .05 ? ` Hull −${dmg.toFixed(1)}%.` : '';
    if (what && what.name && what.kind === 'ai') radio(`Collision with the ${what.name}! Her skipper has a few words for you.${d}`, 'bad', what.name);
    else if (what && what.k === 'pot') radio(`You ran over a lobster-pot float.${d}`, 'warn', 'Deckhand');
    else if (what && what.k) radio(`You hit buoy ${what.k === 'd' ? 'Gull Rock' : (what.k === 'g' ? 'G' : 'R') + ' “' + what.n + '”'}.${d}`, 'warn', 'Harbour Control');
    else if (what === 'boat') radio(`You hit a moored boat. Her owner will be thrilled.${d}`, 'bad', 'Harbour Control');
    else if (what === 'pier') radio(`Hard contact with the pier at ${(imp * KN).toFixed(1)} kn.${d}`, 'warn', 'Deckhand');
    else if (what && what.kind === 'turbine') radio(`Hard contact with turbine ${TURBINES[what.tb].name} at ${(imp * KN).toFixed(1)} kn. Gently does it: touch, then push.${d}`, 'warn', 'Gannet Bank');
    else if (what && what.kind === 'cas') radio(`You bumped the ${what.name} at ${(imp * KN).toFixed(1)} kn.${d}`, 'warn', what.name);
    else if (what === 'pontoon') radio(`You hit a pontoon at ${(imp * KN).toFixed(1)} kn.${d}`, 'warn', 'Deckhand');
    else radio(`Aground on the ${what === 'breakwater' ? 'breakwater' : what === 'rock' ? 'rocks' : 'shore'} at ${(imp * KN).toFixed(1)} kn!${d}`, 'bad', 'Deckhand');
  }
  if (G.boat.cond.hull <= 0) tow('yard', 'She is taking on water.');
}

/* ---------- marina premium ----------
   Tighter berths pay more. Clearance is the water left beside you in a slip, or the length to spare in a gap. */
function berthFit(b, L = S.L, Bm = S.B) {
  if (b.kind === 'slip') { const c = b.room - .45 - Bm; return { clearance: c, tight: clamp((2 - c) / 1.6, 0, 1), text: `${c.toFixed(1)} m beside you` }; }
  const c = b.len - L; return { clearance: c, tight: clamp((14 - c) / 10, 0, 1), text: `${c.toFixed(0)} m to spare` };
}
function marinaResult(b) {
  const M = b.marina, f = berthFit(b), touched = V.mTouch && V.mTouch.id === M.id && V.mTouch.hit;
  const sternTo = b.kind === 'slip' && Math.cos(V.psi) * b.open.x + Math.sin(V.psi) * b.open.y > 0;
  const pct = touched ? 0 : M.base + .3 * f.tight + (sternTo ? .1 : 0);
  return { dock: b.dock, label: b.kind === 'slip' ? `slip ${b.label}` : `berth ${b.label}`, pct, clean: !touched, what: touched ? V.mTouch.what : '', tight: f.tight, sternTo, fitText: f.text };
}
// the harbourmaster gives you a berth as you approach (or the moment you wander in)
function marinaTick() {
  if (!G.mb) G.mb = {};
  const dst = nextDest();
  G.mbDone = G.mbDone || {};
  const inNow = (marinaAt(V.x, V.y, 0) || {}).id || null;
  if (inNow !== V.inM) { if (inNow && !V.tied) V.mTouch = { id: inNow, hit: false, what: '' }; V.inM = inNow; } // a fresh run each time you enter
  for (const M of MARINAS) {
    const inside = inNow === M.id, near = Math.hypot(V.x - M.entrance.x, V.y - M.entrance.y) < 260;
    if (G.mbDone[M.id] && !inside && !V.tied) { G.mb[M.id] = null; G.mbDone[M.id] = 0; }
    if (G.mbDone[M.id]) continue;
    const cur = G.mb[M.id] && BERTH_BY_ID[G.mb[M.id]];
    if (cur && (S.L > cur.maxL || S.B > cur.maxB || S.L < cur.minL)) G.mb[M.id] = null; // changed boats
    if (G.mb[M.id] || V.tied) continue;
    if (!(inside || (near && dst && dst.id === M.id))) continue;
    const fits = M.berths.filter(b => S.L <= b.maxL && S.B <= b.maxB && S.L >= b.minL);
    if (!fits.length) { if (!G.flags['noBerth' + M.id]) { G.flags['noBerth' + M.id] = 1; radio(`${M.name}: sorry, no guest berth takes a boat your size.`, 'warn', M.name); } continue; }
    const b = fits[Math.floor(Math.random() * fits.length)], f = berthFit(b); G.mb[M.id] = b.id;
    radio(`${M.name}, good ${hourNow() < 12 ? 'morning' : hourNow() < 18 ? 'afternoon' : 'evening'}. Take ${b.kind === 'slip' ? 'slip' : 'berth'} ${b.label}: ${f.text}. Get in without touching anything for up to +${Math.round((M.base + .3 * f.tight + (b.kind === 'slip' ? .1 : 0)) * 100)}% on fares.`, 'info', M.name);
  }
}

function fuelNudge() {
  const f = G.boat.fuel / S.fuelCap;
  if (f > .5) G.flags.fuelNudge = 0;
  else if (f < .25 && !G.flags.fuelNudge && G.tutDone) { G.flags.fuelNudge = 1; radio(`Fuel's down to a quarter. Every stop has a fuel float at $${PUMP_PRICE.toFixed(2)}/L; Gullhaven Fuel is cheapest at $1.85. No fuelling with passengers aboard.`, 'warn', 'Deckhand'); }
}

/* ---------- lines, fuel, transfers ---------- */
function linesAction() {
  if (V.tied) {
    if (V.xfer.length) { radio('Hold on, passengers are still on the gangway.', 'warn', 'Deckhand'); return; }
    if (V.pump) stopPump();
    const pr = V.tied.pier; V.tied = null; V.marina = null; sfx.rope();
    if (pr.marina) { G.mbDone = G.mbDone || {}; G.mbDone[pr.dock] = 1; } // once you're out of the marina the berth goes back to the office
    return;
  }
  if (towLines()) return;
  const b = V.berth;
  const inM = marinaAt(V.x, V.y, 10), mine = inM && G.mb && BERTH_BY_ID[G.mb[inM.id]];
  if (!b || !b.ok) { radio(b && b.gap < 32 ? `Not yet: ${b.reasons.join(', ')}.` : inM ? (mine ? `Those berths are taken. Ours is ${mine.kind === 'slip' ? 'slip' : 'berth'} ${mine.label}: follow the dotted line.` : 'Wait for the harbourmaster to give you a berth.') : 'Nothing to tie up to here. Come alongside a pier first.', 'warn', 'Deckhand'); return; }
  // grade the landing: how hard we touched in the last 12 s, how slow, how square, how close
  const contactV = G.clock - V.lastImpact < 12 ? V.lastImpactSpeed : 0, ang = Math.abs(b.ang) / DEG, gap = Math.max(0, b.gap);
  const grade = contactV < .35 && b.sog < .3 && ang < 6 && gap < 1.4 ? 'Textbook' : contactV < .8 && b.sog < .5 && ang < 10 ? 'Clean' : 'Rough';
  V.landing = { grade, dock: b.p.dock, at: G.clock, contact: contactV, ang, gap, sog: b.sog };
  tieUp(b.p, b.side, b.flip, b.s, false); sfx.rope();
  if (G.navTarget === b.p.dock) G.navTarget = null;
  V.ap.mode = 'off';
  G.stats.dockings++; if (grade === 'Textbook') G.stats.smooth++;
  V.marina = b.p.marina ? marinaResult(b.p) : null;
  if (V.marina) radio(V.marina.clean ? `Made fast in ${V.marina.label}. Clean entry: marina premium +${Math.round(V.marina.pct * 100)}% on fares to and from here${V.marina.sternTo ? ' (stern-to bonus included)' : ''}.` : `Made fast in ${V.marina.label}, but you touched ${V.marina.what} on the way in: no marina premium this time.`, V.marina.clean ? 'good' : 'warn', b.p.marina.name);
  onArrive(b.p.dock);
}
function onArrive(id) {
  const off = G.aboard.filter(g => g.dest === id && !g.boarding);
  off.forEach(g => V.xfer.unshift({ kind: 'off', g, t: .6 }));
  if (DOCKS[id].yard && !G.flags.yardHint) { G.flags.yardHint = true; radio('Welcome to Halyard Boatyard. Open the yard from the dock panel for repairs, upgrades and boats.', 'info', 'Halyard Boatyard'); }
}
function boardGroup(gid) {
  const id = V.tied && V.tied.k >= 1 && V.tied.pier.dock; if (!id || !G.docks[id]) return;
  const q = G.docks[id].queue, i = q.findIndex(g => g.id === gid); if (i < 0) return;
  const g = q[i];
  if (G.boat.cond.hull < 25) { radio('Nobody will board a boat in this state. Get her repaired at Halyard Boatyard.', 'bad', 'Deckhand'); return; }
  if (g.vip && !S.vip) { radio(`${capFirst(g.client)} only travel on the Kingfisher or the Albatross.`, 'warn', 'VIP desk'); return; }
  if (g.vip && G.aboard.some(x => !x.vip)) { radio('VIP charters are private. Drop your other passengers first.', 'warn', 'VIP desk'); return; }
  if (!g.vip && G.aboard.some(x => x.vip)) { radio('Not with VIP guests aboard: their charter is private.', 'warn', 'Deckhand'); return; }
  if (g.size > seatsFree()) { radio(`That group of ${g.size} won't split up, and you have ${seatsFree()} seats free.`, 'warn', 'Deckhand'); return; }
  q.splice(i, 1); g.boarding = true; g.n = 0; g.boardedAt = G.clock; G.aboard.push(g);
  const wxp = !g.job && !g.vip && wxPremium(); if (wxp) { g.wx = wxp.k; g.wxWhy = wxp.why; }
  g.mUp = V.marina && V.marina.dock === id ? V.marina.pct : 0;
  if (g.vip) { const b = G.bookings.find(x => x.id === g.bookingId); if (b) b.status = 'aboard'; }
  V.xfer.push({ kind: 'on', g, t: .6 });
}
function boardAll() {
  const id = V.tied && V.tied.pier.dock; if (!id || !G.docks[id]) return;
  const list = G.docks[id].queue.slice().sort((a, b) => a.born - b.born);
  for (const g of list) if (!g.vip && g.size <= seatsFree()) boardGroup(g.id);
}
function xferTick(dt) {
  const op = V.xfer[0]; if (!op) return;
  op.t -= dt; if (op.t > 0) return; op.t = .55;
  if (op.kind === 'on') { op.g.n++; sfx.step(); if (op.g.n >= op.g.size) { op.g.boarding = false; V.xfer.shift(); } }
  else { op.g.n--; sfx.step(); if (op.g.n <= 0) { V.xfer.shift(); G.aboard = G.aboard.filter(x => x !== op.g); deliver(op.g); } }
}
// landing bonus share of the fares paid at that landing
function landingRate(grade) {
  if (G.boat.hull === 'petrel') return 0;
  if (grade === 'Textbook') return S.vip ? .25 : .05;
  if (grade === 'Clean') return S.vip ? .10 : .02;
  return 0;
}
function fareBase(g) { return g.vip ? g.fee : Math.round(g.each * g.size * (S.vip ? 1.5 : 1)); }
function smoothBonus(g) { return Math.round(fareBase(g) * (g.vip ? S.bonusK + .05 : S.bonusK) * g.comfort / 100); } // VIPs value comfort a little more
// how the passengers rate the ride, 0-5: comfort counts most, then punctuality, then the landing
function rideScore(g, ratio, L) {
  const time = ratio <= .85 ? 1 : ratio <= 1 ? .85 : ratio <= 1.3 ? .5 : .15;
  const land = !L ? .8 : L.grade === 'Textbook' ? 1 : L.grade === 'Clean' ? .8 : .45;
  return 5 * (.5 * g.comfort / 100 + .3 * time + .2 * land);
}
const tipRate = () => Math.max(0, G.rep - 3) * .04; // up to 8% at five stars
function deliver(g) {
  if (g.job) { jobDeliver(g); return; }
  const el = G.clock - g.boardedAt, ratio = el / g.expected, base = fareBase(g);
  const smooth = smoothBonus(g);
  const quick = Math.round(base * (ratio <= .85 ? .10 : ratio <= 1 ? .05 : 0));
  const L = V.landing && V.landing.dock === g.dest && G.clock - V.landing.at < 120 ? V.landing : null;
  const land = L ? Math.round(base * landingRate(L.grade)) : 0;
  const mDown = V.marina && V.marina.dock === g.dest ? V.marina.pct : 0;
  const marina = Math.round(base * ((g.mUp || 0) + mDown));
  const tip = g.vip ? 0 : Math.round(base * tipRate()), wxb = g.wx ? Math.round(base * g.wx) : 0;
  const bonus = smooth + quick + land + marina + tip + wxb;
  const score = rideScore(g, ratio, L);
  G.rep = clamp(G.rep + (score - G.rep) * (g.vip ? .15 : .08), 0, 5);
  G.money += base + bonus; G.stats.fares += base; G.stats.tips += bonus; G.stats.delivered += g.size; G.stats.trips++;
  G.stats.rideSum = (G.stats.rideSum || 0) + score; G.stats.rides = (G.stats.rides || 0) + 1;
  G.life.delivered += g.size; G.life.earned += base + bonus;
  const parts = [smooth ? `smooth ride ${money(smooth)}` : '', quick ? `${ratio <= .85 ? 'early' : 'on time'} ${money(quick)}` : '', land ? `${L.grade.toLowerCase()} landing ${money(land)}` : '', marina ? `marina ${money(marina)}` : '', wxb ? `${g.wxWhy} ${money(wxb)}` : '', tip ? `tip ${money(tip)}` : ''].filter(Boolean);
  const who = g.vip ? capFirst(g.client) : `${g.size} ${paxLabel(g).toLowerCase()}`;
  radio(`${who} ashore at ${DOCKS[g.dest].name}, rating the ride ${score.toFixed(1)}★. ${g.vip ? 'Fee' : 'Fare'} ${money(base)}${bonus ? ` + ${money(bonus)} (${parts.join(', ')})` : ''}.`, 'good', g.vip ? 'VIP desk' : 'Dispatch');
  if (g.vip) G.bookings = G.bookings.filter(b => b.id !== g.bookingId);
  addXP(rideXP(g, L, marina));
  sfx.ding();
}
function startPump() {
  const id = V.tied && V.tied.pier.dock, D = id && DOCKS[id]; if (!D || !D.fuel) return;
  if (G.aboard.length || V.xfer.length) { radio('No fuelling with passengers aboard. Drop everyone off first.', 'warn', 'Fuel dock'); return; }
  if (V.eng.some(e => e.on || e.crank > 0)) { radio('Shut the engine down before fuelling.', 'warn', 'Fuel dock'); return; }
  if (G.boat.fuel >= S.fuelCap - .5) { radio('Your tank is already full.', 'info', 'Fuel dock'); return; }
  V.pump = { price: D.fuel, litres: 0, cost: 0 }; sfx.click();
}
function stopPump() {
  if (!V.pump) return; const p = V.pump; V.pump = null;
  if (p.litres > .1) radio(`${p.litres.toFixed(1)} L of fuel at $${p.price.toFixed(2)}/L: ${money(p.cost)}.`, 'info', 'Fuel dock');
}
function pumpTick(dt) {
  const p = V.pump; if (!p) return;
  if (!V.tied) { stopPump(); return; }
  const rate = 7 * Math.sqrt(S.scale);
  let add = Math.min(rate * dt, S.fuelCap - G.boat.fuel);
  const afford = (G.money + 400) / p.price; if (add > afford) add = Math.max(0, afford); // the dock runs a $400 tab
  G.boat.fuel += add; p.litres += add; const c = add * p.price; p.cost += c; G.money -= c; G.stats.fuel += c;
  if (G.boat.fuel >= S.fuelCap - .01) { stopPump(); sfx.ding(); }
  else if (add <= 0) { stopPump(); radio("That's the end of your $400 tab. Earn some fares and come back.", 'bad', 'Fuel dock'); }
}

/* ---------- passengers, patrol, comfort ---------- */
function spawnGroup(id, tries = 0) {
  const D = DOCKS[id], h = hourNow(), w = {};
  for (const k in D.types) if (inHours(h, PAX[k].hours)) w[k] = D.types[k] * wxDemand(k);
  if (!Object.keys(w).length) return;
  const type = pickW(w), T = PAX[type];
  let size = randi(T.min, T.max);
  if (size > S.pax) { if (T.min <= S.pax) size = randi(T.min, S.pax); else if (Math.random() < .8 && tries < 3) return spawnGroup(id, tries + 1); }
  const dw = {}; for (const k in T.dest) if (k !== id) dw[k] = T.dest[k];
  const g = makeGroup(id, type, size, pickW(dw)); G.docks[id].queue.push(g);
  if (false) radio(`${D.name}: ${g.size} ${T.label.toLowerCase()} want a boat to ${DOCKS[g.dest].name}. ${money(g.each * g.size)} on offer.`, 'info', 'Dispatch');
}
const SPAWN_GAP = [36, 78], QUEUE_CAP = 3; // real seconds between groups at a stop, and the most that wait at once
function passengers(dt) {
  const dm = demandMult(hourNow()) * (.85 + G.rep * .05);
  for (const id in G.docks) {
    const d = G.docks[id];
    for (let i = d.queue.length - 1; i >= 0; i--) {
      const g = d.queue[i];
      if (!g.vip && !g.job && G.clock - g.born > g.patience) d.queue.splice(i, 1); // they take the bus; it's not your rating
    }
    d.spawnT -= dt * dm;
    if (d.spawnT <= 0) { d.spawnT = rand(SPAWN_GAP[0], SPAWN_GAP[1]); if (d.queue.filter(g => !g.vip && !g.job).length < QUEUE_CAP) spawnGroup(id); }
  }
}
function comfortTick(dt) {
  const ax = (V.vx - V.pvx) / dt, ay = (V.vy - V.pvy) / dt; V.pvx = V.vx; V.pvy = V.vy;
  const c = Math.cos(V.psi), s = Math.sin(V.psi), k = clamp(dt / .35, 0, 1);
  V.aL += (clamp(ax * c + ay * s, -6, 6) - V.aL) * k; V.aT += (clamp(-ax * s + ay * c, -6, 6) - V.aT) * k;
  V.discomfort = null;
  if (!G.aboard.length || V.tied) return;
  const sog = Math.hypot(V.vx, V.vy);
  // What passengers feel, as points lost per second (before the passenger type and the boat's comfort factor):
  //  chop: banging through open-water waves above ~10 kn, worse in wind and in smaller boats. A full-speed crossing of
  //        The Roads in the Tern costs about 20-30 points, not the whole ride.
  //  turn: sideways g beyond about 0.12 g, growing faster the harder you turn; a full-rudder turn at 19 kn ~ 4/s.
  //  accel: surging or braking beyond 0.1 g; a crash stop from full speed costs about 10-15.
  const chop = openWater(V.x, V.y) && sog > 5 ? (sog - 5) * .022 * (.4 + ENV.ws / 12) * Math.pow(10 / Math.max(8, S.L), .7) : 0;
  const turn = Math.pow(Math.max(0, Math.abs(V.aT) - 1.2), 1.5) * .17;
  const accel = Math.max(0, Math.abs(V.aL) - 1) * .6;
  const roll = ENV.swell * openK(V.x, V.y) * .08 * Math.pow(10 / Math.max(8, S.L), .9);
  const ex = chop + turn + accel + roll;
  if (ex > .02) V.discomfort = roll > chop && roll > turn && roll > accel ? 'swell' : chop >= turn && chop >= accel ? 'chop' : turn >= accel ? 'turn' : 'accel';
  if (ex > 0) for (const g of G.aboard) if (!g.boarding) g.comfort = Math.max(0, g.comfort - ex * 6 * dt * PAX[g.type].sens * S.comfortK);
}
/* ---------- VIP bookings ---------- */
// Bookings come in 1.5-3.5 game hours ahead (about 5-10 real minutes), time to finish the fares you have and get there.
// The party waits 40 game minutes past pickup: two real minutes.
const VIP_LEAD = [90, 210], VIP_GRACE = 40;
// parties of 9 or more only fit the Albatross and pay a yacht-charter premium
let VIP_BIG = 3;
const VIP_CLIENTS = ['the Ashdown party', 'Ms Okafor and guests', 'Dr Lindqvist', 'the Moreau wedding couple', 'Mr Hale', 'a film crew', "the mayor's guests", 'Captain Rees and family', 'the Varga family', 'Lady Penhallow', 'a record-label party', 'the Iwasaki delegation', 'Senator Blythe', 'the Castellane twins'];
const vipBoat = () => S.vip;
function offerBooking(force) {
  const ids = Object.keys(DOCKS).filter(d => DOCKS[d].pax);
  const from = ids[randi(0, ids.length - 1)]; let dest = from; while (dest === from) dest = ids[randi(0, ids.length - 1)];
  const big = Math.random() < .3, size = big ? randi(9, 14) : randi(2, 8);
  // parties of 9+ only fit the Albatross and pay a yacht-charter premium (tuned with the economy simulation)
  const fee = Math.round((30 + routeDist(from, dest) * .08) * size * (size > 8 ? VIP_BIG : 1) * rand(.9, 1.15) * (.8 + G.rep * .08) / 25) * 25;
  const pickupAt = Math.ceil((G.time + rand(force ? 25 : VIP_LEAD[0], force ? 40 : VIP_LEAD[1]) * 60) / 600) * 600;
  const b = { id: G.nextId++, client: VIP_CLIENTS[randi(0, VIP_CLIENTS.length - 1)], size, from, dest, fee, pickupAt, status: 'offered' };
  G.bookings.push(b);
  if (vipBoat()) radio(`New VIP booking: ${hhmm(pickupAt)} ${DOCKS[from].name} → ${DOCKS[dest].name}, ${size} guests, ${money(fee)}. Accept it in the VIP bookings panel.`, 'info', 'VIP desk');
  return b;
}
function acceptBooking(id) {
  const b = G.bookings.find(x => x.id === id); if (!b || b.status !== 'offered') return;
  if (!vipBoat()) { radio('VIP bookings need the Kingfisher or the Albatross.', 'warn', 'VIP desk'); return; }
  if (b.size > S.pax) { radio(`A party of ${b.size} won't fit on the ${S.H.name}.`, 'warn', 'VIP desk'); return; }
  if (G.bookings.filter(x => x.status === 'accepted' || x.status === 'aboard').length >= 2) { radio('You already have two VIP bookings. Finish one first.', 'warn', 'VIP desk'); return; }
  b.status = 'accepted';
  radio(`Booked: ${b.client}, ${DOCKS[b.from].name} at ${hhmm(b.pickupAt)}. The party waits ${VIP_GRACE} minutes past pickup.`, 'good', 'VIP desk');
}
function bookingTick(dt) {
  if (!G.bookings) G.bookings = [];
  G.bookT = (G.bookT ?? 60) - dt;
  const h = hourNow();
  if (G.bookT <= 0) { G.bookT = rand(150, 300) / (.7 + G.rep * .1); if (h > 7 && h < 21 && G.bookings.filter(b => b.status === 'offered').length < 3) offerBooking(); }
  for (const b of G.bookings) {
    if (b.status === 'offered' && G.time > b.pickupAt - 20 * 60) b.status = 'gone';
    if (b.status === 'accepted') {
      const q = G.docks[b.from].queue;
      if (!b.waiting && G.time >= b.pickupAt - 15 * 60) {
        b.waiting = true;
        const g = makeGroup(b.from, 'guests', b.size, b.dest); Object.assign(g, { vip: true, fee: b.fee, client: b.client, bookingId: b.id, patience: 1e9 });
        q.unshift(g); radio(`VIP pickup waiting at ${DOCKS[b.from].name}: ${b.client}.`, 'info', 'VIP desk');
      }
      if (G.time > b.pickupAt + VIP_GRACE * 60) {
        const i = q.findIndex(g => g.bookingId === b.id); if (i >= 0) q.splice(i, 1);
        b.status = 'gone'; G.rep = clamp(G.rep - .3, 0, 5); radio(`You missed the ${hhmm(b.pickupAt)} pickup. ${capFirst(b.client)} found another boat, and word gets around.`, 'warn', 'VIP desk');
      }
    }
  }
  G.bookings = G.bookings.filter(b => b.status !== 'gone');
}

/* ---------- traffic ---------- */
let ALLOBST = OBST.slice();
function aiInit() {
  AIB.length = 0;
  AI_DEF.forEach((d, n) => {
    const st = d.loop ? (d.start ?? n) % d.route.length : 0, p = d.route[st], q = d.route[(st + 1) % d.route.length];
    const hd = Math.atan2(q.y - p.y, q.x - p.x), bk = d.back || 0;
    AIB.push({ ...d, x: p.x - Math.cos(hd) * bk, y: p.y - Math.sin(hd) * bk, psi: p.psi != null ? p.psi : Math.atan2(q.y - p.y, q.x - p.x), speed: 0, i: (st + 1) % d.route.length, dir: 1, wait: p.pause ? rand(4, p.pause) : 0, W: d.B, ang: 0, vx: 0, vy: 0, r: Math.hypot(d.L, d.B) / 2, kind: 'ai', boatKind: d.kind, wakeAcc: 0 });
  });
  AIB.forEach(a => { a.ang = a.psi; });
  ALLOBST = OBST.concat(AIB);
  if (G && G.jobs && G.jobs.active && G.jobs.active.cas) casAdd(G.jobs.active.cas);
}
function aiStep(a, dt) {
  const tgt = a.route[a.i];
  const astern = a.dir === 1 && tgt.asternOut;
  if (a.wait > 0) {
    a.wait -= dt; a.speed = 0;
    const here = a.route[(a.i - a.dir + a.route.length) % a.route.length];
    if (here && here.psi != null) a.psi += wrapPi(here.psi - a.psi) * Math.min(1, dt * .5);
  } else {
    const dx = tgt.x - a.x, dy = tgt.y - a.y, d = Math.hypot(dx, dy);
    let want = Math.atan2(dy, dx); if (astern) want = wrapPi(want + Math.PI);
    // the player's boat, measured to the nearest point of her hull, so they keep clear of a big yacht's bow and stern too
    const hx = Math.cos(V.psi) * S.L / 2, hy = Math.sin(V.psi) * S.L / 2, hq = nearSeg(a.x, a.y, V.x - hx, V.y - hy, V.x + hx, V.y + hy);
    const px = hq[0] - a.x, py = hq[1] - a.y, pd = Math.hypot(px, py) || 1, sg = astern ? -1 : 1;
    // small craft (kayaks, a dinghy, the water taxi, the fishing boat) get out of a big boat's way rather than sit beside her
    let shy = false;
    if (a.L <= 12 && !astern && pd < S.B / 2 + 26 && S.L > 12) {
      const away = Math.atan2(-py, -px);
      if (landDist(a.x + Math.cos(away) * 12, a.y + Math.sin(away) * 12) > 6) { want = away; shy = true; }
    }
    const err = wrapPi(want - a.psi);
    const turn = clamp(.9 / a.L * Math.abs(a.speed) + .03, .03, .22) * (shy ? 2 : 1);
    a.psi = wrapPi(a.psi + clamp(err, -turn * dt, turn * dt));
    let sp = a.vmax * (astern ? .3 : 1) * clamp(Math.cos(err) * 1.2, .15, 1);
    const stopping = tgt.pause != null;
    if (stopping && !shy) sp = Math.min(sp, .35 + d * .05);
    // otherwise give way: ease off and stop short of her
    if (!shy && pd < a.L * 2.5 + 40 && (px * Math.cos(a.psi) * sg + py * Math.sin(a.psi) * sg) / pd > .5) sp *= clamp((pd - a.L * .6 - S.B / 2 - 8) / 45, 0, 1);
    a.speed = lerp(a.speed, sp * sg, clamp(dt * .5, 0, 1));
    a.x += Math.cos(a.psi) * a.speed * dt; a.y += Math.sin(a.psi) * a.speed * dt;
    if (d < (stopping ? 2.5 : 14)) {
      if (tgt.pause) a.wait = tgt.pause;
      if (a.loop) a.i = (a.i + 1) % a.route.length;
      else { if (a.i + a.dir < 0 || a.i + a.dir >= a.route.length) a.dir *= -1; a.i += a.dir; }
    }
  }
  a.ang = a.psi; a.vx = Math.cos(a.psi) * a.speed; a.vy = Math.sin(a.psi) * a.speed;
  // wakes are drawn by the renderer from each boat's track
}

/* ---------- particles ---------- */
function emit(x, y, vx, vy, life, r0, r1, kind) { if (FX.length > 900) FX.shift(); FX.push({ x, y, vx, vy, t: 0, life, r0, r1, kind }); }
function fxTick(dt) {
  let j = 0;
  for (let i = 0; i < FX.length; i++) { const p = FX[i]; p.t += dt; if (p.t >= p.life) continue; p.x += p.vx * dt; p.y += p.vy * dt; const f = 1 - dt * .7; p.vx *= f; p.vy *= f; FX[j++] = p; }
  FX.length = j;
}
function boatFx(dt) {
  if (V.tied) return;
  const c = Math.cos(V.psi), s = Math.sin(V.psi), sog = Math.hypot(V.vx, V.vy);
  V.eng.forEach((e, i) => {
    const T = Math.abs(e.T); if (T < .05 || Math.random() > T * 1.6 * dt * 30) return;
    const off = S.engines > 1 ? (i ? 1 : -1) * S.B * .28 : 0, dir = e.T > 0 ? -1 : 1;
    emit(V.x - c * S.L * .5 - s * off, V.y - s * S.L * .5 + c * off, c * dir * (1.2 + T * 5) + rand(-.3, .3), s * dir * (1.2 + T * 5) + rand(-.3, .3), .9, .3, 1.4, 'wash');
  });
  for (const [w, x] of [['bow', .38], ['stern', -.4]]) {
    const t = V.thr[w]; if (Math.abs(t) < .1 || Math.random() > Math.abs(t) * dt * 40) continue;
    const sd = -Math.sign(t);
    emit(V.x + c * S.L * x - s * S.B * .5 * sd, V.y + s * S.L * x + c * S.B * .5 * sd, -s * sd * 3, c * sd * 3, .7, .25, 1.2, 'wash');
  }
}

/* ---------- course planning (A* over a 12 m grid, then string-pulled) ---------- */
const NAV = { cell: 12, w: 0, h: 0, grid: null };
function buildNavGrid() {
  const c = NAV.cell, W = Math.ceil(WORLD.w / c), H = Math.ceil(WORLD.h / c), m = 11 + S.B / 2 + S.L * .12;
  NAV.w = W; NAV.h = H; NAV.grid = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i + .5) * c, y = (j + .5) * c;
    let b = landDist(x, y) < m || worksDist(x, y) < m;
    if (!b) for (const o of OBST) { if (Math.hypot(x - o.x, y - o.y) > o.r + m) continue; if (ptInObb(x, y, { x: o.x, y: o.y, L: o.L + 2 * m, W: o.W + 2 * m, ang: o.ang })) { b = true; break; } }
    if (!b) for (const f of FLOATS) if (Math.hypot(x - f.x, y - f.y) < m + 8) { b = true; break; }
    NAV.grid[j * W + i] = b ? 1 : 0;
  }
}
function navCell(x, y) { return clamp(Math.floor(y / NAV.cell), 0, NAV.h - 1) * NAV.w + clamp(Math.floor(x / NAV.cell), 0, NAV.w - 1); }
// true when nothing solid (land, a pier, a moored boat) lies on the straight line between two points
function physLOS(ax, ay, bx, by) {
  const d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 1.5));
  for (let k = 1; k <= n; k++) {
    const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n;
    for (const l of LAND) if (x > l.bb.x0 && x < l.bb.x1 && y > l.bb.y0 && y < l.bb.y1 && pip(x, y, l.pts)) return false;
    for (const o of OBST) if (Math.abs(x - o.x) < o.r && Math.abs(y - o.y) < o.r && ptInObb(x, y, o)) return false;
  }
  return true;
}
function navFree(i0, px, py) {
  const W = NAV.w, H = NAV.h, B = NAV.grid, c = NAV.cell; if (!B[i0]) return i0;
  const x0 = i0 % W, y0 = (i0 / W) | 0;
  for (let r = 1; r < 40; r++) {
    const cand = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const x = x0 + dx, y = y0 + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue; const i = y * W + x; if (!B[i]) cand.push([dx * dx + dy * dy, i, x, y]); }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, i, x, y] of cand) if (px == null || physLOS(px, py, (x + .5) * c, (y + .5) * c)) return i;
  }
  return i0;
}
function navLOS(ax, ay, bx, by) { const d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / (NAV.cell * .4))); for (let k = 0; k <= n; k++) if (NAV.grid[navCell(ax + (bx - ax) * k / n, ay + (by - ay) * k / n)]) return false; return true; }
function planRoute(sx, sy, gx, gy) {
  const c = NAV.cell, W = NAV.w, H = NAV.h, B = NAV.grid, N = W * H;
  const s = navFree(navCell(sx, sy), sx, sy), g = navFree(navCell(gx, gy), gx, gy);
  const gs = new Float32Array(N).fill(1e9), par = new Int32Array(N).fill(-1), closed = new Uint8Array(N), hp = [], pr = [];
  const push = (i, f) => { hp.push(i); pr.push(f); let k = hp.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (pr[p] <= pr[k]) break; [hp[p], hp[k]] = [hp[k], hp[p]]; [pr[p], pr[k]] = [pr[k], pr[p]]; k = p; } };
  const pop = () => { const top = hp[0], li = hp.pop(), lf = pr.pop(); if (hp.length) { hp[0] = li; pr[0] = lf; let k = 0; for (;;) { const a = 2 * k + 1, b = a + 1; let m = k; if (a < hp.length && pr[a] < pr[m]) m = a; if (b < hp.length && pr[b] < pr[m]) m = b; if (m === k) break; [hp[m], hp[k]] = [hp[k], hp[m]]; [pr[m], pr[k]] = [pr[k], pr[m]]; k = m; } } return top; };
  const gx0 = g % W, gy0 = (g / W) | 0;
  const hf = i => { const dx = Math.abs(i % W - gx0), dy = Math.abs(((i / W) | 0) - gy0); return Math.max(dx, dy) + .414 * Math.min(dx, dy); };
  const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1], DC = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];
  gs[s] = 0; push(s, hf(s)); let found = false, it = 0;
  while (hp.length && it++ < 80000) {
    const i = pop(); if (closed[i]) continue; closed[i] = 1;
    if (i === g) { found = true; break; }
    const x = i % W, y = (i / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX[k], ny = y + DY[k]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx; if (B[j] || closed[j]) continue;
      if (k >= 4 && (B[y * W + nx] || B[ny * W + x])) continue;
      const ng = gs[i] + DC[k]; if (ng < gs[j]) { gs[j] = ng; par[j] = i; push(j, ng + hf(j)); }
    }
  }
  if (!found) return [{ x: sx, y: sy }, { x: gx, y: gy }];
  const cells = []; for (let i = g; i !== -1; i = par[i]) cells.push(i); cells.reverse();
  const P = cells.map(i => ({ x: (i % W + .5) * c, y: (((i / W) | 0) + .5) * c }));
  const out = [{ x: sx, y: sy }];
  let a = 0; out.push(P[0]);
  while (a < P.length - 1) { let b = a + 1; while (b + 1 < P.length && navLOS(P[a].x, P[a].y, P[b + 1].x, P[b + 1].y)) b++; out.push(P[b]); a = b; }
  if (out.length > 2 && Math.hypot(out[1].x - sx, out[1].y - sy) < 20) out.splice(1, 1);
  out.push({ x: gx, y: gy });
  return out;
}
function pointAlong(route, dist) {
  let left = dist;
  for (let i = 0; i < route.length - 1; i++) { const a = route[i], b = route[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y); if (left <= l) return { x: a.x + (b.x - a.x) * left / l, y: a.y + (b.y - a.y) * left / l }; left -= l; }
  return route[route.length - 1];
}
function routeLen(route) { let d = 0; for (let i = 0; i < route.length - 1; i++) d += Math.hypot(route[i + 1].x - route[i].x, route[i + 1].y - route[i].y); return d; }
function offRoute(route) { let best = 1e9; for (let i = 0; i < route.length - 1; i++) { const q = nearSeg(V.x, V.y, route[i].x, route[i].y, route[i + 1].x, route[i + 1].y); best = Math.min(best, Math.hypot(q[0] - V.x, q[1] - V.y)); } return best; }
function nextDest() {
  if (G.navTarget === 'job') { const t = jobTarget(); if (t) return t; }
  if (G.navTarget && PIER_BY_DOCK[G.navTarget]) { const p = PIER_BY_DOCK[G.navTarget]; return { id: G.navTarget, p, d: Math.hypot(p.x - V.x, p.y - V.y), manual: true }; }
  if (!G.navTarget) { const t = jobTarget(); if (t) return t; }
  let best = null, bd = 1e9;
  for (const g of G.aboard) { if (!PIER_BY_DOCK[g.dest]) continue; const p = PIER_BY_DOCK[g.dest], d = Math.hypot(p.x - V.x, p.y - V.y); if (d < bd) { bd = d; best = g.dest; } }
  if (!best && G.bookings) { const b = G.bookings.filter(x => x.status === 'accepted' && x.pickupAt - G.time < 45 * 60).sort((a, c) => a.pickupAt - c.pickupAt)[0]; if (b) best = b.from; }
  if (!best && !G.tutDone && G.tut === 4) best = 'otq';
  if (!best && !G.tutDone && G.tut === 0) best = 'fuel';
  if (best && bd > 1e8) { const p = PIER_BY_DOCK[best]; bd = Math.hypot(p.x - V.x, p.y - V.y); }
  return best ? { id: best, p: PIER_BY_DOCK[best], d: bd } : null;
}
function approachPoint(p) { const k = S.L + 18; return { x: p.tip.x + p.out.x * k, y: p.tip.y + p.out.y * k }; }
function routeTick(dt, force) {
  const dst = nextDest();
  if (!dst || (V.tied && V.tied.pier.dock === dst.id)) { V.route = null; V.routeKey = ''; return; }
  V.routeT -= dt;
  if (dst.p.marina && marinaAt(V.x, V.y, 8) === dst.p.marina) { V.route = null; V.routeKey = ''; return; } // inside: the dotted guide to your berth takes over
  const a = approachPoint(dst.p);
  if (force || !V.route || dst.id !== V.routeKey || (V.routeT <= 0 && offRoute(V.route) > 45)) { V.route = planRoute(V.x, V.y, a.x, a.y); V.routeKey = dst.id; V.routeT = 2.5; }
  else if (V.routeT <= 0) V.routeT = 1;
  const R = V.route;
  while (R.length > 2 && Math.hypot(R[1].x - V.x, R[1].y - V.y) < 22 + Math.hypot(V.vx, V.vy) * 1.5) R.splice(1, 1);
  R[0] = { x: V.x, y: V.y };
}
// collision alarm: closest point of approach against moving traffic
function trafficCheck() {
  V.traffic = null; const sog = Math.hypot(V.vx, V.vy); if (sog < 1.5 || V.tied) return;
  let best = null;
  for (const a of AIB) {
    const dx = a.x - V.x, dy = a.y - V.y; if (dx * dx + dy * dy > 500 * 500) continue;
    const wx = a.vx - V.vx, wy = a.vy - V.vy, w2 = wx * wx + wy * wy; if (w2 < .01) continue;
    const t = -(dx * wx + dy * wy) / w2; if (t <= 0 || t > 25) continue;
    const cpa = Math.hypot(dx + wx * t, dy + wy * t);
    if (cpa < (S.L + a.L) * .35 + (S.B + a.B) / 2 + 8 && (!best || t < best.t)) best = { a, t, cpa };
  }
  V.traffic = best;
}
function setCourse(id) { G.navTarget = id; V.routeKey = ''; routeTick(0, true); }
function apEngage() {
  if (!S.ap) { radio('No autopilot fitted. Halyard Boatyard can install one.', 'info', 'Autopilot'); return; }
  if (V.ap.mode === 'hdg') { V.ap.mode = 'off'; sfx.click(); return; }
  if (V.ap.mode === 'nav') { V.ap.mode = 'hdg'; V.ap.set = V.psi; V.ap.i = 0; sfx.click(); radio('Heading hold. The levers are yours, where the route autopilot left them.', 'info', 'Autopilot'); return; }
  if (V.tied) { radio('Cast off first.', 'info', 'Autopilot'); return; }
  if (V.joy) joyOff('Joystick off. Autopilot has the helm; the levers are yours, in neutral.');
  V.ap.mode = 'hdg'; V.ap.set = V.psi; V.ap.i = 0; sfx.click();
}
// heading hold: steer to keep the bow on the set heading. It does not correct for drift.
function autopilot(dt) {
  const ap = V.ap; if (ap.mode !== 'hdg' && ap.mode !== 'nav') return false;
  if (ap.mode === 'nav' && ap.pivot && !ap.guard) return true;
  if ((!S.ap && !ap.skip) || V.tied) { ap.mode = 'off'; return false; } // skip-crossing borrows the autopilot on any boat
  const sog = Math.hypot(V.vx, V.vy), err = wrapPi(ap.set - V.psi);
  if (ap.mode === 'nav') ap.i = Math.abs(err) < 6 * DEG ? clamp((ap.i || 0) + err * dt, -.5, .5) : (ap.i || 0) * (1 - dt); // no wind-up through long turns
  else ap.i = clamp((ap.i || 0) + err * dt, -1.2, 1.2); // a little integral so a steady crosswind doesn't leave her off heading
  V.helm = clamp(err * 1.1 + ap.i * .35 - V.r * (1.4 + sog * .05), -28 * DEG, 28 * DEG);
  return true;
}

/* ---------- tow, day, boatyard ---------- */
function towCost(dest) { const p = PIER_BY_DOCK[dest]; return Math.round((180 + Math.hypot(V.x - p.x, V.y - p.y) * .18) * Math.sqrt(S.scale) / 10) * 10; }
function tow(dest, reason) {
  if (G.jobs && G.jobs.active) cancelJob('Job abandoned: you needed a tow yourself.');
  const cost = towCost(dest);
  G.money -= cost; G.stats.tow += cost;
  V.eng.forEach(e => { e.on = false; e.crank = 0; e.rpm = 0; e.want = 0; e.gear = 0; });
  V.levers.fill(0); V.helm = V.rudder = 0; V.pump = null;
  V.xfer.forEach(o => { o.g.n = o.g.size; o.g.boarding = false; }); V.xfer = [];
  G.aboard.forEach(g => { g.boarding = false; g.comfort = Math.max(0, g.comfort - 35); });
  const p = PIER_BY_DOCK[dest];
  V.x = p.x; V.y = p.y; tieUp(p, p.tieSide || -1, 0, 0, true); V.ap.mode = 'off';
  if (G.navTarget === dest) G.navTarget = null;
  G.time += 45 * 60; G.boat.batt = Math.max(G.boat.batt, 60);
  if (dest === 'yard' && G.boat.cond.hull < 5) G.boat.cond.hull = 5;
  radio(`${reason ? reason + ' ' : ''}Gullhaven Towing has you alongside ${DOCKS[dest].name}. ${money(cost)} on your account.`, 'warn', 'Gullhaven Towing');
  onArrive(dest);
}
function tradeIn() { return Math.round((HULLS[G.boat.hull].price * .6 + G.boat.spent * .4) / 10) * 10; }
function repairCost() { const c = G.boat.cond, k = S.scale; return { hull: Math.round((100 - c.hull) * 14 * k), gear: Math.round((100 - c.gear) * 9 * k), engine: Math.round((100 - c.engine) * 12 * k) }; }
// upgrades are priced by what the boat earns (upk), so each one pays for itself in about the same playing time on any boat
const upgPrice = (H, u, lvl) => Math.round(u.cost[lvl] * H.upk / 50) * 50;
function engineCost(level) { return upgPrice(S.H, UPGRADES[0], level - 1); }
function buyEngine(level) {
  const cur = G.boat.up.engine || 0; if (level <= cur || level > 3) return false;
  const c = engineCost(level); if (G.money < c) return false;
  G.money -= c; G.boat.up.engine = level; G.boat.spent += c; G.stats.upgrades += c;
  const fuel = G.boat.fuel; S = spec(G.boat); G.boat.fuel = Math.min(fuel, S.fuelCap);
  radio(level === 3 ? `Repowered: ${S.H.name} now has ${Math.round(S.H.hp * 1.6 / 10) * 10} hp${S.engines > 1 ? ' a side' : ''} on a heavy-duty rating.` : `${S.H.name} re-rated to ${RATINGS[level].name.toLowerCase()}. Watch the temperature at full throttle.`, 'good', 'Halyard Boatyard'); sfx.ding();
  return true;
}
function upgradeCost(u) { const lvl = G.boat.up[u.id] || 0; if (lvl >= u.max) return null; return upgPrice(S.H, u, lvl); }
// why an upgrade can't be fitted to this boat yet (null if it can)
function upgradeBlock(u) { if (u.hulls && !u.hulls.includes(G.boat.hull)) return u.hulls.map(h => HULLS[h].name).join(', ') + ' only'; if (u.twin && S.engines < 2) return 'Twin-engine boats only'; if (u.needs && !(G.boat.up[u.needs] || 0)) return `Needs a ${UPGRADES.find(x => x.id === u.needs).name.toLowerCase()} first`; return null; }
function buyUpgrade(id) {
  const u = UPGRADES.find(x => x.id === id), c = upgradeCost(u);
  if (c == null || G.money < c || upgradeBlock(u)) return false;
  G.money -= c; G.boat.up[id] = (G.boat.up[id] || 0) + 1; G.boat.spent += c; G.stats.upgrades += c;
  const fuel = G.boat.fuel; S = spec(G.boat); G.boat.fuel = Math.min(fuel, S.fuelCap);
  radio(`${u.name}${u.max > 1 ? ' stage ' + G.boat.up[id] : ''} fitted to ${S.H.name}.`, 'good', 'Halyard Boatyard'); sfx.ding();
  return true;
}
function repairAll() {
  const r = repairCost(), tot = r.hull + r.gear + r.engine;
  if (!tot || G.money < tot) return false;
  G.money -= tot; G.stats.repairs += tot; G.boat.cond = { hull: 100, gear: 100, engine: 100 }; S = spec(G.boat);
  radio(`Repairs done: ${money(tot)}. She's as good as new.`, 'good', 'Halyard Boatyard'); return true;
}
function buyHull(id) {
  const H = HULLS[id], cost = H.price - tradeIn();
  if (G.aboard.length || G.money < cost || id === G.boat.hull) return false;
  if (G.jobs && G.jobs.active) cancelJob('Job handed back while you changed boats.');
  G.money -= cost; G.stats.upgrades += Math.max(0, cost);
  const p = V.tied ? V.tied.pier : PIER_BY_DOCK.yard;
  G.boat = newBoat(id); makeVessel();
  V.x = p.x; V.y = p.y; tieUp(p, p.tieSide || -1, 0, 0, true);
  radio(`${H.name} is yours: ${H.cls}, ${H.pax} seats. Half a tank aboard.`, 'good', 'Halyard Boatyard'); sfx.ding();
  return true;
}
function canEndDay() { const h = hourNow(); return !!V.tied && V.tied.k >= 1 && (h >= 17 || h < 5) && !V.xfer.length && !G.aboard.length && !(G.jobs && G.jobs.active); }
function newDay() {
  G.day++; G.time = 6.5 * 3600; G.weather = makeWeather(G.day); G.stats = newStats();
  for (const id in G.docks) { G.docks[id].queue = []; G.docks[id].spawnT = rand(2, 25); }
  V.eng.forEach(e => { e.temp = 20; });
  G.boat.batt = Math.max(G.boat.batt, 80);
  aiInit(); updateEnv();
  if (G.jobs) { G.jobs.offers = []; G.jobs.t = 60; }
  radio(`Good morning. ${forecastText(G.weather)}`, 'info', 'Harbour Control');
}

/* ---------- tutorial ---------- */
const TUT = [
  { t: 'Top up at Gullhaven Fuel: press Fill tank in the dock panel. The engine must be off.', done: () => G.boat.fuel >= S.fuelCap * .95 },
  { t: 'Start the engine with I or the key switch. The lever has to be in neutral.', done: () => V.eng.some(e => e.on) },
  { t: 'Cast off: Space or the Cast off button.', done: () => !V.tied },
  { t: 'Pull away gently. W/S works the lever (the % under it is your throttle), A/D turns the helm.', done: () => G.flags.movedOff },
  { t: 'Go alongside Old Town Quay. Slow below 1 knot, line up parallel, then make fast.', done: () => !!(V.tied && DOCKS[V.tied.pier.dock].pax) },
  { t: 'Board the waiting group from the dock panel, then follow the magenta line.', done: () => G.aboard.length > 0 || G.life.delivered > 0 },
  { t: 'Make fast at their stop. They step off and pay the full fare; smooth, quick rides add a bonus.', done: () => G.life.delivered > 0 },
];
function tutorial() {
  if (G.tutDone) return;
  if (!G.flags.movedOff && !V.tied && G.startPos && Math.hypot(V.x - G.startPos.x, V.y - G.startPos.y) > 45) G.flags.movedOff = true;
  if (!G.startPos && V.tied) G.startPos = { x: V.x, y: V.y };
  while (G.tut < TUT.length && TUT[G.tut].done()) G.tut++;
  if (G.tut >= TUT.length) { G.tutDone = true; radio("That's the job. Halyard Boatyard sells upgrades and bigger boats when you've saved up. Mind the fuel.", 'good', 'Dispatch'); }
}

/* ---------- main tick ---------- */
let autosaveT = 0;
function update(dt) {
  G.clock += dt; G.time += dt * TS;
  updateEnv(); controls(dt); engines(dt); thrusters(dt);
  if (V.tied) {
    const t = V.tied;
    if (t.k < 1) { t.k = Math.min(1, t.k + dt / 1.4); const e = smooth(t.k); V.x = lerp(t.from.x, t.to.x, e); V.y = lerp(t.from.y, t.to.y, e); V.psi = t.from.psi + wrapPi(t.to.psi - t.from.psi) * e; }
    V.vx = V.vy = V.r = 0; V.pvx = V.pvy = 0;
    V.strainT -= dt;
    if (V.eng.some(e => e.gear && e.thr > .25) && V.strainT <= 0) { V.strainT = 8; radio('The lines are bar-tight! Cast off before you get underway.', 'warn', 'Deckhand'); }
  } else {
    V.impMax = 0; V.impWhat = null; V.jolt = 0;
    const n = Math.ceil(dt / .0084), h = dt / n;
    for (let i = 0; i < n; i++) { physics(h); towPhys(h); collisions(); }
    if (V.impMax > 0) onImpact(V.impMax, V.impWhat);
    V.berth = checkBerth();
  }
  V.depthT -= dt; if (V.depthT <= 0) { V.depthT = .2; V.depth = depthAt(V.x, V.y); }
  comfortTick(dt); xferTick(dt); pumpTick(dt);
  if (G.challenge) challengeTick(dt); else { passengers(dt); nightTick(); bookingTick(dt); jobsTick(dt); } // a docking challenge is just you and the berth
  V.mbT = (V.mbT || 0) - dt; if (V.mbT <= 0) { V.mbT = .4; marinaTick(); if (!G.challenge) fuelNudge(); }
  for (const a of AIB) aiStep(a, dt);
  floatsTick(dt);
  if (ENV.ws > .3) { const want = Math.atan2(-ENV.wy, -ENV.wx); for (const a of ANCHORED) a.ang = wrapPi(a.ang + wrapPi(want - a.ang) * dt * .05); }
  routeTick(dt); trafficCheck(); boatFx(dt); fxTick(dt); if (!G.challenge) tutorial();
  autosaveT += dt; if (autosaveT > 15 && !V.xfer.length) { autosaveT = 0; saveGame(); }
}

/* ---------- save ---------- */
function serialize() {
  const g = JSON.parse(JSON.stringify(G));
  g.aboard.forEach(x => { if (x.boarding) { x.boarding = false; x.n = x.size; } });
  g.pos = V.tied ? { tied: { pier: V.tied.pier.id, side: V.tied.side, flip: V.tied.flip, along: V.tied.along } } : { x: V.x, y: V.y, psi: V.psi, vx: V.vx, vy: V.vy };
  if (V.marina) g.marinaRun = V.marina;
  g.levers = V.levers.slice(); g.engOn = V.eng.map(e => e.on); g.thrPwr = V.thr.pwr; g.helm = V.helm;
  return { G: g };
}
function saveGame() { if (G.challenge) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(serialize())); } catch (e) { } }
function loadSaved() { try { const r = localStorage.getItem(SAVE_KEY); if (!r) return null; const d = JSON.parse(r); return d && d.G && d.G.ver === 1 ? d : null; } catch (e) { return null; } }
function applyState(d) {
  G = d.G; if (G.boat && !HULLS[G.boat.hull]) G.boat.hull = 'petrel';
  { const H = HULLS[G.boat.hull], up = G.boat.up; for (const [k, v] of [['bow', H.bow], ['stern', H.stern], ['autopilot', H.ap], ['comfort', H.comfort], ['joy', H.joy]]) up[k] = Math.max(up[k] || 0, v || 0); } // kit that's now standard
  G.settings = Object.assign({ selfCenter: true }, G.settings || {}); makeVessel();
  const pos = G.pos || {};
  if (pos.tied) { const p = pierById(pos.tied.pier) || PIER_BY_DOCK.fuel; tieUp(p, pos.tied.side, pos.tied.flip, pos.tied.along || 0, true); }
  else { V.x = pos.x ?? 900; V.y = pos.y ?? 900; V.psi = pos.psi ?? 0; V.vx = pos.vx || 0; V.vy = pos.vy || 0; }
  if (G.levers && G.levers.length === V.levers.length) V.levers = G.levers.slice();
  if (G.engOn) G.engOn.forEach((on, i) => { if (V.eng[i] && on) { V.eng[i].on = true; V.eng[i].rpm = S.idle; V.eng[i].temp = 70; } });
  V.eng.forEach((e, i) => { const L = V.levers[i]; e.want = L > .06 ? 1 : L < -.06 ? -1 : 0; e.gear = e.on ? e.want : 0; });
  V.thr.pwr = !!G.thrPwr; V.helm = V.rudder = G.helm || 0;
  V.marina = V.tied && G.marinaRun && G.marinaRun.dock === V.tied.pier.dock ? G.marinaRun : null; delete G.marinaRun;
  G.flags = G.flags || {}; G.settings = Object.assign({ selfCenter: true }, G.settings || {}); G.navTarget = G.navTarget || null;
  for (const u of UPGRADES) if (G.boat.up[u.id] == null) G.boat.up[u.id] = 0;
  if (!HULLS[G.boat.hull]) G.boat.hull = 'petrel';
  G.bookings = (G.bookings || []).filter(b => b.status === 'offered' || b.status === 'accepted'); G.bookings.forEach(b => { b.waiting = false; });
  for (const id in G.docks) G.docks[id].queue = G.docks[id].queue.filter(g => !g.vip);
  for (const id in DOCKS) if (DOCKS[id].pax && !G.docks[id]) G.docks[id] = { queue: [], spawnT: rand(4, 30) }; // stops added since the save
  G.mb = G.mb || {}; for (const id in G.mb) if (G.mb[id] && !BERTH_BY_ID[G.mb[id]]) G.mb[id] = null;
  if (V.tied && V.tied.pier.marina) G.mb[V.tied.pier.dock] = V.tied.pier.id;
  // older versions drained the rating whenever anyone anywhere gave up waiting: start those saves fresh at 3 stars
  if (!G.flags.repV2) { G.flags.repV2 = 1; G.rep = Math.max(G.rep, 3); }
  if (!G.weather.kind) G.weather.kind = 'fair'; // today stays as it was; weather kinds start tomorrow
  // saves from before the licence: credit the sea time already done, up to coastal skipper
  if (!G.lic) { G.lic = { xp: Math.min(RANKS[2].xp, Math.round((G.life.delivered || 0) * 6)) }; if (licRank() > 0) G.lic.welcome = 1; }
  jobsInit(); G.jobs.offers = G.jobs.offers || [];
  const ja = G.jobs.active; if (ja && ja.cas) casAdd(ja.cas);
}

/* ---------- debug tools ---------- */
const DEBUG = {
  money(n) { G.money += n; },
  refuel() { G.boat.fuel = S.fuelCap; },
  repair() { G.boat.cond = { hull: 100, gear: 100, engine: 100 }; S = spec(G.boat); },
  battery() { G.boat.batt = 100; V.thr.heatB = V.thr.heatS = 0; V.thr.cutB = V.thr.cutS = false; V.eng.forEach(e => { e.temp = 72; e.derate = false; }); },
  hull(id) {
    if (id === G.boat.hull) return;
    const was = { x: V.x, y: V.y, psi: V.psi, tied: V.tied, on: V.eng.some(e => e.on) };
    const keep = Object.assign({}, G.boat.up);
    G.boat = newBoat(id); G.boat.fuel = HULLS[id].fuelCap; makeVessel();
    if (was.tied) { V.x = was.x; V.y = was.y; tieUp(was.tied.pier, was.tied.side, was.tied.flip, was.tied.along, true); }
    else { V.x = was.x; V.y = was.y; V.psi = was.psi; }
    if (was.on) V.eng.forEach(e => { e.on = true; e.rpm = S.idle; e.temp = 72; });
    if (G.aboard.reduce((a, g) => a + g.size, 0) > S.pax) G.aboard.length = 0;
  },
  maxUp() { for (const u of UPGRADES) G.boat.up[u.id] = u.max; S = spec(G.boat); G.boat.fuel = Math.min(G.boat.fuel, S.fuelCap); },
  resetUp() { const H = HULLS[G.boat.hull]; for (const u of UPGRADES) G.boat.up[u.id] = 0; G.boat.up.bow = H.bow; G.boat.up.stern = H.stern; G.boat.up.joy = H.joy || 0; G.boat.up.autopilot = H.ap; G.boat.up.comfort = H.comfort; S = spec(G.boat); G.boat.fuel = Math.min(G.boat.fuel, S.fuelCap); },
  time(h) { G.time = Math.floor(G.time / 86400) * 86400 + h * 3600; },
  wind(ms) { G.weather.base = ms; },
  dock(id) {
    let p = PIER_BY_DOCK[id], side = p.tieSide || -1;
    if (p.marina) { const M = p.marina, b = M.berths.find(q => S.L <= q.maxL && S.B <= q.maxB && S.L >= q.minL) || M.berths[0]; p = b; side = b.side; G.mb[M.id] = b.id; }
    V.levers.fill(0); V.helm = V.rudder = 0; V.x = p.x; V.y = p.y; tieUp(p, side, 0, 0, true); V.ap.mode = 'off'; if (p.marina) { V.mTouch = { id: p.dock, hit: false, what: '' }; V.inM = p.dock; G.mbDone && (G.mbDone[p.dock] = 0); } V.marina = p.marina ? marinaResult(p) : null; onArrive(id);
  },
  marinaTest(id) { const M = MARINAS.find(q => q.id === id), e = M.entrance; V.tied = null; V.x = e.x; V.y = e.y + S.L + 30; V.psi = -Math.PI / 2; V.vx = V.vy = V.r = 0; G.navTarget = id; },
  crowd() { for (const id in G.docks) for (let i = 0; i < 3 && G.docks[id].queue.length < 4; i++) spawnGroup(id); },
  skipTut() { G.tutDone = true; G.tut = TUT.length; },
  vip() { offerBooking(true); },
  hot() { V.eng.forEach(e => { e.temp = 99; }); },
};
