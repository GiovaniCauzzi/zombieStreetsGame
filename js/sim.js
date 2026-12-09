// sim.js — advancing the simulation by one step.
const SND_GAP = { smg: 90, rifle: 110, pistol: 80, boom: 130, shotgun: 200, groan: 0 };
const _sndLast = {};
function sfx(n, v) {
  const now = performance.now();
  if (now - (_sndLast[n] || 0) < (SND_GAP[n] || 60)) return;
  _sndLast[n] = now;
  Sfx.play(n, v);
}
const UNIT_SND = { sniper: 'rifle', turret: 'smg', garrison: 'pistol', zone: 'pistol' };

function step(dt) {
  G.time += dt;
  const out = G.phase === 'outbreak';
  // the spatial hashes come first: everything below may search them
  if (G.civs.length + 8 > G.cNext.length) G.cNext = new Int32Array(G.civs.length * 2 + 16);
  if (G.zs.length + 8 > G.zNext.length) G.zNext = new Int32Array(G.zs.length * 2 + 16);
  buildHash(G.civs, G.cHead, G.cNext);
  buildHash(G.zs, G.zHead, G.zNext);
  if (out) {
    G.t += dt;
    G.money += G.D.income * dt;
    G.cd.heli = Math.max(0, G.cd.heli - dt);
    G.cd.bomber = Math.max(0, G.cd.bomber - dt);
    for (const s of G.sites) {
      if (!s.warned && G.t >= s.t - 15) {
        s.warned = true;
        addFlag(s.x, s.y, 'Infection reported', 'site', 40);
        logMsg('New infection reported. It breaks out in 15 seconds.', 1);
        sfx('wave');
      }
      if (!s.done && G.t >= s.t) { s.done = true; spawnSite(s); }
    }
    G.mutT -= dt;
    if (G.mutT <= 0) { G.mutT = G.D.mutate; mutate(); }
    G.groanT = (G.groanT || 2) - dt;
    if (G.groanT <= 0 && G.zs.length) { G.groanT = 1.5 + Math.random() * 3 / Math.min(4, 1 + G.zs.length / 40); sfx('groan', 0.35 + Math.min(0.5, G.zs.length / 300)); }
  }
  if (G.zDirty) rebuildZBlock();
  if (G.shDirty) rebuildShelter();
  if (out) { G.huntT -= dt; if (G.huntT <= 0) { rebuildHunt(); G.huntT = 0.5; } }
  updateCivs(dt, out);
  updateZombies(dt);
  updateUnits(dt);
  updateAir(dt);
  updateFx(dt);
  if (out) { G.hordeT -= dt; if (G.hordeT <= 0) { G.hordeT = 3; checkHordes(); } }
  G.civs = G.civs.filter(c => !c.dead);
  G.zs = G.zs.filter(z => !z.dead);
  G.units = G.units.filter(u => !u.dead);
  if (out) checkEnd();
}

function startOutbreak() {
  if (G.phase !== 'prep') return;
  G.phase = 'outbreak';
  G.t = 0;
  for (const f of G.flags) if (f.kind === 'site') f.t = 15;
  logMsg('The outbreak has begun. Protect the civilians.', 1);
}
// An outbreak is a cluster, not a point: zombies scattered through the area, some people already bitten.
function spawnSite(s) {
  const cells = discCells(s.x, s.y, 0, SITE_R);
  for (let i = 0; i < s.n; i++) {
    const c = cells.length ? pick(cells) : cellOf(s.x, s.y);
    const z = makeZombie(cellX(c) + rnd(-0.5, 0.5), cellY(c) + rnd(-0.5, 0.5), i % 4 === 3 ? 'runner' : 'walker');
    collide(z);
  }
  let bitten = 0;
  near(G.civs, G.cHead, G.cNext, s.x, s.y, SITE_R, c => { if (c.st !== 3 && Math.random() < 0.35) { infect(c); c.t = rnd(1, 6); bitten++; } return bitten >= 6; });
  addFlag(s.x, s.y, 'Outbreak', 'site', 20);
  if (s !== G.sites[0]) logMsg('A new outbreak has started.', 1);
  sfx('wave');
}
function mutate() {
  const pool = G.zs.filter(z => z.type === 'walker');
  if (G.zs.length < 10 || !pool.length) return;
  const z = pick(pool), T = ZT.brute;
  Object.assign(z, { type: 'brute', r: T.r, hp: T.hp * G.D.zhp, max: T.hp * G.D.zhp, spd: T.spd * G.D.zspd });
  collide(z);
  addFlag(z.x, z.y, 'Brute', 'brute', 15);
  logMsg('A brute has emerged. It smashes defences fast.', 1);
}

