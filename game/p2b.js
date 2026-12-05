/* =====================================================================
   Weather days, the skipper's licence, and the jobs board (medical runs, tows, wind-farm crew transfers).
   Loaded right after p2.js. It plugs into the sim through a handful of calls from p2 (update, physics, deliver,
   nextDest, linesAction, boardGroup) and keeps its state inside G (G.lic, G.jobs), so it saves with everything else.
   ===================================================================== */
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- weather ---------- */
const WX_NAMES = { fair: 'Fair', calm: 'Flat calm', breezy: 'Fresh breeze', fog: 'Fog', gale: 'Gale warning' };
// how exposed a spot is: 0 inside the harbour, 1 out past the breakwaters and off the island's east side
function openK(x, y) { return Math.max(sstep(1590, 1660, y), sstep(2390, 2450, x), Math.min(sstep(2170, 2230, x), sstep(1220, 1280, y))); }
const isFog = () => ENV.vis < 400;
const isRough = () => ENV.ws >= 11;
// the bad-weather premium on fares, if your licence covers it
function wxPremium() {
  const r = licRank();
  if (isFog() && r >= 1) return { k: .15, why: 'fog' };
  if (isRough() && r >= 2) return { k: .3, why: 'rough weather' };
  return null;
}
// who still wants a boat: day-trippers stay in when it's grim and come out in droves when it's glassy
function wxDemand(type) {
  if (!['tourist', 'beach', 'wedding', 'school'].includes(type)) return 1;
  return isRough() ? .45 : isFog() ? .7 : ENV.kind === 'calm' ? 1.3 : 1;
}
// the swell outside, as a push along the way the waves run (m/s² before scaling by the boat's size)
function swellAcc(x, y) {
  const k = openK(x, y); if (!k || ENV.swell <= 0) return 0;
  const along = (x * Math.cos(ENV.wdir) + y * Math.sin(ENV.wdir)), t = G.clock;
  return ENV.swell * k * (.75 * Math.sin(TAU * (t / 7.5 - along / 75)) + .4 * Math.sin(TAU * (t / 11.3 - along / 130) + 1.7));
}
function forecastText(W) {
  const kn = W.base * KN, dir = cardinal(compassDeg(W.dir + Math.PI)), hh = h => hhmm(h * 3600);
  switch (W.kind) {
    case 'calm': return `Flat calm all day. Glassy water: day-trippers out in force, and perfect for the wind farm.`;
    case 'breezy': return `Fresh breeze from the ${dir}, ${Math.round(kn)} knots. Lively at the piers, choppy outside the breakwaters.`;
    case 'fog': return `Fog, visibility about ${Math.round(W.fogVis / 10) * 10} m, ${W.fogTo > 24 ? 'not expected to clear today' : `clearing around ${hh(W.fogTo)}`}. Watch the radar on your chart, and use the horn. Fog premium +15% for day skippers and up.`;
    case 'gale': return `Gale warning: wind from the ${dir} building to ${Math.round(W.galePeak * KN)} knots from about ${hh(W.galeFrom)}, easing by ${hh(Math.min(23.5, W.galeTo + 1))}. Heavy swell outside. Rough-weather premium +30% for coastal skippers and up; wind-farm transfers stand down.`;
    default: return `Wind ${dir} ${Math.round(kn)} knots, force ${beaufort(kn)}. ${kn > 13 ? 'Expect a lively day at the piers.' : 'Easy conditions.'}`;
  }
}

/* ---------- the skipper's licence ---------- */
const RANKS = [
  { name: 'Trainee skipper', xp: 0, unlock: [] },
  { name: 'Day skipper', xp: 250, unlock: ['Medical runs on the jobs board', '+15% on fares in fog'] },
  { name: 'Coastal skipper', xp: 1200, unlock: ['Towing jobs', '+30% on fares in rough weather'] },
  { name: 'Offshore skipper', xp: 3600, unlock: ['Crew transfers at the Gannet Bank wind farm'] },
  { name: 'Master', xp: 9000, unlock: ['+15% on every job', 'Your name on the harbour board'] },
];
function licRank(xp) { const x = xp ?? (G && G.lic ? G.lic.xp : 0); let r = 0; RANKS.forEach((k, i) => { if (x >= k.xp) r = i; }); return r; }
function licProgress() {
  const r = licRank(), cur = RANKS[r], nxt = RANKS[r + 1];
  return nxt ? { r, next: nxt, frac: (G.lic.xp - cur.xp) / (nxt.xp - cur.xp), need: nxt.xp - G.lic.xp } : { r, next: null, frac: 1, need: 0 };
}
function addXP(n) {
  if (!G.lic || !(n > 0)) return;
  const r0 = licRank(); G.lic.xp += Math.round(n); const r1 = licRank();
  if (r1 > r0) { G.lic.up = r1; radio(`Licence upgraded: you're now a ${RANKS[r1].name.toLowerCase()}. ${RANKS[r1].unlock.join('. ')}.`, 'good', 'Harbour Control'); sfx.ding(); }
}
// experience for a fare: more for bigger groups, a smooth ride, a tidy landing, a marina berth, and doing it in bad weather
function rideXP(g, L, marina) {
  let x = 3 + g.size * .4 + (g.comfort >= 90 ? 2 : 0) + (L ? (L.grade === 'Textbook' ? 2 : L.grade === 'Clean' ? 1 : 0) : 0) + (marina ? 2 : 0) + (g.vip ? 6 : 0);
  if (g.wx) x *= 1.5;
  return x * 4; // about 5 XP a minute on the Petrel, 10-20 on the bigger boats (economy sim)
}

