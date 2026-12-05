/* =====================================================================
   UI for weather, the licence and the jobs board, plus controller support.
   Loaded before p4.js (which boots the game as it loads), so nothing at the top level here may touch p4's
   constants; functions are hoisted and only run once the game is going.
   ===================================================================== */
// a key hint that becomes a controller button when you're playing on a pad
const kh = (key, pad, tch) => `<span class="kk">${key}</span><span class="pk">${pad}</span>${tch != null ? `<span class="tc">${tch}</span>` : ''}`; // keyboard, controller, touch
const gDest = g => g.destName || (DOCKS[g.dest] ? DOCKS[g.dest].name : '—');
const gPt = g => { if (PIER_BY_DOCK[g.dest]) return PIER_BY_DOCK[g.dest]; const o = G.jobs && G.jobs.active; return o && o.tb != null ? TURBINES[o.tb] : V; };

/* ---------- top bar: weather and licence ---------- */
function renderStatus() {
  const wl = document.getElementById('wxLbl'); if (!wl) return;
  const kn = ENV.ws * KN, k = ENV.kind;
  let t = WX_NAMES[k] || 'Fair', sub = `${cardinal(compassDeg(ENV.wdir + Math.PI))} ${Math.round(kn)} kn`;
  if (isFog()) { t = 'Fog'; sub = `vis ${Math.round(ENV.vis / 10) * 10} m`; }
  else if (k === 'fog') { t = 'Fog cleared'; }
  else if (isRough()) t = beaufort(kn) >= 7 ? 'Near gale' : 'Strong wind';
  else if (k === 'gale') t = 'Gale due';
  wl.textContent = t; document.getElementById('wxSub').textContent = sub;
  wl.parentElement.classList.toggle('bad', isFog() || isRough());
  const wp = wxPremium(); wl.parentElement.title = (wp ? `+${Math.round(wp.k * 100)}% on fares for ${wp.why}. ` : '') + forecastText(G.weather);
  if (!G.lic) return;
  const p = licProgress(), ll = document.getElementById('licLbl');
  ll.textContent = RANKS[p.r].name; document.getElementById('licBar').style.width = Math.round(p.frac * 100) + '%';
  ll.parentElement.title = p.next ? `${G.lic.xp} XP. ${p.need} more for ${p.next.name}: ${p.next.unlock.join('; ')}.` : `${G.lic.xp} XP. Top rank.`;
}

