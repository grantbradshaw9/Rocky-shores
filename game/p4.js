/* ============================================================
   UI, AUDIO, INPUT, BOOT
   ============================================================ */
const $ = id => document.getElementById(id);
const state = { modal: null, yardTab: 'upgrades', confirmNew: false, confirmRestart: false, hadSave: false };
const UI = { eng: [], levers: [], manSig: '', dockSig: '', alarmSig: '', tutSig: '', slow: 0, beepT: 0, link: true };

/* ---------- audio ----------
   Engine sounds come in four versions you can compare while driving (N cycles them, or the pause menu):
   A the original synth, B modelled on real engines, C the same heard from inside the cabin, D a soft hum.
   B and C build each engine from its firing pulses: an outboard fires twice per turn of the crank, a petrol V8 four times,
   a six-cylinder diesel three. Cylinders never fire quite evenly, the pitch wanders a little, the exhaust burbles in
   step with the firing, and the hull adds a low rumble. Then it all goes through a muffling filter that opens up with
   revs and load. */
const ENGINE_SOUNDS = { a: 'Original', b: 'Realistic', c: 'From the cabin', d: 'Soft', e: 'Cabin, previous' };
const DEFAULT_ENGINE_SOUND = 'c';
// Cabin version: the firing pulses ring the boat's own resonances (hull, cabin, exhaust), which stay put.
// More revs means more bangs per second; the tone shifts only a little. [frequency Hz, Q, level]
const CABIN_RES = {
  outboard: [[85, 1.1, 1], [170, 1.6, .7], [360, 1.8, .42], [760, 1.5, .22], [1600, 1.2, .08]],
  v8: [[70, 1.1, 1], [145, 1.6, .8], [300, 2, .45], [620, 1.5, .22], [1300, 1.2, .08]],
  diesel: [[60, 1.1, 1], [125, 1.7, .8], [255, 2, .5], [520, 1.6, .26], [1100, 1.2, .1]],
};
const ENGINE_PROFILE = {
  outboard: { perRev: 2, roll: 1.45, bright: 2200, chug: .12, sub: .25, whine: .03, clatter: 0, level: 1 },
  v8: { perRev: 4, roll: 1.2, bright: 1500, chug: .22, sub: .5, whine: 0, clatter: 0, level: 1 },
  diesel: { perRev: 3, roll: 1.0, bright: 1000, chug: .26, sub: .35, whine: 0, clatter: .06, level: 1 },
};
// level-matched by ear-weighted loudness at cruise, so no version wins the comparison just by being louder
const ENGINE_LEVEL = { b: { outboard: 1.15, v8: .6, diesel: 1 }, e: { outboard: .65, v8: .36, diesel: .62 }, d: { outboard: .9, v8: .45, diesel: .6 }, c: { outboard: 3.2, v8: 2, diesel: 3.3 } };
const engineKind = drive => drive === 'outboard' ? 'outboard' : drive === 'sterndrive' ? 'v8' : 'diesel';
const WAVES = new WeakMap(), CURVES = new WeakMap();
function firingWave(ctx, kind) { // a pulse train with a soft roll-off and fixed random phases, so it isn't a buzzy sawtooth
  let m = WAVES.get(ctx); if (!m) { m = {}; WAVES.set(ctx, m); } if (m[kind]) return m[kind];
  const P = ENGINE_PROFILE[kind], N = 48, re = new Float32Array(N + 1), im = new Float32Array(N + 1), R = mulberry(kind.length * 97 + 5);
  for (let n = 1; n <= N; n++) { const a = Math.pow(n, -P.roll) * (n % 2 ? 1 : .75), ph = R() * TAU; re[n] = a * Math.cos(ph); im[n] = a * Math.sin(ph); }
  return (m[kind] = ctx.createPeriodicWave(re, im));
}
function pulseWave(ctx) { // an impulse train: every harmonic at (nearly) the same strength gives a sharp click each period
  let m = WAVES.get(ctx); if (!m) { m = {}; WAVES.set(ctx, m); } if (m.pulse) return m.pulse;
  const N = 160, re = new Float32Array(N + 1), im = new Float32Array(N + 1);
  for (let n = 1; n <= N; n++) re[n] = Math.pow(n, -.15);
  return (m.pulse = ctx.createPeriodicWave(re, im));
}
function softClip(ctx) { let c = CURVES.get(ctx); if (!c) { c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); } CURVES.set(ctx, c); } return c; }
function engineVoice(ctx, out, variant, kind, buf, idx) {
  const P = ENGINE_PROFILE[kind], srcs = [];
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filt = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const osc = (type, f) => { const o = ctx.createOscillator(); if (type === 'fire') o.setPeriodicWave(firingWave(ctx, kind)); else if (type === 'pulse') o.setPeriodicWave(pulseWave(ctx)); else o.type = type; o.frequency.value = f || 30; o.start(); srcs.push(o); return o; };
  const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * (buf.duration - .1)); srcs.push(s); return s; };
  const outG = gain(0); outG.connect(out);
  const stop = () => { const t = ctx.currentTime; outG.gain.setTargetAtTime(0, t, .05); setTimeout(() => { srcs.forEach(n => { try { n.stop(); } catch (e) { } }); try { outG.disconnect(); } catch (e) { } }, 400); };
  const T = () => ctx.currentTime, to = (param, v, tc = .05) => param.setTargetAtTime(v, T(), tc);
  if (variant === 'a') { // the original: sawtooth plus square through a resonant low-pass
    const o1 = osc('sawtooth'), o2 = osc('square'), g2 = gain(.45), lp = filt('lowpass', 300, 3);
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(outG);
    return { stop, set(p) { const fire = Math.max(6, p.rpm / 60 * 3) * (1 + idx * .013); to(o1.frequency, fire); to(o2.frequency, fire * .5); to(lp.frequency, 110 + p.rpm * .22 + p.load * 500, .08); to(outG.gain, (p.on ? .05 + .06 * p.n + .05 * p.load : p.crank ? .06 : 0) * p.vol, .08); } };
  }
  if (variant === 'd') { // a soft hum: three sine partials (small speakers can't play the lowest one) and a little rumble
    const os = [1, 2, 3].map(() => osc('sine')), gs = [.6, .5, .3].map(gain), lp = filt('lowpass', 700, .5), rn = noise(), rlp = filt('lowpass', 70, .7), rg = gain(.4), L = ENGINE_LEVEL.d[kind];
    os.forEach((o, i) => { o.connect(gs[i]); gs[i].connect(lp); }); lp.connect(outG); rn.connect(rlp); rlp.connect(rg); rg.connect(outG);
    return { stop, set(p) { const f = Math.max(4, p.rpm / 60 * P.perRev) * (1 + idx * .011); os.forEach((o, i) => to(o.frequency, f * (i + 1))); to(outG.gain, (p.on ? .09 + .07 * p.n + .04 * p.load : p.crank ? .07 : 0) * L * p.vol, .08); } };
  }
  if (variant === 'c') {
    // bangs: a click per firing plus a burst of noise (no two bursts alike), uneven from cylinder to cylinder
    const pulse = osc('pulse'), crank = osc('sine'), bn = noise();
    const am = gain(.7), amD = gain(.3); crank.connect(amD); amD.connect(am.gain);
    const clickG = gain(.55); pulse.connect(clickG); clickG.connect(am);
    const gate = gain(0), gateD = gain(1), burst = gain(.9); pulse.connect(gateD); gateD.connect(gate.gain); bn.connect(gate); gate.connect(burst); burst.connect(am);
    // the boat's resonances, fixed in place; they only lean up a little with revs
    const res = CABIN_RES[kind].map(([f, q, l]) => { const b = filt('bandpass', f, q), g = gain(l * 2.2); am.connect(b); b.connect(g); return { b, g, f }; });
    const sum = gain(1), drive = gain(1), shaper = ctx.createWaveShaper(); shaper.curve = softClip(ctx); shaper.oversample = '2x';
    const lp = filt('lowpass', 600, .5), lp2 = filt('lowpass', 800, .5);
    res.forEach(r => r.g.connect(sum)); sum.connect(drive); drive.connect(shaper); shaper.connect(lp); lp.connect(lp2); lp2.connect(outG);
    // a little of the engine's own low note for weight at idle, and the hull rumble
    const body = osc('sine'), bodyG = gain(.25); body.connect(bodyG); bodyG.connect(lp);
    const rn = noise(), rlp = filt('lowpass', 75, .7), rg = gain(0); rn.connect(rlp); rlp.connect(rg); rg.connect(outG);
    const jn = noise(), jlp = filt('lowpass', 3, .5), jg = gain(3500); jn.connect(jlp); jlp.connect(jg); jg.connect(pulse.detune); jg.connect(body.detune);
    const L = ENGINE_LEVEL.c[kind];
    return {
      stop, set(p) {
        const P = ENGINE_PROFILE[kind], f = Math.max(3, p.rpm / 60 * P.perRev) * (1 + idx * .011), lean = 1 + .14 * p.n + .06 * Math.min(1, p.load);
        to(pulse.frequency, f, .04); to(body.frequency, f, .04); to(crank.frequency, Math.max(1, p.rpm / 60), .04);
        res.forEach(r => to(r.b.frequency, r.f * lean, .15));
        const open = 340 + 130 * p.n + 170 * Math.min(1.2, p.load); // throttle makes it louder far more than brighter
        to(lp.frequency, open, .12); to(lp2.frequency, open * 1.4, .12);
        to(drive.gain, .9 + 1.4 * Math.min(1.3, p.load), .12);
        to(rg.gain, .25 + .5 * p.load + .2 * p.n, .12);
        to(outG.gain, (p.on ? .07 + .06 * p.n + .09 * Math.min(1.2, p.load) : p.crank ? .05 : 0) * L * p.vol, .1);
      },
    };
  }
  const muffled = variant === 'e';
  const fire = osc('fire'), sub = osc('sine'), crank = osc('sine');
  // cylinders that don't quite match: the level wobbles once per crank turn, and a half-order tone adds weight
  const am = gain(1 - P.chug), amD = gain(P.chug), subG = gain(P.sub); crank.connect(amD); amD.connect(am.gain);
  fire.connect(am); sub.connect(subG); subG.connect(am);
  // pushing her harder roughens the note
  const drive = gain(.8), shaper = ctx.createWaveShaper(); shaper.curve = softClip(ctx); shaper.oversample = '2x';
  const post = gain(.7), lp1 = filt('lowpass', 500, .55), lp2 = filt('lowpass', 500, .55);
  am.connect(drive); drive.connect(shaper); shaper.connect(post); post.connect(lp1); lp1.connect(lp2); lp2.connect(outG);
  // exhaust burble: noise switched on and off at the firing rate
  const bn = noise(), bbp = filt('bandpass', kind === 'diesel' ? 220 : 320, .9), gate = gain(0), gateD = gain(.7), burble = gain(.35);
  fire.connect(gateD); gateD.connect(gate.gain); bn.connect(bbp); bbp.connect(gate); gate.connect(burble); burble.connect(lp1);
  // the hull's low rumble
  const rn = noise(), rlp = filt('lowpass', 75, .7), rg = gain(0); rn.connect(rlp); rlp.connect(rg); rg.connect(outG);
  // a slow wander in pitch so it never sounds like a test tone
  const jn = noise(), jlp = filt('lowpass', 3, .5), jg = gain(2500); jn.connect(jlp); jlp.connect(jg); jg.connect(fire.detune); jg.connect(sub.detune);
  // diesel injector tick, and the outboard's gear whine
  const cn = noise(), cbp = filt('bandpass', 2600, 2.5), cgate = gain(0), cgD = gain(.6), cg = gain(0);
  fire.connect(cgD); cgD.connect(cgate.gain); cn.connect(cbp); cbp.connect(cgate); cgate.connect(cg); cg.connect(muffled ? lp1 : outG);
  const wh = osc('sine'), wg = gain(0); wh.connect(wg); wg.connect(muffled ? lp1 : outG);
  const lvl = P.level * (muffled ? 1.7 : 1) * ENGINE_LEVEL[variant][kind];
  return {
    stop, set(p) {
      const f = Math.max(3, p.rpm / 60 * P.perRev) * (1 + idx * .011);
      to(fire.frequency, f, .04); to(sub.frequency, f / 2, .04); to(crank.frequency, Math.max(1, p.rpm / 60), .04); to(wh.frequency, Math.max(20, p.rpm / 60 * 13), .04);
      const open = muffled ? 140 + p.n * 360 + p.load * 260 : 230 + p.n * P.bright + p.load * 650;
      to(lp1.frequency, open, .08); to(lp2.frequency, open * 1.3, .08);
      to(drive.gain, .8 + p.load * 2.2, .1);
      to(rg.gain, (.2 + .6 * p.load + .25 * p.n) * (muffled ? 1.6 : 1), .1);
      to(wg.gain, P.whine * p.n * (p.on ? 1 : 0), .1); to(cg.gain, P.clatter * (.4 + p.load), .1);
      to(outG.gain, (p.on ? .09 + .07 * p.n + .04 * p.load : p.crank ? .07 : 0) * lvl * p.vol, .08);
    },
  };
}
const sfx = (() => {
  let ac = null, master = null, voices = [], voiceKey = '', wash = null, thrV = null, nbuf = null, hornNodes = null;
  let muted = false; try { muted = localStorage.getItem('gullhaven-mute') === '1'; } catch (e) { }
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ac = new AC(); } catch (e) { return; }
    master = ac.createGain(); master.gain.value = muted ? 0 : .5; master.connect(ac.destination);
    nbuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    wash = noiseVoice('bandpass', 420, .6); thrV = noiseVoice('bandpass', 1100, 1.4);
  }
  function noiseVoice(type, freq, q) { const s = ac.createBufferSource(); s.buffer = nbuf; s.loop = true; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(master); s.start(); return { s, f, g }; }
  function update() {
    if (!ac || !V || !G) return; const t = ac.currentTime;
    const variant = (G.settings && G.settings.engineSound) || DEFAULT_ENGINE_SOUND, kind = engineKind(S.drive), key = variant + kind;
    if (key !== voiceKey) { voices.forEach(v => v.stop()); voices = []; voiceKey = key; } // switched sound or boat
    while (voices.length < V.eng.length) voices.push(engineVoice(ac, master, variant, kind, nbuf, voices.length));
    while (voices.length > V.eng.length) voices.pop().stop();
    const dim = state.modal ? .25 : 1, vol = (G.settings && G.settings.engineVol != null ? G.settings.engineVol : 1) * dim;
    V.eng.forEach((e, i) => voices[i].set({ rpm: e.rpm, n: e.rpm / S.maxRpm, load: Math.min(1.5, Math.abs(e.T) / S.a0e), on: e.on, crank: e.crank > 0, vol }));
    const sog = Math.hypot(V.vx, V.vy);
    wash.g.gain.setTargetAtTime(Math.min(.12, sog * .014) * dim, t, .2); wash.f.frequency.setTargetAtTime(300 + sog * 60, t, .2);
    thrV.g.gain.setTargetAtTime((Math.abs(V.thr.bow) + Math.abs(V.thr.stern)) * .1 * dim, t, .05);
  }
  function blip(freq, dur, type = 'sine', vol = .2, fEnd) { if (!ac) return; const t = ac.currentTime; const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t + dur); const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .02); }
  function noiseHit(dur, freq, vol) { if (!ac) return; const t = ac.currentTime; const s = ac.createBufferSource(); s.buffer = nbuf; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + .05); }
  return {
    init, update,
    thud: v => { noiseHit(.5, 160, .5 * v + .1); blip(60, .35, 'sine', .4 * v + .05, 35); },
    clunk: v => { noiseHit(.15, 300, .25 * v); blip(90, .12, 'square', .08 * v, 50); },
    click: () => blip(1800, .03, 'square', .05),
    rope: () => noiseHit(.35, 900, .12),
    step: () => noiseHit(.06, 500, .05),
    ding: () => { blip(1318, .5, 'sine', .12); setTimeout(() => blip(1760, .6, 'sine', .1), 90); },
    alarm: () => { blip(2200, .12, 'square', .06); setTimeout(() => blip(2200, .12, 'square', .06), 180); },
    beep: () => blip(2400, .08, 'square', .035),
    horn(on) {
      if (!ac) return; const t = ac.currentTime;
      if (on && !hornNodes) { const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16, t + .05); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; const os = [155, 196].map(f => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); return o; }); lp.connect(g); g.connect(master); hornNodes = { g, os }; }
      else if (!on && hornNodes) { const h = hornNodes; hornNodes = null; h.g.gain.setTargetAtTime(0, t, .05); setTimeout(() => h.os.forEach(o => { try { o.stop(); } catch (e) { } }), 400); }
    },
    get muted() { return muted; },
    setMuted(m) { muted = m; try { localStorage.setItem('gullhaven-mute', m ? '1' : '0'); } catch (e) { } if (master) master.gain.setTargetAtTime(m ? 0 : .5, ac.currentTime, .05); },
  };
})();

