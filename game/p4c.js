/* =====================================================================
   Touch play (phones and tablets): thumb controls in place of the console, skip-crossing, and the docking challenges'
   screens. Loaded before p4.js, like p4b: nothing at the top level here touches p4's constants.
   ===================================================================== */
const TOUCH = { on: false, built: false, el: {}, wasTied: null, mode: '' };
const IN_APP = /GullhavenApp/.test(navigator.userAgent); // the Android app
function touchPref() { try { return localStorage.getItem('gullhaven-touch') || (IN_APP ? 'on' : 'auto'); } catch (e) { return 'auto'; } }
function touchAuto() { try { return matchMedia('(hover: none) and (pointer: coarse)').matches; } catch (e) { return false; } }
function touchApply() {
  const p = touchPref(), on = p === 'on' || (p === 'auto' && touchAuto());
  TOUCH.on = on; document.body.classList.toggle('touch', on);
  if (on && !TOUCH.built) touchBuild();
  if (TOUCH.el.root) TOUCH.el.root.hidden = !on;
  if (!on) document.body.classList.remove('sheet');
  resize();
}
function touchSet(p) { try { localStorage.setItem('gullhaven-touch', p); } catch (e) { } touchApply(); }
const T$ = id => TOUCH.el[id];
function touchBuild() {
  TOUCH.built = true;
  const root = document.createElement('div'); root.id = 'touch';
  const vsl = (id, label, name) => `<div class="tsl v" id="${id}" role="slider" aria-label="${label}" aria-valuemin="-100" aria-valuemax="100"><span class="tsc f">Ahead</span><span class="tsc n">N</span><span class="tsc r">Astern</span>${name ? `<span class="tsn">${name}</span>` : ''}<i class="tk"><b></b></i></div>`;
  const thr = (id, which, label) => `<div class="tthr" id="${id}"><button data-thr="${which}" data-dir="-1" aria-label="${label} thruster to port">◀</button><span>${label}</span><button data-thr="${which}" data-dir="1" aria-label="${label} thruster to starboard">▶</button></div>`;
  root.innerHTML = `
    <div class="tcol tleft">${vsl('tThr', 'Throttle')}${vsl('tThrP', 'Port engine', 'Port')}
      <div class="trot" id="tRot"><button data-jy="joyR" data-dir="-1" aria-label="Turn to port">⟲</button><button data-jy="joyR" data-dir="1" aria-label="Turn to starboard">⟳</button></div></div>
    <div class="tcol tmid">
      <button class="tskip" id="tSkip" hidden></button>
      <div class="tread" id="tRead"></div>
      <div class="tthrs" id="tThrs2">${thr('tBow2', 'bow', 'Bow')}${thr('tStern2', 'stern', 'Stern')}</div>
      <div class="tsl h" id="tHelm2" role="slider" aria-label="Wheel"><span class="tsc p">P</span><span class="tsc s">S</span><i class="tk"></i></div>
      <div class="trow"><button class="tsmall" id="tJoy">Joystick</button><button class="tbig" id="tLines">Cast off</button><button class="tsmall" id="tSheet">Dock</button></div>
    </div>
    <div class="tcol tright">${vsl('tThrS', 'Starboard engine', 'Stbd')}
      <div class="tthrs" id="tThrs">${thr('tBow', 'bow', 'Bow')}${thr('tStern', 'stern', 'Stern')}</div>
      <div class="tsl h" id="tHelm" role="slider" aria-label="Wheel"><span class="tsc p">P</span><span class="tsc s">S</span><i class="tk"></i></div>
      <div class="tstick" id="tStick" aria-label="Docking joystick: drag to move her"><i class="tk"></i></div></div>`;
  document.getElementById('stage').appendChild(root);
  const rot = document.createElement('div'); rot.id = 'rotate'; rot.innerHTML = '<div><b>Turn your phone sideways</b><span>Gullhaven plays in landscape.</span></div>'; document.body.appendChild(rot);
  TOUCH.el.root = root;
  root.querySelectorAll('[id]').forEach(e => { TOUCH.el[e.id] = e; });
  // throttles: a lever that stays where you leave it, with a notch at neutral
  const lever = (el, set) => sliderWire(el, 'v', v => { touchTakeover(); set(Math.abs(v) < .08 ? 0 : v); }, null);
  lever(T$('tThr'), v => V.levers.fill(v));
  lever(T$('tThrP'), v => { V.levers[0] = v; });
  lever(T$('tThrS'), v => { if (V.levers.length > 1) V.levers[1] = v; });
  // the wheel springs back to midships when you let go
  for (const id of ['tHelm', 'tHelm2']) sliderWire(T$(id), 'h', v => { if (V.ap.mode === 'nav') navOff('You have her.'); else if (V.ap.mode === 'hdg') V.ap.mode = 'off'; hold.tHelm = v || .001; hold.wheel = true; }, () => { hold.tHelm = 0; hold.wheel = false; });
  // the joystick: drag to creep, slide or both
  const st = T$('tStick'), stk = st.querySelector('.tk');
  const stMove = e => { const r = st.getBoundingClientRect(), R = r.width / 2 - 18; let x = (e.clientX - r.left - r.width / 2) / R, y = (e.clientY - r.top - r.height / 2) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } hold.joyY = x; hold.joyX = -y; stk.style.transform = `translate(${x * R}px,${y * R}px)`; };
  st.addEventListener('pointerdown', e => { e.preventDefault(); st.setPointerCapture(e.pointerId); stMove(e); });
  st.addEventListener('pointermove', e => { if (st.hasPointerCapture(e.pointerId)) stMove(e); });
  const stEnd = () => { hold.joyX = hold.joyY = 0; stk.style.transform = ''; };
  st.addEventListener('pointerup', stEnd); st.addEventListener('pointercancel', stEnd);
  root.querySelectorAll('[data-thr]').forEach(b => { const w = b.dataset.thr, d = +b.dataset.dir; holdBtn(b, () => { if (!V.thr.pwr && (S.bowF || S.sternF)) toggleThr(); hold[w] = d; }, () => { hold[w] = 0; }); });
  root.querySelectorAll('[data-jy]').forEach(b => { const w = b.dataset.jy, d = +b.dataset.dir; holdBtn(b, () => { hold[w] = d; }, () => { hold[w] = 0; }); });
  T$('tLines').addEventListener('click', () => { sfx.init(); const was = !!V.tied; linesAction(); if (was && !V.tied) touchStartEngines(); });
  T$('tJoy').addEventListener('click', () => { sfx.init(); if (V.joy) joyOff('Joystick off. Throttle and wheel are yours.'); else joyToggle(); });
  T$('tSheet').addEventListener('click', () => document.body.classList.toggle('sheet'));
  document.getElementById('radio').addEventListener('click', e => { if (TOUCH.on && !e.target.closest('#radioLog')) document.getElementById('radioLog').click(); });
  T$('tSkip').addEventListener('click', () => { sfx.init(); if (V.ap.skip) { navOff('You have her.'); return; } touchStartEngines(); if (!skipStart() && V.eng.some(e => !e.on)) radio('Starting the engines: try again in a moment.', 'info', 'Deckhand'); });
  window.addEventListener('orientationchange', () => setTimeout(resize, 300));
}
// the phone sleeps, a call comes in, the app goes to the background: save and pause
function appPause() {
  if (!G || !V) return;
  hold.tHelm = 0; hold.wheel = false; hold.bow = hold.stern = hold.joyX = hold.joyY = hold.joyR = 0;
  if (V.ap.skip) navOff('You have her.');
  saveGame(); if (!state.modal) openModal('pause');
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') appPause(); });
window.gullhavenPause = appPause;
// Android's back button: close whatever is open, else pause; on the title screen it leaves the app
window.gullhavenBack = () => {
  const R = document.getElementById('radio');
  if (R && R.classList.contains('expanded')) { document.getElementById('radioLog').click(); return 'ok'; }
  if (state.modal === 'title') return 'exit';
  if (state.modal === 'chal' && !state.chal) { state.modal = 'title'; renderModal(); return 'ok'; }
  if (['pause', 'help', 'map', 'debug', 'yard', 'chal', 'chalBrief'].includes(state.modal)) { if (state.modal === 'chalBrief') G.challenge.t0 = G.clock; closeModal(); return 'ok'; }
  if (state.modal) return 'ok';
  if (document.body.classList.contains('sheet')) { document.body.classList.remove('sheet'); return 'ok'; }
  openModal('pause'); return 'ok';
};
const TOUCH_HELP_HTML = `<div class="m-sec"><h4>Touch controls</h4><p class="m-p"><b>Throttle</b>, left thumb: slide up for ahead, down for astern. It stays where you leave it and clicks into neutral in the middle. On twin-engine boats it works both engines together.</p>
  <p class="m-p"><b>Wheel</b>, right thumb: slide left or right to steer. Let go and it returns to midships. <b>Thrusters</b> sit above it: hold an arrow to push the bow or stern that way.</p>
  <p class="m-p"><b>Make fast / Cast off</b> in the middle handles the lines. Casting off starts the engines for you. When the button lights up, you're close enough to make fast.</p>
  <p class="m-p"><b>Skip</b> appears once you're out in open water with somewhere to go. The route autopilot sails the crossing at high speed: time, fuel and passenger comfort all still count. Touch the throttle or wheel to take her back. You still leave the berth and dock her yourself.</p>
  <p class="m-p"><b>Joystick</b>, on boats with one fitted: drag the pad to move her ahead, astern or sideways, and hold the round arrows to turn her on the spot. In the docking challenges, twin-engine boats get a throttle for each engine instead: port on the left, starboard on the right.</p>
  <p class="m-p"><b>Dock</b> opens the side panel with passengers, jobs and bookings. Tap the small chart for the full chart.</p></div>`;
// the radio becomes a ticker in the gap in the top bar
function touchLayout() {
  const st = document.documentElement.style, chal = !!G.challenge;
  const kids = chal ? [...document.querySelectorAll('#chalInfo > *')].filter(e => e.offsetParent) : [document.querySelector('#topbar .stat.lic')];
  const a = kids[kids.length - 1], b = document.querySelector(chal ? '#chalBar .cbtns' : '#topbar .tb-btns');
  if (!a || !b || !a.offsetParent) return;
  st.setProperty('--tkl', Math.round(a.getBoundingClientRect().right + 10) + 'px'); st.setProperty('--tkr', Math.round(innerWidth - b.getBoundingClientRect().left + 8) + 'px');
}
// a slider that works by dragging anywhere on its track
function sliderWire(el, dir, onVal, onEnd) {
  const val = e => { const r = el.getBoundingClientRect(); return dir === 'v' ? clamp((r.top + r.height / 2 - e.clientY) / (r.height / 2 - 24), -1, 1) : clamp((e.clientX - r.left - r.width / 2) / (r.width / 2 - 24), -1, 1); };
  el.addEventListener('pointerdown', e => { e.preventDefault(); sfx.init(); el.setPointerCapture(e.pointerId); el.classList.add('held'); onVal(val(e)); });
  el.addEventListener('pointermove', e => { if (el.hasPointerCapture(e.pointerId)) onVal(val(e)); });
  const end = () => { el.classList.remove('held'); if (onEnd) onEnd(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
// touching a throttle takes over from the autopilot, and starts the engines if they're off
function touchTakeover() { if (V.ap.mode === 'nav') navOff('You have her.'); touchStartEngines(); }
function touchStartEngines() { if (V.tied) return; if (V.eng.some(e => !e.on && !(e.crank > 0))) { const lv = V.levers.slice(); V.levers.fill(0); ignition(); V.levers = lv; } }
function touchMode() {
  if (V.joy) return 'joy';
  if (S.engines > 1 && G.challenge) return 'split';
  return S.engines > 1 ? 'twin' : 'single';
}
function touchFrame() {
  if (!TOUCH.on || !TOUCH.built) return;
  const m = touchMode(), root = T$('root');
  if (m !== TOUCH.mode) { TOUCH.mode = m; root.dataset.mode = m; }
  if (RT - (TOUCH.lay || -9) > .5) { TOUCH.lay = RT; touchLayout(); }
  root.classList.toggle('bow', S.bowF > 0); root.classList.toggle('stern', S.sternF > 0);
  // knobs follow the real levers and wheel, whatever moved them
  const knobV = (el, v) => { const h = el.clientHeight; el.querySelector('.tk').style.top = (h / 2 - v * (h / 2 - 24)) + 'px'; el.classList.toggle('f', v > .06); el.classList.toggle('r', v < -.06); };
  if (m === 'single' || m === 'twin') knobV(T$('tThr'), V.levers[0]);
  if (m === 'split') { knobV(T$('tThrP'), V.levers[0]); knobV(T$('tThrS'), V.levers[1]); }
  for (const id of ['tHelm', 'tHelm2']) { const el = T$(id), w = el.clientWidth; if (w) el.querySelector('.tk').style.left = (w / 2 + V.helm / (35 * DEG) * (w / 2 - 24)) + 'px'; }
  const sog = Math.hypot(V.vx, V.vy) * KN, lv = V.levers.map(v => Math.abs(v) <= .06 ? 'N' : (v > 0 ? 'F' : 'R') + (Math.abs(v) < .14 ? ' idle' : ' ' + Math.round((Math.abs(v) - .14) / .86 * 100) + '%'));
  T$('tRead').innerHTML = `<b>${sog.toFixed(1)}</b> kn · <b>${String(Math.round(compassDeg(V.psi)) % 360).padStart(3, '0')}</b>° · ${lv.join(' / ')}`;
  // the big button: cast off, or make fast when she's in position
  const L = T$('tLines'), tw = V.tied ? null : towGap(), ready = !V.tied && ((V.berth && V.berth.ok) || (tw && tw.ok)), lt = V.tied ? 'Cast off' : tw && tw.d < 45 ? 'Pass line' : 'Make fast';
  if (L.textContent !== lt) L.textContent = lt;
  L.classList.toggle('ready', !!ready); L.classList.toggle('fast', !!V.tied);
  T$('tJoy').hidden = !(S.engines > 1 && joyFitted()); T$('tJoy').classList.toggle('on', !!V.joy);
  // skip crossing
  const sk = T$('tSkip'), can = !V.ap.skip && skipCan();
  sk.hidden = !(V.ap.skip || can);
  const st = V.ap.skip ? 'Stop skipping' : can ? `Skip to ${destName(can)} ⏩` : '';
  if (sk.textContent !== st) sk.textContent = st;
  sk.classList.toggle('on', !!V.ap.skip);
  // the side panels slide in when you're tied up, and out when you leave
  const tied = !!V.tied;
  if (TOUCH.wasTied !== tied) { if (!G.challenge) document.body.classList.toggle('sheet', tied); TOUCH.wasTied = tied; }
  const waiting = tied && G.docks[V.tied.pier.dock] ? G.docks[V.tied.pier.dock].queue.length : 0, jobs = G.jobs ? G.jobs.offers.length : 0;
  const sl = document.body.classList.contains('sheet') ? 'Close' : tied ? `Dock${waiting ? ' · ' + waiting : ''}` : jobs ? `Jobs · ${jobs}` : 'Panels';
  if (T$('tSheet').textContent !== sl) T$('tSheet').textContent = sl;
  T$('tSheet').hidden = !!G.challenge;
}
// how far your stern is from a broken-down boat's bow, and whether a line can be passed
function towGap() {
  const o = G.jobs && G.jobs.active; if (!o || o.kind !== 'tow' || !o.cas || o.cas.towed) return null;
  const c = o.cas, sx = V.x - Math.cos(V.psi) * S.L / 2, sy = V.y - Math.sin(V.psi) * S.L / 2, bx = c.x + Math.cos(c.psi) * c.L / 2, by = c.y + Math.sin(c.psi) * c.L / 2, d = Math.hypot(bx - sx, by - sy);
  return { d, ok: d <= Math.max(9, S.L * .5) && Math.hypot(V.vx - c.vx, V.vy - c.vy) <= 1 };
}
// skip crossing: run the sim flat out while the autopilot sails her, a few hundred times a second
function skipRun() {
  if (!V.ap.skip) return;
  const t0 = performance.now(); let n = 0;
  while (V.ap.skip && V.ap.mode === 'nav' && !state.modal && performance.now() - t0 < 14 && n < 240) { update(1 / 30); n++; }
  if (!V.ap.skip && V.ap.skipFrom != null) { const s = Math.round(G.clock - V.ap.skipFrom); radio(`Crossing skipped: ${Math.floor(s / 60)} min ${s % 60} s at sea, ${Math.round(s * TS / 60)} minutes on the clock.`, 'info', 'Deckhand'); V.ap.skipFrom = null; }
}

/* ---------- docking challenges ---------- */
const CHAL_KEY = 'gullhaven-challenges';
function chalBest() { try { return JSON.parse(localStorage.getItem(CHAL_KEY) || '{}') || {}; } catch (e) { return {}; } }
function chalRecord(id, medal, time) { const b = chalBest(), o = b[id]; if (!o || medal > o.medal || (medal === o.medal && time < o.time)) { b[id] = { medal, time: Math.round(time * 10) / 10 }; try { localStorage.setItem(CHAL_KEY, JSON.stringify(b)); } catch (e) { } return true; } return false; }
const chalUnlocked = (i, best) => i < 3 || !!best[CHALLENGES[i - 1].id];
const MEDAL = ['', 'Bronze', 'Silver', 'Gold'];
const medalBadge = (m, big) => m ? `<span class="medal m${m}${big ? ' big' : ''}" title="${MEDAL[m]}">${MEDAL[m][0]}</span>` : `<span class="medal m0${big ? ' big' : ''}">–</span>`;
const chalTarget = c => c.turbine != null ? `${TURBINES[c.turbine].name} landing` : c.berth ? `${MARINAS.find(M => M.id === chalMarina(c)).name} ${BERTH_BY_ID[c.berth].label}${c.sternTo ? ', stern-to' : ''}` : DOCKS[c.dock].name;
const chalConditions = c => `${Math.round(c.wind.ms * KN)} kn ${c.wind.rel === 'off' ? 'off the pier' : c.wind.rel === 'cross' ? 'crosswind' : c.wind.rel === 'head' ? 'headwind' : c.wind.rel === 'turbine' ? 'and swell' : ''}${c.wind.kind === 'fog' ? ', fog' : ''}${c.hour >= 20 ? ', night' : ''}${c.noThr ? ', no thrusters' : ''}`;
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
function chalListHTML() {
  const best = chalBest(), n = Object.keys(best).length, golds = Object.values(best).filter(b => b.medal === 3).length;
  return `<div class="m-eyebrow">Docking challenges · ${n}/${CHALLENGES.length} done · ${golds} gold</div><h2 class="m-h2" id="modalTitle">Put her alongside</h2>
    <p class="m-lead">Twelve landings, from the Petrel on a calm morning to the Albatross at night. Just you, the boat and the berth: no passengers, no traffic, no joystick. ${state.chal ? '' : 'Your career is saved and waits for you.'}</p>
    <p class="m-p">Gold: a textbook landing, no touches, inside par. Silver: a clean landing, at most one touch, within 1.6× par. Bronze: get her made fast. A medal opens the next challenge.</p>
    <div class="chgrid">${CHALLENGES.map((c, i) => { const b = best[c.id], open = chalUnlocked(i, best); return `<div class="chcard${open ? '' : ' locked'}">
      <span class="chn">${i + 1}</span>${medalBadge(b ? b.medal : 0)}
      <span class="cht"><b>${c.name}</b><span>${HULLS[c.boat].name} · ${chalTarget(c)}</span><span>${chalConditions(c)} · par ${fmtT(c.par)}${b ? ` · best ${fmtT(b.time)}` : ''}</span></span>
      <button class="btn ${open ? 'primary' : ''}" data-act="chalgo" data-id="${c.id}" ${open ? '' : 'disabled'}>${open ? (b ? 'Again' : 'Play') : 'Locked'}</button></div>`; }).join('')}</div>
    <div class="m-row"><button class="btn" data-act="chalback">${state.chal ? 'Back to career' : 'Back'}</button></div>`;
}
function chalBriefHTML() {
  const c = CHAL_BY_ID[state.chal.id], i = CHALLENGES.indexOf(c), twin = HULLS[c.boat].engines > 1;
  return `<div class="m-eyebrow">Challenge ${i + 1} of ${CHALLENGES.length} · ${HULLS[c.boat].name}</div><h2 class="m-h2" id="modalTitle">${c.name}</h2>
    <p class="m-lead">${c.brief}</p>
    <div class="m-cols"><div class="m-sec"><h4>Target</h4><p class="m-p">${chalTarget(c)}${c.n ? `: ${c.n} technicians across` : ''}. Conditions: ${chalConditions(c)}. Par ${fmtT(c.par)}.</p></div>
    <div class="m-sec"><h4>Controls</h4><p class="m-p">${TOUCH.on ? (twin ? 'One throttle for each engine, port on the left and starboard on the right. The wheel and thrusters are in the middle.' : 'Throttle under your left thumb, wheel under your right, and the thrusters above it.') : twin ? 'Both levers together with W/S, or one at a time with R/F (port) and T/G (starboard). Thrusters Q/E and Z/C.' : 'W/S throttle, A/D wheel, Q/E bow thruster.'} Make fast when the strip says Ready.</p></div></div>
    <div class="m-row"><button class="btn primary" data-act="chalstart">Go</button><button class="btn" data-act="challist">All challenges</button></div>`;
}
function chalDoneHTML() {
  const C = G.challenge, c = CHAL_BY_ID[C.id], r = C.done, i = CHALLENGES.indexOf(c), nx = CHALLENGES[i + 1], best = chalBest()[c.id], miss = chalMissed(c, r);
  return `<div class="m-eyebrow">${c.name} · ${HULLS[c.boat].name}</div>
    <div class="chres">${medalBadge(r.medal, true)}<div><h2 class="m-h2" id="modalTitle">${MEDAL[r.medal]}</h2><p class="m-p">${state.chalNewBest ? 'A new best.' : best ? `Your best is ${MEDAL[best.medal].toLowerCase()} in ${fmtT(best.time)}.` : ''}</p></div></div>
    <table class="sumtab"><tr><td>Time</td><td>${fmtT(r.time)} <span class="m-p">(par ${fmtT(c.par)})</span></td></tr><tr><td>${c.turbine != null ? 'Slips' : 'Landing'}</td><td>${c.turbine != null ? r.slips : r.grade}</td></tr><tr><td>Touches on the way in</td><td>${r.touches}</td></tr>${r.marinaClean === false ? '<tr><td>Marina</td><td>touched something</td></tr>' : ''}</table>
    ${r.medal < 3 && miss.length ? `<p class="m-p">Between you and ${r.medal === 2 ? 'gold' : 'the next medal'}: ${miss.join('; ')}.</p>` : r.medal === 3 ? '<p class="m-p">Textbook. Nothing touched, and inside par.</p>' : ''}
    <div class="m-row"><button class="btn ${r.medal < 3 ? 'primary' : ''}" data-act="chalretry">Try again</button>${nx ? `<button class="btn ${r.medal === 3 ? 'primary' : ''}" data-act="chalgo" data-id="${nx.id}">Next: ${nx.name}</button>` : ''}<button class="btn" data-act="challist">All challenges</button><button class="btn" data-act="chalback">Back to career</button></div>`;
}
function chalPauseHTML() {
  const c = CHAL_BY_ID[state.chal.id];
  return `<div class="m-eyebrow">Docking challenge</div><h2 class="m-h2" id="modalTitle">${c.name}</h2><p class="m-p">${c.brief}</p>
    <div class="m-row"><button class="btn primary" data-act="close">Resume</button><button class="btn" data-act="chalretry">Restart</button><button class="btn" data-act="challist">All challenges</button><button class="btn" data-act="chalback">Back to career</button><button class="btn" data-act="help">Controls</button></div>
    ${touchSettingHTML()}`;
}
function touchSettingHTML() {
  const p = touchPref();
  return `<div class="m-sec"><h4>Touch controls</h4><p class="m-p">Thumb controls for phones and tablets in place of the console. Auto turns them on for touch screens.</p><div class="m-row">${['auto', 'on', 'off'].map(v => `<button class="btn ${p === v ? 'primary' : ''}" data-act="touchset" data-v="${v}">${v === 'auto' ? `Auto (${touchAuto() ? 'on' : 'off'} here)` : v === 'on' ? 'On' : 'Off'}</button>`).join('')}</div></div>`;
}
// start (or restart) a challenge; the career is saved and kept in memory until you come back
function chalStart(id, brief = true) {
  if (!state.chal) { saveGame(); state.careerStash = serialize(); }
  state.chal = { id }; state.chalNewBest = false;
  challengeWorld(CHAL_BY_ID[id]);
  chalAfterWorld();
  if (brief) { state.modal = 'chalBrief'; renderModal(); } else closeModal();
}
function chalAfterWorld() {
  document.body.classList.add('chal'); document.body.classList.remove('sheet');
  RADIO.length = 0; FX.length = 0; UI.dockSig = ''; UI.bookSig = ''; UI.jobSig = '';
  buildConsole(); snapCamera(); TOUCH.mode = ''; TOUCH.wasTied = null;
  const c = CHAL_BY_ID[state.chal.id]; radio(`${c.name}: ${chalTarget(c)}. ${chalConditions(c)}.`, 'info', 'Harbourmaster');
}
function chalQuit() {
  const st = state.careerStash; state.chal = null; state.careerStash = null;
  document.body.classList.remove('chal');
  if (st) { applyState(st); aiInit(); updateEnv(); }
  RADIO.length = 0; FX.length = 0; UI.dockSig = ''; UI.bookSig = ''; UI.jobSig = '';
  buildConsole(); snapCamera(); TOUCH.mode = ''; TOUCH.wasTied = null;
  radio(`Back on the day job. Day ${G.day}, ${hhmm(G.time)}.`, 'info', 'Dispatch');
}
// the bar across the top during a challenge, and the results when it's done
function chalFrame() {
  const bar = document.getElementById('chalBar'); if (!bar) return;
  if (!G.challenge) { bar.hidden = true; return; }
  bar.hidden = false;
  const C = G.challenge, c = CHAL_BY_ID[C.id], t = C.done ? C.done.time : G.clock - C.t0;
  const prog = c.turbine != null ? ` · ${C.crossed}/${c.n} across${C.slips ? ` · ${C.slips} slip${C.slips > 1 ? 's' : ''}` : ''}` : '';
  const html = `<b>${c.name}</b><span class="ct ${t > c.par ? 'over' : ''}">${fmtT(t)}</span><span>par ${fmtT(c.par)}</span><span class="${C.touches ? 'bad' : ''}">${C.touches} touch${C.touches === 1 ? '' : 'es'}</span><span class="cx2">${chalTarget(c)}${prog}</span>`;
  const body = document.getElementById('chalInfo'); if (body.innerHTML !== html) body.innerHTML = html;
  if (C.done && !state.modal && !C.shown) { C.shown = true; state.chalNewBest = chalRecord(C.id, C.done.medal, C.done.time); setTimeout(() => { if (G.challenge === C && C.done && !state.modal) { state.modal = 'chalDone'; document.getElementById('modal').hidden = false; renderModal(); } }, 900); }
}
function chalWire() {
  const bar = document.createElement('div'); bar.id = 'chalBar'; bar.className = 'panel'; bar.hidden = true;
  bar.innerHTML = '<div id="chalInfo"></div><div class="cbtns"><button class="btn" id="chalRestart">Restart</button><button class="btn" id="chalMenu">Menu</button></div>';
  document.getElementById('hud').appendChild(bar);
  document.getElementById('chalRestart').addEventListener('click', () => { if (state.chal) chalStart(state.chal.id, false); });
  document.getElementById('chalMenu').addEventListener('click', () => openModal('pause'));
}
// buttons in the modals that belong to this file; true if handled
function modalExtra(a, b) {
  if (a === 'chal' || a === 'challist') { state.modal = 'chal'; renderModal(); return true; }
  if (a === 'chalgo') { chalStart(b.dataset.id); return true; }
  if (a === 'chalstart') { closeModal(); sfx.init(); G.challenge.t0 = G.clock; return true; }
  if (a === 'chalretry') { chalStart(state.chal.id, false); return true; }
  if (a === 'chalback') { if (state.chal) { chalQuit(); closeModal(); } else { state.modal = 'title'; renderModal(); } return true; }
  if (a === 'touchset') { touchSet(b.dataset.v); renderModal(); return true; }
  return false;
}
function modalExtraHTML(k) {
  if (k === 'chal') return chalListHTML();
  if (k === 'chalBrief') return state.chal ? chalBriefHTML() : chalListHTML();
  if (k === 'chalDone') return G.challenge && G.challenge.done ? chalDoneHTML() : chalListHTML();
  if (k === 'pause' && state.chal) return chalPauseHTML();
  return null;
}