/* ---------- the wind farm ---------- */
// Gannet Bank: six turbines south-east of the island, each on a square transition piece with a boat landing (two
// rubber-faced tubes and a ladder) on its north and south faces. Crew boats push their bow onto the tubes and hold it
// there with steady thrust while the technicians step across.
const TURBINES = [[1880, 1700], [2130, 1720], [2380, 1700], [2000, 1880], [2250, 1890], [2490, 1870]].map(([x, y], i) => ({ id: i, name: `GB-${i + 1}`, x, y, W: 7, ph: i * 1.3 }));
TURBINES.forEach(t => OBST.push(Object.assign(t.obst = { x: t.x, y: t.y, L: t.W, W: t.W, ang: 0, kind: 'turbine', mu: .7, tb: t.id }, { r: Math.hypot(t.W, t.W) / 2 })));
// the landing on the lee side, so a crew boat holds on bow-into-the-sea
function landingOf(t, side) { const n = side > 0 ? { x: 0, y: 1 } : { x: 0, y: -1 }; return { x: t.x + n.x * t.W / 2, y: t.y + n.y * t.W / 2, nx: n.x, ny: n.y, side }; }
const leeSide = () => (ENV.wy >= 0 ? 1 : -1);

/* ---------- jobs ---------- */
// average $ per real minute on fares in each boat (from the economy simulation), so a job pays about the same
// premium over fares whatever you're driving
const EARN = { petrel: 36, tern: 76, kingfisher: 102, cormorant: 133, albatross: 190 };
const JOB_KINDS = {
  doctor: { rank: 1, name: 'Medical run', icon: '✚' },
  patient: { rank: 1, name: 'Patient transfer', icon: '✚' },
  tow: { rank: 2, name: 'Tow', icon: '⚓' },
  ctvOut: { rank: 3, name: 'Crew transfer', icon: '⚡' },
  ctvBack: { rank: 3, name: 'Crew pickup', icon: '⚡' },
};
PAX.medic = { label: 'Doctor', min: 1, max: 1, mult: 0, pat: [999, 999], sens: .2, hours: [[0, 24]], dest: {} };
PAX.patient = { label: 'Patient and paramedic', min: 2, max: 2, mult: 0, pat: [999, 999], sens: 2.2, hours: [[0, 24]], dest: {} };
PAX.tech = { label: 'Wind technicians', min: 1, max: 12, mult: 0, pat: [999, 999], sens: .5, hours: [[0, 24]], dest: {} };
Object.assign(PAX_ONE, { medic: 'Doctor', patient: 'Patient', tech: 'Wind technician' });
const DOCTORS = ['Dr Patel', 'Dr Ferreira', 'Dr Okonkwo', 'Dr Hayes', 'Dr Moreno', 'Dr Castillo', 'Dr Brennan'];
const PATIENT_NOTES = ['a hiker with a broken ankle', 'a guest with chest pains', 'a child with a high fever', 'a fisherman with a badly cut hand', 'an elderly guest who has had a fall', 'a cyclist with concussion'];
const CASUALTIES = [
  { name: 'Kittiwake', style: 'rib', L: 5.5, B: 2.2, tons: .9, hue: 3, why: 'out of fuel' },
  { name: 'Bluefin', style: 'motor', L: 7, B: 2.6, tons: 2.2, hue: 6, why: 'a fouled propeller' },
  { name: 'Saoirse', style: 'sail', L: 8.5, B: 2.9, tons: 3.2, hue: 1, why: 'engine failure and no wind' },
  { name: 'Halcyon', style: 'sail', L: 11, B: 3.6, tons: 7, hue: 4, why: 'a broken rudder' },
  { name: 'Morning Star', style: 'yacht', L: 12.5, B: 4, tons: 10, hue: 8, why: 'a seized engine' },
  { name: 'Ocean Spray', style: 'motor', L: 15, B: 4.5, tons: 16, hue: 2, why: 'water in the fuel' },
];
const pick = a => a[Math.floor(Math.random() * a.length)];
const r10 = x => Math.max(10, Math.round(x / 10) * 10);
const cruiseMs = () => topSpeedKn(S.H, G.boat.up.engine || 0) / KN * .75;
const dockPt = id => { const p = PIER_BY_DOCK[id]; return { x: p.tip.x + p.out.x * 30, y: p.tip.y + p.out.y * 30 }; };
const legSec = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * 1.25 / cruiseMs();
const jobPayK = () => licRank() >= 4 ? 1.15 : 1;
const towCapacity = () => S.H.tons * 1.3 + .6;