// ---------- civilians ----------
function updateCivs(dt, out) {
  for (const c of G.civs) {
    if (c.dead) continue;
    if (c.st === 3) { // bitten, turning
      c.t -= dt;
      if (c.t <= 0) { c.dead = true; G.infected++; makeZombie(c.x, c.y, Math.random() < 0.3 ? 'runner' : 'walker'); }
      continue;
    }
    c.think -= dt; c.t -= dt;
    if (c.think <= 0) {
      c.think = 0.25 + Math.random() * 0.2;
      const z = out ? nearZ(c.x, c.y, 12) : null;
      if (z) { c.st = 1; c.t = 4; c.fx = z.x; c.fy = z.y; }
      else if (c.st === 1 && c.t <= 0) c.st = 0;
      const d = out ? G.sh[cellOf(c.x, c.y)] : -1;
      c.useSh = d >= 0 && d <= (c.st === 1 ? 200 : 70);
      if (c.useSh && c.st === 0) c.st = 2;
      if (!c.useSh && c.st === 2) c.st = 0;
    }
    let dx = 0, dy = 0, spd = c.walk;
    if ((c.st === 1 || c.st === 2) && c.useSh && flowDir(G.sh, WD.blocked, c.x, c.y, c.vx, c.vy, _fd)) {
      dx = _fd[0]; dy = _fd[1]; spd = c.st === 1 ? c.run : c.walk * 1.4;
    } else if (c.st === 1) {
      const l = Math.hypot(c.x - c.fx, c.y - c.fy) || 1;
      dx = (c.x - c.fx) / l + c.hx * 0.4; dy = (c.y - c.fy) / l + c.hy * 0.4; spd = c.run;
    } else {
      c.wt -= dt;
      if (c.wt <= 0) {
        const a = Math.random() * Math.PI * 2, idle = Math.random() < 0.3;
        c.hx = idle ? 0 : Math.cos(a); c.hy = idle ? 0 : Math.sin(a); c.wt = 2 + Math.random() * 4;
      }
      dx = c.hx; dy = c.hy;
    }
    // people can only sprint for a few seconds before they flag
    if (spd === c.run) { if (c.stam > 0) c.stam -= dt; else spd = c.walk * 1.3; }
    else c.stam = Math.min(c.stamMax, c.stam + dt * 0.5);
    const k = Math.min(1, dt * 6);
    c.vx += (dx * spd - c.vx) * k; c.vy += (dy * spd - c.vy) * k;
    if (moveEntity(c, c.vx * dt, c.vy * dt) && c.st === 0) c.wt = 0;
    if (c.useSh) {
      const cell = cellOf(c.x, c.y);
      if (G.sh[cell] === 0) {
        const u = G.shelters[G.shOwner[cell]];
        if (u && !u.dead && !u.breached && u.count < u.cap) { u.count++; c.dead = true; if (u.count >= u.cap) G.shDirty = true; }
        else G.shDirty = true;
      }
    }
  }
}
function infect(c) {
  c.st = 3; c.t = 2.2; c.vx = c.vy = 0;
  G.stains.push({ x: c.x, y: c.y, s: 0.9 });
}