/* ---------- radio ---------- */
const RADIO = [];
function radio(text, kind = 'info', from = 'Dispatch') {
  const now = G ? G.clock : 0;
  if (RADIO.length && RADIO[0].text === text) { RADIO[0].t = now; RADIO[0].n = (RADIO[0].n || 1) + 1; }
  else RADIO.unshift({ text, kind, from, t: now, at: G ? hhmm(G.time) : '' });
  if (RADIO.length > 16) RADIO.length = 16;
  renderRadio();
}
function renderRadio() {
  const now = G ? G.clock : 0, ul = $('radioList');
  // Existing entries are updated in place, so nothing re-animates; only a brand-new message slides in.
  // The newest three stay up; routine info drops out after a minute, warnings and money stay until pushed out.
  const keep = new Set(RADIO);
  for (const li of [...ul.children]) if (!keep.has(li._m)) li.remove();
  let prev = null;
  RADIO.forEach((m, i) => {
    let li = m._li;
    if (!li || li.parentNode !== ul) {
      li = document.createElement('li'); li._m = m; m._li = li; li.innerHTML = '<span class="from"></span><span class="txt"></span>';
      li.querySelector('.txt').textContent = m.text; li.classList.add('fresh'); setTimeout(() => li.classList.remove('fresh'), 450);
      if (prev) prev.after(li); else ul.prepend(li);
    }
    const from = `${m.from}${m.at ? ' · ' + m.at : ''}${m.n > 1 ? ' ×' + m.n : ''}`;
    if (li._from !== from) { li._from = from; li.querySelector('.from').textContent = from; }
    const cls = `${m.kind}${i ? ' old' : ''}${i >= 3 || (i > 0 && m.kind === 'info' && now - m.t > 60) ? ' hide' : ''}${li.classList.contains('fresh') ? ' fresh' : ''}`;
    if (li.className !== cls) li.className = cls;
    prev = li;
  });
}

/* ---------- console construction ---------- */
function buildConsole() {
  const eb = $('engines'); eb.innerHTML = ''; UI.eng = [];
  for (let i = 0; i < S.engines; i++) {
    const d = document.createElement('div'); d.className = 'eng';
    d.innerHTML = `<canvas class="tach" aria-label="${engName(i)} tachometer"></canvas><div class="emini"><span>TEMP <b>--</b>°</span><span>OIL <b>--</b></span></div><button class="key" data-eng="${i}"><i></i><span>${S.engines > 1 ? (i ? 'Stbd' : 'Port') : 'Key'}</span></button>`;
    eb.appendChild(d);
    const b = d.querySelectorAll('.emini b');
    UI.eng.push({ tach: d.querySelector('canvas'), temp: b[0], oil: b[1], key: d.querySelector('.key') });
    d.querySelector('.key').addEventListener('click', () => { sfx.init(); ignition(S.engines > 1 ? i : null); });
  }
  $('engTitle').textContent = `${S.engines > 1 ? 'Engines' : 'Engine'} · ${S.rating.name}`;
  $('console').classList.toggle('twin', S.engines > 1);
  const lb = $('levers');
  lb.innerHTML = `<div class="lscale"><span>Ahead</span><span>N</span><span>Astern</span></div>` +
    V.levers.map((_, i) => `<div class="lever"><span class="lname">${S.engines > 1 ? (i ? 'STBD' : 'PORT') : 'LEVER'}</span><div class="ltrack" data-i="${i}" role="slider" aria-label="${S.engines > 1 ? (i ? 'Starboard' : 'Port') : 'Throttle'} lever" aria-valuemin="-100" aria-valuemax="100"><div class="notch"></div><div class="lh"></div></div><div class="gl"><span class="f">F</span><span class="n">N</span><span class="r">R</span></div><b class="lpct">N</b></div>`).join('') +
    '';
  const lt = $('leverTitle'); lt.querySelector('#linkBtn')?.remove();
  if (S.engines > 1) lt.insertAdjacentHTML('beforeend', `<button class="mini lit" id="linkBtn" title="When linked, dragging one lever moves both">Linked</button>`);
  UI.levers = [...lb.querySelectorAll('.lever')].map(el => ({ track: el.querySelector('.ltrack'), h: el.querySelector('.lh'), g: el.querySelectorAll('.gl span'), pct: el.querySelector('.lpct'), last: '', lastPct: '' }));
  UI.levers.forEach((L, i) => leverPointer(L.track, i));
  const link = $('linkBtn');
  if (link) { UI.link = true; link.addEventListener('click', () => { UI.link = !UI.link; link.classList.toggle('lit', UI.link); link.textContent = UI.link ? 'Linked' : 'Split'; }); }
  $('joyBow').classList.toggle('na', !S.bowF); $('joyStern').classList.toggle('na', !S.sternF);
  $('joyBtn').hidden = S.engines < 2;
  const navOpt = UPGRADES.find(u => u.id === 'nav').hulls.includes(G.boat.hull);
  $('apNav').hidden = !navOpt; $('apHdg').innerHTML = (navOpt ? 'Hdg · ' : 'Hold hdg · ') + kh('K', 'X'); $('apHdg').title = navOpt ? 'Heading hold: keep the bow on this heading (K)' : 'Hold the current heading (K)';
  $('vessel').textContent = `${S.H.name} · ${S.H.L} m`;
  UI.manSig = UI.dockSig = '';
  buildGaugeCanvases();
}
function leverPointer(track, i) {
  track.addEventListener('pointerdown', e => {
    e.preventDefault(); sfx.init(); track.setPointerCapture(e.pointerId);
    if (V.joy) joyOff('Joystick off. The levers are yours.');
    if (V.ap.mode === 'nav') navOff('You have the levers. Route autopilot off.');
    const mv = ev => {
      const r = track.getBoundingClientRect(), half = r.height / 2 - 10;
      let v = clamp(-(ev.clientY - (r.top + r.height / 2)) / half, -1, 1); if (Math.abs(v) < .05) v = 0;
      if (UI.link && V.levers.length > 1) V.levers.fill(v); else V.levers[i] = v;
    };
    mv(e);
    const up = () => { track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up); };
    track.addEventListener('pointermove', mv); track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
  });
}
function holdBtn(el, on, off) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); sfx.init(); try { el.setPointerCapture(e.pointerId); } catch (x) { } el.classList.add('held'); on(); });
  const end = () => { if (!el.classList.contains('held')) return; el.classList.remove('held'); off(); };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => el.addEventListener(t, end));
}
function wireStatic() {
  holdBtn($('helmPort'), () => hold.helm = -1, () => hold.helm = 0);
  holdBtn($('helmStbd'), () => hold.helm = 1, () => hold.helm = 0);
  $('helmMid').addEventListener('click', () => { V.helm = 0; });
  document.querySelectorAll('[data-thr]').forEach(b => { const w = b.dataset.thr, d = +b.dataset.dir; holdBtn(b, () => hold[w] = d, () => hold[w] = 0); });
  document.querySelectorAll('[data-jy]').forEach(b => { const w = b.dataset.jy, d = +b.dataset.dir; holdBtn(b, () => hold[w] = d, () => hold[w] = 0); });
  $('joyBtn').addEventListener('click', () => { sfx.init(); joyToggle(); });
  $('apNav').addEventListener('click', () => { sfx.init(); navEngage(); });
  $('thrPwr').addEventListener('click', toggleThr);
  $('btnLines').addEventListener('click', () => { sfx.init(); linesAction(); });
  holdBtn($('btnHorn'), () => sfx.horn(true), () => sfx.horn(false));
  $('btnCam').addEventListener('click', toggleCam);
  $('btnHelp').addEventListener('click', () => openModal('help'));
  $('btnPause').addEventListener('click', () => openModal('pause'));
  $('btnMute').addEventListener('click', toggleMute);
  $('apHdg').addEventListener('click', () => { sfx.init(); apEngage(); });
  $('bookPanel').addEventListener('click', e => { const b = e.target.closest('[data-act="accept"]'); if (b && !b.disabled) { acceptBooking(+b.dataset.id); UI.bookSig = ''; } });
  $('selfCtr').addEventListener('click', () => { G.settings.selfCenter = !G.settings.selfCenter; });
  $('btnMap').addEventListener('click', () => openModal('map'));
  $('minimap').addEventListener('click', () => openModal('map'));
  $('radioLog').addEventListener('click', () => { const ex = $('radio').classList.toggle('expanded'); $('radioLog').setAttribute('aria-expanded', ex); $('radioLog').textContent = ex ? 'Less' : 'Log'; });
  $('tutSkip').addEventListener('click', () => { G.tutDone = true; radio('Checklist hidden. Controls are under the Controls button any time.', 'info', 'Dispatch'); });
  const wh = $('wheel');
  wh.addEventListener('pointerdown', e => {
    e.preventDefault(); wh.setPointerCapture(e.pointerId); let lx = e.clientX; hold.wheel = true;
    const mv = ev => { V.helm = clamp(V.helm + (ev.clientX - lx) * .7 * DEG, -35 * DEG, 35 * DEG); lx = ev.clientX; };
    const up = () => { hold.wheel = false; wh.removeEventListener('pointermove', mv); wh.removeEventListener('pointerup', up); wh.removeEventListener('pointercancel', up); };
    wh.addEventListener('pointermove', mv); wh.addEventListener('pointerup', up); wh.addEventListener('pointercancel', up);
  });
  $('dockPanel').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (a === 'board') boardGroup(+b.dataset.id);
    else if (a === 'boardall') boardAll();
    else if (a === 'fill') startPump();
    else if (a === 'stoppump') stopPump();
    else if (a === 'yard') openModal('yard');
    else if (a === 'endday') openModal('summary');
    UI.dockSig = '';
  });
  $('modalCard').addEventListener('click', onModalClick);
  padWire();
  $('modalCard').addEventListener('input', e => { if (e.target.id === 'engVol') { G.settings.engineVol = +e.target.value / 100; $('engVolV').textContent = e.target.value + '%'; saveGame(); } });
  $('modalCard').addEventListener('click', chartClick);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); if (b && e.detail > 0) b.blur(); });
  window.addEventListener('resize', () => { resize(); if (state.modal === 'map') drawChart($('bigChart')); });
}
function toggleThr() { sfx.init(); if (!S.bowF && !S.sternF) { radio('No thrusters fitted. Halyard Boatyard can install one.', 'info', 'Engineer'); return; } V.thr.pwr = !V.thr.pwr; sfx.click(); }
function toggleCam() { G.northUp = !G.northUp; }
function toggleMute() { sfx.init(); sfx.setMuted(!sfx.muted); }
function zoomBy(f) { cam.user = clamp(cam.user * f, .3, 3); }