function jobsInit() { if (!G.jobs) G.jobs = { offers: [], active: null, t: 40, done: 0, n: {} }; if (!G.lic) G.lic = { xp: 0 }; }
function jobKindsOpen() {
  const r = licRank(), out = [];
  for (const k in JOB_KINDS) if (r >= JOB_KINDS[k].rank) out.push(k);
  return out;
}
function makeOffer() {
  const open = jobKindsOpen().filter(k => {
    if ((k === 'ctvOut' || k === 'ctvBack') && (isRough() || S.pax < 3 || !S.bowF)) return false;
    if (k === 'tow' && !CASUALTIES.some(c => c.tons <= towCapacity())) return false;
    return true;
  });
  if (!open.length) return null;
  const w = {}; open.forEach(k => { w[k] = k === 'tow' ? (isRough() || ENV.kind === 'breezy' ? 3 : 1.6) : k.startsWith('ctv') ? (ENV.kind === 'calm' ? 2.2 : 1.3) : 1.4; });
  const kind = pickW(w), me = { x: V.x, y: V.y }, earn = EARN[G.boat.hull] / 60 * jobPayK();
  const o = { id: G.nextId++, kind, exp: G.clock + 240, made: G.clock };
  if (kind === 'doctor') {
    const from = pick(['otq', 'ft', 'fm']), dest = pick(['isl', 'lh', 'cb', 'gm']);
    o.from = from; o.dest = dest; o.who = pick(DOCTORS);
    o.est = legSec(me, dockPt(from)) + legSec(dockPt(from), dockPt(dest)) + 110;
    o.title = `${o.who} to ${DOCKS[dest].name}`; o.detail = `Urgent. Pick up at ${DOCKS[from].name}. Speed pays; comfort doesn't matter.`;
    o.pay = r10(earn * o.est * 1.7); o.xp = 28 + routeDist(from, dest) / 70;
  } else if (kind === 'patient') {
    const from = pick(['isl', 'lh', 'cb', 'gm']), dest = Math.random() < .7 ? 'otq' : 'ft';
    o.from = from; o.dest = dest; o.who = pick(PATIENT_NOTES);
    o.est = legSec(me, dockPt(from)) + legSec(dockPt(from), dockPt(dest)) * 1.3 + 120;
    o.title = `Patient from ${DOCKS[from].name}`; o.detail = `${capFirst(o.who)} and a paramedic, to the ambulance at ${DOCKS[dest].name}. Keep it smooth.`;
    o.pay = r10(earn * o.est * 1.7); o.xp = 30 + routeDist(from, dest) / 70;
  } else if (kind === 'tow') {
    const c = pick(CASUALTIES.filter(c => c.tons <= towCapacity())), at = towSpot();
    if (!at) return null;
    const dest = at.dest;
    o.cas = Object.assign({}, c, { x: at.x, y: at.y, psi: at.psi, vx: 0, vy: 0, w: 0, towed: false, line: 0, breaks: 0, dmg: 0, strain: 0 });
    o.dest = dest; o.where = at.where;
    const tsp = Math.min(2.6, 1.34 * Math.sqrt(c.L * 3.28) / KN * .75);
    o.est = legSec(me, at) + Math.hypot(at.x - dockPt(dest).x, at.y - dockPt(dest).y) * 1.3 / tsp + 150;
    o.title = `Tow the ${c.name}`; o.detail = `${c.L} m ${c.style === 'sail' ? 'yacht' : c.style === 'rib' ? 'RIB' : 'motor boat'}, ${Math.round(c.tons * 10) / 10} t, ${c.why}, anchored ${at.where}. Bring her to ${DOCKS[dest].name}.`;
    o.pay = r10(earn * o.est * 1.8); o.xp = 45 + c.tons * 2 + Math.hypot(at.x - dockPt(dest).x, at.y - dockPt(dest).y) / 60;
  } else {
    const t = pick(TURBINES), n = randi(3, Math.min(8, S.pax)), port = Math.random() < .7 ? 'gm' : 'isl';
    o.tb = t.id; o.n = n; o.port = port;
    o.est = (kind === 'ctvOut' ? legSec(me, dockPt(port)) + legSec(dockPt(port), t) : legSec(me, t) + legSec(t, dockPt(port))) + 90 + n * 5;
    o.title = kind === 'ctvOut' ? `${n} technicians to turbine ${t.name}` : `Collect ${n} technicians from ${t.name}`;
    o.detail = kind === 'ctvOut' ? `Pick them up at ${DOCKS[port].name}, then push on at the boat landing and hold her steady while they step across.` : `Push on at ${t.name}'s boat landing and hold her steady while they step aboard, then bring them to ${DOCKS[port].name}.`;
    o.pay = r10(earn * o.est * 1.9); o.xp = 60 + n * 6;
  }
  o.limit = o.est * (kind === 'doctor' ? 3 : 4); o.xp = Math.round(o.xp * 4);
  return o;
}
// a believable place for a boat to break down: open water, clear of piers, marinas and the traffic lanes
function towSpot() {
  const areas = [{ where: 'in the outer harbour', x0: 500, x1: 1700, y0: 700, y1: 1500 }, { where: 'off Gull Rock', x0: 1250, x1: 1500, y0: 900, y1: 1200 }, { where: 'outside the breakwater', x0: 300, x1: 1900, y0: 1680, y1: 1930 }, { where: 'east of the island', x0: 2280, x1: 2540, y0: 600, y1: 1500 }];
  for (let tries = 0; tries < 300; tries++) {
    const A = pick(areas), x = rand(A.x0, A.x1), y = rand(A.y0, A.y1);
    if (landDist(x, y) < 70 || worksDist(x, y) < 50 || marinaAt(x, y, 60) || Math.hypot(x - V.x, y - V.y) < 280 || Math.hypot(x - V.x, y - V.y) > 1500) continue;
    if (NAV.grid && NAV.grid[navCell(x, y)]) continue;
    if (OBST.some(o => Math.hypot(o.x - x, o.y - y) < o.r + 50)) continue;
    let nearLane = false;
    for (const d of AI_DEF) for (let i = 0; i < d.route.length && !nearLane; i++) { const a = d.route[i], b = d.route[(i + 1) % d.route.length], q = nearSeg(x, y, a.x, a.y, b.x, b.y); if (Math.hypot(q[0] - x, q[1] - y) < 60) nearLane = true; }
    if (nearLane) continue;
    // somewhere to take her that isn't too far: the boatyard, or her home marina
    const homes = ['yard', 'tm', 'gm'].map(id => ({ id, d: Math.hypot(dockPt(id).x - x, dockPt(id).y - y) })).filter(q => q.d > 300 && q.d < 900);
    if (!homes.length) continue;
    const dest = (homes.find(q => q.id === 'yard' && Math.random() < .65) || pick(homes)).id;
    const psi = Math.atan2(-ENV.wy, -ENV.wx) || 0; // riding head to wind: you come up ahead of her bow, so there must be room there
    if (landDist(x + Math.cos(psi) * 60, y + Math.sin(psi) * 60) < 30 || landDist(x + Math.cos(psi) * 30, y + Math.sin(psi) * 30) < 30) continue;
    return { x, y, psi, where: A.where, dest };
  }
  return null;
}
function jobOffers() { return G.jobs ? G.jobs.offers : []; }
function jobCanTake(o) {
  const J = G.jobs;
  if (J.active) return 'Finish your current job first';
  if (o.kind.startsWith('ctv') && o.n > S.pax) return `Needs ${o.n} seats`;
  if (o.kind.startsWith('ctv') && isRough()) return 'Stood down: too rough';
  if (o.kind.startsWith('ctv') && !S.bowF) return 'Needs a bow thruster';
  if (o.kind === 'tow' && o.cas.tons > towCapacity()) return 'Too heavy to tow';
  if ((o.kind === 'doctor' || o.kind === 'patient') && G.aboard.some(g => g.vip)) return 'VIP charter aboard';
  return null;
}
function acceptJob(id) {
  const J = G.jobs, i = J.offers.findIndex(o => o.id === id); if (i < 0) return;
  const o = J.offers[i], why = jobCanTake(o);
  if (why) { radio(`${why}.`, 'warn', 'Jobs board'); return; }
  J.offers.splice(i, 1); J.active = o; o.t0 = G.clock; o.stage = 'pickup';
  if (G.navTarget) G.navTarget = null;
  const grp = (type, size, from, dest, extra) => { const g = { id: G.nextId++, type, size, from, dest, each: 0, born: G.clock, patience: 1e9, comfort: 100, n: 0, boardedAt: 0, boarding: false, expected: o.est, job: o.id, ...extra }; G.docks[from].queue.push(g); o.gid = g.id; };
  if (o.kind === 'doctor') { grp('medic', 1, o.from, o.dest, { who: o.who }); radio(`${o.who} is waiting at ${DOCKS[o.from].name}. Every minute counts.`, 'info', 'Harbour Control'); }
  else if (o.kind === 'patient') { grp('patient', 2, o.from, o.dest, { who: o.who }); radio(`The paramedic is with ${o.who} at ${DOCKS[o.from].name}. Go gently on the way back.`, 'info', 'Harbour Control'); }
  else if (o.kind === 'ctvOut') { grp('tech', o.n, o.port, 'job', { destName: TURBINES[o.tb].name }); radio(`${o.n} technicians waiting at ${DOCKS[o.port].name} for ${TURBINES[o.tb].name}.`, 'info', 'Gannet Bank'); }
  else if (o.kind === 'ctvBack') { o.stage = 'reach'; o.left = o.n; o.side = leeSide(); radio(`${o.n} technicians on ${TURBINES[o.tb].name} are ready to come home. Push on at the ${o.side > 0 ? 'south' : 'north'} landing.`, 'info', 'Gannet Bank'); }
  else if (o.kind === 'tow') { o.stage = 'reach'; casAdd(o.cas); radio(`The ${o.cas.name} is anchored ${o.where} with ${o.cas.why}. Bring your stern up to her bow and pass a line (Space).`, 'info', o.cas.name); }
  sfx.click();
}
function casAdd(c) { Object.assign(c, { kind: 'cas', W: c.B, ang: c.psi, r: Math.hypot(c.L, c.B) / 2 }); if (!ALLOBST.includes(c)) ALLOBST.push(c); }
function casRemove(c) { ALLOBST = ALLOBST.filter(o => o !== c); }
function jobGroup(o) { return o && o.gid ? (G.aboard.find(g => g.id === o.gid) || null) : null; }
function jobQueued(o) { if (!o || !o.gid) return null; for (const id in G.docks) { const g = G.docks[id].queue.find(x => x.id === o.gid); if (g) return g; } return null; }
function jobCancelBlock() { const o = G.jobs && G.jobs.active; if (!o) return null; const g = jobGroup(o); return g ? 'Get them ashore first' : null; }
function endJob(o, msg, kind) {
  const J = G.jobs; if (J.active !== o) return;
  for (const id in G.docks) G.docks[id].queue = G.docks[id].queue.filter(g => g.job !== o.id);
  if (o.cas) casRemove(o.cas);
  J.active = null; if (G.navTarget === 'job') G.navTarget = null;
  V.routeKey = '';
  if (msg) radio(msg, kind || 'info', 'Jobs board');
}
function cancelJob(reason) {
  const o = G.jobs && G.jobs.active; if (!o) return;
  if (!reason && jobCancelBlock()) { radio(`${jobCancelBlock()}.`, 'warn', 'Jobs board'); return; }
  G.rep = clamp(G.rep - .15, 0, 5);
  endJob(o, reason || `Job handed back: ${o.title}. Harbour Control will find someone else.`, 'warn');
}
// pay out a finished job; k is how well it went (0.4-1.2)
function payJob(o, k, note) {
  const pay = Math.round(o.pay * clamp(k, .3, 1.25)), xp = o.xp * clamp(k, .5, 1.2) * (isFog() || isRough() ? 1.4 : 1);
  G.money += pay; G.stats.jobs = (G.stats.jobs || 0) + pay; G.life.earned += pay; G.life.jobs = (G.life.jobs || 0) + 1;
  G.jobs.done++; G.jobs.n[o.kind] = (G.jobs.n[o.kind] || 0) + 1;
  G.rep = clamp(G.rep + .05, 0, 5);
  radio(`${JOB_KINDS[o.kind].name} done: ${money(pay)}${note ? ` (${note})` : ''}. +${Math.round(xp)} XP.`, 'good', 'Jobs board');
  addXP(xp); sfx.ding();
  endJob(o);
}
const timeK = (o, full, floor) => { const ratio = (G.clock - o.t0) / o.est; return ratio <= full ? 1 : Math.max(floor, 1 - (ratio - full) / (full * 1.2) * (1 - floor)); };
// a job group got off at its dock (called from deliver)
function jobDeliver(g) {
  const o = G.jobs.active; if (!o || o.id !== g.job) return;
  if (o.kind === 'doctor') { const k = timeK(o, 1.15, .45); payJob(o, k, k >= 1 ? 'in good time' : `${Math.round((1 - k) * 100)}% off for the delay`); }
  else if (o.kind === 'patient') { const k = timeK(o, 1.5, .6) * (.5 + .5 * g.comfort / 100); payJob(o, k, `ride comfort ${Math.round(g.comfort)}%`); }
  else if (o.kind === 'ctvBack') { const k = timeK(o, 1.4, .6) * (o.slips ? Math.max(.75, 1 - .06 * o.slips) : 1.1); payJob(o, k, o.slips ? `${o.slips} slip${o.slips > 1 ? 's' : ''} at the landing` : 'clean transfer bonus'); }
}
// the course to steer for the job, as a pseudo-dock nextDest() can return
function jobTarget() {
  const o = G.jobs && G.jobs.active; if (!o) return null;
  const dockT = id => ({ id, p: PIER_BY_DOCK[id], d: Math.hypot(PIER_BY_DOCK[id].x - V.x, PIER_BY_DOCK[id].y - V.y), job: true });
  const g = jobGroup(o);
  if (o.kind === 'doctor' || o.kind === 'patient') return g ? dockT(o.dest) : jobQueued(o) ? dockT(o.from) : null;
  if (o.kind === 'ctvOut' && o.stage === 'pickup') return g ? null : dockT(o.port);
  if (o.kind === 'ctvBack' && o.stage === 'carry') return dockT(o.port);
  if (o.kind.startsWith('ctv')) {
    const t = TURBINES[o.tb], L = landingOf(t, o.side || leeSide());
    return { id: `job${o.id}tb`, name: `${t.name} landing`, p: { x: L.x, y: L.y, tip: { x: L.x, y: L.y }, out: { x: L.nx, y: L.ny } }, d: Math.hypot(L.x - V.x, L.y - V.y), job: true };
  }
  if (o.kind === 'tow') {
    const c = o.cas;
    if (c.towed) return dockT(o.dest);
    const bx = c.x + Math.cos(c.psi) * c.L / 2, by = c.y + Math.sin(c.psi) * c.L / 2;
    return { id: `job${o.id}cas`, name: `the ${c.name}`, p: { x: c.x, y: c.y, tip: { x: bx, y: by }, out: { x: Math.cos(c.psi), y: Math.sin(c.psi) } }, d: Math.hypot(c.x - V.x, c.y - V.y), job: true };
  }
  return null;
}
const destName = dst => dst ? dst.name || (DOCKS[dst.id] ? DOCKS[dst.id].name : '') : '';