/* ---------- the jobs board panel ---------- */
const mmss = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function jobObjective(o) {
  const g = jobGroup(o), t = o.tb != null ? TURBINES[o.tb] : null, side = (o.side || leeSide()) > 0 ? 'south' : 'north';
  const by = h => hhmm(G.time + (o.est * h - (G.clock - o.t0)) * TS);
  switch (o.kind) {
    case 'doctor': return g ? `To ${DOCKS[o.dest].name}. Full pay if there by ${by(1.15)}.` : `Pick up ${o.who} at ${DOCKS[o.from].name}.`;
    case 'patient': return g ? `To ${DOCKS[o.dest].name}, gently. Ride comfort ${Math.round(g.comfort)}%.` : `Pick up the patient at ${DOCKS[o.from].name}.`;
    case 'ctvOut': return o.stage === 'pickup' ? `Pick up ${o.n} technicians at ${DOCKS[o.port].name}.` : `Push on at ${t.name}'s ${side} landing and hold her there: ${o.n - (o.left ?? o.n)}/${o.n} across.`;
    case 'ctvBack': return o.stage === 'carry' ? `Bring them to ${DOCKS[o.port].name}.` : `Push on at ${t.name}'s ${side} landing and hold her there: ${o.n - o.left}/${o.n} aboard.`;
    case 'tow': return o.cas.towed ? `Tow her to ${DOCKS[o.dest].name}. Line strain ${Math.round(o.cas.strain * 100)}%.` : `Bring your stern to the ${o.cas.name}'s bow and pass a line (${kh('Space', 'A', 'Pass line')}).`;
  }
  return '';
}
function renderJobs() {
  const el = document.getElementById('jobPanel'); if (!el) return;
  if (!G.tutDone || !G.jobs) { el.hidden = true; UI.jobSig = ''; return; }
  el.hidden = false;
  const J = G.jobs, o = J.active, p = licProgress();
  const sig = [J.offers.map(x => x.id).join('.'), o ? o.id + o.stage + (o.left ?? '') + (o.cas ? o.cas.towed : '') : '', p.r, Math.floor(G.clock / 2), S.pax, document.body.classList.contains('pad')].join('|');
  document.getElementById('jobSub').textContent = `${RANKS[p.r].name} · ${G.lic.xp} XP`;
  if (sig === UI.jobSig) return; UI.jobSig = sig;
  let h = `<div class="licbar" title="${p.next ? `${p.need} XP to ${p.next.name}` : 'Top rank'}"><i style="width:${Math.round(p.frac * 100)}%"></i></div>`;
  if (o) {
    const K = JOB_KINDS[o.kind], blk = jobCancelBlock();
    h += `<div class="job act"><div class="l1"><span class="ji">${K.icon}</span><b>${o.title}</b></div><div class="l2">${jobObjective(o)}</div>`;
    if (o.st && o.stage === 'transfer') h += `<div class="meterbar"><i style="width:${Math.min(100, (o.push || 0) / CTV_STEP * 100)}%"></i></div>`;
    h += `<div class="l3"><span>${money(o.pay)}</span><span><button class="mini" data-act="jcourse">Set course</button> <button class="mini" data-act="jcancel" ${blk ? 'disabled' : ''}>${blk || 'Hand back'}</button></span></div></div>`;
  }
  for (const x of J.offers) {
    const K = JOB_KINDS[x.kind], why = jobCanTake(x);
    h += `<div class="job"><div class="l1"><span class="ji">${K.icon}</span><b>${x.title}</b></div><div class="l2">${x.detail}</div><div class="l3"><span>${money(x.pay)} · about ${Math.max(1, Math.round(x.est / 60))} min real time · ${mmss(x.exp - G.clock)} left</span><button class="btn ${why ? '' : 'primary'}" data-act="jaccept" data-id="${x.id}" ${why ? 'disabled' : ''}>${why || 'Accept'}</button></div></div>`;
  }
  if (!o && !J.offers.length) h += p.r < 1 ? `<p class="note">Medical runs open up at ${RANKS[1].name}: ${p.need} XP to go. You earn XP on every fare, more for smooth rides, clean landings and bad weather.</p>` : `<p class="note">Nothing on the board right now. New jobs come in every few minutes.</p>`;
  else if (p.next && !o) h += `<p class="note">Next: ${p.next.name} at ${p.next.xp} XP: ${p.next.unlock[0]}.</p>`;
  document.getElementById('jobBody').innerHTML = h;
}
function jobPanelClick(e) {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act;
  if (a === 'jaccept') acceptJob(+b.dataset.id);
  else if (a === 'jcancel') cancelJob();
  else if (a === 'jcourse') { G.navTarget = null; V.routeKey = ''; routeTick(0, true); radio('Course set for the job.', 'info', 'Jobs board'); }
  UI.jobSig = '';
}
// the strip over the water: towline strain, or how square you are on the turbine landing
function jobAssist() {
  const o = G.jobs && G.jobs.active; if (!o) return null;
  if (o.kind === 'tow') {
    const c = o.cas, pc = Math.cos(V.psi), ps = Math.sin(V.psi), sx = V.x - pc * S.L / 2, sy = V.y - ps * S.L / 2, bx = c.x + Math.cos(c.psi) * c.L / 2, by = c.y + Math.sin(c.psi) * c.L / 2, d = Math.hypot(bx - sx, by - sy);
    if (c.towed) { const sp = Math.hypot(c.vx, c.vy) * KN, lim = towLimitKn(c), slack = d < c.line - .3, close = ((V.vx - c.vx) * (bx - sx) + (V.vy - c.vy) * (by - sy)) / -(d || 1); return `<span class="an">Tow · ${c.name}</span><span class="${c.strain > .75 ? 'bad' : ''}">Strain ${Math.round(c.strain * 100)}%</span><span class="${slack && close > 1.2 ? 'bad' : ''}">${slack ? (close > 1.2 ? `Slack coming tight at ${(close * KN).toFixed(1)} kn: ease off!` : 'Line slack') : 'Line taut'}</span><span class="${sp > lim ? 'bad' : ''}">${sp.toFixed(1)} kn of ${Math.round(lim)} max</span>`; }
    if (d > 45) return null;
    const reach = Math.max(9, S.L * .5), rel = Math.hypot(V.vx - c.vx, V.vy - c.vy);
    return `<span class="an">${c.name}</span><span>Stern to her bow ${d.toFixed(0)} m</span>` + (d <= reach && rel <= 1 ? `<span class="ok">Ready · ${kh('Space', 'A', 'tap Pass line')}<span class="ntc"> to pass a line</span></span>` : `<span class="bad">${d > reach ? `Closer than ${Math.round(reach)} m` : 'Too fast'}</span>`);
  }
  if (o.kind.startsWith('ctv') && o.st && (o.stage === 'transfer' || o.st.d < 30)) {
    const s = o.st, n = o.kind === 'ctvOut' ? o.n - (o.left ?? o.n) : o.n - o.left;
    if (isRough()) return `<span class="an">${s.t.name}</span><span class="bad">Transfers stood down: too rough</span>`;
    return `<span class="an">${s.t.name} landing</span><span class="${s.gap < .9 ? 'ok' : ''}">Gap ${Math.max(0, s.gap).toFixed(1)} m</span><span class="${Math.abs(s.lat) < 1.5 ? 'ok' : 'bad'}">Ladder ${Math.abs(s.lat).toFixed(1)} m ${s.lat > 0 ? 'to stbd' : 'to port'}</span><span class="${s.head < 15 * DEG ? 'ok' : 'bad'}">${(s.head / DEG).toFixed(0)}° off square</span><span class="${s.pushing ? 'ok' : 'bad'}">${s.pushing ? 'Pushing' : 'Push ahead'}</span><span class="ok">${n}/${o.n} ${o.kind === 'ctvOut' ? 'across' : 'aboard'}</span>${s.on ? `<span class="prog"><i style="width:${Math.min(100, (o.push || 0) / CTV_STEP * 100)}%"></i></span>` : ''}`;
  }
  return null;
}

