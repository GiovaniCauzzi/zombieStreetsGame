// render.js — drawing the city, the crowds, the defences and the alerts.
const COL = {
  outside: '#0e1113', ground: '#252a2c', park: '#2c3b2d', wood: '#24342a', grass: '#2f3e30', paved: '#30353a', water: '#1a3246',
  walk: '#454a4e', asphalt: '#2e3236', path: '#4a463f', line: 'rgba(225,205,140,.28)', tree: 'rgba(40,70,44,.92)', treeHi: 'rgba(70,104,66,.6)',
  civ: '#eee8d8', flee: '#ffd36b', go: '#8fe6f0', turning: '#d9e26a', zed: '#a8cc38', runner: '#d6eb6e', brute: '#6e8f22',
  ally: '#3fd0e0', allyDark: '#0d4a52', alert: '#ff4d3d', money: '#f2c14e', ink: '#eef1ee',
};
const Render = (() => {
  let mapCv = null, mctx = null, CS = 4, world = null;

  function polyPath(c, q) {
    c.beginPath(); c.moveTo(q[0], q[1]);
    for (let i = 2; i < q.length; i += 2) c.lineTo(q[i], q[i + 1]);
    c.closePath();
  }
  function linePath(c, q) {
    c.beginPath(); c.moveTo(q[0], q[1]);
    for (let i = 2; i < q.length; i += 2) c.lineTo(q[i], q[i + 1]);
  }

  function setWorld(M) {
    world = M;
    const S = M.S;
    CS = Math.min(4, 2600 / S);
    mapCv = document.createElement('canvas');
    mapCv.width = mapCv.height = Math.ceil(S * CS);
    mctx = mapCv.getContext('2d');
    const c = mctx;
    c.setTransform(CS, 0, 0, CS, 0, 0);
    c.fillStyle = COL.ground; c.fillRect(0, 0, S, S);
    for (const g of M.green) { polyPath(c, g.pts); c.fillStyle = COL[g.kind] || COL.grass; c.fill(); }
    for (const p of M.paved) { polyPath(c, p.pts); c.fillStyle = COL.paved; c.fill(); }
    c.lineCap = c.lineJoin = 'round';
    for (const r of M.rivers) { linePath(c, r.pts); c.lineWidth = r.w; c.strokeStyle = COL.water; c.stroke(); }
    for (const w of M.water) { polyPath(c, w.pts); c.fillStyle = COL.water; c.fill(); }
    for (const r of M.roads) { if (r.w < 4) continue; linePath(c, r.pts); c.lineWidth = r.w + 3.2; c.strokeStyle = COL.walk; c.stroke(); }
    for (const r of M.roads) { linePath(c, r.pts); c.lineWidth = r.w; c.strokeStyle = r.w < 4 ? COL.path : COL.asphalt; c.stroke(); }
    c.setLineDash([3, 4]);
    for (const r of M.roads) { if (r.w < 9) continue; linePath(c, r.pts); c.lineWidth = 0.25; c.strokeStyle = COL.line; c.stroke(); }
    c.setLineDash([]);
    const solid = M.buildings.concat(M.cars);
    c.fillStyle = 'rgba(0,0,0,.38)';
    for (const b of solid) {
      const o = Math.min(5, b.lv * 0.55);
      c.save(); c.translate(o * 0.7, o); polyPath(c, b.pts); c.fill(); c.restore();
    }
    for (const b of solid) {
      polyPath(c, b.pts); c.fillStyle = b.color; c.fill();
      c.lineWidth = 0.3; c.strokeStyle = 'rgba(255,255,255,.10)'; c.stroke();
    }
    for (const t of M.trees) {
      c.beginPath(); c.arc(t.x, t.y, t.r, 0, 7); c.fillStyle = COL.tree; c.fill();
      c.beginPath(); c.arc(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.45, 0, 7); c.fillStyle = COL.treeHi; c.fill();
    }
  }

  // Paint blood, scorch marks and wrecked buildings permanently onto the map.
  function bake() {
    if (!G.stains || !G.stains.length) return;
    const c = mctx;
    c.setTransform(CS, 0, 0, CS, 0, 0);
    for (const s of G.stains) {
      if (s.poly) { polyPath(c, s.poly.pts); c.fillStyle = 'rgba(10,8,8,.55)'; c.fill(); continue; }
      if (s.scorch) {
        const g = c.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.s * 1.6);
        g.addColorStop(0, 'rgba(8,6,5,.55)'); g.addColorStop(1, 'rgba(8,6,5,0)');
        c.fillStyle = g; c.fillRect(s.x - s.s * 2, s.y - s.s * 2, s.s * 4, s.s * 4);
        continue;
      }
      c.fillStyle = 'rgba(105,12,14,.5)';
      for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(s.x + (Math.random() - 0.5) * 1.4 * s.s, s.y + (Math.random() - 0.5) * 1.4 * s.s, (0.25 + Math.random() * 0.45) * s.s, 0, 7); c.fill(); }
    }
    G.stains.length = 0;
  }

  const view = { x0: 0, y0: 0, x1: 0, y1: 0 };
  function frame(ctx, cw, ch, dpr, cam, ui) {
    const z = cam.z, S = world.S;
    let shx = 0, shy = 0;
    if (G.shake) { shx = (Math.random() - 0.5) * G.shake * 8; shy = (Math.random() - 0.5) * G.shake * 8; }
    const ox = cw / 2 - cam.x * z + shx, oy = ch / 2 - cam.y * z + shy;
    view.x0 = cam.x - cw / 2 / z; view.x1 = cam.x + cw / 2 / z; view.y0 = cam.y - ch / 2 / z; view.y1 = cam.y + ch / 2 / z;
    const inView = (x, y, m) => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COL.outside; ctx.fillRect(0, 0, cw, ch);
    bake();
    const x0 = Math.max(0, view.x0), y0 = Math.max(0, view.y0), x1 = Math.min(S, view.x1), y1 = Math.min(S, view.y1);
    ctx.imageSmoothingEnabled = true;
    if (x1 > x0 && y1 > y0) ctx.drawImage(mapCv, x0 * CS, y0 * CS, (x1 - x0) * CS, (y1 - y0) * CS, ox + x0 * z, oy + y0 * z, (x1 - x0) * z, (y1 - y0) * z);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
    const px = 1 / z; // one screen pixel, in metres
    // crisp rooftops when zoomed in past the cached image
    if (z > CS * 1.3) {
      for (const b of world.buildings.concat(world.cars)) {
        if (b.maxx < view.x0 || b.minx > view.x1 || b.maxy < view.y0 || b.miny > view.y1) continue;
        polyPath(ctx, b.pts); ctx.fillStyle = b.color; ctx.fill();
        if (b.ruined) { ctx.fillStyle = 'rgba(10,8,8,.55)'; ctx.fill(); }
        ctx.lineWidth = px; ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 2 * px; ctx.strokeRect(0, 0, S, S);
    if (G.state !== 'play') return view;
    const t = G.time;

    // safe zones and garrisons underneath everything
    for (const u of G.units) {
      if (u.kind === 'zone') {
        ctx.beginPath(); ctx.arc(u.x, u.y, u.R, 0, 7);
        ctx.fillStyle = u.breached ? 'rgba(255,77,61,.12)' : 'rgba(63,208,224,.10)'; ctx.fill();
        ctx.setLineDash(u.breached ? [1.2, 2.2] : [0.6, 0.5]);
        ctx.lineWidth = Math.max(0.35, 2 * px); ctx.strokeStyle = u.breached ? COL.alert : u.hitT > 0 ? '#fff' : COL.ally; ctx.stroke();
        ctx.setLineDash([]);
      } else if (u.kind === 'garrison') {
        polyPath(ctx, u.poly.pts); ctx.fillStyle = 'rgba(63,208,224,.22)'; ctx.fill();
        ctx.lineWidth = Math.max(0.4, 2 * px); ctx.strokeStyle = u.hitT > 0 ? '#fff' : COL.ally; ctx.stroke();
      }
    }
    // outbreak sites waiting to happen
    for (const s of G.sites) {
      if (!s.warned || s.done) continue;
      const p = 0.5 + 0.5 * Math.sin(t * 4);
      ctx.beginPath(); ctx.arc(s.x, s.y, SITE_R, 0, 7);
      ctx.fillStyle = `rgba(255,77,61,${0.06 + p * 0.08})`; ctx.fill();
      ctx.setLineDash([6 * px, 5 * px]); ctx.lineWidth = 2 * px; ctx.strokeStyle = COL.alert; ctx.stroke(); ctx.setLineDash([]);
    }
    // corpses
    ctx.fillStyle = 'rgba(52,64,30,.75)';
    ctx.beginPath();
    for (const f of G.fx) if (f.k === 'corpse' && inView(f.x, f.y, 2)) { ctx.moveTo(f.x + f.r, f.y); ctx.ellipse(f.x, f.y, f.r * 1.2, f.r * 0.7, f.ang, 0, 7); }
    ctx.fill();

    // civilians, batched by colour
    const dot = (list, color, rMin, filter) => {
      ctx.fillStyle = color; ctx.beginPath();
      for (const e of list) {
        if (!inView(e.x, e.y, 2) || (filter && !filter(e))) continue;
        const r = Math.max(e.r, rMin * px);
        ctx.moveTo(e.x + r, e.y); ctx.arc(e.x, e.y, r, 0, 7);
      }
      ctx.fill();
    };
    dot(G.civs, COL.civ, 1.6, c => c.st === 0);
    dot(G.civs, COL.go, 1.6, c => c.st === 2);
    dot(G.civs, COL.flee, 1.8, c => c.st === 1);
    if (Math.sin(t * 14) > 0) dot(G.civs, COL.turning, 1.8, c => c.st === 3);
    // zombies: arms first, then bodies
    if (z > 5) {
      ctx.strokeStyle = 'rgba(120,150,40,.9)'; ctx.lineWidth = 0.22; ctx.lineCap = 'round'; ctx.beginPath();
      for (const e of G.zs) {
        if (!inView(e.x, e.y, 2)) continue;
        const sp = Math.hypot(e.vx, e.vy);
        if (sp < 0.2) continue;
        const ux = e.vx / sp, uy = e.vy / sp, r = e.r, sw = Math.sin(t * 6 + e.ph) * 0.15;
        for (const s of [-1, 1]) { const bx = e.x - uy * r * 0.7 * s, by = e.y + ux * r * 0.7 * s; ctx.moveTo(bx, by); ctx.lineTo(bx + (ux + sw * s) * r * 1.3, by + (uy - sw * s) * r * 1.3); }
      }
      ctx.stroke();
    }
    dot(G.zs, COL.zed, 2, e => e.type === 'walker' && e.flash <= 0);
    dot(G.zs, COL.runner, 2, e => e.type === 'runner' && e.flash <= 0);
    dot(G.zs, COL.brute, 3.2, e => e.type === 'brute' && e.flash <= 0);
    dot(G.zs, '#ffffff', 2, e => e.flash > 0);
    for (const e of G.zs) if (e.type === 'brute' && inView(e.x, e.y, 3)) {
      ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(e.r, 3.2 * px), 0, 7); ctx.lineWidth = 1.5 * px; ctx.strokeStyle = '#d9f06a'; ctx.stroke();
      bar(ctx, e.x, e.y - e.r - 5 * px, 3, e.hp / e.max, COL.zed, px);
    }

    // defences
    for (const u of G.units) drawUnit(ctx, u, px, t, ui.sel === u);
    // mortar shells and falling bombs
    for (const s of G.shells) {
      const k = s.t / s.T, x = s.x0 + (s.x1 - s.x0) * k, y = s.y0 + (s.y1 - s.y0) * k, h = Math.sin(Math.PI * k) * 14;
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(x, y, Math.max(0.3, 2 * px), 0, 7); ctx.fill();
      ctx.fillStyle = '#f4f1e6'; ctx.beginPath(); ctx.arc(x, y - h, Math.max(0.35, 2.5 * px), 0, 7); ctx.fill();
    }
    for (const b of G.bombs) {
      ctx.beginPath(); ctx.arc(b.x, b.y, 9 * (1 - b.t / 0.7), 0, 7); ctx.lineWidth = 1.5 * px; ctx.strokeStyle = 'rgba(255,77,61,.6)'; ctx.stroke();
    }
    // tracers
    ctx.lineCap = 'round';
    for (const tr of G.tracers) {
      ctx.beginPath(); ctx.moveTo(tr.x0, tr.y0); ctx.lineTo(tr.x1, tr.y1);
      ctx.lineWidth = Math.max(tr.big ? 0.25 : 0.12, (tr.big ? 2 : 1.2) * px);
      ctx.strokeStyle = tr.big ? `rgba(255,255,255,${tr.t * 5})` : 'rgba(255,226,150,.85)'; ctx.stroke();
    }
    // explosions
    for (const b of G.booms) {
      const k = b.t / 0.7;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.R * (0.4 + k * 0.9), 0, 7);
      ctx.fillStyle = k < 0.25 ? `rgba(255,220,150,${0.9 - k})` : `rgba(255,${Math.round(140 - k * 100)},60,${0.55 * (1 - k)})`; ctx.fill();
    }
    // aircraft, with shadows
    for (const a of G.air) drawAir(ctx, a, px, t);
    // placement preview
    drawGhost(ctx, ui, px, t);
    // red flags
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawFlags(ctx, cw, ch, ox, oy, z, t);
    return view;
  }

  function bar(ctx, x, y, w, k, col, px) {
    const h = Math.max(0.35, 3 * px);
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - w / 2, y, w, h);
    ctx.fillStyle = k > 0.35 ? col : COL.alert; ctx.fillRect(x - w / 2, y, w * Math.max(0, k), h);
  }

  function drawUnit(ctx, u, px, t, sel) {
    const st = u.st;
    if (sel && st.range) {
      ctx.beginPath(); ctx.arc(u.x, u.y, st.range + (u.reachPad || 0), 0, 7);
      ctx.fillStyle = 'rgba(63,208,224,.06)'; ctx.fill(); ctx.lineWidth = 1.5 * px; ctx.strokeStyle = 'rgba(63,208,224,.6)'; ctx.stroke();
      if (st.min) { ctx.beginPath(); ctx.arc(u.x, u.y, st.min, 0, 7); ctx.setLineDash([4 * px, 4 * px]); ctx.stroke(); ctx.setLineDash([]); }
    }
    const lab = (txt, y) => {
      ctx.save(); ctx.translate(u.x, y); ctx.scale(px, px);
      ctx.font = '600 12px "Barlow Semi Condensed", "Arial Narrow", sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(txt, 0, 0); ctx.fillStyle = COL.ink; ctx.fillText(txt, 0, 0);
      ctx.restore();
    };
    if (u.kind === 'zone') {
      if (sel) { ctx.beginPath(); ctx.arc(u.x, u.y, u.R + 1, 0, 7); ctx.lineWidth = 2 * px; ctx.strokeStyle = '#fff'; ctx.stroke(); }
      bar(ctx, u.x, u.y - u.R - 8 * px, Math.min(u.R * 1.4, 60 * px), u.hp / u.max, COL.ally, px);
      lab(`${u.count}/${u.cap}`, u.y + 4 * px);
      if (u.lvl > 1) for (const a of [0.8, 3.9]) { ctx.fillStyle = COL.ally; ctx.beginPath(); ctx.arc(u.x + Math.cos(a) * (u.R - 2), u.y + Math.sin(a) * (u.R - 2), Math.max(0.6, 3 * px), 0, 7); ctx.fill(); }
      return;
    }
    if (u.kind === 'garrison') {
      if (sel) { polyPath(ctx, u.poly.pts); ctx.lineWidth = 3 * px; ctx.strokeStyle = '#fff'; ctx.stroke(); }
      const top = u.poly.miny;
      bar(ctx, u.x, top - 9 * px, Math.min(16, 50 * px), u.hp / u.max, COL.ally, px);
      lab(`${u.count}/${u.cap}${u.lvl > 1 ? ' ★' : ''}`, u.y + 4 * px);
      return;
    }
    if (u.kind === 'sniper') {
      const s = Math.max(1, 7 * px);
      ctx.save(); ctx.translate(u.x, u.y);
      ctx.fillStyle = sel ? '#fff' : COL.ally; ctx.strokeStyle = COL.allyDark; ctx.lineWidth = 1.5 * px;
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, 0); ctx.lineTo(0, s); ctx.lineTo(-s, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.rotate(u.ang); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 2.2, 0); ctx.lineWidth = Math.max(0.25, 2 * px); ctx.strokeStyle = '#10181a'; ctx.stroke();
      ctx.restore();
      if (u.lvl > 1) lab('★', u.y - s - 3 * px);
      return;
    }
    // turret / mortar emplacements
    const r = Math.max(u.r, 6 * px);
    ctx.save(); ctx.translate(u.x, u.y);
    ctx.beginPath(); ctx.arc(0, 0, r * 1.25, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fillStyle = u.hitT > 0 ? '#fff' : sel ? '#bff4fa' : COL.ally; ctx.fill();
    ctx.lineWidth = Math.max(0.2, 1.5 * px); ctx.strokeStyle = COL.allyDark; ctx.stroke();
    ctx.rotate(u.ang);
    ctx.fillStyle = '#12191b';
    if (u.kind === 'turret') ctx.fillRect(0, -r * 0.18, r * 1.7, r * 0.36);
    else { ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, 7); ctx.fill(); }
    ctx.restore();
    bar(ctx, u.x, u.y - r - 6 * px, Math.max(3.5, 26 * px), u.hp / u.max, COL.ally, px);
    if (u.lvl > 1) lab('★', u.y + r + 12 * px);
  }

  function drawAir(ctx, a, px, t) {
    const s = a.kind === 'heli' ? 1 : 1.6;
    for (const shadow of [true, false]) {
      ctx.save();
      ctx.translate(a.x + (shadow ? 6 : 0), a.y + (shadow ? 9 : 0));
      ctx.rotate(a.ang);
      ctx.scale(s, s);
      ctx.fillStyle = shadow ? 'rgba(0,0,0,.35)' : a.kind === 'heli' ? '#5c6b5e' : '#7c858a';
      if (a.kind === 'heli') {
        ctx.beginPath(); ctx.ellipse(0, 0, 3, 1.3, 0, 0, 7); ctx.fill();
        ctx.fillRect(-7, -0.3, 5, 0.6);
        if (!shadow) {
          ctx.strokeStyle = 'rgba(220,230,230,.55)'; ctx.lineWidth = 0.35;
          const ra = t * 25;
          ctx.beginPath(); ctx.moveTo(Math.cos(ra) * 6, Math.sin(ra) * 6); ctx.lineTo(-Math.cos(ra) * 6, -Math.sin(ra) * 6);
          ctx.moveTo(Math.cos(ra + 1.57) * 6, Math.sin(ra + 1.57) * 6); ctx.lineTo(-Math.cos(ra + 1.57) * 6, -Math.sin(ra + 1.57) * 6); ctx.stroke();
        }
      } else {
        ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-5, -0.9); ctx.lineTo(-5, 0.9); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(1.5, 0); ctx.lineTo(-2, -7); ctx.lineTo(-3.2, -7); ctx.lineTo(-1.5, 0); ctx.lineTo(-3.2, 7); ctx.lineTo(-2, 7); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(-5.5, -2.5); ctx.lineTo(-6, -2.5); ctx.lineTo(-5.4, 0); ctx.lineTo(-6, 2.5); ctx.lineTo(-5.5, 2.5); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawGhost(ctx, ui, px, t) {
    if (!ui.place || ui.wx == null) return;
    const k = ui.place, ok = ui.valid, col = ok ? 'rgba(63,208,224,' : 'rgba(255,77,61,';
    const U = UNITS[k];
    ctx.lineWidth = 1.5 * px;
    if (k === 'bomber') {
      const a = ui.aimAng || 0, cx = ui.ax != null ? ui.ax : ui.wx, cy = ui.ay != null ? ui.ay : ui.wy;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.fillStyle = col + '.16)'; ctx.fillRect(-45 - 8, -9, 106, 18);
      ctx.strokeStyle = col + '.8)'; ctx.setLineDash([5 * px, 4 * px]); ctx.strokeRect(-45 - 8, -9, 106, 18); ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(-60, 0); ctx.lineTo(62, 0); ctx.lineTo(56, -4); ctx.moveTo(62, 0); ctx.lineTo(56, 4); ctx.stroke();
      ctx.restore();
      return;
    }
    if (k === 'heli') {
      ctx.beginPath(); ctx.arc(ui.wx, ui.wy, 28 + 10, 0, 7); ctx.fillStyle = col + '.08)'; ctx.fill(); ctx.strokeStyle = col + '.7)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(ui.wx, ui.wy, 10, 0, 7); ctx.setLineDash([4 * px, 4 * px]); ctx.stroke(); ctx.setLineDash([]);
      return;
    }
    if (ui.hoverB) { polyPath(ctx, ui.hoverB.pts); ctx.fillStyle = col + '.25)'; ctx.fill(); ctx.strokeStyle = col + '.9)'; ctx.lineWidth = 2 * px; ctx.stroke(); }
    const x = ui.hoverB ? ui.hoverB.cx : ui.wx, y = ui.hoverB ? ui.hoverB.cy : ui.wy;
    if (U.range) { ctx.beginPath(); ctx.arc(x, y, U.range + (ui.hoverB ? Math.min(14, Math.max(ui.hoverB.maxx - ui.hoverB.minx, ui.hoverB.maxy - ui.hoverB.miny) / 2) : 0), 0, 7); ctx.fillStyle = col + '.06)'; ctx.fill(); ctx.strokeStyle = col + '.55)'; ctx.lineWidth = 1.5 * px; ctx.stroke(); }
    if (U.min) { ctx.beginPath(); ctx.arc(x, y, U.min, 0, 7); ctx.setLineDash([4 * px, 4 * px]); ctx.stroke(); ctx.setLineDash([]); }
    const r = U.R || U.r;
    if (r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = col + '.3)'; ctx.fill(); ctx.strokeStyle = col + '.9)'; ctx.lineWidth = 2 * px; ctx.stroke(); }
  }

  function drawFlags(ctx, cw, ch, ox, oy, z, t) {
    ctx.font = '700 12px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
    for (const f of G.flags) {
      let sx = ox + f.x * z, sy = oy + f.y * z;
      const off = sx < 16 || sy < 60 || sx > cw - 16 || sy > ch - 16;
      const pulse = 0.6 + 0.4 * Math.sin(t * 6 + f.x);
      if (off) {
        const cx = cw / 2, cy = ch / 2, dx = sx - cx, dy = sy - cy;
        const k = Math.min((cw / 2 - 24) / Math.abs(dx || 1e-6), (ch / 2 - 40) / Math.abs(dy || 1e-6));
        const ex = cx + dx * k, ey = cy + dy * k, a = Math.atan2(dy, dx);
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
        ctx.fillStyle = `rgba(255,77,61,${pulse})`;
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -9); ctx.lineTo(-6, 9); ctx.closePath(); ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.save(); ctx.translate(Math.round(sx), Math.round(sy));
      ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -26); ctx.stroke();
      ctx.fillStyle = `rgba(255,77,61,${0.75 + 0.25 * pulse})`;
      ctx.beginPath(); ctx.moveTo(1, -26); ctx.lineTo(17, -21); ctx.lineTo(1, -15); ctx.closePath(); ctx.fill();
      ctx.textAlign = 'left'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
      ctx.strokeText(f.txt, 20, -16); ctx.fillStyle = '#ffd9d4'; ctx.fillText(f.txt, 20, -16);
      ctx.restore();
    }
  }

  function minimap(c, w, h, cam, cw, ch) {
    if (!mapCv) return;
    const S = world.S, k = w / S;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(mapCv, 0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 0, w, h);
    if (G.state === 'play') {
      c.fillStyle = COL.civ;
      for (const e of G.civs) c.fillRect(e.x * k - 0.5, e.y * k - 0.5, 1.2, 1.2);
      c.fillStyle = COL.zed;
      for (const e of G.zs) c.fillRect(e.x * k - 0.75, e.y * k - 0.75, 1.6, 1.6);
      c.fillStyle = COL.ally;
      for (const u of G.units) c.fillRect(u.x * k - 2, u.y * k - 2, 4, 4);
      c.fillStyle = COL.alert;
      for (const f of G.flags) { c.beginPath(); c.arc(f.x * k, f.y * k, 3.5, 0, 7); c.fill(); }
    }
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1;
    c.strokeRect((cam.x - cw / 2 / cam.z) * k, (cam.y - ch / 2 / cam.z) * k, cw / cam.z * k, ch / cam.z * k);
  }

  return { setWorld, frame, minimap, get world() { return world; } };
})();