/* ---------- gauges ---------- */
const tapeCv = $('tape');
function sizeCanvas(c) { const r = c.getBoundingClientRect(), d = view.dpr; if (r.width < 4) return null; const w = Math.round(r.width * d), h = Math.round(r.height * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return { W: r.width, H: r.height, d }; }
function buildGaugeCanvases() { UI.eng.forEach(e => sizeCanvas(e.tach)); sizeCanvas(tapeCv); }
function drawTach(c, e) {
  const sz = sizeCanvas(c); if (!sz) return; const g = c.getContext('2d'), W = sz.W;
  g.setTransform(sz.d, 0, 0, sz.d, 0, 0); g.clearRect(0, 0, W, W);
  const cx = W / 2, cy = W / 2, R = W / 2 - 5;
  g.fillStyle = COL.face; g.beginPath(); g.arc(cx, cy, W / 2 - 1.5, 0, TAU); g.fill(); g.strokeStyle = COL.bezel; g.lineWidth = 2; g.stroke();
  const maxS = Math.ceil(S.maxRpm / 1000) * 1000, a0 = .75 * Math.PI, sw = 1.5 * Math.PI, ang = v => a0 + v / maxS * sw;
  g.strokeStyle = COL.crit; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, R - 2, ang(S.maxRpm * .93), ang(maxS)); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let v = 0; v <= maxS; v += 250) {
    const mj = v % 1000 === 0, a = ang(v), r1 = R - (mj ? 8 : 4);
    g.strokeStyle = mj ? COL.readout : COL.muted; g.lineWidth = mj ? 1.6 : 1;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
    if (mj && W > 70) { g.fillStyle = COL.muted; g.font = `500 ${W > 90 ? 10 : 9}px ${F_MONO}`; g.fillText(String(v / 1000), cx + Math.cos(a) * (R - 16), cy + Math.sin(a) * (R - 16)); }
  }
  const a = ang(clamp(e.rpm, 0, maxS));
  g.strokeStyle = COL.lamp; g.lineWidth = 2.4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - Math.cos(a) * 6, cy - Math.sin(a) * 6); g.lineTo(cx + Math.cos(a) * (R - 3), cy + Math.sin(a) * (R - 3)); g.stroke();
  g.fillStyle = COL.bezel; g.beginPath(); g.arc(cx, cy, 4, 0, TAU); g.fill();
  const gl = e.shiftT > 0 ? '·' : e.gear > 0 ? 'F' : e.gear < 0 ? 'R' : 'N';
  g.fillStyle = e.gear > 0 ? COL.stbd : e.gear < 0 ? COL.port : COL.lamp; g.font = `700 ${W * .22}px ${F_DISPLAY}`; g.fillText(gl, cx, cy + W * .2);
  g.fillStyle = e.on ? COL.readout : COL.muted; g.font = `500 ${W * .105}px ${F_MONO}`; g.fillText(e.crank > 0 ? 'CRANK' : String(Math.round(e.rpm / 10) * 10), cx, cy + W * .37);
}
function drawTape() {
  const sz = sizeCanvas(tapeCv); if (!sz) return; const g = tapeCv.getContext('2d'), W = sz.W, H = sz.H;
  g.setTransform(sz.d, 0, 0, sz.d, 0, 0); g.fillStyle = COL.face; g.fillRect(0, 0, W, H);
  const hdg = compassDeg(V.psi), ppd = W / 80;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let k = Math.floor(hdg - 45); k <= hdg + 45; k++) {
    if (k % 5) continue; const x = W / 2 + (k - hdg) * ppd, n = ((k % 360) + 360) % 360, mj = n % 30 === 0;
    g.strokeStyle = mj ? COL.readout : COL.muted; g.lineWidth = 1; g.beginPath(); g.moveTo(x, H); g.lineTo(x, H - (mj ? 9 : n % 10 ? 4 : 6)); g.stroke();
    if (mj) { g.fillStyle = n % 90 ? COL.muted : COL.lamp; g.font = `600 ${n % 90 ? 10 : 12}px ${n % 90 ? F_MONO : F_DISPLAY}`; g.fillText(n % 90 ? String(n).padStart(3, '0') : 'NESW'[n / 90], x, 10); }
  }
  const dst = nextDest();
  if (dst) {
    const a = approachPoint(dst.p), brg = compassDeg(Math.atan2(a.y - V.y, a.x - V.x));
    const x = clamp(W / 2 + wrapPi((brg - hdg) * DEG) / DEG * ppd, 5, W - 5);
    g.fillStyle = COL.magenta; g.beginPath(); g.moveTo(x, H - 2); g.lineTo(x - 5, H - 10); g.lineTo(x + 5, H - 10); g.closePath(); g.fill();
  }
  g.fillStyle = COL.lamp; g.beginPath(); g.moveTo(W / 2, 1); g.lineTo(W / 2 - 4, -5); g.lineTo(W / 2 + 4, -5); g.fill(); g.fillRect(W / 2 - .75, 0, 1.5, H);
}

