// ui.js — camera, input, menu, HUD and the main loop.
(() => {
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d'), mini = $('mini'), mctx = mini.getContext('2d');
  let cw = 0, ch = 0, dpr = 1;
  const cam = { x: 0, y: 0, z: 2 };
  const ui = { place: null, wx: null, wy: null, valid: false, why: '', hoverB: null, sel: null, ax: null, ay: null, aimAng: 0, aiming: false };
  const opts = { size: 550, diff: 'normal' };
  try { const o = JSON.parse(localStorage.getItem('quarantine.opts') || '{}'); if ([400, 550, 750].includes(o.size)) opts.size = o.size; if (DIFF[o.diff]) opts.diff = o.diff; } catch (e) { /* storage unavailable */ }
  const saveOpts = () => { try { localStorage.setItem('quarantine.opts', JSON.stringify(opts)); } catch (e) { /* storage unavailable */ } };
  let current = null, loadToken = 0, endShown = false, infoFlash = 0, infoMsg = '';
  const cache = new Map();
  const KINDS = Object.keys(UNITS).concat(Object.keys(AIR));

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = innerWidth; ch = innerHeight;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    mini.width = Math.round(mini.clientWidth * dpr) || 184; mini.height = Math.round(mini.clientHeight * dpr) || 184;
    if (G.state === 'play' && Render.world) Render.minimap(mctx, mini.width, mini.height, cam, cw, ch);
  }
  addEventListener('resize', resize);
  resize();

  // ---------- camera ----------
  const zMin = () => (Render.world ? Math.min(cw, ch - 140) / Render.world.S * 0.95 : 1);
  function clampCam() {
    const S = Render.world ? Render.world.S : 500;
    cam.z = Math.max(zMin() * 0.8, Math.min(16, cam.z));
    cam.x = Math.max(0, Math.min(S, cam.x)); cam.y = Math.max(0, Math.min(S, cam.y));
  }
  const toWorld = (sx, sy) => [(sx - cw / 2) / cam.z + cam.x, (sy - ch / 2) / cam.z + cam.y];
  function zoomAt(sx, sy, f) {
    const [wx, wy] = toWorld(sx, sy);
    cam.z *= f; clampCam();
    const [nx, ny] = toWorld(sx, sy);
    cam.x += wx - nx; cam.y += wy - ny; clampCam();
  }

  // ---------- menu ----------
  const PRESETS = [['Times Square, New York', 40.758, -73.9855], ['Shibuya, Tokyo', 35.6595, 139.7005], ['Montmartre, Paris', 48.8867, 2.3431],
    ['Copacabana, Rio', -22.9711, -43.1822], ['Camden, London', 51.539, -0.1426], ['Kreuzberg, Berlin', 52.4986, 13.4033]];
  const pre = $('presets');
  for (const [n, lat, lon] of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = n;
    b.onclick = () => loadPlace(lat, lon, n);
    pre.appendChild(b);
  }
  function setStatus(t, err) { $('status').textContent = t; $('status').className = err ? 'err' : ''; }
  function useWorld(M, label, src) {
    current = { M, label, src };
    Render.setWorld(M);
    cam.x = M.S / 2; cam.y = M.S / 2; cam.z = zMin() * 1.5;
    $('chosen').textContent = label;
    $('play').disabled = false;
  }
  function genTown(seed) {
    const s = seed == null ? (Math.random() * 1e9) | 0 : seed;
    useWorld(SMap.generate(s, opts.size), 'Generated town', { type: 'gen', seed: s });
    setStatus('');
  }
  async function loadPlace(lat, lon, name) {
    const tok = ++loadToken, key = `${lat.toFixed(5)},${lon.toFixed(5)},${opts.size}`, src = { type: 'osm', lat, lon, name };
    $('results').textContent = '';
    if (cache.has(key)) { useWorld(cache.get(key), name, src); setStatus(''); return; }
    $('play').disabled = true;
    $('chosen').textContent = name + ' (loading…)';
    try {
      const M = await SMap.fetchOSM(lat, lon, opts.size, name, t => { if (tok === loadToken) setStatus(t); });
      if (tok !== loadToken) return;
      cache.set(key, M);
      useWorld(M, name, src);
      setStatus(`Loaded ${M.buildings.length} buildings and ${M.roads.length} streets.`);
    } catch (e) {
      if (tok !== loadToken) return;
      setStatus(e.message + ' Try again, choose a smaller map, or play a generated town.', true);
      if (current) { $('chosen').textContent = current.label; $('play').disabled = false; }
    }
  }
  $('srch').addEventListener('submit', async e => {
    e.preventDefault();
    const v = $('q').value.trim();
    if (!v) return;
    const ll = SMap.parseLatLon(v);
    if (ll) { loadPlace(ll.lat, ll.lon, ll.name); return; }
    setStatus('Searching…');
    const list = $('results');
    list.textContent = '';
    try {
      const r = await SMap.geocode(v);
      if (!r.length) { setStatus('Nothing found. Try another spelling, or paste coordinates.', true); return; }
      setStatus('Pick a result:');
      for (const p of r) {
        const li = document.createElement('li'), b = document.createElement('button');
        b.type = 'button'; b.textContent = p.name;
        b.onclick = () => loadPlace(p.lat, p.lon, p.name.split(',').slice(0, 2).join(',').trim());
        li.appendChild(b); list.appendChild(li);
      }
    } catch (err) { setStatus('Place search failed: ' + err.message + ' You can paste coordinates, or play a generated town.', true); }
  });
  $('gen').onclick = () => { loadToken++; genTown(); };
  $('geo').onclick = () => {
    if (!navigator.geolocation) { setStatus('This browser cannot share your location.', true); return; }
    setStatus('Waiting for your location…');
    navigator.geolocation.getCurrentPosition(p => loadPlace(p.coords.latitude, p.coords.longitude, 'Your neighbourhood'),
      err => setStatus('Location unavailable: ' + err.message + '. Search for a place instead.', true), { timeout: 12000 });
  };
  function seg(id, key, onChange) {
    const box = $(id), set = v => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
    set(opts[key]);
    box.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      opts[key] = key === 'size' ? +b.dataset.v : b.dataset.v;
      set(opts[key]); saveOpts(); if (onChange) onChange();
    });
  }
  seg('size', 'size', () => {
    if (!current) return;
    if (current.src.type === 'osm') loadPlace(current.src.lat, current.src.lon, current.src.name);
    else genTown(current.src.seed);
  });
  seg('diff', 'diff');
  $('play').onclick = startMatch;
  $('again').onclick = startMatch;
  $('toMenu').onclick = toMenu;
  $('quit').onclick = toMenu;

  function showHud(on) {
    for (const id of ['top', 'log', 'build', 'mini']) $(id).hidden = !on;
    if (!on) $('sel').hidden = true;
    $('infoTxt').textContent = '';
  }
  function startMatch() {
    if (!current) return;
    Sfx.init();
    newMatch(current.M, { diff: opts.diff });
    Render.setWorld(current.M);
    const s = G.sites[0];
    cam.x = s.x; cam.y = s.y; cam.z = Math.max(zMin(), Math.min(cw, ch) / 240);
    clampCam();
    G.speed = 1; G.paused = false; setSpeed(1);
    ui.place = null; ui.sel = null; ui.aiming = false;
    endShown = false;
    $('menu').hidden = true; $('end').hidden = true;
    showHud(true); resize();
    $('hName').textContent = current.label;
    buildBar();
  }
  function toMenu() {
    G.state = 'menu';
    showHud(false);
    $('end').hidden = true; $('menu').hidden = false;
    if (current) Render.setWorld(current.M);
  }

  // ---------- build bar ----------
  function buildBar() {
    const nav = $('build');
    nav.textContent = '';
    KINDS.forEach((k, i) => {
      const def = UNITS[k] || AIR[k];
      if (k === 'heli') { const s = document.createElement('i'); s.className = 'sep'; nav.appendChild(s); }
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'unit' + (AIR[k] ? ' air' : ''); b.dataset.k = k; b.title = def.desc;
      const n = document.createElement('span'), c = document.createElement('span'), kb = document.createElement('kbd'), cd = document.createElement('i');
      n.className = 'n'; n.textContent = def.name; c.className = 'c'; c.textContent = '$' + def.cost; kb.textContent = String(i + 1); cd.className = 'cd';
      b.append(n, c, kb, cd);
      b.onclick = () => choose(k);
      nav.appendChild(b);
    });
    refreshBar();
  }
  function refreshBar() {
    for (const b of $('build').children) {
      const k = b.dataset.k;
      if (!k) continue;
      const def = UNITS[k] || AIR[k], air = !!AIR[k];
      b.disabled = G.money < def.cost || (air && (G.phase !== 'outbreak' || G.cd[k] > 0));
      b.setAttribute('aria-pressed', String(ui.place === k));
      if (air) b.lastChild.style.width = (G.cd[k] / def.cd * 100).toFixed(1) + '%';
    }
  }
  function choose(k) {
    if (G.state !== 'play') return;
    ui.place = ui.place === k ? null : k;
    ui.sel = null; ui.aiming = false;
    refreshBar(); updateGhost(); showSel();
  }
  function cancel() { ui.place = null; ui.aiming = false; ui.sel = null; refreshBar(); showSel(); }
  function flash(msg) { infoMsg = msg; infoFlash = 2; }
  function updateGhost() {
    if (!ui.place || ui.wx == null || G.state !== 'play') { ui.hoverB = null; return; }
    const k = ui.place, r = canPlace(k, ui.aiming ? ui.ax : ui.wx, ui.aiming ? ui.ay : ui.wy);
    ui.valid = r.ok; ui.why = r.why;
    ui.hoverB = UNITS[k] && (UNITS[k].place === 'roof' || UNITS[k].place === 'building') ? r.b || null : null;
  }

  // ---------- selection ----------
  function unitAt(x, y) {
    let best = null, bd = Math.max(1.5, 12 / cam.z);
    for (const u of G.units) {
      let d;
      if (u.kind === 'zone') d = Math.hypot(u.x - x, u.y - y) < u.R ? 0 : 1e9;
      else if (u.poly) d = SMap.pip(u.poly.pts, x, y) ? 0 : Math.hypot(u.x - x, u.y - y) - 2;
      else d = Math.hypot(u.x - x, u.y - y) - u.r;
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
  function showSel() {
    const u = ui.sel, box = $('sel');
    if (!u || u.dead || G.state !== 'play') { box.hidden = true; ui.sel = null; return; }
    box.hidden = false;
    const U = UNITS[u.kind];
    $('sName').textContent = U.name + (u.lvl > 1 ? ' ★' : '');
    $('sHp').textContent = u.max ? `Health ${Math.max(0, Math.ceil(u.hp))} / ${u.max}${u.breached ? ' · BREACHED' : ''}` : 'On a rooftop, out of reach';
    $('sExtra').textContent = u.cap ? `Sheltering ${u.count} of ${u.cap}` : u.st.range ? `Range ${u.st.range} m` : '';
    const uc = upgradeCost(u), rc = repairCost(u);
    $('sUp').textContent = uc ? `Upgrade  $${uc}` : 'Fully upgraded';
    $('sUp').disabled = !uc || G.money < uc;
    $('sRep').textContent = rc ? `Repair  $${rc}` : 'No damage';
    $('sRep').disabled = !rc || G.money < rc;
    $('sSell').textContent = `Sell  +$${sellValue(u)}`;
  }
  $('sUp').onclick = () => { if (ui.sel) upgrade(ui.sel); showSel(); };
  $('sRep').onclick = () => { if (ui.sel) repair(ui.sel); showSel(); };
  $('sSell').onclick = () => { if (ui.sel) { sell(ui.sel); ui.sel = null; } showSel(); };

  function click(sx, sy) {
    if (G.state !== 'play') return;
    const [x, y] = toWorld(sx, sy);
    if (ui.place) {
      const k = ui.place;
      if (k === 'bomber') return;
      const r = AIR[k] ? callAir(k, x, y) : place(k, x, y);
      if (!r.ok) flash(r.why);
      else if (!keys.has('shift') || AIR[k]) ui.place = null;
      refreshBar(); updateGhost();
      return;
    }
    ui.sel = unitAt(x, y);
    showSel();
  }

  // ---------- pointer, wheel, keys ----------
  const pts = new Map(), keys = new Set();
  let drag = null, pinch = null;
  function setHover(sx, sy) { [ui.wx, ui.wy] = toWorld(sx, sy); updateGhost(); }
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch (err) { /* not capturable; fine */ } };
  cv.addEventListener('pointerdown', e => {
    capture(cv, e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.button === 2) { cancel(); return; }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: cam.z }; drag = null; ui.aiming = false;
      return;
    }
    drag = { x0: e.clientX, y0: e.clientY, cx: cam.x, cy: cam.y, moved: false, btn: e.button };
    setHover(e.clientX, e.clientY);
    if (ui.place === 'bomber' && G.state === 'play' && e.button === 0) { ui.aiming = true; ui.ax = ui.wx; ui.ay = ui.wy; updateGhost(); }
  });
  cv.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d / cam.z);
      return;
    }
    setHover(e.clientX, e.clientY);
    if (!drag) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (ui.aiming) { if (Math.hypot(ui.wx - ui.ax, ui.wy - ui.ay) > 2) ui.aimAng = Math.atan2(ui.wy - ui.ay, ui.wx - ui.ax); return; }
    if (!drag.moved && Math.hypot(dx, dy) > 6) drag.moved = true;
    if (drag.moved) { cam.x = drag.cx - dx / cam.z; cam.y = drag.cy - dy / cam.z; clampCam(); }
  });
  cv.addEventListener('pointerup', e => {
    pts.delete(e.pointerId);
    if (pinch) { if (pts.size < 2) pinch = null; drag = null; return; }
    if (!drag) return;
    if (ui.aiming) {
      ui.aiming = false;
      const r = callAir('bomber', ui.ax, ui.ay, ui.aimAng);
      if (!r.ok) flash(r.why); else ui.place = null;
      ui.ax = ui.ay = null; refreshBar();
    } else if (!drag.moved && drag.btn === 0) click(e.clientX, e.clientY);
    drag = null;
  });
  cv.addEventListener('pointercancel', e => { pts.delete(e.pointerId); drag = null; pinch = null; ui.aiming = false; });
  cv.addEventListener('pointerleave', () => { if (!drag) ui.wx = null; });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  const miniJump = e => {
    if (!Render.world || !(e.buttons & 1)) return;
    const r = mini.getBoundingClientRect();
    cam.x = (e.clientX - r.left) / r.width * Render.world.S; cam.y = (e.clientY - r.top) / r.height * Render.world.S; clampCam();
  };
  mini.addEventListener('pointerdown', e => { capture(mini, e.pointerId); miniJump(e); });
  mini.addEventListener('pointermove', miniJump);

  function setSpeed(s) {
    if (s === 0) G.paused = !G.paused; else { G.speed = s; G.paused = false; }
    document.querySelectorAll('.speed button').forEach(b => {
      const v = +b.dataset.speed;
      b.setAttribute('aria-pressed', String(v === 0 ? G.paused : !G.paused && v === G.speed));
    });
  }
  document.querySelector('.speed').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setSpeed(+b.dataset.speed); });
  $('go').onclick = () => { startOutbreak(); };
  const muteLabel = () => { $('mute').textContent = Sfx.muted ? 'Muted' : 'Sound'; };
  $('mute').onclick = () => { Sfx.init(); Sfx.toggle(); muteLabel(); };
  muteLabel();

  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (G.state !== 'play') return;
    if (k === ' ') { e.preventDefault(); setSpeed(0); }
    else if (k === 'escape') cancel();
    else if (k === 'enter') startOutbreak();
    else if (/^[1-7]$/.test(k)) choose(KINDS[+k - 1]);
    else if (k === 'm') { Sfx.toggle(); muteLabel(); }
    else if (k === 'u' && ui.sel) { upgrade(ui.sel); showSel(); }
    else if (k === 'r' && ui.sel) { repair(ui.sel); showSel(); }
    else if (k === '+' || k === '=') zoomAt(cw / 2, ch / 2, 1.25);
    else if (k === '-') zoomAt(cw / 2, ch / 2, 0.8);
  });
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  // ---------- HUD ----------
  let logKey = '';
  const setText = (id, v) => { const el = $(id), s = String(v); if (el.textContent !== s) el.textContent = s; };
  function hud() {
    let free = 0, turning = 0;
    for (const c of G.civs) if (c.st === 3) turning++; else free++;
    const sh = sheltered(), T = G.total, pc = v => Math.max(0, v / T * 100).toFixed(2) + '%';
    $('bSafe').style.width = pc(sh); $('bFree').style.width = pc(free); $('bInf').style.width = pc(G.infected + turning); $('bDead').style.width = pc(G.dead);
    setText('nSafe', sh); setText('nFree', free); setText('nZed', G.zs.length); setText('nLost', G.infected + G.dead);
    setText('hMoney', Math.floor(G.money));
    setText('hPhase', `${G.D.name} · ${G.phase === 'prep' ? 'Preparation' : G.phase === 'outbreak' ? 'Outbreak' : 'Over'}`);
    setText('hTimeL', G.phase === 'outbreak' ? 'Evacuation in ' : '');
    setText('hTimeV', G.phase === 'prep' ? 'Not started' : G.phase === 'outbreak' ? fmtTime(Math.max(0, G.D.evac - G.t)) : 'Over');
    $('go').hidden = G.phase !== 'prep';
    const key = G.log.length + (G.log[0] ? G.log[0].txt + G.log[0].at : '');
    if (key !== logKey) {
      logKey = key;
      const box = $('log');
      box.textContent = '';
      for (const m of G.log.slice(0, 4)) {
        const p = document.createElement('p'), t = document.createElement('time');
        if (m.bad) p.className = 'bad';
        t.textContent = fmtTime(m.at);
        p.append(t, document.createTextNode(m.txt));
        box.appendChild(p);
      }
    }
    let info = '';
    if (infoFlash > 0) info = infoMsg;
    else if (ui.aiming) info = 'Drag to set the bombing run, release to call it in';
    else if (ui.place) { const d = UNITS[ui.place] || AIR[ui.place]; info = ui.wx != null && !ui.valid && ui.why ? ui.why : `${d.name}: ${d.desc}`; }
    else if (G.phase === 'prep') info = 'Place defences near patient zero, then press Start outbreak';
    setText('infoTxt', info);
    refreshBar(); updateGhost();
    if (ui.sel) showSel();
  }
  function showEnd() {
    const r = G.result;
    const titles = { contained: 'Infection contained', evac: 'Evacuation complete', overrun: 'City overrun' };
    const subs = {
      contained: `Every zombie in ${current.label} is down.`,
      evac: r.pct >= 50 ? `The convoys made it out of ${current.label}.` : r.pct >= 15 ? `The convoys left ${current.label} with the few who held out.` : `The convoys reached ${current.label}, but almost no one was left to save.`,
      overrun: `Nobody is left to save in ${current.label}.`,
    };
    setText('eTitle', titles[r.kind]); setText('eSub', subs[r.kind] + ` Time: ${fmtTime(r.time)}.`);
    setText('ePct', r.pct + '% saved');
    const stars = r.pct >= 80 ? 3 : r.pct >= 50 ? 2 : r.pct >= 20 ? 1 : 0;
    setText('eStars', '★'.repeat(stars) + '☆'.repeat(3 - stars));
    setText('eSaved', `${r.saved}/${r.total}`); setText('eInf', r.infected); setText('eDead', r.dead); setText('eKills', r.kills);
    setText('eBest', r.best ? (r.pct > r.best ? `New best here! Previous: ${r.best}%.` : `Your best here: ${r.best}%.`) : '');
    $('end').hidden = false;
  }

  // ---------- main loop ----------
  let last = performance.now(), hudT = 0, miniT = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (G.state === 'play') {
      if (!G.paused && G.phase !== 'end') {
        let s = dt * G.speed;
        while (s > 1e-4) { const h = Math.min(1 / 30, s); step(h); s -= h; }
      }
      const sp = 600 / cam.z * dt;
      if (keys.has('w') || keys.has('arrowup')) cam.y -= sp;
      if (keys.has('s') || keys.has('arrowdown')) cam.y += sp;
      if (keys.has('a') || keys.has('arrowleft')) cam.x -= sp;
      if (keys.has('d') || keys.has('arrowright')) cam.x += sp;
      clampCam();
      infoFlash -= dt;
      hudT -= dt; if (hudT <= 0) { hudT = 0.12; hud(); }
      miniT -= dt; if (miniT <= 0) { miniT = 0.1; Render.minimap(mctx, mini.width, mini.height, cam, cw, ch); }
      if (G.phase === 'end' && !endShown) { endShown = true; setTimeout(showEnd, 1400); }
    } else if (Render.world) {
      const S = Render.world.S, t = now / 1000;
      cam.x = S / 2 + Math.cos(t * 0.05) * S * 0.18; cam.y = S / 2 + Math.sin(t * 0.07) * S * 0.18;
    }
    if (Render.world) Render.frame(ctx, cw, ch, dpr, cam, ui);
  }

  // ---------- boot ----------
  genTown();
  requestAnimationFrame(loop);

  // Headless check: index.html?test=SECONDS runs a scripted match and reports in the title.
  function runTest(secs, M) {
    if (M) useWorld(M, M.name, { type: 'gen', seed: 0 }); else genTown(12345);
    startMatch();
    const s = G.sites[0], placed = [];
    const near = WD.M.buildings.slice().sort((a, b) => Math.hypot(a.cx - s.x, a.cy - s.y) - Math.hypot(b.cx - s.x, b.cy - s.y));
    for (const k of qs.has('nodef') ? [] : ['zone', 'turret']) {
      for (let i = 0; i < 400; i++) {
        const a = Math.random() * 6.28, d = 20 + Math.random() * 60, r = place(k, s.x + Math.cos(a) * d, s.y + Math.sin(a) * d);
        if (r.ok) { placed.push(k); break; }
      }
    }
    for (const k of qs.has('nodef') ? [] : ['garrison', 'sniper']) for (const b of near) { if (place(k, b.cx, b.cy).ok) { placed.push(k); break; } }
    startOutbreak();
    const t0 = performance.now();
    let airs = 0, peak = 0;
    for (let i = 0; i < secs * 30 && G.phase !== 'end'; i++) {
      step(1 / 30);
      peak = Math.max(peak, G.zs.length);
      if (!qs.has('nodef') && G.t > 30 && G.zs.length > 15 && i % 30 === 0) { // send the gunship somewhere in the horde
        const z = G.zs[(Math.random() * G.zs.length) | 0];
        if (callAir('heli', z.x, z.y).ok) airs++;
      }
    }
    G.peak = peak; G.airs = airs;
    const big = G.zs.length ? G.zs.reduce((a, z) => (a.x += z.x / G.zs.length, a.y += z.y / G.zs.length, a), { x: 0, y: 0 }) : s;
    cam.x = big.x; cam.y = big.y; cam.z = 3.2;
    hud(); Render.minimap(mctx, mini.width, mini.height, cam, cw, ch);
    document.title = 'TEST ' + JSON.stringify({ ms: Math.round(performance.now() - t0), t: Math.round(G.t), phase: G.phase, total: G.total, civs: G.civs.length, zs: G.zs.length,
      sheltered: sheltered(), placed, peak: G.peak, airs: G.airs, result: G.result, units: G.units.map(u => u.kind + ':' + Math.round(u.hp || 0) + (u.count ? '/' + u.count : '')), kills: G.kills, inf: G.infected, dead: G.dead, money: Math.round(G.money) });
  }
  window.QL = { runTest, useWorld, startMatch, ui, cam, hud, showSel, showEnd };
  const qs = new URLSearchParams(location.search);
  if (qs.has('test')) setTimeout(() => runTest(+qs.get('test') || 60), 50);
})();
