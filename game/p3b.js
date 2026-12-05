/* =====================================================================
   Drawing for the wind farm, the tow, crew transfers and fog. Loaded after p3.js.
   ===================================================================== */
const TB_YELLOW = '#E9C232', TB_EDGE = '#9C7F16';
const rotorSpin = () => clamp((ENV.ws - 2.5) / 9, 0, 1) * 1.55; // rad/s: still below cut-in, about 15 rpm at rated wind
// the shadow and the base: drawn with the water and boats
function drawTurbineBases(vb) {
  const o = G.jobs && G.jobs.active, z = cam.zoom;
  for (const t of TURBINES) {
    if (!inVB(t.x, t.y, 120, vb)) continue;
    // a 100 m tower throws a long thin shadow
    ctx.save(); ctx.globalAlpha = .13; ctx.strokeStyle = '#0B2533'; ctx.lineCap = 'round';
    ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.x + SHADOW.x * 62, t.y + SHADOW.y * 62); ctx.stroke();
    ctx.lineWidth = 1.4; const hx = t.x + SHADOW.x * 66, hy = t.y + SHADOW.y * 66, ax = -Math.sin(ENV.wdir), ay = Math.cos(ENV.wdir);
    for (let b = 0; b < 3; b++) { const th = RT * rotorSpin() + t.ph + b * TAU / 3, l = 46 * Math.sin(th), m = 46 * Math.cos(th) * .3; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + ax * l - Math.cos(ENV.wdir) * m, hy + ay * l - Math.sin(ENV.wdir) * m); ctx.stroke(); }
    ctx.restore();
    // foam where the swell hits the monopile
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(t.x, t.y, t.W * .8 + Math.sin(RT * 1.3 + t.ph) * .4, 0, TAU); ctx.fill();
    // transition piece with a railed platform
    ctx.fillStyle = TB_YELLOW; ctx.strokeStyle = TB_EDGE; ctx.lineWidth = .35;
    ctx.fillRect(t.x - t.W / 2, t.y - t.W / 2, t.W, t.W); ctx.strokeRect(t.x - t.W / 2, t.y - t.W / 2, t.W, t.W);
    ctx.strokeStyle = 'rgba(80,70,30,.6)'; ctx.lineWidth = .15; ctx.strokeRect(t.x - t.W / 2 + .5, t.y - t.W / 2 + .5, t.W - 1, t.W - 1);
    // boat landings on the north and south faces: two black rubber tubes and a ladder between them
    for (const side of [-1, 1]) {
      const L = landingOf(t, side), mine = o && o.kind && o.kind.startsWith('ctv') && o.tb === t.id && (o.side || leeSide()) === side;
      if (mine) { ctx.strokeStyle = COL.magenta; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(L.x + L.nx * .6, L.y + L.ny * .6, 3 + Math.sin(RT * 4) * .5, 0, TAU); ctx.stroke(); }
      ctx.fillStyle = '#1C2226'; for (const k of [-.8, .8]) { ctx.beginPath(); ctx.arc(L.x + L.nx * .45 + k, L.y + L.ny * .45, .28, 0, TAU); ctx.fill(); }
      ctx.strokeStyle = '#59615F'; ctx.lineWidth = .1; for (let k = -.5; k <= .5; k += .25) { ctx.beginPath(); ctx.moveTo(L.x + k - .1, L.y + L.ny * .25); ctx.lineTo(L.x + k + .1, L.y + L.ny * .25); ctx.stroke(); }
    }
    // technicians waiting on the platform for a pickup
    if (o && o.kind === 'ctvBack' && o.tb === t.id && o.left > 0) {
      const sd = o.side || leeSide();
      for (let i = 0; i < o.left; i++) { const px = t.x - 2.2 + (i % 5) * 1.1, py = t.y + sd * (1.8 - Math.floor(i / 5) * 1.1); ctx.fillStyle = '#F07A1E'; ctx.beginPath(); ctx.arc(px, py, .38, 0, TAU); ctx.fill(); ctx.fillStyle = '#F4F1E6'; ctx.beginPath(); ctx.arc(px, py, .2, 0, TAU); ctx.fill(); }
    }
    // the tower
    const g = ctx.createRadialGradient(t.x - .8, t.y - .8, .3, t.x, t.y, 2.6);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#C9CED0');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(t.x, t.y, 2.4, 0, TAU); ctx.fill();
  }
}
// nacelle and blades, high above everything: drawn last
function drawTurbineRotors(vb) {
  const dirx = Math.cos(ENV.wdir), diry = Math.sin(ENV.wdir), ax = -diry, ay = dirx, spin = rotorSpin();
  for (const t of TURBINES) {
    if (!inVB(t.x, t.y, 60, vb)) continue;
    // the nacelle faces into the wind, the rotor on its upwind end
    const hx = t.x - dirx * 4.5, hy = t.y - diry * 4.5;
    ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(Math.atan2(-diry, -dirx));
    ctx.fillStyle = '#EEF0EE'; ctx.strokeStyle = 'rgba(60,70,75,.5)'; ctx.lineWidth = .15;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-3, -1.7, 8.6, 3.4, 1.2) : ctx.rect(-3, -1.7, 8.6, 3.4); ctx.fill(); ctx.stroke();
    ctx.restore();
    // the rotor disc, seen a little from the side so it reads as a turning rotor: blades sweep a narrow ellipse
    const RB = 46, sq = .3, tipOf = th => [hx + ax * RB * Math.sin(th) - dirx * RB * Math.cos(th) * sq, hy + ay * RB * Math.sin(th) - diry * RB * Math.cos(th) * sq];
    if (spin > .6) { ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(hx, hy, RB, RB * sq, Math.atan2(ay, ax), 0, TAU); ctx.stroke(); }
    for (let b = 0; b < 3; b++) {
      const th = RT * spin + t.ph + b * TAU / 3, [tx, ty] = tipOf(th), dx = tx - hx, dy = ty - hy, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      const w0 = 1.6, w1 = .35;
      ctx.fillStyle = 'rgba(20,35,40,.18)'; ctx.beginPath(); ctx.moveTo(hx + nx * w0 + 1.5, hy + ny * w0 + 2); ctx.lineTo(tx + nx * w1 + 1.5, ty + ny * w1 + 2); ctx.lineTo(tx - nx * w1 + 1.5, ty - ny * w1 + 2); ctx.lineTo(hx - nx * w0 + 1.5, hy - ny * w0 + 2); ctx.fill();
      ctx.fillStyle = '#F4F6F3'; ctx.strokeStyle = 'rgba(70,80,85,.45)'; ctx.lineWidth = .15;
      ctx.beginPath(); ctx.moveTo(hx + nx * w0, hy + ny * w0); ctx.quadraticCurveTo(hx + dx * .3 + nx * w0 * 1.1, hy + dy * .3 + ny * w0 * 1.1, tx + nx * w1, ty + ny * w1); ctx.lineTo(tx - nx * w1, ty - ny * w1); ctx.lineTo(hx - nx * w0 * .6, hy - ny * w0 * .6); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = 'rgba(70,80,85,.5)'; ctx.lineWidth = .15; ctx.beginPath(); ctx.arc(hx, hy, 1.5, 0, TAU); ctx.fill(); ctx.stroke();
    // aviation light on the nacelle
    if (nightAlpha() > .2 || isFog()) { ctx.fillStyle = `rgba(230,40,30,${.5 + .5 * Math.max(0, Math.sin(RT * 2.2 + t.ph))})`; ctx.beginPath(); ctx.arc(t.x, t.y, .9, 0, TAU); ctx.fill(); }
  }
}
// the boat you're towing (or going to tow), and the line
function drawCasualty(vb) {
  const o = G.jobs && G.jobs.active; if (!o || o.kind !== 'tow') return;
  const c = o.cas, z = cam.zoom;
  if (!inVB(c.x, c.y, c.L + 40, vb)) return;
  if (!c.towed) { // riding to her anchor
    const bx = c.x + Math.cos(c.psi) * c.L / 2, by = c.y + Math.sin(c.psi) * c.L / 2;
    ctx.strokeStyle = 'rgba(20,30,35,.45)'; ctx.lineWidth = .12; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(c.psi) * 10, by + Math.sin(c.psi) * 10); ctx.stroke();
  }
  drawHull(c.x, c.y, c.psi, c.L, c.B, { hull: c.style === 'rib' ? '#5B6469' : BOAT_COLS[c.hue % BOAT_COLS.length], style: c.style, accent: ACCENTS[c.hue % ACCENTS.length] });
  // two black balls, "not under command", and a flashing orange light
  ctx.fillStyle = '#15191C'; for (const k of [-.3, .3]) { ctx.beginPath(); ctx.arc(c.x + Math.cos(c.psi) * (c.L * .1 + k), c.y + Math.sin(c.psi) * (c.L * .1 + k), .32, 0, TAU); ctx.fill(); }
  if (Math.sin(RT * 5) > 0) { ctx.fillStyle = 'rgba(255,150,30,.9)'; ctx.beginPath(); ctx.arc(c.x, c.y, .55, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,150,30,.2)'; ctx.beginPath(); ctx.arc(c.x, c.y, 2.6, 0, TAU); ctx.fill(); }
  if (!c.towed && z < 4) { ctx.strokeStyle = COL.magenta; ctx.lineWidth = 2 / z; ctx.setLineDash([5 / z, 4 / z]); ctx.beginPath(); ctx.arc(c.x, c.y, c.L * .8 + 6, 0, TAU); ctx.stroke(); ctx.setLineDash([]); }
}
function drawTowline() {
  const o = G.jobs && G.jobs.active; if (!o || o.kind !== 'tow' || !o.cas.towed) return;
  const c = o.cas, pc = Math.cos(V.psi), ps = Math.sin(V.psi);
  const sx = V.x - pc * S.L / 2, sy = V.y - ps * S.L / 2, bx = c.x + Math.cos(c.psi) * c.L / 2, by = c.y + Math.sin(c.psi) * c.L / 2;
  const d = Math.hypot(bx - sx, by - sy), slack = Math.max(0, c.line - d), nx = -(by - sy) / (d || 1), ny = (bx - sx) / (d || 1);
  const sag = Math.min(4, Math.sqrt(slack * c.line) * .45) * (1 + .1 * Math.sin(RT * 1.7)); // a slack line lies in a curve on the water
  const mx = (sx + bx) / 2 + nx * sag, my = (sy + by) / 2 + ny * sag;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(10,25,30,.25)'; ctx.lineWidth = .5; ctx.beginPath(); ctx.moveTo(sx + .2, sy + .3); ctx.quadraticCurveTo(mx + .2, my + .3, bx + .2, by + .3); ctx.stroke();
  ctx.strokeStyle = c.strain > .75 ? '#D9472B' : c.strain > .5 ? '#E8A33A' : '#E9DCC0'; ctx.lineWidth = .32;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();
}
// fog: clear water close around you, white beyond. Screen space, after the world and before night.
function drawFog() {
  if (ENV.vis > 2000) return;
  const k = clamp((2000 - ENV.vis) / 1600, 0, 1), [sx, sy] = w2s(V.x, V.y), z = cam.zoom, n = nightAlpha();
  const col = n > .3 ? '38,46,54' : '216,224,228';
  const g = ctx.createRadialGradient(sx, sy, Math.max(10, ENV.vis * .25 * z), sx, sy, Math.max(40, ENV.vis * 1.05 * z));
  g.addColorStop(0, `rgba(${col},${.08 * k})`); g.addColorStop(1, `rgba(${col},${.94 * k})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, view.w, view.h);
}
/* ---------- the chart, the minimap ---------- */
function chartTurbines(g, k) { g.fillStyle = '#B79A24'; for (const t of TURBINES) { const s = Math.max(t.W, 4 / k); g.fillRect(t.x - s / 2, t.y - s / 2, s, s); } }
// on the big chart: the wind farm's name, and where the job is (click it to set a course)
function drawChartJobs(g, P, text) {
  { const [x, y] = P(2190, 1790); text('GANNET BANK WIND FARM', x, y, `600 10px ${F_DISPLAY}`, 'rgba(120,96,20,.85)', 'center'); }
  const o = G.jobs && G.jobs.active; if (!o) return;
  let at = null, label = '';
  if (o.kind === 'tow') { at = o.cas.towed ? null : { x: o.cas.x, y: o.cas.y }; label = `⚓ ${o.cas.name}`; }
  else if (o.kind.startsWith('ctv') && o.stage !== 'pickup' && o.stage !== 'carry') { const t = TURBINES[o.tb]; at = { x: t.x, y: t.y }; label = `⚡ ${t.name}`; }
  if (!at) return;
  const [x, y] = P(at.x, at.y), tgt = nextDest(), isT = tgt && tgt.id && String(tgt.id).startsWith('job');
  g.strokeStyle = isT ? COL.magenta : '#C2471F'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 12 + Math.sin(RT * 4) * 1.5, 0, TAU); g.stroke();
  g.fillStyle = '#C2471F'; g.beginPath(); g.arc(x, y, 4, 0, TAU); g.fill();
  text(label, x + 17, y - 4, `700 12px ${F_DISPLAY}`, '#9C3412');
  text(o.title, x + 17, y + 10, `500 10.5px ${F_MONO}`, 'rgba(34,49,58,.85)');
  CHART_HITS.push({ id: 'job', x, y, r: 18 });
}
function drawMiniJob(g, P, d) {
  const o = G.jobs && G.jobs.active; if (!o) return;
  let at = null;
  if (o.kind === 'tow') at = { x: o.cas.x, y: o.cas.y };
  else if (o.kind.startsWith('ctv') && o.stage !== 'pickup' && o.stage !== 'carry') at = TURBINES[o.tb];
  if (!at) return;
  const [x, y] = P(at.x, at.y);
  g.strokeStyle = '#E2551F'; g.lineWidth = 2 * d; g.beginPath(); g.arc(x, y, (6 + Math.sin(RT * 4) * 1.5) * d, 0, TAU); g.stroke();
}
