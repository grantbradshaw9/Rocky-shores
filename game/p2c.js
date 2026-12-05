/* =====================================================================
   Docking challenges: one boat, one berth, the wind and the clock. Each runs in a throwaway world (G.challenge set):
   no passengers, jobs or traffic, nothing saved. Plus skip-crossing for touch play.
   ===================================================================== */
// wind: ms, rel (relative to the approach: head, tail, cross; or for a pier with a fixed side: on, off), kind, vis
const CHALLENGES = [
  { id: 'c1', name: 'First landing', boat: 'petrel', dock: 'otq', wind: { ms: 2.5, rel: 'cross' }, hour: 9, dist: 130, v0: 2.2, par: 75,
    brief: 'The Petrel, a light breeze and the long pier at Old Town Quay. Come in slowly, take the way off and lay her alongside either side.' },
  { id: 'c2', name: 'Fuel stop', boat: 'petrel', dock: 'fuel', wind: { ms: 6, rel: 'cross' }, hour: 10, dist: 140, v0: 2.5, par: 80,
    brief: 'A fresh breeze across Gullhaven Fuel. Let the wind help you onto the pier on the downwind side, or fight it on the upwind side.' },
  { id: 'c3', name: 'Blown off', boat: 'tern', dock: 'fm', wind: { ms: 8, rel: 'off' }, hour: 11, dist: 150, v0: 2.5, par: 85,
    brief: "Fish Market's berth is on the west face, and the wind is blowing you straight off it. Use the bow thruster to hold her bow in while you get the stern alongside." },
  { id: 'c4', name: 'Guest slip', boat: 'kingfisher', berth: 'tm-A10', wind: { ms: 4.5, rel: 'cross' }, hour: 12, dist: 120, v0: 2.2, par: 120,
    brief: 'Town Marina, slip A10, bows in. The Kingfisher has no bow thruster: a sterndrive, some momentum, and planning ahead. Touch nothing on the way in.' },
  { id: 'c5', name: 'Stern-to', boat: 'tern', berth: 'tm-B5', sternTo: true, wind: { ms: 4, rel: 'head' }, hour: 13, dist: 120, v0: 2.2, par: 150,
    brief: 'Slip B5 in Town Marina, and this time she goes in backwards. Turn her in the fairway, then reverse in with the bow thruster keeping her straight.' },
  { id: 'c6', name: 'Pea soup', boat: 'kingfisher', dock: 'lh', wind: { ms: 3, rel: 'cross', kind: 'fog', vis: 75 }, hour: 8, dist: 160, v0: 2.2, par: 95,
    brief: 'Thick fog at Lighthouse Steps, visibility about 75 m. Follow the course line in, slowly: the pier appears late.' },
  { id: 'c7', name: 'Twin screws', boat: 'cormorant', dock: 'cb', noThr: true, wind: { ms: 6, rel: 'cross' }, hour: 14, dist: 150, v0: 2.5, par: 100,
    brief: 'Chapel Beach in the Cormorant with her thrusters switched off. Walk her in on the engines: one ahead, one astern, and the rudders do the rest.' },
  { id: 'c8', name: 'Gannet crosswind', boat: 'tern', berth: 'gm-C7', wind: { ms: 7, rel: 'cross' }, hour: 15, dist: 120, v0: 2.2, par: 130,
    brief: "Gannet Marina's narrow entrance with a stiff crosswind, then slip C7. Keep enough way on to steer through the gap, then stop her in time." },
  { id: 'c9', name: 'Push on', boat: 'tern', turbine: 0, side: 1, n: 4, wind: { ms: 8, rel: 'turbine', kind: 'breezy' }, hour: 10, dist: 90, v0: 2, par: 85,
    brief: "Turbine GB-1's south landing in a breezy swell. Touch the bow square onto the two black tubes and keep pushing while four technicians step across." },
  { id: 'c10', name: 'Big girl', boat: 'albatross', dock: 'isl', wind: { ms: 10.5, rel: 'cross' }, hour: 16, dist: 180, v0: 2.5, par: 120,
    brief: 'The Albatross, 32 tonnes, and a strong wind across the Island Resort pier. No joystick today: both engines, both thrusters and plenty of patience.' },
  { id: 'c11', name: 'Town T-head', boat: 'cormorant', berth: 'tm-T1', wind: { ms: 6.5, rel: 'cross' }, hour: 17, dist: 120, v0: 2.2, par: 140,
    brief: "The T-head berth in Town Marina, between two moored boats, in a fresh crosswind. There's room, but not much." },
  { id: 'c12', name: 'Gannet by night', boat: 'albatross', berth: 'gm-T1', wind: { ms: 8.5, rel: 'cross' }, hour: 21.6, dist: 140, v0: 2.2, par: 170,
    brief: "The hardest one: the Albatross through Gannet Marina's narrow entrance at night, in a fresh breeze, onto the T-head." },
];
const CHAL_BY_ID = Object.fromEntries(CHALLENGES.map(c => [c.id, c]));
const chalMarina = def => def.berth ? def.berth.split('-')[0] : null;