/* ---------- the jobs tick ---------- */
function jobsTick(dt) {
  jobsInit();
  const J = G.jobs;
  J.offers = J.offers.filter(o => G.clock < o.exp);
  const h = hourNow();
  if (G.tutDone && licRank() >= 1) {
    J.t -= dt;
    if (J.t <= 0) {
      J.t = rand(110, 210) * (J.offers.length ? 1.4 : 1);
      if (J.offers.length < 2 && h >= 6.5 && h < 21.5) { const o = makeOffer(); if (o) { J.offers.push(o); radio(`New on the jobs board: ${o.title}, ${money(o.pay)}.`, 'info', 'Jobs board'); } }
    }
  }
  const o = J.active; if (!o) return;
  // a job nobody picked up in time goes to someone else
  if (G.clock - o.t0 > o.limit && !jobGroup(o) && !(o.cas && o.cas.towed) && !(o.kind === 'ctvOut' && o.stage !== 'pickup')) { G.rep = clamp(G.rep - .1, 0, 5); endJob(o, `Too slow: Harbour Control gave "${o.title}" to another boat.`, 'bad'); return; }
  if ((o.kind === 'doctor' || o.kind === 'patient') && !jobGroup(o) && !jobQueued(o)) { endJob(o); return; }
  if (o.kind === 'ctvOut' && o.stage === 'pickup' && jobGroup(o) && !jobGroup(o).boarding) { o.stage = 'reach'; o.side = leeSide(); o.left = jobGroup(o).size; radio(`All aboard for ${TURBINES[o.tb].name}. The ${o.side > 0 ? 'south' : 'north'} landing is in the lee.`, 'info', 'Gannet Bank'); }
  if (o.kind.startsWith('ctv') && (o.stage === 'reach' || o.stage === 'transfer')) ctvTick(o, dt);
  if (o.kind === 'tow') towTick(o, dt);
}