// ---------- zombies ----------
function findStruct(z) {
  for (const u of G.units) {
    if (u.dead || u.kind === 'sniper') continue;
    if (u.kind === 'zone') { if (!u.breached && Math.hypot(z.x - u.x, z.y - u.y) < u.R + z.r + 0.5) return u; }
    else if (u.kind === 'garrison') {
      const p = u.poly;
      if (z.x > p.minx - 3 && z.x < p.maxx + 3 && z.y > p.miny - 3 && z.y < p.maxy + 3 && polyNear(z.x, z.y, z.r + 1.0) === p) return u;
    } else if (Math.hypot(z.x - u.x, z.y - u.y) < u.r + z.r + 0.5) return u;
  }
  return null;
}
function updateZombies(dt) {
  for (const z of G.zs) {
    if (z.dead) continue;
    const T = ZT[z.type];
    z.atk -= dt; z.think -= dt; z.flash -= dt;
    if (z.think <= 0) {
      z.think = 0.2 + Math.random() * 0.15;
      z.prey = nearC(z.x, z.y, 9, c => c.st !== 3);
      if (z.prey && !clearWalk(G.zblock, z.x, z.y, z.prey.x, z.prey.y)) z.prey = null;
      z.struct = z.prey ? null : findStruct(z);
    }
    let dx = 0, dy = 0;
    const s = z.struct;
    if (s && !s.dead && !(s.kind === 'zone' && s.breached)) {
      if (z.atk <= 0) { z.atk = T.bite; hitUnit(s, T.sdmg); }
      const tx = s.poly ? s.poly.cx : s.x, ty = s.poly ? s.poly.cy : s.y, l = Math.hypot(tx - z.x, ty - z.y) || 1;
      dx = (tx - z.x) / l * 0.15; dy = (ty - z.y) / l * 0.15;
    } else if (z.prey && !z.prey.dead) {
      const l = Math.hypot(z.prey.x - z.x, z.prey.y - z.y) || 1;
      dx = (z.prey.x - z.x) / l; dy = (z.prey.y - z.y) / l;
    } else if (flowDir(G.hunt, G.zblock, z.x, z.y, z.vx, z.vy, _fd)) {
      dx = _fd[0]; dy = _fd[1];
    } else {
      z.wt -= dt;
      if (z.wt <= 0) { const a = Math.random() * 6.283; z.hx = Math.cos(a) * 0.4; z.hy = Math.sin(a) * 0.4; z.wt = 2 + Math.random() * 3; }
      dx = z.hx; dy = z.hy;
    }
    const k = Math.min(1, dt * 3);
    z.vx += (dx * z.spd - z.vx) * k; z.vy += (dy * z.spd - z.vy) * k;
    moveEntity(z, z.vx * dt, z.vy * dt);
    // fences and gun emplacements are solid to zombies
    for (const u of G.units) {
      const R = u.kind === 'zone' ? (u.breached ? 0 : u.R) : u.r || 0;
      if (!R) continue;
      const ddx = z.x - u.x, ddy = z.y - u.y, m = R + z.r;
      if (ddx * ddx + ddy * ddy < m * m) { const d = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01; z.x = u.x + ddx / d * m; z.y = u.y + ddy / d * m; }
    }
    const p = z.prey;
    if (p && !p.dead && p.st !== 3 && z.atk <= 0 && (p.x - z.x) ** 2 + (p.y - z.y) ** 2 < (z.r + p.r + 0.6) ** 2) { z.atk = T.bite; infect(p); }
    // a breached safe zone: the people inside are easy prey
    for (const u of G.units) {
      if (u.kind !== 'zone' || !u.breached || u.count <= 0 || z.atk > 0) continue;
      if (Math.hypot(z.x - u.x, z.y - u.y) < u.R) {
        z.atk = T.bite; u.count--;
        const c = makeCiv(z.x + rnd(-1, 1), z.y + rnd(-1, 1));
        G.civs.push(c); infect(c);
      }
    }
  }
  // keep the horde from stacking into one blob
  for (const a of G.zs) {
    if (a.dead) continue;
    let n = 0;
    near(G.zs, G.zHead, G.zNext, a.x, a.y, 2.6, b => {
      if (b === a) return false;
      const dx = b.x - a.x, dy = b.y - a.y, m = a.r + b.r, d2 = dx * dx + dy * dy;
      if (d2 < m * m && d2 > 1e-6) { const d = Math.sqrt(d2), push = (m - d) * 0.5 * b.r / m * 2; a.x -= dx / d * push * 0.5; a.y -= dy / d * push * 0.5; }
      return ++n > 10;
    });
  }
}
function hurtZ(z, dmg) {
  if (z.dead) return;
  z.hp -= dmg; z.flash = 0.08;
  if (z.hp <= 0) {
    z.dead = true; G.kills++; G.money += ZT[z.type].bounty;
    G.stains.push({ x: z.x, y: z.y, s: z.type === 'brute' ? 1.8 : 1 });
    G.fx.push({ k: 'corpse', x: z.x, y: z.y, ang: Math.atan2(z.vy, z.vx), r: z.r, type: z.type, t: 14 });
  }
}