// build the challenge's world: a fresh game state with nobody about, the boat under way off the target
function challengeWorld(def) {
  newGame();
  Object.assign(G, { tutDone: true, tut: 99, money: 0, day: 3, time: def.hour * 3600, lic: { xp: 9000 }, jobs: { offers: [], active: null, t: 1e9, done: 0, n: {} }, bookings: [], navTarget: null, mb: {} });
  G.flags.yardHint = 1;
  G.boat = newBoat(def.boat);
  for (const id in G.docks) G.docks[id].queue = [];
  const W = def.wind;
  G.weather = { base: W.ms, dir: 0, seed: 4, kind: W.kind || (W.ms >= 9.5 ? 'breezy' : 'fair'), fogVis: W.vis || 100, fogTo: 30, galeFrom: 0, galeTo: 30, galePeak: W.ms };
  S = spec(G.boat);
  // where she starts, and which way the wind blows
  let sx, sy, psi, wdir;
  if (def.turbine != null) {
    const L = landingOf(TURBINES[def.turbine], def.side);
    sx = L.x + L.nx * (S.L / 2 + def.dist); sy = L.y + L.ny * (S.L / 2 + def.dist); psi = Math.atan2(-L.ny, -L.nx);
    wdir = Math.atan2(L.ny, L.nx); // blowing towards the lee side, so the landing is in the lee
  } else {
    const P = PIER_BY_DOCK[chalMarina(def) || def.dock], a = approachPoint(P), out = Math.atan2(P.out.y, P.out.x);
    sx = a.x + P.out.x * def.dist; sy = a.y + P.out.y * def.dist; psi = Math.atan2(-P.out.y, -P.out.x);
    const side = P.tieSide || 1, n = Math.atan2(Math.cos(P.ang) * side, -Math.sin(P.ang) * side);
    wdir = { head: out, tail: out + Math.PI, cross: out + Math.PI / 2, off: n, on: n + Math.PI }[W.rel] ?? out;
  }
  G.weather.dir = wdir;
  G.pos = { x: sx, y: sy, psi, vx: Math.cos(psi) * def.v0, vy: Math.sin(psi) * def.v0 };
  G.engOn = Array(HULLS[def.boat].engines).fill(true); G.thrPwr = true; G.levers = Array(HULLS[def.boat].engines).fill(0);
  if (def.berth) { G.mb[chalMarina(def)] = def.berth; G.navTarget = chalMarina(def); } else if (def.dock) G.navTarget = def.dock;
  G.challenge = { id: def.id, t0: 0, touches: 0, lastImp: -1, lastHitT: -9, done: null, push: 0, crossed: 0, slips: 0, wrongT: -99 };
  applyState({ G });
  AIB.length = 0; ALLOBST = OBST.slice(); // the harbour to yourself
  if (def.noThr) { S.bowF = 0; S.sternF = 0; }
  G.boat.fuel = S.fuelCap; V.thr.pwr = true;
  V.eng.forEach(e => { e.on = true; e.rpm = S.idle; e.temp = 70; });
  updateEnv(); V.routeKey = ''; routeTick(0, true);
  G.challenge.t0 = G.clock;
}
// watch for the finish: made fast at the right berth, or every technician across at the turbine
function challengeTick(dt) {
  const C = G.challenge, def = CHAL_BY_ID[C.id]; if (!def || C.done) return;
  if (V.lastImpact !== C.lastImp) { // a touch is anything harder than a kiss; a long scrape counts once
    const b = V.berth, atTarget = def.turbine != null ? C.st && C.st.near && V.lastImpactSpeed < .8 // pushing on is the point; ramming it isn't
      : b && b.gap < 2.5 && (def.berth ? b.p.id === def.berth : b.p.dock === def.dock); // the landing itself is graded on its own
    if (V.lastImpactSpeed >= .35 && G.clock - C.lastHitT > 1.5 && !V.tied && !atTarget) C.touches++;
    C.lastHitT = G.clock; C.lastImp = V.lastImpact;
  }
  const time = G.clock - C.t0;
  if (def.turbine != null) {
    const st = ctvState({ tb: def.turbine, side: def.side }); C.st = st;
    C.grace = st.on ? .35 : Math.max(0, (C.grace || 0) - dt);
    if (st.on || C.grace > 0) {
      if (st.on) C.push += dt;
      if (C.push >= CTV_STEP) { C.push = 0; C.crossed++; sfx.step(); if (C.crossed >= def.n) finishChallenge({ grade: C.slips === 0 ? 'Textbook' : C.slips <= 2 ? 'Clean' : 'Rough', time, touches: C.touches, slips: C.slips }); }
    } else if (C.push > .6) { C.push = 0; C.slips++; radio('Bow slipped off the landing! Push on square and hold her there.', 'warn', 'Deckhand'); }
    else C.push = 0;
    return;
  }
  if (!V.tied || !V.landing || V.landing.at < C.t0) return;
  const right = def.berth ? V.tied.pier.id === def.berth : V.tied.pier.dock === def.dock;
  if (!right) { if (G.clock - C.wrongT > 20) { C.wrongT = G.clock; radio("That's not the berth for this challenge. Cast off and try again.", 'warn', 'Harbourmaster'); } return; }
  if (def.sternTo && !(V.marina && V.marina.sternTo)) { if (G.clock - C.wrongT > 20) { C.wrongT = G.clock; radio('Bows in: this one has to go in stern first. Cast off and try again.', 'warn', 'Harbourmaster'); } return; }
  finishChallenge({ grade: V.landing.grade, time: V.landing.at - C.t0, touches: C.touches, marinaClean: V.marina ? V.marina.clean : true, landing: V.landing });
}
function finishChallenge(r) {
  const C = G.challenge, def = CHAL_BY_ID[C.id];
  r.medal = chalMedal(def, r); C.done = r; sfx.ding();
}
// gold: textbook, untouched, inside par; silver: clean, at most one touch, within 1.6x par; bronze: done
function chalMedal(def, r) {
  if (r.grade === 'Textbook' && r.touches === 0 && r.marinaClean !== false && r.time <= def.par) return 3;
  if (r.grade !== 'Rough' && r.touches <= 1 && r.time <= def.par * 1.6) return 2;
  return 1;
}
function chalMissed(def, r) { // what stood between this run and the next medal up
  const out = [];
  if (r.grade !== 'Textbook') out.push(def.turbine != null ? `${r.slips} slip${r.slips === 1 ? '' : 's'} at the landing (gold needs none)` : `a ${r.grade.toLowerCase()} landing (gold needs textbook)`);
  if (r.touches) out.push(`${r.touches} touch${r.touches > 1 ? 'es' : ''} on the way in`);
  if (r.marinaClean === false) out.push('you touched something inside the marina');
  if (r.time > def.par) out.push(`${Math.round(r.time)} s against a par of ${def.par} s`);
  return out;
}

/* ---------- skip crossing (touch play) ---------- */
// the route autopilot sails the crossing at many times normal speed: time, fuel, comfort and traffic all happen for
// real. You still leave the berth and dock her yourself.
function skipCan() {
  if (G.challenge || V.tied || V.ap.mode === 'nav') return null;
  const o = G.jobs && G.jobs.active; if (o && o.cas && o.cas.towed) return null;
  const dst = nextDest(); if (!dst || !V.route) return null;
  if (marinaAt(V.x, V.y, -4)) return null;
  if (routeLen(V.route) < S.L + 220) return null;
  return dst;
}
function skipStart() {
  const dst = skipCan(); if (!dst) return false;
  if (V.joy) joyOff();
  V.ap.skip = true; navEngage();
  if (V.ap.mode !== 'nav') { V.ap.skip = false; return false; }
  V.ap.skipFrom = G.clock; V.ap.skipTo = destName(dst);
  return true;
}