/* ---------- crew transfer: pushing on at a turbine ---------- */
function ctvState(o) {
  const t = TURBINES[o.tb], L = landingOf(t, o.side || leeSide());
  const c = Math.cos(V.psi), s = Math.sin(V.psi), bx = V.x + c * S.L / 2, by = V.y + s * S.L / 2;
  const gap = (bx - L.x) * L.nx + (by - L.y) * L.ny, lat = -(bx - L.x) * L.ny + (by - L.y) * L.nx;
  const head = Math.abs(wrapPi(V.psi - Math.atan2(-L.ny, -L.nx)));
  const vbx = V.vx - V.r * (by - V.y), vby = V.vy + V.r * (bx - V.x), slip = Math.abs(-vbx * L.ny + vby * L.nx);
  const pushing = V.eng.every(e => e.on && e.gear === 1) && V.levers.every(l => l >= .1);
  const near = gap < 4 && Math.abs(lat) < 3;
  const on = gap < .9 && Math.abs(lat) < 1.5 && head < 15 * DEG && slip < .3 && pushing;
  return { t, L, gap, lat, head, slip, pushing, near, on, d: Math.hypot(bx - L.x, by - L.y) };
}
const CTV_STEP = 2.6; // seconds of steady contact for one person to cross
function ctvTick(o, dt) {
  const st = ctvState(o); o.st = st;
  if (isRough()) { if (st.near && G.clock - (o.roughT || -99) > 15) { o.roughT = G.clock; radio('Transfers stood down: too rough to put anyone on the ladder. Wait for the wind to ease.', 'warn', 'Gannet Bank'); } o.push = 0; return; }
  if (st.near && o.stage === 'reach') o.stage = 'transfer';
  if (!st.near && o.stage === 'transfer' && st.d > 25) o.stage = 'reach';
  o.grace = st.on ? .35 : Math.max(0, (o.grace || 0) - dt);
  if (st.on || o.grace > 0) {
    if (st.on) o.push = (o.push || 0) + dt;
    if (o.push >= CTV_STEP) {
      o.push = 0; sfx.step();
      if (o.kind === 'ctvOut') {
        const g = jobGroup(o); if (g) { g.size--; o.left = g.size; if (g.size <= 0) { G.aboard = G.aboard.filter(x => x !== g); const k = timeK(o, 1.3, .6) * (o.slips ? Math.max(.75, 1 - .06 * o.slips) : 1.1); payJob(o, k, o.slips ? `${o.slips} slip${o.slips > 1 ? 's' : ''} at the landing` : 'clean transfer bonus'); return; } }
      } else {
        if (seatsFree() < 1) { radio('No seats free for them.', 'warn', 'Deckhand'); return; }
        let g = jobGroup(o);
        if (!g) { g = { id: G.nextId++, type: 'tech', size: 0, from: 'job', dest: o.port, each: 0, born: G.clock, patience: 1e9, comfort: 100, n: 0, boardedAt: G.clock, boarding: false, expected: o.est, job: o.id }; G.aboard.push(g); o.gid = g.id; }
        g.size++; g.n = g.size; o.left--;
        if (o.left <= 0) { o.stage = 'carry'; radio(`All ${o.n} aboard. Back to ${DOCKS[o.port].name}.`, 'good', 'Gannet Bank'); V.routeKey = ''; }
      }
    }
  } else if ((o.push || 0) > .6) {
    o.push = 0; o.slips = (o.slips || 0) + 1;
    if (G.clock - (o.slipT || -99) > 4) { o.slipT = G.clock; radio('Bow slipped off the landing! Push on square and hold her there.', 'warn', 'Deckhand'); }
  } else o.push = 0;
}