// ---------- defences ----------
function hitUnit(u, dmg) {
  if (u.dead || (u.kind === 'zone' && u.breached)) return;
  u.hp -= u.kind === 'zone' ? dmg * 0.5 : dmg; // fences are reinforced
  u.hitT = 0.12;
  if (u.hp <= 0) destroyUnit(u);
}
function destroyUnit(u) {
  sfx('boom');
  if (u.kind === 'zone') {
    u.hp = 0; u.breached = true; G.zDirty = G.shDirty = true;
    // about half the people inside scatter as the fence comes down
    const stay = Math.round(u.count * 0.5), go = u.count - stay;
    u.count = go; release(u, 0.1); u.count = stay;
    addFlag(u.x, u.y, 'Safe zone breached!', 'fail', 30);
    logMsg('A safe zone has been breached. Repair it or send help.', 1);
    return;
  }
  u.dead = true;
  if (u.kind === 'garrison') {
    u.poly.unit = null; u.poly.ruined = true;
    G.stains.push({ poly: u.poly });
    release(u, 0.4); G.shDirty = true;
    addFlag(u.poly.cx, u.poly.cy, 'Garrison overrun', 'fail', 30);
    logMsg('A garrison has been overrun.', 1);
  } else {
    G.booms.push({ x: u.x, y: u.y, R: 4, t: 0 });
    addFlag(u.x, u.y, UNITS[u.kind].name + ' destroyed', 'fail', 25);
    logMsg(`A ${UNITS[u.kind].name.toLowerCase()} has been destroyed.`, 1);
  }
}
// Let sheltered people back onto the street (some already bitten).
function release(u, bitten) {
  const cells = u.kind === 'zone' ? u.inner : u.ring;
  for (let i = 0; i < u.count && cells.length; i++) {
    const c = pick(cells), civ = makeCiv(cellX(c) + rnd(-0.6, 0.6), cellY(c) + rnd(-0.6, 0.6));
    civ.st = 1; civ.t = 3; civ.fx = u.x; civ.fy = u.y;
    if (Math.random() < bitten) infect(civ);
    G.civs.push(civ);
  }
  u.count = 0;
}
function exitPoint(x, y, tx, ty) {
  const d = Math.hypot(tx - x, ty - y) || 1, ux = (tx - x) / d, uy = (ty - y) / d;
  for (let s = 0; s < 40 && s < d; s += 0.5) if (!solidAt(x + ux * s, y + uy * s)) return [x + ux * s, y + uy * s];
  return [x, y];
}
function findTarget(u, ox, oy, reach, st) {
  const cands = [];
  near(G.zs, G.zHead, G.zNext, ox, oy, reach, (z, d2) => { if (!(u.kind === 'mortar' && d2 < st.min * st.min)) cands.push([z, d2]); });
  if (!cands.length) return null;
  if (u.kind === 'mortar') { // densest cluster with no civilians in the blast
    let best = null, bs = 0;
    for (let i = 0; i < 30; i++) {
      const z = cands[(Math.random() * cands.length) | 0][0];
      let n = 0;
      near(G.zs, G.zHead, G.zNext, z.x, z.y, st.blast, () => { n++; });
      if (n > bs && !nearC(z.x, z.y, st.blast + 1.5)) { bs = n; best = z; }
    }
    return best;
  }
  const pri = z => (u.kind === 'sniper' ? (z.type === 'brute' ? -9000 : z.type === 'runner' ? -1500 : 0) : 0);
  cands.sort((a, b) => a[1] + pri(a[0]) - b[1] - pri(b[0]));
  for (let i = 0; i < cands.length && i < 6; i++) {
    const z = cands[i][0];
    if (u.kind === 'sniper' || los(ox, oy, z.x, z.y, !!u.poly)) return z;
  }
  return null;
}
function updateUnits(dt) {
  for (const u of G.units) {
    if (u.dead) continue;
    u.hitT -= dt;
    const st = u.st;
    if (!st.rate || (u.kind === 'zone' && u.breached)) continue;
    u.cd -= dt;
    if (u.cd > 0) continue;
    const ox = u.x, oy = u.y, reach = st.range + (u.reachPad || 0);
    let t = u.tgt;
    if (!t || t.dead || (t.x - ox) ** 2 + (t.y - oy) ** 2 > reach * reach || (u.kind !== 'sniper' && u.kind !== 'mortar' && !los(ox, oy, t.x, t.y, !!u.poly)))
      t = u.tgt = findTarget(u, ox, oy, reach, st);
    if (!t) { u.cd = 0.25; continue; }
    u.ang = Math.atan2(t.y - oy, t.x - ox);
    if (u.kind === 'mortar') {
      const d = Math.hypot(t.x - ox, t.y - oy);
      G.shells.push({ x0: ox, y0: oy, x1: t.x + rnd(-1.5, 1.5), y1: t.y + rnd(-1.5, 1.5), t: 0, T: 1.1 + d / 110, R: st.blast, dmg: st.dmg });
      u.cd = st.rate; u.tgt = null;
      sfx('shotgun');
      continue;
    }
    hurtZ(t, st.dmg * rnd(0.85, 1.15));
    const [sx, sy] = u.poly ? exitPoint(ox, oy, t.x, t.y) : [ox + Math.cos(u.ang) * (u.r || 1), oy + Math.sin(u.ang) * (u.r || 1)];
    G.tracers.push({ x0: sx, y0: sy, x1: t.x, y1: t.y, t: u.kind === 'sniper' ? 0.18 : 0.06, big: u.kind === 'sniper' });
    u.cd = st.rate * rnd(0.9, 1.1);
    sfx(UNIT_SND[u.kind]);
  }
}