/* ---------- per-frame UI ---------- */
const stars = r => { const n = clamp(Math.round(r * 2) / 2, 0, 5); let s = ''; for (let i = 1; i <= 5; i++) s += n >= i ? '★' : n >= i - .5 ? '⯪' : '☆'; return s; };
function uiFrame(dt) {
  UI.eng.forEach((u, i) => drawTach(u.tach, V.eng[i]));
  drawTape(); drawMinimap();
  UI.levers.forEach((L, i) => {
    const v = V.levers[i], e = V.eng[i], H = L.track.clientHeight || 112;
    L.h.style.top = (H / 2 - v * (H / 2 - 10)) + 'px';
    const key = (e.gear || 0) + ':' + (e.shiftT > 0 ? 1 : 0);
    if (key !== L.last) { L.last = key; L.g[0].classList.toggle('on', e.gear > 0); L.g[1].classList.toggle('on', e.gear === 0); L.g[2].classList.toggle('on', e.gear < 0); L.track.classList.toggle('f', e.gear > 0); L.track.classList.toggle('r', e.gear < 0); }
    L.track.setAttribute('aria-valuenow', Math.round(v * 100));
    const a = Math.abs(v), txt = a <= .06 ? 'N' : (v > 0 ? 'F ' : 'R ') + (a < .14 ? 'idle' : Math.round((a - .14) / .86 * 100) + '%');
    if (txt !== L.lastPct) { L.lastPct = txt; L.pct.textContent = txt; L.pct.className = 'lpct' + (v > .06 ? ' f' : v < -.06 ? ' r' : ''); }
  });
  $('wheelRot').setAttribute('transform', `rotate(${(V.helm / (35 * DEG) * 450).toFixed(1)})`);
  $('rudNeedle').style.left = (50 + V.rudder / (35 * DEG) * 50) + '%';
  UI.slow += dt; if (UI.slow < .1) return; UI.slow = 0;
  slowUI();
}
function slowUI() {
  $('cash').textContent = money(G.money); $('cash').style.color = G.money < 0 ? COL.crit : '';
  const hN = hourNow(), night = hN >= 21.5 || hN < 5.5;
  $('dayLbl').textContent = night ? `Day ${G.day} · night` : `Day ${G.day}`; $('clock').textContent = hhmm(G.time); $('clock').classList.toggle('night', night);
  $('rep').textContent = stars(G.rep); $('rep').title = `Rating ${G.rep.toFixed(1)} of 5: the average of your recent rides. ${tipRate() ? `Passengers tip ${Math.round(tipRate() * 100)}%.` : 'Above 3 stars, passengers start to tip.'}`;
  $('btnMute').textContent = sfx.muted ? 'Unmute' : 'Mute';
  $('btnCam').textContent = G.northUp ? 'North up' : 'Head up';
  UI.eng.forEach((u, i) => {
    const e = V.eng[i]; u.temp.textContent = Math.round(e.temp); u.temp.style.color = e.temp >= 100 ? COL.crit : e.temp >= 95 ? COL.lamp : '';
    u.oil.textContent = e.on ? Math.round(22 + 48 * e.rpm / S.maxRpm) : 0;
    u.key.classList.toggle('on', e.on); u.key.classList.toggle('crank', e.crank > 0);
  });
  $('rudVal').textContent = `${Math.abs(V.rudder / DEG).toFixed(0)}°${Math.abs(V.rudder) > .5 * DEG ? (V.rudder > 0 ? 'S' : 'P') : ''}`;
  $('selfCtr').classList.toggle('lit', !!G.settings.selfCenter);
  const ap = V.ap, st = $('apStat');
  $('apHdg').classList.toggle('go', ap.mode === 'hdg'); $('apHdg').classList.toggle('na', !S.ap);
  const jb = $('joyBtn'); jb.classList.toggle('go', !!V.joy); jb.classList.toggle('na', !joyFitted());
  $('apNav').classList.toggle('go', ap.mode === 'nav'); $('apNav').classList.toggle('na', !S.nav);
  $('jpad').hidden = !V.joy; $('joyBow').hidden = $('joyStern').hidden = !!V.joy;
  if (V.joy) st.innerHTML = `<b>Joystick</b><br>${kh('WASD, Q/E turn', 'sticks, triggers')}`;
  else if (ap.mode === 'nav') { const d = nextDest(); st.innerHTML = `To <b>${d ? (DOCKS[d.id] ? DOCKS[d.id].short : destName(d)) : '—'}</b><br><b>${Math.round(ap.kn)} kn</b> set · ${kh('W/S', 'RT/LT')}`; }
  else if (!S.ap) st.innerHTML = `Not fitted.<br>Halyard Boatyard`;
  else if (ap.mode === 'hdg') st.innerHTML = `Holding <b>${String(Math.round(compassDeg(ap.set)) % 360).padStart(3, '0')}°</b><br>${kh('A/D', 'stick')} adjusts`;
  else st.innerHTML = `Standby.<br>Holds the heading you're on.`;
  st.classList.toggle('on', ap.mode !== 'off' || !!V.joy);
  st.classList.toggle('warn', ap.mode === 'nav' && !!ap.trafMsg && ap.trafMsg !== 'pass');
  UI.radioT = (UI.radioT || 0) + 1; if (UI.radioT > 20) { UI.radioT = 0; renderRadio(); }
  const t = V.thr, pw = $('thrPwr');
  pw.textContent = t.pwr ? 'Power on' : 'Power off'; pw.classList.toggle('lit', t.pwr);
  const heat = Math.max(t.heatB, t.heatS); $('thrHeat').style.width = heat + '%'; $('thrHeat').style.background = heat > 75 ? COL.crit : heat > 50 ? COL.lamp : COL.ok;
  $('thrState').textContent = !S.bowF && !S.sternF ? 'none' : (t.cutB || t.cutS) ? 'CUT' : t.pwr ? 'ready' : 'off';
  const volt = 11.7 + G.boat.batt / 100 * 1.0 + (V.eng.some(e => e.on && e.rpm > 800) ? .85 : 0) - (Math.abs(t.bow) + Math.abs(t.stern)) * .5;
  $('battBar').style.width = G.boat.batt + '%'; $('battBar').style.background = G.boat.batt < 20 ? COL.crit : G.boat.batt < 45 ? COL.lamp : COL.ok;
  $('battV').textContent = volt.toFixed(1) + ' V';
  const sog = Math.hypot(V.vx, V.vy) * KN;
  $('sog').textContent = sog.toFixed(1);
  $('hdg').textContent = String(Math.round(compassDeg(V.psi)) % 360).padStart(3, '0');
  $('depth').textContent = V.depth.toFixed(1); $('depth').style.color = V.depth < 2.5 ? COL.crit : '';
  const f = G.boat.fuel, fc = S.fuelCap, fp = f / fc;
  $('fuelFill').style.width = (fp * 100) + '%'; $('fuelFill').style.background = fp < .1 ? COL.crit : fp < .25 ? COL.lamp : COL.ok;
  $('fuelL').textContent = fc >= 1000 ? `${f.toFixed(0)}/${fc.toFixed(0)} L` : `${f.toFixed(0)} / ${fc.toFixed(0)} L`;
  $('fuelRate').textContent = `${V.burn.toFixed(1)} L/h`;
  const sogMs = Math.hypot(V.vx, V.vy);
  $('fuelRange').textContent = V.burn > .2 && sogMs > .5 ? `${(f / (V.burn * FUEL_TS / 3600) * sogMs / 1852).toFixed(1)} nm` : '—';
  $('hullPct').textContent = `${Math.round(G.boat.cond.hull)}%`; $('hullPct').style.color = G.boat.cond.hull < 40 ? COL.crit : '';
  const bl = $('btnLines'), b = V.berth;
  if (V.tied) { bl.textContent = 'Cast off'; bl.className = 'fast'; $('linesState').textContent = V.tied.k < 1 ? 'Making fast…' : `Fast · ${DOCKS[V.tied.pier.dock].short}`; }
  else if (b && b.ok) { bl.textContent = 'Make fast'; bl.className = 'ready'; $('linesState').textContent = 'Alongside'; }
  else { bl.textContent = 'Make fast'; bl.className = ''; $('linesState').textContent = 'Lines free'; }
  const kn = ENV.ws * KN;
  $('envLine').innerHTML = `<span>Wind <b>${cardinal(compassDeg(ENV.wdir + Math.PI))} ${kn.toFixed(0)} kn</b> F${beaufort(kn)}</span><span>Tide <b>${ENV.flood ? 'flood' : 'ebb'} ${(ENV.cs * KN).toFixed(1)} kn</b></span>`;
  renderAssist(); renderAlarms(); renderManifest(); renderDock(); renderBookings(); renderChecklist(); renderJobs(); renderStatus(); maybeRankModal();
  if (!state.modal && autoEndDue()) { state.autoEnd = true; openModal('summary'); }
}
function renderAssist() {
  const el = $('assist'), b = V.berth, L = V.landing;
  if (L && G.clock - L.at < 6) {
    el.hidden = false; el.className = 'grade ' + L.grade.toLowerCase();
    const rate = landingRate(L.grade), off = G.aboard.some(g => g.dest === L.dock);
    const mr = V.marina && V.marina.dock === L.dock ? V.marina : null;
    el.innerHTML = `<span class="an">${L.grade} landing</span><span>Contact ${(L.contact * KN).toFixed(1)} kn</span><span>Speed ${(L.sog * KN).toFixed(1)} kn</span><span>${L.ang.toFixed(0)}° off</span><span>Gap ${L.gap.toFixed(1)} m</span>` +
      (rate && off ? `<span class="ok">+${Math.round(rate * 100)}% on fares here</span>` : rate ? `<span>Worth +${Math.round(rate * 100)}% when someone gets off</span>` : '') +
      (mr ? (mr.clean ? `<span class="ok">Marina +${Math.round(mr.pct * 100)}%</span>` : `<span class="bad">Touched ${mr.what}: no marina premium</span>`) : '');
    return;
  }
  el.className = '';
  const ja = jobAssist(); if (ja) { el.hidden = false; el.innerHTML = ja; return; }
  const inM = !V.tied && marinaAt(V.x, V.y, 40), mb = inM && G.mb && BERTH_BY_ID[G.mb[inM.id]];
  if (mb && (!b || b.gap > 25)) {
    el.hidden = false; const f = berthFit(mb), clean = !(V.mTouch && V.mTouch.id === inM.id && V.mTouch.hit);
    el.innerHTML = `<span class="an">${inM.name}</span><span>Your ${mb.kind === 'slip' ? 'slip' : 'berth'}: <b>${mb.label}</b></span><span>${f.text}</span>${clean ? `<span class="ok">Clean so far</span>` : `<span class="bad">Touched ${V.mTouch.what}: premium lost</span>`}`;
    return;
  }
  if (V.tied || !b || b.gap > 25) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<span class="an">${DOCKS[b.p.dock].name}</span><span>${b.sideTxt} side</span><span>Gap ${Math.max(0, b.gap).toFixed(1)} m</span><span>${(b.sog * KN).toFixed(1)} kn</span><span>Angle ${Math.abs(b.ang / DEG).toFixed(0)}°</span>` +
    (b.ok ? `<span class="ok">Ready · ${kh('Space', 'A', 'tap Make fast')}<span class="ntc"> to make fast</span></span>` : `<span class="bad">${capFirst(b.reasons[0])}</span>`);
}
function renderAlarms() {
  const A = [], fp = G.boat.fuel / S.fuelCap;
  if (G.boat.fuel <= 0 && !V.tied) A.push(['Out of fuel · pause for a tow', '']);
  else if (fp < .08) A.push(['Fuel critical', '']); else if (fp < .18) A.push(['Low fuel', 'amber']);
  const tmax = Math.max(...V.eng.map(e => e.temp));
  if (tmax >= 100) A.push(['Overheating', '']); else if (tmax >= 95) A.push(['Engine warm', 'amber']);
  if (V.eng.some(e => e.derate)) A.push(['Power limited', 'amber']);
  if (V.thr.cutB || V.thr.cutS) A.push(['Thruster cut-out', 'amber']);
  if (G.boat.batt < 15) A.push(['Low battery', 'amber']);
  if (V.discomfort) A.push([{ chop: 'Rough ride: chop at speed, ease off', turn: 'Rough ride: turning hard at speed', accel: 'Rough ride: hard surge or braking', swell: 'Rough ride: rolling in the swell, get inside' }[V.discomfort], 'amber']);
  if (G.boat.cond.hull < 30) A.push(['Hull damage', '']);
  if (G.boat.cond.gear < 30) A.push(['Gearbox worn', 'amber']);
  if (isQuiet() && !G.aboard.length && !V.xfer.length) A.push(['Quiet hours · End shift at any dock', 'info']);
  if (V.traffic) A.unshift([`Traffic: ${V.traffic.a.name} ${Math.ceil(V.traffic.t)} s`, V.traffic.t < 10 ? '' : 'amber']);
  const sig = A.map(a => a[0] + a[1]).join('|');
  if (sig !== UI.alarmSig) { UI.alarmSig = sig; $('alarms').innerHTML = A.map(a => `<span class="alarm ${a[1]}">${a[0]}</span>`).join(''); }
  UI.beepT -= .1; if (A.some(a => a[1] === '' && a[0] !== 'Hull damage') && UI.beepT <= 0 && !state.modal) { UI.beepT = 1.6; sfx.beep(); }
}
function timeLeftText(g) {
  const rem = g.expected - (G.clock - g.boardedAt), m = Math.round(Math.abs(rem) * TS / 60);
  return rem >= 0 ? [`due in ${m} min`, 'ontime'] : [`late ${m} min`, 'late'];
}
function renderManifest() {
  $('capLine').textContent = `${seatsUsed()} / ${S.pax} aboard`;
  const sig = G.aboard.map(g => g.id).join(',');
  const ul = $('paxList');
  if (sig !== UI.manSig) {
    UI.manSig = sig;
    ul.innerHTML = G.aboard.length ? G.aboard.map(g => `<li class="pax" data-id="${g.id}"><div class="l1"><span>${g.vip ? '<span class="star">★</span> ' : ''}<b>${g.size}</b>${g.vip ? capFirst(g.client) : paxLabel(g)}</span><span class="dest">${gDest(g)}</span></div><div class="l2"><span data-f="st"></span><span>${g.job ? 'job' : money(fareBase(g))} <span data-f="bn"></span></span></div><div class="meterbar" title="Smooth-ride bonus"><i data-f="cf"></i></div></li>`).join('')
      : `<li class="empty">Nobody aboard. The numbers on the minimap show who is waiting where.</li>`;
  }
  for (const li of ul.querySelectorAll('.pax')) {
    const g = G.aboard.find(x => x.id === +li.dataset.id); if (!g) continue;
    const st = li.querySelector('[data-f="st"]'), cf = li.querySelector('[data-f="cf"]'), bn = li.querySelector('[data-f="bn"]');
    const sb = smoothBonus(g); bn.textContent = sb ? `+${money(sb)}` : ''; bn.className = 'ontime';
    if (g.boarding) { st.textContent = `boarding ${g.n}/${g.size}`; st.className = ''; }
    else if (V.xfer.some(o => o.g === g && o.kind === 'off')) { st.textContent = `stepping ashore ${g.size - g.n}/${g.size}`; st.className = 'ontime'; }
    else { const [t, c] = timeLeftText(g); const p = gPt(g); st.textContent = `${t} · ${(Math.hypot(p.x - V.x, p.y - V.y) / 1852).toFixed(2)} nm`; st.className = c; }
    cf.style.width = g.comfort + '%'; cf.style.background = g.comfort > 70 ? COL.ok : g.comfort > 40 ? COL.lamp : COL.crit;
  }
}
function renderDock() {
  const el = $('dockPanel'), t = V.tied;
  if (!t) { el.hidden = true; UI.dockSig = ''; return; }
  el.hidden = false;
  const id = t.pier.dock, D = DOCKS[id], q = G.docks[id] ? G.docks[id].queue : [];
  const engOn = V.eng.some(e => e.on || e.crank > 0), ready = t.k >= 1;
  const sig = [id, ready, S.vip, q.map(g => g.id + ':' + (g.size <= seatsFree() ? 1 : 0)).join('.'), V.xfer.length ? 1 : 0, !!V.pump, engOn, canEndDay(), hourNow() >= 17, isQuiet(), G.aboard.length, V.marina ? V.marina.pct : -1, Math.round(G.boat.cond.hull)].join('|');
  if (sig !== UI.dockSig) {
    UI.dockSig = sig;
    let h = `<div class="ph"><span>${D.name}${t.pier.label ? ' · ' + t.pier.label : ''}</span><span class="ph-sub">${sideToText(t.pier, t.side) === 'starboard' ? 'stbd' : 'port'} side to</span></div><div class="dp-body">`;
    if (t.pier.marina && V.marina) h += `<p class="note ${V.marina.clean ? 'good' : 'warn'}">${V.marina.clean ? `Marina premium <b>+${Math.round(V.marina.pct * 100)}%</b> on fares to and from here (${V.marina.fitText}${V.marina.sternTo ? ', stern-to' : ''}).` : `You touched ${V.marina.what} coming in, so no marina premium this visit.`}</p>`;
    if (!ready) h += `<p class="note">Making fast…</p>`;
    h += `<div class="xfer" data-f="xfer"></div>`;
    if (D.pax) {
      if (!q.length) h += isQuiet() ? `<p class="note">Quiet hours. Almost nobody travels between 23:00 and 05:30.${canEndDay() ? ' End your shift to start the next day.' : ''}</p>` : `<p class="note">Nobody waiting here right now. New groups turn up every few minutes.</p>`;
      else h += `</div><ul id="queueList">` + q.map(g => {
        const fits = g.size <= seatsFree(), big = g.size > S.pax;
        const vipBlock = g.vip ? (!S.vip ? 'VIP boat only' : G.aboard.some(x => !x.vip) ? 'Private' : '') : G.aboard.some(x => x.vip) ? 'VIP aboard' : '';
        const ok = fits && ready && !vipBlock;
        const jo = g.job && G.jobs.active && G.jobs.active.id === g.job ? G.jobs.active : null;
        const price = jo ? `${JOB_KINDS[jo.kind].name} · ${money(jo.pay)}` : g.vip ? `fee ${money(g.fee)} · leaves at ${hhmm((G.bookings.find(b => b.id === g.bookingId) || { pickupAt: G.time }).pickupAt + VIP_GRACE * 60)}` : `${money(Math.round(g.each * (S.vip ? 1.5 : 1)))} ea · ${money(Math.round(g.each * g.size * (S.vip ? 1.5 : 1)))}`;
        return `<li class="q" data-id="${g.id}"><div class="l1">${g.vip ? '<span class="star">★</span> ' : ''}<b>${g.size}</b>${g.vip ? capFirst(g.client) : g.who && g.type === 'medic' ? g.who : paxLabel(g)} → ${gDest(g)}</div><button class="btn ${ok ? 'primary' : ''}" data-act="board" data-id="${g.id}" ${ok ? '' : 'disabled'}>${vipBlock || (big ? 'Too big' : fits ? 'Board' : 'No room')}</button><div class="l2">${price}${PIER_BY_DOCK[g.dest] ? ` · ${(routeDist(id, g.dest) / 1852).toFixed(2)} nm` : ''}</div>${g.vip || g.job ? '' : '<div class="meterbar" title="Patience"><i data-f="pat"></i></div>'}</li>`;
      }).join('') + `</ul><div class="dp-body">` + (q.length > 1 ? `<div class="dp-actions"><button class="btn" data-act="boardall" ${ready ? '' : 'disabled'}>Board all that fit</button></div>` : '');
    }
    if (D.fuel) {
      const full = !!(G.aboard.length || V.xfer.length);
      h += `<div class="kv"><span>Fuel</span><b>$${D.fuel.toFixed(2)} / L${D.float ? ' · float' : ' · cheapest'}</b></div><div class="kv"><span>Tank</span><b data-f="tank"></b></div>`;
      h += V.pump ? `<button class="btn" data-act="stoppump">Stop pump</button>` : `<button class="btn primary" data-act="fill" ${engOn || !ready || full ? 'disabled' : ''}>Fill tank · <span data-f="fillcost"></span></button>`;
      if (full) h += `<p class="note warn">No fuelling with passengers aboard. Drop everyone off first.</p>`;
      else if (engOn) h += `<p class="note warn">Shut the engine down before fuelling (press I).</p>`;
      if (D.float) h += `<p class="note">Gullhaven Fuel sells at $1.85/L, worth the trip for a big tank.</p>`;
    }
    if (D.yard) {
      const c = G.boat.cond;
      h += `<button class="btn primary" data-act="yard">Open the boatyard</button><p class="note">Hull ${Math.round(c.hull)}% · gearbox ${Math.round(c.gear)}% · engine ${Math.round(c.engine)}%</p>`;
    }
    if (canEndDay()) h += `<div class="dp-actions"><button class="btn" data-act="endday">End shift</button></div>`;
    else if (hourNow() >= 17 && G.aboard.length) h += `<p class="note">Drop off everyone aboard before ending the shift.</p>`;
    h += `</div>`;
    el.innerHTML = h;
  }
  const xf = el.querySelector('[data-f="xfer"]');
  if (xf) { const op = V.xfer[0]; xf.textContent = op ? (op.kind === 'on' ? `Boarding ${paxLabel(op.g).toLowerCase()} ${op.g.n}/${op.g.size}` : `${paxLabel(op.g)} stepping ashore ${op.g.size - op.g.n}/${op.g.size}`) + (V.xfer.length > 1 ? ` · ${V.xfer.length - 1} more` : '') : ''; xf.hidden = !op; }
  for (const li of el.querySelectorAll('.q')) { const g = q.find(x => x.id === +li.dataset.id); if (!g || g.vip) continue; const p = 1 - (G.clock - g.born) / g.patience; const i = li.querySelector('[data-f="pat"]'); i.style.width = clamp(p * 100, 0, 100) + '%'; i.style.background = p > .5 ? COL.ok : p > .25 ? COL.lamp : COL.crit; }
  const tk = el.querySelector('[data-f="tank"]'); if (tk) tk.textContent = `${G.boat.fuel.toFixed(1)} / ${S.fuelCap.toFixed(0)} L` + (V.pump ? ` · ${money(V.pump.cost)}` : '');
  const fc = el.querySelector('[data-f="fillcost"]'); if (fc && D.fuel) { const need = S.fuelCap - G.boat.fuel; fc.textContent = `${need.toFixed(0)} L · ${money(need * D.fuel)}`; }
}
function renderBookings() {
  const el = $('bookPanel'), B = (G.bookings || []);
  if (!B.length) { el.hidden = true; UI.bookSig = ''; return; }
  el.hidden = false;
  const live = B.filter(b => b.status !== 'offered'), offers = B.filter(b => b.status === 'offered');
  const sig = B.map(b => b.id + b.status + (b.waiting ? 'w' : '')).join(',') + '|' + S.vip + S.pax + '|' + Math.floor(G.time / 300);
  $('bookSub').textContent = S.vip ? `${live.length} booked · ${offers.length} on offer` : `${offers.length} on offer`;
  if (sig === UI.bookSig) return; UI.bookSig = sig;
  if (!S.vip) { $('bookList').innerHTML = `<li class="empty">Needs the Kingfisher or the Albatross from Halyard Boatyard. Bookings are also on the chart (M).</li>`; return; }
  const full = live.length >= 2;
  const item = b => {
    const mins = Math.round((b.pickupAt - G.time) / 60);
    const st = b.status === 'aboard' ? ['aboard', 'go'] : b.waiting ? [`waiting now · leaves ${hhmm(b.pickupAt + VIP_GRACE * 60)}`, 'go'] : b.status === 'accepted' ? [`pickup in ${mins} min`, mins < 30 ? 'soon' : ''] : [`pickup in ${mins} min`, ''];
    const why = b.size > S.pax ? `Needs ${b.size} seats` : full ? 'Two booked' : '';
    return `<li class="bk ${b.status !== 'offered' ? 'acc' : ''}"><div class="l1"><span class="star">★</span> <b>${hhmm(b.pickupAt)}</b>${DOCKS[b.from].short} → ${DOCKS[b.dest].short} · ${b.size} guests</div>` +
      (b.status === 'offered' ? `<button class="btn ${why ? '' : 'primary'}" data-act="accept" data-id="${b.id}" ${why ? 'disabled' : ''}>${why || 'Accept'}</button>` : '<span></span>') +
      `<div class="l2 ${st[1]}">${capFirst(b.client)} · ${money(b.fee)} · ${st[0]}</div></li>`;
  };
  $('bookList').innerHTML = live.map(item).join('') + offers.map(item).join('');
}
function renderChecklist() {
  const box = $('checklist');
  if (G.tutDone) { box.hidden = true; return; }
  box.hidden = false;
  const sig = G.tut; if (sig === UI.tutSig) return; UI.tutSig = sig;
  $('checkList').innerHTML = TUT.map((s, i) => i < G.tut - 1 || i > G.tut + 1 ? '' : `<li value="${i + 1}" class="${i < G.tut ? 'done' : i === G.tut ? 'now' : ''}">${s.t}</li>`).join('');
  $('tutCount').textContent = `step ${Math.min(G.tut + 1, TUT.length)} of ${TUT.length}`;
}

/* ---------- modals ---------- */
function openModal(kind) { sfx.horn(false); state.modal = kind; keys.clear(); hold.helm = hold.bow = hold.stern = 0; $('modal').hidden = false; renderModal(); }
function closeModal() { if (state.modal === 'summary' && G) G.flags.keepWorking = nightKey(); state.autoEnd = false; state.modal = null; state.confirmNew = state.confirmRestart = false; $('modal').hidden = true; }
const KB = k => k.split(' ').map(x => `<kbd>${x}</kbd>`).join(' ');
const KEYS_HTML = `<div class="keys">` + [
  ['W', 'Lever ahead (also ↑). The readout under the lever shows gear and throttle %.'],
  ['S', 'Lever astern (also ↓). It stops at neutral: release and press again to go through.'],
  ['A D', 'Helm to port / starboard (also ← →). With Auto-centre on, the wheel returns to midships when you let go.'],
  ['B', 'Helm amidships'], ['X', 'All levers to neutral'],
  ['I', 'Start / stop the engine (lever in neutral)'],
  ['O', 'Thruster power switch'],
  ['Q E', 'Bow thruster: push the bow to port / starboard (hold)'],
  ['Z C', 'Stern thruster: push the stern to port / starboard (hold)'],
  ['R F', 'Port lever alone on twin-engine boats (T G for starboard)'],
  ['Space', 'Make fast / cast off'],
  ['M', 'Harbour chart: every stop by name, set a course'],
  ['K', 'Autopilot: hold this heading (A/D nudges it). Fitted at the boatyard; standard on the Albatross.'],
  ['L', 'Route autopilot (Albatross option): follows the magenta line to the next stop at the speed you set with W/S, then hands her over. Touch the wheel or a lever, or press X, to take over.'],
  ['J', 'Docking joystick on twin-engine boats: W/S ahead and astern, A/D sideways, Q/E turn on the spot. Let go and she drifts. Standard on the Albatross.'],
  ['H', 'Horn'], ['V', 'North up / head up view'],
  ['N', 'Next engine sound (original, realistic, from the cabin, soft, and the previous cabin version)'],
  ['+ −', 'Zoom (or the mouse wheel)'], ['P', 'Pause (also Esc). Mute is on the top bar.'],
  ['`', 'Debug tools, for testing'],
].map(([k, d]) => `<span>${KB(k)}</span><span>${d}</span>`).join('') + `</div>`;
const SEAMANSHIP_HTML = `<div class="m-cols">
  <div class="m-sec"><h4>The lever</h4><p class="m-p">Single-lever control. The middle detent is neutral. The first bit of travel engages the gear at idle; push further for revs, shown as a % under the lever. Shift through neutral and let the revs fall below about 1,100 rpm, or the gearbox takes a beating.</p></div>
  <div class="m-sec"><h4>Drives and steering</h4><p class="m-p">Outboards and sterndrives swing the whole drive, so they steer well ahead and astern. An inboard with a rudder needs water moving past the blade: astern it's weak until she's moving, and the prop walks the stern to one side. A short burst ahead with the wheel over kicks the stern round. Twin-engine boats steer astern by splitting the levers.</p></div>
  <div class="m-sec"><h4>Coming alongside</h4><p class="m-p">Approach slowly at a shallow angle, get parallel, and stop within a couple of metres of the pier. The dashed ghost shows your berth; it turns green when you can make fast. Every landing is graded Textbook, Clean or Rough, and good landings pay a bonus on the bigger boats.</p></div>
  <div class="m-sec"><h4>Finding your way</h4><p class="m-p">The magenta line is your plotted course, routed around land, piers, buoys and pot floats. Press M for the full chart: it names every stop, shows who is waiting and lets you set a course. The autopilot holds a heading, not a course: in a crosswind you drift off the line and have to correct.</p></div>
  <div class="m-sec"><h4>Engine room</h4><p class="m-p">Stock engines are rated heavy duty and run flat out all day. Re-rated engines give more power but heat up at full throttle: amber means warm, red means ease off now, and at 105°C the engine limits its own power. The engine has to be off before you refuel.</p></div>
  <div class="m-sec"><h4>Fuel</h4><p class="m-p">Every stop has a small fuel float next to its pier (outside the walls at the marinas) at $${PUMP_PRICE.toFixed(2)}/L. Gullhaven Fuel is cheapest at $1.85/L, worth the trip for a big tank. Nobody may be aboard while you fuel, and the engine must be off.</p></div>
  <div class="m-sec"><h4>Money</h4><p class="m-p">Everyone pays the full fare. Smooth rides, early arrivals and clean landings add bonuses on top. Passengers mind three things: pounding through open-water chop at speed (out past the breakwater and the islands), hard turns at speed, and sudden surges or crash stops. The console tells you when they're uneasy. The cost of driving hard is damage: a nudge is free, but the faster you hit something, the bigger the repair bill.</p></div>
  <div class="m-sec"><h4>Your rating</h4><p class="m-p">The stars are the average of your recent rides. Each group rates its trip on comfort first, then punctuality, then the landing. People who give up waiting somewhere else don't count against you; hitting other boats and missing VIP pickups do. Above three stars passengers tip, up to 8% at five, and VIP offers come more often and pay more.</p></div>
  <div class="m-sec"><h4>Marinas</h4><p class="m-p">Town Marina and Gannet Marina are harder stops. As you approach, the harbourmaster gives you a berth: a slip between fingers or, for big boats, a gap between two yachts. Get in without touching anything and fares to and from the marina pay a premium: the tighter the berth, the bigger it is, plus 10% for backing into a slip stern-to. Gannet is the hard one: narrow entrance, double slips and open water outside.</p></div>
  <div class="m-sec"><h4>Route autopilot</h4><p class="m-p">An Albatross option from the boatyard (heading hold is standard). Cast off, get clear, and press L: she follows the magenta line to the next stop at the cruise speed you set with W/S. She eases off for corners and turns on the spot at sharp ones, follows slower boats going her way, gives way to boats crossing ahead, and plots a fresh course round anything slow or stopped in her way. Short of the stop she coasts down and hands her over, on the joystick. Docking is yours. Turn the wheel, grab a lever or press X and you have her; any bump switches it off. It won't start inside a marina: take her out through the entrance first.</p></div>
  <div class="m-sec"><h4>Docking joystick</h4><p class="m-p">On the twin-engine boats a joystick can work both engines and both thrusters for you. It's standard on the Albatross; on the Cormorant the boatyard fits it once she has a stern thruster. Press J below 4 knots. W/S creep ahead and astern, A/D slide her sideways, Q/E turn her on the spot, and a gyro holds the heading while you push. Let go and everything goes to neutral, so she drifts with the wind and tide: judge the gap and stop her yourself. Sideways it is only as strong as the thrusters, about half a knot, so against a strong tide it barely makes ground; come in from downtide. The thrusters still overheat after about half a minute flat out. It switches off above 5 knots, when you make fast, or when you grab a lever.</p></div>
  <div class="m-sec"><h4>VIP work</h4><p class="m-p">The Kingfisher and the Albatross take scheduled VIP bookings from the bookings panel. Bookings come in a couple of hours ahead on the clock, so finish your fares and be there: the party waits 40 minutes past pickup. VIPs pay a set fee plus a smooth-ride bonus that grows with cabin comfort, and up to 25% for a textbook landing; parties of nine or more pay a yacht-charter premium. Their charter is private, so nobody else rides along. Regular passengers pay 1.5× on these boats.</p></div>
</div>`;
function renderModal() {
  const card = $('modalCard'), k = state.modal;
  let h = '';
  const ex = modalExtraHTML(k);
  if (ex != null) h = ex;
  else if (k === 'title') {
    const cont = state.hadSave;
    h = `<div class="m-eyebrow">Harbour taxi simulator</div>
      <h1 class="m-title" id="modalTitle">Gullhaven<br>Water Taxi</h1>
      <p class="m-lead">One small launch, one busy harbour. Start the engine yourself, work the lever and the wheel, put her alongside without scratching the paint, and get people where they're going. Diesel costs money. So do dents.</p>
      <div class="m-row">
        <button class="btn primary" data-act="start">${cont ? `Continue · Day ${G.day} · ${money(G.money)}` : 'Start your first shift'}</button>
        ${cont ? `<button class="btn ${state.confirmNew ? 'danger' : ''}" data-act="new">${state.confirmNew ? 'Tap again to erase your save' : 'New game'}</button>` : ''}
        <button class="btn" data-act="chal">Docking challenges</button>
        <button class="btn" data-act="help">Controls</button>
      </div>${SEAMANSHIP_HTML}`;
  } else if (k === 'help') {
    h = `<div class="m-eyebrow">At the helm</div><h2 class="m-h2" id="modalTitle">Controls</h2>${TOUCH.on ? TOUCH_HELP_HTML : ''}${KEYS_HTML}${CONTROLLER_HTML}${SEAMANSHIP_HTML}${JOBS_HELP_HTML}
      <div class="m-row"><button class="btn primary" data-act="close">Back to the helm</button></div>`;
  } else if (k === 'pause') {
    const fuelTow = towCost('fuel'), yardTow = towCost('yard');
    h = `<div class="m-eyebrow">Day ${G.day} · ${hhmm(G.time)}</div><h2 class="m-h2" id="modalTitle">Paused</h2>
      <p class="m-p">${S.H.name}, ${S.H.cls}. ${G.life.delivered} passengers carried so far, ${money(G.life.earned)} earned.</p>
      <div class="m-row"><button class="btn primary" data-act="close">Resume</button><button class="btn" data-act="map">Chart</button><button class="btn" data-act="help">Controls</button><button class="btn" data-act="chal">Docking challenges</button><button class="btn" data-act="debug">Debug tools</button></div>
      <div class="m-sec"><h4>Engine sound</h4><p class="m-p">Versions to compare. Press N while driving to cycle them, and listen at idle, cruising and flat out.</p>
        <div class="m-row">${Object.entries(ENGINE_SOUNDS).map(([id, nm]) => `<button class="btn ${(G.settings.engineSound || DEFAULT_ENGINE_SOUND) === id ? 'primary' : ''}" data-act="esnd" data-v="${id}">${id.toUpperCase()} · ${nm}</button>`).join('')}</div>
        <div class="m-row"><label class="m-p" for="engVol">Engine volume</label><input type="range" id="engVol" min="0" max="150" step="5" value="${Math.round((G.settings.engineVol ?? 1) * 100)}" style="flex:1;max-width:260px"><span class="m-p" id="engVolV">${Math.round((G.settings.engineVol ?? 1) * 100)}%</span></div></div>
      <div class="m-cols"><div class="m-sec"><h4>Gullhaven Towing</h4><p class="m-p">Out of fuel, aground or just stuck? A towboat will bring you alongside. Takes 45 minutes on the clock.</p>
      <div class="m-row"><button class="btn" data-act="tow" data-to="fuel" ${V.tied ? 'disabled' : ''}>Tow to fuel dock · ${money(fuelTow)}</button><button class="btn" data-act="tow" data-to="yard" ${V.tied ? 'disabled' : ''}>Tow to boatyard · ${money(yardTow)}</button></div>${V.tied ? '<p class="m-p">You are alongside already.</p>' : ''}</div>
      ${touchSettingHTML()}
      <div class="m-sec"><h4>Start over</h4><p class="m-p">Wipes your progress in this browser and puts you back on the Petrel with $1,200.</p><button class="btn danger" data-act="restart">${state.confirmRestart ? 'Tap again to confirm' : 'Restart game'}</button></div></div>`;
  } else if (k === 'yard') h = yardHTML();
  else if (k === 'summary') h = summaryHTML();
  else if (k === 'map') h = mapHTML();
  else if (k === 'debug') h = debugHTML();
  else if (k === 'rank') h = rankHTML();
  card.classList.toggle('wide', k === 'map');
  card.innerHTML = h;
  if (k === 'map') drawChart($('bigChart'));
  if (PAD.on) { const f = card.querySelector('.btn.primary:not([disabled])') || padFocusables(card)[0]; if (f) f.focus(); }
}
function mapHTML() {
  const tgt = nextDest(), drops = new Set(G.aboard.map(g => g.dest));
  const row = id => {
    const D = DOCKS[id], p = PIER_BY_DOCK[id], n = G.docks[id] ? G.docks[id].queue.reduce((a, g) => a + g.size, 0) : 0;
    const isT = tgt && tgt.id === id, here = V.tied && V.tied.pier.dock === id;
    const sub = [D.pax ? (n ? `${n} waiting` : 'nobody waiting') : D.yard ? 'repairs · upgrades · boats' : '', D.fuel ? `fuel $${D.fuel.toFixed(2)}` : '', here ? 'you are here' : `${(Math.hypot(p.x - V.x, p.y - V.y) / 1852).toFixed(2)} nm`].filter(Boolean).join(' · ');
    // who is waiting here, so you can pick your next job from the chart
    const q = G.docks[id] ? G.docks[id].queue : [], k = S.vip ? 1.5 : 1;
    const groups = q.map(g => {
      if (g.vip) return `<li class="vip">★ ${capFirst(g.client)} → ${DOCKS[g.dest].name} · ${money(g.fee)}</li>`;
      const left = Math.max(0, Math.round((g.patience - (G.clock - g.born)) * TS / 60)), big = g.size > S.pax;
      if (g.job) return `<li class="vip">${paxLabel(g)} → ${gDest(g)} · job</li>`;
      return `<li class="${big ? 'big' : left < 15 ? 'late' : ''}"><b>${g.size}</b> ${paxLabel(g).toLowerCase()} → ${DOCKS[g.dest].name} · ${money(Math.round(g.each * g.size * k))} · ${big ? `won't fit` : `${left} min`}</li>`;
    }).join('');
    const mar = D.marina ? `<li class="mar">Marina: up to +${Math.round((MARINAS.find(M => M.id === id).base + .4) * 100)}% for a clean entry</li>` : '';
    return `<div class="mrow"><span class="mdot ${isT ? 'tgt' : D.pax ? '' : D.fuel ? 'fuel' : 'yard'}${drops.has(id) ? ' drop' : ''}">${D.pax ? n : D.fuel ? 'F' : 'Y'}</span><span><span class="nm">${D.name}${drops.has(id) ? ' · drop-off' : ''}</span><span class="sb">${sub}</span>${groups || mar ? `<ul class="mgroups">${groups}${mar}</ul>` : ''}</span><button class="mini ${isT && tgt.manual ? 'lit' : ''}" data-act="course" data-id="${id}" ${here ? 'disabled' : ''}>${isT && tgt.manual ? 'Course set' : 'Set course'}</button></div>`;
  };
  const bk = (G.bookings || []), live = bk.filter(b => b.status !== 'offered').length;
  const vipBtn = b => {
    if (b.status !== 'offered') return `<button class="mini" data-act="course" data-id="${b.status === 'aboard' ? b.dest : b.from}">Set course</button>`;
    const why = !S.vip ? 'VIP boat' : b.size > S.pax ? `${b.size} seats` : live >= 2 ? 'Two booked' : '';
    return `<button class="mini ${why ? '' : 'lit'}" data-act="acceptm" data-id="${b.id}" ${why ? 'disabled' : ''}>${why || 'Accept'}</button>`;
  };
  const vipList = bk.length ? `<h4>VIP bookings</h4>` + bk.map(b => `<div class="mrow"><span class="mdot yard">★</span><span><span class="nm">${hhmm(b.pickupAt)} · ${DOCKS[b.from].name}</span><span class="sb">${capFirst(b.client)}, ${b.size} guests → ${DOCKS[b.dest].short} · ${money(b.fee)}${b.status === 'offered' ? '' : ' · booked'}</span></span>${vipBtn(b)}</div>`).join('') : '';
  return `<div class="m-eyebrow">Harbour chart · Day ${G.day} · ${hhmm(G.time)}</div><h2 class="m-h2" id="modalTitle">Gullhaven Harbour</h2>
    <div class="mapwrap"><div><canvas id="bigChart" aria-label="Chart of Gullhaven Harbour. Click a stop to set a course."></canvas>
      <div class="legend"><span><i style="background:var(--muted)"></i>Passenger stop (people waiting)</span><span><i style="background:#2E7D86"></i>Marina</span><span><i style="background:var(--port)"></i>Fuel (small dots: fuel floats)</span><span><i style="background:var(--lamp)"></i>Boatyard</span><span><i style="background:var(--magenta)"></i>Your course</span><span><i style="background:transparent;box-shadow:0 0 0 2px var(--magenta)"></i>Drop-off for people aboard</span><span><i style="background:#EE9A2E"></i>Pot floats</span><span><i style="background:transparent;box-shadow:0 0 0 2px var(--lamp)"></i>VIP pickup</span></div></div>
      <aside class="maplist"><h4>Passenger stops</h4>${['otq', 'fm', 'ft', 'cb', 'lh', 'isl'].map(row).join('')}<h4>Marinas · harder berths, bigger fares</h4>${['tm', 'gm'].map(row).join('')}${jobMapRow()}<h4>Fuel and repairs</h4>${['fuel', 'yard'].map(row).join('')}<div class="mrow"><span class="mdot fuel">f</span><span><span class="nm">Fuel floats at every stop</span><span class="sb">$${PUMP_PRICE.toFixed(2)}/L · next to each pier, outside each marina · empty boat only</span></span><span></span></div>${vipList}</aside></div>
    <div class="m-row"><button class="btn primary" data-act="close">Back to the helm</button>${G.navTarget ? '<button class="btn" data-act="clearcourse">Clear course</button>' : ''}</div>`;
}
function debugHTML() {
  const B = (f, v, label, on) => `<button class="btn ${on ? 'primary' : ''}" data-act="dbg" data-f="${f}" data-v="${v}">${label}</button>`;
  const ups = UPGRADES.map(u => B('up', u.id, u.ladder ? `Engine: ${RATINGS[G.boat.up.engine || 0].name}` : `${u.name} ${G.boat.up[u.id] || 0}/${u.max}`)).join('');
  return `<div class="m-eyebrow">For testing</div><h2 class="m-h2" id="modalTitle">Debug tools</h2>
    <p class="m-p">Everything here applies at once and saves with your game. ${money(G.money)} · ${S.H.name} · fuel ${G.boat.fuel.toFixed(0)}/${S.fuelCap.toFixed(0)} L · hull ${Math.round(G.boat.cond.hull)}% · ${hhmm(G.time)}.</p>
    <div class="dbg">
      <div class="m-sec"><h4>Money</h4><div class="m-row">${B('money', 1000, '+$1,000')}${B('money', 10000, '+$10,000')}${B('money', 100000, '+$100,000')}</div></div>
      <div class="m-sec"><h4>Boat</h4><div class="m-row">${B('refuel', 0, 'Refuel')}${B('repair', 0, 'Repair')}${B('battery', 0, 'Charge and cool')}</div></div>
      <div class="m-sec"><h4>Switch boat (free)</h4><div class="m-row">${HULL_ORDER.map(id => B('hull', id, HULLS[id].name, id === G.boat.hull)).join('')}</div></div>
      <div class="m-sec"><h4>Upgrades (click to step a level)</h4><div class="m-row">${B('maxup', 0, 'Fit everything')}${B('resetup', 0, 'Back to stock')}${ups}</div></div>
      <div class="m-sec"><h4>Time of day</h4><div class="m-row">${[7, 12, 17.5, 20.5, 23].map(h => B('time', h, hhmm(h * 3600))).join('')}</div></div>
      <div class="m-sec"><h4>Wind</h4><div class="m-row">${[[.3, 'Calm'], [4, 'Breeze'], [8, 'Fresh'], [14, 'Gale']].map(([v, l]) => B('wind', v, l)).join('')}</div></div>
      <div class="m-sec"><h4>Jump alongside</h4><div class="m-row">${Object.keys(DOCKS).filter(id => !DOCKS[id].float).map(id => B('dock', id, DOCKS[id].short)).join('')}${B('dock', 'otqF', 'OTQ fuel float')}</div></div>
      <div class="m-sec"><h4>Harbour right now</h4><p class="m-p dbg-diag">${(() => { const h = hourNow(), n = Object.values(G.docks).reduce((a, d) => a + d.queue.reduce((s, g) => s + g.size, 0), 0); return `${hhmm(G.time)} · demand ${Math.round(demandMult(h) * 100)}% of a normal hour${isQuiet(h) ? ' (quiet hours)' : ''} · ${n} people waiting across the harbour · reputation ${G.rep.toFixed(1)}`; })()}</p></div>
      <div class="m-sec"><h4>Save</h4><div class="m-row">${B('copysave', 0, 'Copy save to clipboard')}${B('showload', 0, 'Paste a save…')}<span class="m-p" id="saveMsg"></span></div><textarea id="saveOut" class="saveout" readonly hidden></textarea>
        <div id="loadBox" hidden><textarea id="saveIn" class="saveout" placeholder="Paste a save here"></textarea><div class="m-row">${B('loadsave', 0, 'Load this save')}</div></div></div>
      <div class="m-sec"><h4>Marina practice</h4><div class="m-row">${B('mtest', 'tm', 'Outside Town Marina')}${B('mtest', 'gm', 'Outside Gannet Marina')}</div></div>
      <div class="m-sec"><h4>World</h4><div class="m-row">${B('crowd', 0, 'Fill every stop')}${B('vip', 0, 'Offer a VIP booking')}${B('hot', 0, 'Engine to 99°C')}${B('tut', 0, 'Skip tutorial')}</div></div>
    </div>
    <div class="m-row"><button class="btn primary" data-act="close">Back to the helm</button></div>`;
}
const BOAT_BLURB = {
  petrel: 'Forgiving starter. The outboard swings with the wheel, so she steers well ahead and astern.',
  tern: 'The step up: twice the seats and a bow thruster. Single inboard and rudder, so she backs badly until she has way on.',
  kingfisher: 'Varnished-wood water limousine. Takes VIP bookings and charges 1.5× fares. Quick and nimble; the skill is a smooth ride and soft landings.',
  cormorant: 'The water bus: 36 seats, so school trips and wedding parties fit with room to spare. Twin screws: split the levers to turn her on the spot.',
  albatross: 'Luxury motor yacht for big VIP parties. Heavy, catches a lot of wind, bow thruster only: hard to dock, and pays very well when you do it right.',
};
function yardHTML() {
  const tab = state.yardTab;
  let h = `<div class="m-eyebrow">Halyard Boatyard · ${money(G.money)} available</div><h2 class="m-h2" id="modalTitle">${S.H.name}, ${S.H.cls}</h2>
    <div class="tabs" role="tablist">${['upgrades', 'repairs', 'boats'].map(t => `<button class="tab ${t === tab ? 'on' : ''}" data-act="tab" data-tab="${t}" role="tab">${capFirst(t)}</button>`).join('')}</div>`;
  if (tab === 'upgrades') {
    const cur = G.boat.up.engine || 0, H = S.H;
    const rung = (R, i) => {
      const hp = Math.round(H.hp * R.mult / 5) * 5, c = i > cur ? engineCost(i) : 0, can = i > cur && G.money >= c;
      return `<div class="rung ${i === cur ? 'cur' : i < cur ? 'past' : ''}"><b>${i ? R.name : 'Heavy duty'}</b><span class="hp">${S.engines > 1 ? '2 × ' : ''}${hp} hp${i === 0 ? ' · stock' : ''}</span>
        <div class="pw" title="Power"><i style="width:${Math.round(R.mult / 1.6 * 100)}%"></i></div>
        <div class="rv"><span>Top speed</span><span>${topSpeedKn(H, i).toFixed(1)} kn</span><span>Flat out</span><span>${R.full}</span><span>Fuel</span><span>${R.fuel > 1 ? '+' + Math.round((R.fuel - 1) * 100) + '%' : 'normal'}</span></div>
        <p class="note">${R.note}</p>
        ${i === cur ? '<span class="hp">Fitted</span>' : i < cur ? '<span class="hp">Superseded</span>' : `<button class="btn ${can ? 'primary' : ''}" data-act="eng" data-lvl="${i}" ${can ? '' : 'disabled'}>${i === 3 ? 'Repower' : 'Re-rate'} · ${money(c)}</button>`}</div>`;
    };
    h += `<div class="cards"><div class="card wide"><h5>Engine rating<span>${RATINGS[cur].name}</span></h5>
      <div class="sub">Engine makers rate the same engine for more power when it works less hard. A higher rating makes her faster, but full throttle heats the engine, so you can only hold it for a while: watch the temperature. A repower fits a bigger engine that can run flat out all day.</div>
      <div class="rungs">${RATINGS.map(rung).join('')}</div></div>` + UPGRADES.filter(u => !u.ladder && !(u.twin && S.engines < 2) && !(u.hulls && !u.hulls.includes(G.boat.hull))).map(u => {
      const lvl = G.boat.up[u.id] || 0, c = upgradeCost(u), stock = (u.id === 'bow' && S.H.bow && lvl === 1) || (u.id === 'stern' && S.H.stern) || (u.id === 'autopilot' && S.H.ap) || (u.id === 'comfort' && S.H.comfort && lvl === S.H.comfort) || (u.id === 'joy' && S.H.joy), blk = c == null ? null : upgradeBlock(u);
      const lv = Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      return `<div class="card"><h5>${u.name}<span>${c == null ? 'Fitted' : money(c)}</span></h5><div class="lvl">${lv}</div><div class="sub">${u.desc}${stock ? ' Standard on this boat.' : ''}</div>
        ${c == null ? '' : blk ? `<button class="btn" disabled>${blk}</button>` : `<button class="btn ${G.money >= c ? 'primary' : ''}" data-act="up" data-id="${u.id}" ${G.money >= c ? '' : 'disabled'}>${lvl ? 'Upgrade to stage ' + (lvl + 1) : 'Fit it'}</button>`}</div>`;
    }).join('') + `</div>`;
  } else if (tab === 'repairs') {
    const r = repairCost(), c = G.boat.cond, tot = r.hull + r.gear + r.engine;
    h += `<table class="sumtab"><tr><td>Hull</td><td>${Math.round(c.hull)}%</td><td>${money(r.hull)}</td></tr><tr><td>Gearbox</td><td>${Math.round(c.gear)}%</td><td>${money(r.gear)}</td></tr><tr><td>Engine</td><td>${Math.round(c.engine)}%</td><td>${money(r.engine)}</td></tr><tr class="total"><td>Total</td><td></td><td>${money(tot)}</td></tr></table>
      <p class="m-p">Below 25% hull, passengers refuse to board. A worn gearbox slips under load, and a tired engine loses power. Engine hours: ${Math.round(G.boat.hours).toLocaleString('en-US')}.</p>
      <div class="m-row"><button class="btn primary" data-act="repair" ${tot && G.money >= tot ? '' : 'disabled'}>${tot ? 'Repair everything · ' + money(tot) : 'Nothing to fix'}</button></div>`;
  } else {
    const ti = tradeIn();
    h += `<p class="m-p">Your ${S.H.name} is worth ${money(ti)} in trade, including what you've spent on upgrades. Upgrades stay with the old boat.${G.aboard.length ? ' Drop your passengers off before changing boats.' : ''}</p><div class="cards">` + HULL_ORDER.map(id => {
      const H = HULLS[id], own = id === G.boat.hull, net = H.price - ti, can = !own && G.money >= net && !G.aboard.length;
      return `<div class="card ${own ? 'owned' : ''}"><h5>${H.name}<span>${own ? 'Yours' : money(H.price)}</span></h5><div class="sub">${H.cls}${H.vip ? '<span class="vipbadge">VIP</span>' : ''}</div>
        <div class="spec"><span>Seats</span><b>${H.pax}</b><span>Drive</span><b>${DRIVE_TEXT[H.drive]}</b><span>Engines</span><b>${H.engines > 1 ? '2 × ' : ''}${H.hp} hp</b><span>Top speed</span><b>${topSpeedKn(H).toFixed(0)} kn</b><span>Tank</span><b>${H.fuelCap} L</b><span>Thrusters</span><b>${H.bow && H.stern ? 'bow + stern' : H.bow ? 'bow' : 'none'}</b><span>Length</span><b>${H.L} m</b><span>Autopilot</span><b>${H.ap ? 'standard' : 'option'}</b></div>
        <div class="sub">${BOAT_BLURB[id]}</div>
        ${own ? '' : `<button class="btn ${can ? 'primary' : ''}" data-act="buy" data-id="${id}" ${can ? '' : 'disabled'}>${net > 0 ? `Trade in and pay ${money(net)}` : `Trade in and get ${money(-net)} back`}</button>`}</div>`;
    }).join('') + `</div>`;
  }
  h += `<div class="m-row"><button class="btn" data-act="close">Back to the boat</button></div>`;
  return h;
}
function summaryHTML() {
  const s = G.stats, inc = s.fares + s.tips + (s.jobs || 0), out = s.fuel + s.repairs + s.upgrades + s.fines + s.tow, net = inc - out;
  const op = inc - s.fuel - s.repairs - s.fines - s.tow;
  const verdict = op > 1500 ? 'A cracking day' : op > 400 ? 'A solid shift' : op > 0 ? 'Paid the bills' : 'Ran at a loss';
  const W = makeWeather(G.day + 1), kn = W.base * KN;
  const row = (l, v, neg) => `<tr><td>${l}</td><td class="${v ? (neg ? 'neg' : 'pos') : ''}">${v ? (neg ? '−' : '+') + money(v).replace('−', '') : '—'}</td></tr>`;
  return `<div class="m-eyebrow">Day ${G.day} · shift report</div><h2 class="m-h2" id="modalTitle">${verdict}</h2>
    <table class="sumtab">${row('Fares and VIP fees', s.fares)}${row('Bonuses', s.tips)}${s.jobs ? row('Jobs board', s.jobs) : ''}${row(`Fuel (${s.fuelL.toFixed(0)} L burned)`, s.fuel, 1)}${row('Repairs', s.repairs, 1)}${row('Upgrades and boats', s.upgrades, 1)}${row('Towing', s.tow, 1)}
    <tr class="total"><td>Net</td><td>${(net < 0 ? '−' : '+') + money(Math.abs(net))}</td></tr></table>
    <p class="m-p" style="margin-top:12px">Operating profit before upgrades: ${(op < 0 ? '−' : '') + money(Math.abs(op))}. ${s.delivered} passengers on ${s.trips} trips · ${s.dockings} landings, ${s.smooth} of them textbook · ${s.impacts} bumps.</p>
    <p class="m-p">${s.rides ? `Passengers rated today's rides ${(s.rideSum / s.rides).toFixed(1)}★ on average. ` : ''}Your rating is ${G.rep.toFixed(1)}★${tipRate() ? `, so passengers tip ${Math.round(tipRate() * 100)}%` : ''}.</p>
    <p class="m-p">Tomorrow: ${forecastText(W)}</p><p class="m-p">Licence: ${RANKS[licRank()].name}, ${G.lic.xp} XP${licProgress().next ? `, ${licProgress().need} to ${licProgress().next.name}` : ''}.</p>${state.autoEnd ? '<p class="m-p">You tied up after one in the morning, so the shift ended there.</p>' : ''}
    <div class="m-row"><button class="btn primary" data-act="nextday">Start day ${G.day + 1}</button><button class="btn" data-act="keepworking">Keep working tonight</button></div>`;
}
function onModalClick(e) {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act;
  if (modalExtra(a, b)) return;
  if (a === 'start') { sfx.init(); closeModal(); }
  else if (a === 'new') { if (!state.confirmNew) { state.confirmNew = true; renderModal(); } else { resetGame(); closeModal(); sfx.init(); } }
  else if (a === 'help') { state.modal = 'help'; renderModal(); }
  else if (a === 'esnd') { setEngineSound(b.dataset.v); renderModal(); }
  else if (a === 'close') closeModal();
  else if (a === 'tow') { tow(b.dataset.to, ''); closeModal(); }
  else if (a === 'restart') { if (!state.confirmRestart) { state.confirmRestart = true; renderModal(); } else { resetGame(); closeModal(); } }
  else if (a === 'tab') { state.yardTab = b.dataset.tab; renderModal(); }
  else if (a === 'up') { buyUpgrade(b.dataset.id); buildConsole(); renderModal(); }
  else if (a === 'repair') { repairAll(); renderModal(); }
  else if (a === 'buy') { if (buyHull(b.dataset.id)) { buildConsole(); snapCamera(); UI.bookSig = ''; } renderModal(); }
  else if (a === 'nextday') { closeModal(); newDay(); saveGame(); }
  else if (a === 'keepworking') closeModal();
  else if (a === 'map' || a === 'debug') { state.modal = a; renderModal(); }
  else if (a === 'course') { setCourse(b.dataset.id); renderModal(); }
  else if (a === 'clearcourse') { G.navTarget = null; V.ap.mode = V.ap.mode === 'nav' ? 'off' : V.ap.mode; routeTick(0, true); renderModal(); }
  else if (a === 'eng') { buyEngine(+b.dataset.lvl); buildConsole(); renderModal(); }
  else if (a === 'acceptm') { acceptBooking(+b.dataset.id); UI.bookSig = ''; renderModal(); }
  else if (a === 'dbg') {
    const f = b.dataset.f, v = b.dataset.v;
    if (f === 'copysave') { // copy happens inside the click; if the clipboard is refused, show the text selected instead
      saveGame(); const txt = JSON.stringify(serialize()), ta = $('saveOut'), msg = $('saveMsg');
      const show = () => { ta.value = txt; ta.hidden = false; ta.focus(); ta.select(); msg.textContent = 'Clipboard blocked: the save is selected below, copy it with Ctrl+C or ⌘C.'; };
      try { navigator.clipboard.writeText(txt).then(() => { msg.textContent = `Copied (${(txt.length / 1024).toFixed(1)} KB). Paste it into the chat.`; }, show); } catch (e) { show(); }
      return;
    }
    if (f === 'showload') { $('loadBox').hidden = false; $('saveIn').focus(); return; }
    if (f === 'loadsave') {
      let d = null; try { d = JSON.parse($('saveIn').value.trim()); } catch (err) { }
      if (!d || !d.G || d.G.ver !== 1) { $('saveMsg').textContent = "That doesn't look like a Gullhaven save."; return; }
      applyState(d); aiInit(); updateEnv(); buildConsole(); snapCamera(); FX.length = 0; saveGame(); UI.dockSig = UI.manSig = UI.bookSig = ''; closeModal();
      radio(`Save loaded: day ${G.day}, ${hhmm(G.time)}, ${S.H.name}.`, 'info', 'Debug'); return;
    }
    if (f === 'mtest') { DEBUG.marinaTest(v); snapCamera(); }
    else if (f === 'money') DEBUG.money(+v); else if (f === 'refuel') DEBUG.refuel(); else if (f === 'repair') DEBUG.repair(); else if (f === 'battery') DEBUG.battery();
    else if (f === 'hull') { DEBUG.hull(v); buildConsole(); snapCamera(); UI.bookSig = ''; }
    else if (f === 'up') { const u = UPGRADES.find(x => x.id === v); G.boat.up[v] = ((G.boat.up[v] || 0) + 1) % (u.max + 1); S = spec(G.boat); G.boat.fuel = Math.min(G.boat.fuel, S.fuelCap); buildConsole(); UI.bookSig = ''; }
    else if (f === 'maxup') { DEBUG.maxUp(); buildConsole(); } else if (f === 'resetup') { DEBUG.resetUp(); buildConsole(); }
    else if (f === 'time') DEBUG.time(+v); else if (f === 'wind') { DEBUG.wind(+v); updateEnv(); }
    else if (f === 'dock') { DEBUG.dock(v); snapCamera(); } else if (f === 'crowd') DEBUG.crowd(); else if (f === 'tut') DEBUG.skipTut();
    else if (f === 'vip') DEBUG.vip(); else if (f === 'hot') DEBUG.hot();
    UI.dockSig = UI.manSig = ''; saveGame(); renderModal();
  }
}
function chartClick(e) {
  const c = e.target; if (!c || c.id !== 'bigChart') return;
  const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let best = null, bd = 1e9; for (const h of CHART_HITS) { const d = Math.hypot(h.x - x, h.y - y); if (d < h.r + 14 && d < bd) { bd = d; best = h; } }
  if (best && !(V.tied && V.tied.pier.dock === best.id)) { setCourse(best.id); renderModal(); }
}
function resetGame() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { }
  newGame(); applyState({ G }); aiInit(); updateEnv(); buildConsole(); snapCamera(); FX.length = 0; RADIO.length = 0;
  introRadio(); state.hadSave = false; saveGame();
}
function introRadio() {
  radio('Morning, skipper. Petrel is alongside Gullhaven Fuel on a quarter tank: fill her up, then two tourists at Old Town Quay need a ride to the Island Resort. Press M for the chart.', 'warn', 'Dispatch');
}

/* ---------- keyboard ---------- */
const GAME_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'z', 'c', 'x', 'b', 'i', 'o', 'h', 'v', 'p', 'm', 'n', 'k', 'j', 'l', '`', 'r', 'f', 't', 'g', 'space', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '=', '+', '-', 'escape', 'f1']);
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target && e.target.closest && e.target.closest('input,textarea,select')) return;
  const k = e.key === ' ' ? 'space' : (e.key || '').toLowerCase();
  if (state.modal) {
    if (k === 'escape' || (k === 'p' && state.modal === 'pause') || (k === 'm' && state.modal === 'map') || (k === '`' && state.modal === 'debug')) { e.preventDefault(); if (state.modal !== 'title') closeModal(); }
    return;
  }
  if (!GAME_KEYS.has(k)) return;
  e.preventDefault(); sfx.init();
  if (e.repeat) return;
  keys.add(k);
  switch (k) {
    case 'i': ignition(); break;
    case 'space': linesAction(); break;
    case 'x': if (V.ap.mode === 'nav') navOff('All stop. Route autopilot off.'); V.levers.fill(0); break;
    case 'b': V.helm = 0; break;
    case 'o': toggleThr(); break;
    case 'v': toggleCam(); break;
    case 'p': case 'escape': openModal('pause'); break;
    case 'm': openModal('map'); break;
    case 'n': cycleEngineSound(); break;
    case 'k': apEngage(); break;
    case 'j': joyToggle(); break;
    case 'l': navEngage(); break;
    case '`': openModal('debug'); break;
    case 'h': sfx.horn(true); break;
    case '=': case '+': zoomBy(1.2); break;
    case '-': zoomBy(1 / 1.2); break;
    case 'f1': openModal('help'); break;
  }
});
window.addEventListener('keyup', e => {
  const k = e.key === ' ' ? 'space' : (e.key || '').toLowerCase();
  keys.delete(k);
  if (V && ['w', 's', 'arrowup', 'arrowdown'].includes(k)) V.detent.fill(false);
  if (V && (k === 'r' || k === 'f')) V.detent[0] = false;
  if (V && (k === 't' || k === 'g') && V.detent.length > 1) V.detent[1] = false;
  if (k === 'h') sfx.horn(false);
});
window.addEventListener('blur', () => { keys.clear(); if (V) V.detent.fill(false); sfx.horn(false); });