/* ---------- towing ---------- */
// Casualty hull resistance rises steeply past her hull speed; the towline is stiff nylon that parts if it's snatched
// taut or overloaded. Forces in newtons, masses in kg.
function casDrag(c, u) { const uh = 1.34 * Math.sqrt(c.L * 3.28) / KN, x = Math.max(0, Math.abs(u) / uh - .8); return 170 * Math.pow(c.tons, 2 / 3) * u * u * (1 + 9 * x * x) + 60 * c.tons * Math.abs(u); }
const casBreak = c => 2400 * (c.tons + 1.4);
function towPhys(h) {
  const o = G.jobs && G.jobs.active; if (!o || o.kind !== 'tow') return;
  const c = o.cas, mc = c.tons * 1000, mp = S.H.tons * 1000;
  const cc = Math.cos(c.psi), cs = Math.sin(c.psi);
  if (!c.towed) { // riding to her anchor: she swings head to wind and stays put
    c.vx = c.vy = 0; c.w = 0; const want = Math.atan2(-ENV.wy, -ENV.wx); if (ENV.ws > .5) c.psi = wrapPi(c.psi + wrapPi(want - c.psi) * h * .05); c.ang = c.psi;
    return;
  }
  const pc = Math.cos(V.psi), ps = Math.sin(V.psi);
  const sx = V.x - pc * S.L / 2, sy = V.y - ps * S.L / 2, bx = c.x + cc * c.L / 2, by = c.y + cs * c.L / 2;
  const dx = bx - sx, dy = by - sy, d = Math.hypot(dx, dy) || .01, ux = dx / d, uy = dy / d;
  const svx = V.vx - V.r * (sy - V.y), svy = V.vy + V.r * (sx - V.x), bvx = c.vx - c.w * (by - c.y), bvy = c.vy + c.w * (bx - c.x);
  const vrel = (bvx - svx) * ux + (bvy - svy) * uy, me = 1 / (1 / mc + 1 / mp);
  const brk = casBreak(c), K = Math.pow(brk / 1.8, 2) / me; // snatching it taut at more than ~1.8 m/s (3.5 kn) parts it
  let T = 0; if (d > c.line) T = Math.max(0, K * (d - c.line) + 2 * Math.sqrt(K * me) * .25 * vrel);
  if (T > 0 && c.line < (c.lineT || c.line)) c.line = Math.min(c.lineT, c.line + h * 1.2);
  c.strain = T / brk; c.peak = Math.max(c.peak || 0, c.strain);
  if (T > brk) { c.towed = false; c.breaks++; c.strain = 0; o.stage = 'reach'; c.vx *= .5; c.vy *= .5; radio(`The towline parted! The ${c.name} is adrift: get back alongside her bow and pass another line (Space). Easy on the throttle this time.`, 'bad', 'Deckhand'); sfx.thud(.6); V.routeKey = ''; return; }
  // the pull on us, at our stern
  V.vx += T * ux / mp * h; V.vy += T * uy / mp * h;
  V.r += ((sx - V.x) * T * uy - (sy - V.y) * T * ux) / mp * S.invI * h;
  // the casualty: towline at her bow, her own hull drag, a keel that resists going sideways
  const u = c.vx * cc + c.vy * cs, v = -c.vx * cs + c.vy * cc;
  const Fu = -Math.sign(u) * casDrag(c, u), Fv = -(400 * c.tons * v + 900 * c.tons * v * Math.abs(v));
  const fx = Fu * cc - Fv * cs - T * ux, fy = Fu * cs + Fv * cc - T * uy;
  c.vx += fx / mc * h; c.vy += fy / mc * h;
  const Ic = mc * c.L * c.L / 10, tq = (bx - c.x) * (-T * uy) - (by - c.y) * (-T * ux);
  c.w += (tq / Ic - c.w * (1.2 + Math.abs(u) * .3)) * h; // (w: her rate of turn; r is her size, for collisions)
  c.x += c.vx * h; c.y += c.vy * h; c.psi = wrapPi(c.psi + c.w * h); c.ang = c.psi;
  casCollide(c, h);
}
// keep the casualty out of the scenery and out of our boat
function casCollide(c, h) {
  const cc = Math.cos(c.psi), cs = Math.sin(c.psi);
  let hard = 0;
  for (const k of [c.L / 2, 0, -c.L / 2]) {
    const px = c.x + cc * k, py = c.y + cs * k;
    for (const l of LAND) {
      if (px < l.bb.x0 || px > l.bb.x1 || py < l.bb.y0 || py > l.bb.y1 || !pip(px, py, l.pts)) continue;
      const q = nearPoly(px, py, l.pts); if (q.d < 1e-6) continue;
      const nx = (q.x - px) / q.d, ny = (q.y - py) / q.d, vn = c.vx * nx + c.vy * ny;
      c.x += nx * (q.d + .05); c.y += ny * (q.d + .05); if (vn < 0) { hard = Math.max(hard, -vn); c.vx -= 1.3 * vn * nx; c.vy -= 1.3 * vn * ny; }
    }
    for (const ob of OBST) {
      if (Math.abs(px - ob.x) > ob.r || Math.abs(py - ob.y) > ob.r) continue;
      const q = ptInObb(px, py, ob); if (!q) continue;
      const vn = c.vx * q.nx + c.vy * q.ny; c.x += q.nx * (q.d + .05); c.y += q.ny * (q.d + .05);
      if (vn < 0) { hard = Math.max(hard, -vn); c.vx -= 1.3 * vn * q.nx; c.vy -= 1.3 * vn * q.ny; }
    }
  }
  // against us: share the shove by mass
  const me = { x: V.x, y: V.y, L: S.L, W: S.B, ang: V.psi }, mine = { x: c.x, y: c.y, L: c.L, W: c.B, ang: c.psi };
  if (Math.hypot(c.x - V.x, c.y - V.y) < (S.L + c.L) / 2 + 2) {
    const share = S.H.tons / (S.H.tons + c.tons);
    const push = (nx, ny, dep) => { c.x += nx * dep * share; c.y += ny * dep * share; const vn = (c.vx - V.vx) * nx + (c.vy - V.vy) * ny; if (vn < 0) { hard = Math.max(hard, -vn); const j = -1.3 * vn * share; c.vx += j * nx; c.vy += j * ny; } };
    for (const k of obbCorners(mine)) { const q = ptInObb(k[0], k[1], me); if (q) push(q.nx, q.ny, q.d); }
    for (const k of obbCorners(me)) { const q = ptInObb(k[0], k[1], mine); if (q) push(-q.nx, -q.ny, q.d); }
  }
  if (hard > .7 && G.clock - (c.hitT || -99) > 2) { c.hitT = G.clock; c.dmg += (hard - .5) * 6; radio(`The ${c.name} has hit something at ${(hard * KN).toFixed(1)} kn. Her owner won't be pleased.`, 'warn', c.name); }
}
function towLines() {
  const o = G.jobs && G.jobs.active; if (!o || o.kind !== 'tow') return false;
  const c = o.cas, pc = Math.cos(V.psi), ps = Math.sin(V.psi);
  const sx = V.x - pc * S.L / 2, sy = V.y - ps * S.L / 2, bx = c.x + Math.cos(c.psi) * c.L / 2, by = c.y + Math.sin(c.psi) * c.L / 2;
  const d = Math.hypot(bx - sx, by - sy), rel = Math.hypot(V.vx - c.vx, V.vy - c.vy);
  if (c.towed) {
    if (Math.hypot(V.vx, V.vy) > .6) { radio('Slow down before you slip the tow.', 'warn', 'Deckhand'); return true; }
    c.towed = false; o.stage = 'reach'; radio(`Tow slipped. The ${c.name} drops her anchor again.`, 'info', 'Deckhand'); sfx.rope(); V.routeKey = ''; return true;
  }
  if (d > 60) return false;
  const reach = Math.max(9, S.L * .5);
  if (d > reach) { radio(`Closer: bring your stern within ${Math.round(reach)} m of her bow. You're ${Math.round(d)} m off.`, 'info', 'Deckhand'); return true; }
  if (rel > 1) { radio('Too fast to pass a line. Hold her still near the bow.', 'warn', 'Deckhand'); return true; }
  c.towed = true; c.lineT = Math.max(14, Math.min(26, 12 + S.L * .6)); c.line = Math.min(c.lineT, Math.max(8, d + 4)); c.peak = 0; // a short line first; the deckhand pays out the rest once she's moving o.stage = 'tow'; if (!o.tTow) o.tTow = G.clock;
  sfx.rope(); V.routeKey = '';
  radio(`Towline fast and her anchor's up. Take up the slack gently, then tow her to ${DOCKS[o.dest].name}. Keep under ${Math.round(towLimitKn(c))} knots.`, 'good', 'Deckhand');
  return true;
}
const towLimitKn = c => 1.34 * Math.sqrt(c.L * 3.28) * .85;
function towTick(o, dt) {
  const c = o.cas; if (!c.towed) return;
  if (c.strain > .75 && G.clock - (c.warnT || -99) > 5) { c.warnT = G.clock; radio(`Easy! The towline's at ${Math.round(c.strain * 100)}% of its breaking strain.`, 'warn', 'Deckhand'); }
  const a = approachPoint(PIER_BY_DOCK[o.dest]);
  if (Math.hypot(c.x - a.x, c.y - a.y) < 45 && Math.hypot(c.vx, c.vy) < 1.2) {
    const k = timeK(o, 1.35, .6) * Math.max(.4, 1 - .15 * c.breaks - Math.min(.4, c.dmg * .05));
    const parts = [c.breaks ? `${c.breaks} parted line${c.breaks > 1 ? 's' : ''}` : '', c.dmg > .5 ? 'damage to her' : ''].filter(Boolean);
    radio(`${DOCKS[o.dest].yard ? "The yard's" : 'The marina'} launch takes the ${c.name} from here.`, 'info', DOCKS[o.dest].name);
    payJob(o, k, parts.length ? parts.join(', ') : 'a clean tow');
  }
}