/* ---------- licence screens and help ---------- */
function rankHTML() {
  const r = state.rankShow ?? licRank(), R = RANKS[r], nx = RANKS[r + 1], welcome = state.rankWelcome;
  return `<div class="m-eyebrow">Harbour licence</div><h2 class="m-h2" id="modalTitle">${R.name}</h2>
    <p class="m-lead">${welcome ? "Harbour Control has reviewed the sea time you've already logged and issued your licence." : 'Harbour Control has upgraded your licence.'}</p>
    ${R.unlock.length ? `<ul class="m-list">${R.unlock.map(u => `<li>${u}</li>`).join('')}</ul>` : ''}
    ${welcome && r > 1 ? `<p class="m-p">Also open to you from earlier ranks: ${RANKS.slice(1, r).flatMap(k => k.unlock).join('; ')}.</p>` : ''}
    <p class="m-p">Jobs come up on the jobs board in the right-hand column while you work. Accept one and the course line takes you there.</p>
    ${nx ? `<p class="m-p">Next: <b>${nx.name}</b> at ${nx.xp} XP (you have ${G.lic.xp}): ${nx.unlock.join('; ')}.</p>` : ''}
    <div class="m-row"><button class="btn primary" data-act="close">Back to the helm</button></div>`;
}
function maybeRankModal() {
  if (state.modal || !G.lic) return;
  if (Math.hypot(V.vx, V.vy) > 1.5 && !V.tied) return; // not mid-manoeuvre
  if (G.lic.welcome) { delete G.lic.welcome; state.rankShow = licRank(); state.rankWelcome = true; openModal('rank'); return; }
  if (G.lic.up != null) { state.rankShow = G.lic.up; state.rankWelcome = false; delete G.lic.up; openModal('rank'); }
}
const JOBS_HELP_HTML = `<div class="m-cols">
  <div class="m-sec"><h4>Weather days</h4><p class="m-p">Every day brings its own weather, forecast on the radio each morning and shown on the top bar. <b>Flat calm</b> brings the day-trippers out. A <b>fresh breeze</b> means chop outside the breakwaters. <b>Fog</b> closes in around you until it burns off: watch the minimap, which works as your radar, and use the horn. A <b>gale warning</b> brings strong gusts in the afternoon and a heavy swell outside that rolls passengers about. Day-trippers stay home in bad weather, but with the right licence every fare pays a premium: +15% in fog, +30% when it's rough.</p></div>
  <div class="m-sec"><h4>Your licence</h4><p class="m-p">Every fare earns experience (XP): more for big groups, smooth rides, clean landings and marina berths, and half as much again in bad weather. Jobs earn a lot more. Ranks: ${RANKS.map(r => `${r.name} (${r.xp} XP)`).join(', ')}. Each rank opens new work on the jobs board.</p></div>
  <div class="m-sec"><h4>Medical runs</h4><p class="m-p"><b>Doctor</b> runs are urgent: pick the doctor up and get them across as fast as you can; comfort doesn't matter. <b>Patient transfers</b> are the opposite: a patient and a paramedic to the ambulance, and the pay depends on how smooth the ride is.</p></div>
  <div class="m-sec"><h4>Towing</h4><p class="m-p">A boat has broken down and anchored. Come up ahead of her, put your stern near her bow and pass a line (${kh('Space', 'A', 'Pass line')}). Take up the slack slowly: snatch the line tight above about 3 knots and it parts. Then tow her to the yard or her marina under her hull speed, watching the strain on the strip over the water. Turn wide, and don't stop dead or she'll run into your stern. Her launch takes over at the entrance.</p></div>
  <div class="m-sec"><h4>Wind-farm crew transfers</h4><p class="m-p">At Gannet Bank, south-east of the island, technicians get on and off at a boat landing on each turbine. Use the landing in the lee (it's ringed in magenta). Come in slowly and square, touch the bow onto the two black tubes, then <b>keep pushing ahead</b> so friction holds her there. Each person needs a few seconds of steady contact; if the bow slips, start that person again. You need a bow thruster, and transfers stand down when it's rough. The joystick makes this much easier.</p></div>
</div>`;
const CONTROLLER_HTML = `<div class="m-sec"><h4>Controller</h4><div class="keys pad-keys">` + [
  ['Left stick', 'Wheel. Let go and it returns to midships, with Auto-centre on.'],
  ['RT / LT', 'Throttle ahead / back. It stops at neutral: let go and squeeze again to go astern (or ahead).'],
  ['LB + trigger', 'Port lever alone on twin-engine boats (RB + trigger for starboard)'],
  ['Right stick', 'Bow thruster (left and right). Thruster power comes on by itself.'],
  ['D-pad ◀ ▶', 'Stern thruster'],
  ['A', 'Make fast / cast off / pass a towline'], ['B', 'All stop: levers to neutral'],
  ['X', 'Heading hold'], ['Y', 'Docking joystick (twin-engine boats): left stick turns, right stick moves her, triggers ahead and astern'],
  ['D-pad ▲', 'Route autopilot (Albatross)'], ['D-pad ▼', 'Into the side panels: ▲▼ to choose, A to press, B to come back'],
  ['L3', 'Start / stop the engine'], ['R3', 'Horn'], ['View', 'Harbour chart'], ['Menu', 'Pause'],
  ['In menus', 'D-pad or left stick to move, A to choose, B to go back, right stick to scroll'],
].map(([k, d]) => `<span><kbd>${k}</kbd></span><span>${d}</span>`).join('') + `</div></div>`;