/* ---------- boot ---------- */
function snapCamera() {
  const span = S.L * 6 + 90; cam.zoom = clamp(Math.min(view.w, view.h * 1.5) / span, .5, 14) * cam.user;
  cam.x = V.x; cam.y = V.y; cam.lx = cam.ly = 0; cam.rot = G.northUp ? 0 : -(V.psi + Math.PI / 2);
}
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(.05, Math.max(0, (now - lastT) / 1000)); lastT = now; RT += dt;
  try {
    padPoll(dt);
    if (!state.modal) { update(dt); skipRun(); } else { updateEnv(); fxTick(dt); }
    updateCamera(dt); render(); uiFrame(dt); touchFrame(); chalFrame(); sfx.update();
  } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
function cycleEngineSound() {
  const ids = Object.keys(ENGINE_SOUNDS), cur = G.settings.engineSound || DEFAULT_ENGINE_SOUND, nx = ids[(ids.indexOf(cur) + 1) % ids.length];
  setEngineSound(nx); radio(`Engine sound ${nx.toUpperCase()}: ${ENGINE_SOUNDS[nx]}. Press N for the next one.`, 'info', 'Sound');
}
function setEngineSound(id) { sfx.init(); G.settings.engineSound = id; saveGame(); }
function boot(hot) {
  buildStatic(); aiInit(); wireStatic(); chalWire();
  const fromHot = hot && hot.G;
  const saved = fromHot ? hot : loadSaved();
  state.hadSave = !!saved;
  if (saved) applyState(saved); else { newGame(); applyState({ G }); }
  updateEnv(); buildConsole(); touchApply(); snapCamera();
  if (saved) radio(`Welcome back. Day ${G.day}, ${hhmm(G.time)}. ${S.H.name} is ${V.tied ? 'alongside ' + DOCKS[V.tied.pier.dock].name : 'under way'}.`, 'info', 'Dispatch');
  else introRadio();
  if (!fromHot) openModal('title');
  requestAnimationFrame(t => { lastT = t; frame(t); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { buildMinimapBase(); });
}
window.__gullhaven = { get G() { return G; }, get V() { return V; }, get S() { return S; }, update, linesAction, ignition, boardAll, startPump, keys, cam };
if (window.claude && window.claude.hot && window.claude.hot.snapshot) { try { window.claude.hot.snapshot(() => (state.careerStash || (G && V ? serialize() : {}))); } catch (e) { } }
if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(boot);
else boot((window.claude && window.claude.hot && window.claude.hot.data) || {});