// ---------- air support, shells, explosions ----------
function explode(x, y, R, dmg, civHarm) {
  near(G.zs, G.zHead, G.zNext, x, y, R + 1.5, (z, d2) => {
    const d = Math.sqrt(d2) || 0.1;
    hurtZ(z, dmg * (1 - 0.5 * Math.min(1, d / R)));
    z.vx += (z.x - x) / d * 5; z.vy += (z.y - y) / d * 5;
  });
  if (civHarm) near(G.civs, G.cHead, G.cNext, x, y, R * 0.85, c => { c.dead = true; G.dead++; G.stains.push({ x: c.x, y: c.y, s: 0.8 }); });
  G.booms.push({ x, y, R, t: 0 });
  G.stains.push({ x, y, s: R * 0.45, scorch: true });
  G.shake = Math.max(G.shake || 0, Math.min(1, R / 9));
  sfx('boom');
}
function updateAir(dt) {
  for (const a of G.air) {
    if (a.kind === 'heli') {
      if (a.st === 1) {
        a.a += dt * 0.45; a.t -= dt;
        const nx = a.cx + Math.cos(a.a) * 10, ny = a.cy + Math.sin(a.a) * 10;
        a.ang = Math.atan2(ny - a.y, nx - a.x); a.x = nx; a.y = ny;
        a.cd -= dt;
        if (a.cd <= 0) {
          const z = nearZ(a.x, a.y, 28);
          if (z) { hurtZ(z, 16); G.tracers.push({ x0: a.x, y0: a.y, x1: z.x, y1: z.y, t: 0.05 }); sfx('smg'); }
          a.cd = 0.08;
        }
        if (a.t <= 0) a.st = 2;
      } else {
        const tx = a.st === 0 ? a.cx + Math.cos(a.a) * 10 : a.ex, ty = a.st === 0 ? a.cy + Math.sin(a.a) * 10 : a.ey;
        const d = Math.hypot(tx - a.x, ty - a.y), v = 42 * dt;
        a.ang = Math.atan2(ty - a.y, tx - a.x);
        if (d <= v) { if (a.st === 0) a.st = 1; else a.dead = true; }
        else { a.x += (tx - a.x) / d * v; a.y += (ty - a.y) / d * v; }
      }
    } else {
      a.x += a.dx * 75 * dt; a.y += a.dy * 75 * dt;
      const s = (a.x - a.sx) * a.dx + (a.y - a.sy) * a.dy;
      while (a.n < 9 && s >= a.n * a.len / 8) { G.bombs.push({ x: a.sx + a.dx * a.n * a.len / 8, y: a.sy + a.dy * a.n * a.len / 8, t: 0.7 }); a.n++; }
      if (s > a.len + 220) a.dead = true;
    }
  }
  G.air = G.air.filter(a => !a.dead);
  for (const b of G.bombs) { b.t -= dt; if (b.t <= 0) { b.dead = true; explode(b.x, b.y, 9, 300, true); } }
  G.bombs = G.bombs.filter(b => !b.dead);
  for (const s of G.shells) { s.t += dt; if (s.t >= s.T) { s.dead = true; explode(s.x1, s.y1, s.R, s.dmg, true); } }
  G.shells = G.shells.filter(s => !s.dead);
}
function updateFx(dt) {
  for (const t of G.tracers) t.t -= dt;
  G.tracers = G.tracers.filter(t => t.t > 0);
  for (const b of G.booms) b.t += dt;
  G.booms = G.booms.filter(b => b.t < 0.7);
  for (const f of G.fx) f.t -= dt;
  G.fx = G.fx.filter(f => f.t > 0);
  if (G.fx.length > 500) G.fx.splice(0, G.fx.length - 500);
  for (const f of G.flags) f.t -= dt;
  G.flags = G.flags.filter(f => f.t > 0);
  G.shake = Math.max(0, (G.shake || 0) - dt * 2);
}
function checkHordes() {
  for (const u of G.units) {
    if (u.kind === 'sniper' || u.dead) continue;
    let n = 0;
    near(G.zs, G.zHead, G.zNext, u.x, u.y, 24, () => { n++; });
    if (n >= 14) {
      addFlag(u.x, u.y, 'Horde massing', 'horde', 8);
      if (G.t - (u.hordeLog || -99) > 25) { u.hordeLog = G.t; logMsg(`A horde of ${n} is massing at your ${UNITS[u.kind].name.toLowerCase()}.`, 1); }
    }
  }
}
function sheltered() { let s = 0; for (const u of G.units) s += u.count || 0; return s; }
function aliveCount() { let n = 0; for (const c of G.civs) if (c.st !== 3) n++; return n + sheltered(); }
function checkEnd() {
  const alive = aliveCount();
  if (alive === 0) return finish('overrun', 0);
  if (G.sites.every(s => s.done) && G.zs.length === 0 && !G.civs.some(c => c.st === 3)) return finish('contained', alive);
  if (G.t >= G.D.evac) finish('evac', alive);
}
function finish(kind, saved) {
  G.phase = 'end';
  const pct = Math.round(saved / G.total * 100);
  G.result = { kind, saved, pct, total: G.total, kills: G.kills, infected: G.infected, dead: G.dead, time: G.t, best: null };
  try {
    const key = 'quarantine.best.' + G.world.name + '.' + G.world.S + '.' + G.diff, prev = +localStorage.getItem(key) || 0;
    G.result.best = prev;
    if (pct > prev) localStorage.setItem(key, String(pct));
  } catch (e) { /* storage unavailable */ }
  sfx(kind === 'overrun' ? 'hurt' : 'clear');
}