/* ---------- controller ---------- */
// Standard mapping (Xbox layout, which is what Steam Input presents for the Steam Deck).
const PAD = { on: false, prev: [], rep: 0, repDir: '', panel: false, key: '', horn: false };
const PAD_DZ = .16;
const padAx = v => Math.abs(v) < PAD_DZ ? 0 : (v - Math.sign(v) * PAD_DZ) / (1 - PAD_DZ);
function padGet() {
  const list = navigator.getGamepads ? navigator.getGamepads() : [];
  let best = null; for (const g of list) if (g && g.connected && (!best || g.mapping === 'standard')) best = g;
  return best;
}
function padUse(on) { if (PAD.on === on) return; PAD.on = on; document.body.classList.toggle('pad', on); UI.jobSig = ''; UI.dockSig = ''; }
function padClear() { Object.assign(hold, { padHelm: 0, padLev: 0, padLevP: 0, padLevS: 0, padBow: 0, padStern: 0, padJX: 0, padJY: 0, padJR: 0 }); }
function padRumble(k) {
  const p = padGet(); if (!p || !PAD.on || !p.vibrationActuator || !p.vibrationActuator.playEffect) return;
  try { p.vibrationActuator.playEffect('dual-rumble', { duration: 120 + 200 * k, strongMagnitude: Math.min(1, k), weakMagnitude: Math.min(1, k * .6) }); } catch (e) { }
}
// moving between buttons with the D-pad: the nearest focusable thing in that direction
function padFocusables(root) { return [...root.querySelectorAll('button:not([disabled]), input, [data-padfocus]')].filter(e => e.offsetParent && !e.closest('[hidden]')); }
function padMove(root, dir) {
  const els = padFocusables(root); if (!els.length) return;
  const cur = document.activeElement && els.includes(document.activeElement) ? document.activeElement : null;
  if (!cur) { els[0].focus(); return; }
  const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bs = 1e9;
  for (const e of els) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
    const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx, across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (along < 4) continue;
    const sc = along + across * 2.2; if (sc < bs) { bs = sc; best = e; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
}
const PANEL_SEL = '#jobPanel, #dockPanel, #bookPanel';
function panelButtons() { return [...document.querySelectorAll(PANEL_SEL)].filter(p => !p.hidden).flatMap(p => padFocusables(p)); }
function padPanel(on) {
  PAD.panel = on; document.body.classList.toggle('padpanel', on);
  if (on) { const b = panelButtons(); if (!b.length) { PAD.panel = false; document.body.classList.remove('padpanel'); radio('Nothing to press in the side panels right now.', 'info', 'Deckhand'); return; } b[0].focus(); }
  else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}
function padPoll(dt) {
  const p = padGet();
  if (!p) { if (PAD.on) { padClear(); padUse(false); } return; }
  const now = p.buttons.map(b => !!(b && b.pressed)), val = i => p.buttons[i] ? p.buttons[i].value : 0;
  const prev = PAD.prev, hit = i => now[i] && !prev[i];
  const axes = [0, 1, 2, 3].map(i => padAx(p.axes[i] || 0));
  const active = now.some(Boolean) || axes.some(v => Math.abs(v) > .3);
  if (active) padUse(true);
  PAD.prev = now;
  if (!PAD.on) return;
  // menus: move, choose, back, scroll
  const dirNow = now[12] || axes[1] < -.6 ? 'up' : now[13] || axes[1] > .6 ? 'down' : now[14] || axes[0] < -.6 ? 'left' : now[15] || axes[0] > .6 ? 'right' : '';
  const step = () => { if (!dirNow) { PAD.repDir = ''; return ''; } if (dirNow !== PAD.repDir) { PAD.repDir = dirNow; PAD.rep = .38; return dirNow; } PAD.rep -= dt; if (PAD.rep <= 0) { PAD.rep = .14; return dirNow; } return ''; };
  if (state.modal) {
    padClear();
    const card = document.getElementById('modalCard'), d = step();
    if (!card.contains(document.activeElement)) { const f = card.querySelector('.btn.primary:not([disabled])') || padFocusables(card)[0]; if (f) f.focus({ preventScroll: true }); }
    else if (d) padMove(card, d);
    if (hit(0) && document.activeElement && card.contains(document.activeElement)) document.activeElement.click();
    if ((hit(1) || (hit(9) && state.modal === 'pause') || (hit(8) && state.modal === 'map')) && state.modal !== 'title') closeModal();
    if (axes[3]) card.scrollTop += axes[3] * 900 * dt;
    return;
  }
  // the side panels: D-pad down to go in, B to come out
  if (PAD.panel) {
    padClear();
    const els = panelButtons();
    if (!els.length) { padPanel(false); return; }
    if (!els.includes(document.activeElement)) els[0].focus();
    const d = step();
    if (d === 'up' || d === 'down') { const i = els.indexOf(document.activeElement), j = clamp(i + (d === 'up' ? -1 : 1), 0, els.length - 1); els[j].focus(); els[j].scrollIntoView({ block: 'nearest' }); }
    if (hit(0) && document.activeElement) document.activeElement.click();
    if (hit(1)) padPanel(false);
    return;
  }
  // at the helm
  const lt = val(6), rt = val(7), thr = clamp(rt - lt, -1, 1);
  if (V.joy) {
    padClear();
    hold.padJR = axes[0]; hold.padJY = axes[2]; hold.padJX = clamp(-axes[3] + thr, -1, 1);
  } else {
    hold.padHelm = axes[0];
    const lb = now[4], rb = now[5], twin = V.levers.length > 1;
    hold.padLev = twin && (lb !== rb) ? 0 : thr; hold.padLevP = twin && lb && !rb ? thr : 0; hold.padLevS = twin && rb && !lb ? thr : 0;
    if (Math.abs(thr) < .04) V.detent.fill(false);
    hold.padBow = axes[2]; hold.padStern = (now[15] ? 1 : 0) - (now[14] ? 1 : 0);
    if ((Math.abs(axes[2]) > .25 || hold.padStern) && !V.thr.pwr && (S.bowF || S.sternF)) toggleThr();
  }
  if (hit(0)) linesAction();
  if (hit(1)) { if (V.ap.mode === 'nav') navOff('All stop. Route autopilot off.'); V.levers.fill(0); }
  if (hit(2)) apEngage();
  if (hit(3)) joyToggle();
  if (hit(12)) navEngage();
  if (hit(13)) padPanel(true);
  if (hit(10)) ignition();
  if (now[11] !== PAD.horn) { PAD.horn = now[11]; sfx.horn(now[11]); }
  if (hit(8)) openModal('map');
  if (hit(9)) openModal('pause');
}
// keyboard or mouse: back to key hints
function padWire() {
  const off = () => { if (PAD.on) { padUse(false); padClear(); if (PAD.panel) padPanel(false); } };
  window.addEventListener('keydown', off, true); window.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') off(); }, true);
  document.getElementById('jobPanel').addEventListener('click', jobPanelClick);
  window.addEventListener('gamepadconnected', () => radio('Controller connected. The button map is under Controls.', 'info', 'Deckhand'));
}

// the job in the chart's list, with a course button that works from a controller
function jobMapRow() {
  const o = G.jobs && G.jobs.active; if (!o) return '';
  const t = jobTarget(), isT = t && G.navTarget === 'job';
  return `<h4>Your job</h4><div class="mrow"><span class="mdot tgt">${JOB_KINDS[o.kind].icon}</span><span><span class="nm">${o.title}</span><span class="sb">${jobObjective(o)}</span></span>${t && String(t.id).startsWith('job') ? `<button class="mini ${isT ? 'lit' : ''}" data-act="course" data-id="job">${isT ? 'Course set' : 'Set course'}</button>` : '<span></span>'}</div>`;
}
