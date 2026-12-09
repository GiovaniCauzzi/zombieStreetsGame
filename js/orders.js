// orders.js — what the commander can do: place, upgrade, repair, sell, call air support.
function statsOf(u) { const B = UNITS[u.kind]; return u.lvl > 1 ? Object.assign({}, B, B.lv2) : B; }

// Free path cells in the main area whose centres lie between r0 and r1 metres of (x,y).
function discCells(x, y, r0, r1) {
  const W = WD, out = [], c0 = Math.max(0, Math.floor((x - r1) / GR)), c1 = Math.min(W.gw - 1, Math.floor((x + r1) / GR));
  const q0 = Math.max(0, Math.floor((y - r1) / GR)), q1 = Math.min(W.gw - 1, Math.floor((y + r1) / GR));
  for (let r = q0; r <= q1; r++)
    for (let c = c0; c <= c1; c++) {
      const i = r * W.gw + c, d = Math.hypot((c + 0.5) * GR - x, (r + 0.5) * GR - y);
      if (d >= r0 && d <= r1 && !W.blocked[i] && W.comp[i] === W.main) out.push(i);
    }
  return out;
}

function canPlace(kind, x, y) {
  const W = WD;
  if (x < 0 || y < 0 || x > W.S || y > W.S) return { ok: false, why: 'Off the map' };
  const A = AIR[kind];
  if (A) {
    if (G.phase !== 'outbreak') return { ok: false, why: 'Air support arrives once the outbreak starts' };
    if (G.cd[kind] > 0) return { ok: false, why: `Ready in ${Math.ceil(G.cd[kind])} s` };
    if (G.money < A.cost) return { ok: false, why: 'Not enough funds' };
    return { ok: true, why: '' };
  }
  const U = UNITS[kind], funds = G.money >= U.cost ? '' : 'Not enough funds';
  if (U.place === 'roof' || U.place === 'building') {
    const b = buildingAt(x, y);
    if (!b) return { ok: false, why: U.place === 'roof' ? 'Pick a rooftop' : 'Pick a building' };
    if (b.unit) return { ok: false, why: 'Already occupied', b };
    if (U.place === 'building') {
      if (b.ruined) return { ok: false, why: 'This building is wrecked', b };
      const ring = ringCells(b, 2.6);
      if (ring.length < 3) return { ok: false, why: 'No way in from the street', b };
      return { ok: !funds, why: funds, b, ring };
    }
    return { ok: !funds, why: funds, b };
  }
  const c = cellOf(x, y);
  if (W.blocked[c] || W.comp[c] !== W.main) return { ok: false, why: 'Needs open ground' };
  const myR = U.r || U.R;
  for (const u of G.units) {
    if (u.kind === 'zone') {
      if (Math.hypot(u.x - x, u.y - y) < u.R + myR + 3) return { ok: false, why: 'Too close to a safe zone' };
    } else if (u.r && Math.hypot(u.x - x, u.y - y) < u.r + myR + 1.5) return { ok: false, why: 'Too close to another unit' };
  }
  if (U.place === 'zone' && discCells(x, y, 0, U.R - 1).length < 40) return { ok: false, why: 'Not enough open space here' };
  return { ok: !funds, why: funds };
}

function place(kind, x, y) {
  const chk = canPlace(kind, x, y);
  if (!chk.ok) return chk;
  const U = UNITS[kind];
  G.money -= U.cost; G.spent += U.cost;
  const u = { id: G.uid++, kind, x, y, lvl: 1, cd: 0, tgt: null, ang: -Math.PI / 2, hitT: 0, spentOn: U.cost, count: 0 };
  if (chk.b) {
    const b = chk.b;
    u.poly = b; b.unit = u; u.x = b.cx; u.y = b.cy;
    u.reachPad = Math.min(14, Math.max(b.maxx - b.minx, b.maxy - b.miny) / 2);
  }
  if (kind === 'garrison') {
    const a = SMap.area(chk.b.pts);
    u.max = u.hp = Math.round(Math.min(2200, 700 + a * 2.5));
    u.cap = Math.round(Math.max(20, Math.min(120, a / 5)));
    u.ring = chk.ring;
  }
  if (kind === 'turret' || kind === 'mortar') { u.r = U.r; u.max = u.hp = U.hp; u.ring = discCells(x, y, 0, U.r + 2.5); }
  if (kind === 'zone') {
    u.R = U.R; u.max = u.hp = U.hp; u.cap = U.cap; u.breached = false;
    u.inner = discCells(x, y, 0, U.R - 1);
    u.ring = discCells(x, y, U.R + 0.5, U.R + 3);
  }
  u.st = statsOf(u);
  G.units.push(u);
  G.zDirty = G.shDirty = true;
  Sfx.play('pick');
  return { ok: true, u };
}

const upgradeCost = u => (u.lvl > 1 ? 0 : UNITS[u.kind].up);
const repairCost = u => (u.max ? Math.ceil((u.max - Math.max(0, u.hp)) * 0.35) : 0);
const sellValue = u => Math.floor(u.spentOn * 0.5);

function upgrade(u) {
  const c = upgradeCost(u);
  if (!c || G.money < c) return false;
  G.money -= c; G.spent += c; u.spentOn += c; u.lvl = 2; u.st = statsOf(u);
  if (u.kind === 'turret') u.max = u.hp = u.st.hp;
  if (u.kind === 'garrison') u.max = u.hp = Math.round(u.max * UNITS.garrison.lv2.hpMul);
  if (u.kind === 'zone') { u.max = u.hp = u.st.hp; u.breached = false; G.zDirty = G.shDirty = true; }
  Sfx.play('pick');
  return true;
}
function repair(u) {
  const c = repairCost(u);
  if (!c || G.money < c) return false;
  G.money -= c; G.spent += c; u.hp = u.max;
  if (u.breached) { u.breached = false; G.zDirty = G.shDirty = true; logMsg('Safe zone fence repaired.', 0); }
  Sfx.play('reload');
  return true;
}
function sell(u) {
  G.money += sellValue(u);
  if (u.count) release(u, 0);
  if (u.poly) u.poly.unit = null;
  u.dead = true;
  G.units = G.units.filter(v => v !== u);
  G.zDirty = G.shDirty = true;
}

function callAir(kind, x, y, ang) {
  const chk = canPlace(kind, x, y);
  if (!chk.ok) return chk;
  const A = AIR[kind], S = WD.S;
  G.money -= A.cost; G.spent += A.cost; G.cd[kind] = A.cd;
  if (kind === 'heli') {
    const edges = [[x, -30, y], [x, S + 30, S - y], [-30, y, x], [S + 30, y, S - x]].sort((a, b) => a[2] - b[2]);
    const [ex, ey] = edges[0];
    G.air.push({ kind, x: ex, y: ey, ex, ey, cx: x, cy: y, a: Math.atan2(ey - y, ex - x), st: 0, t: 18, cd: 0, ang: 0 });
    logMsg('Gunship inbound.', 0);
  } else {
    const dx = Math.cos(ang), dy = Math.sin(ang), len = 90, sx = x - dx * len / 2, sy = y - dy * len / 2;
    G.air.push({ kind, dx, dy, sx, sy, len, n: 0, x: sx - dx * 170, y: sy - dy * 170, ang });
    logMsg('Bombers inbound. Keep clear of the strip.', 0);
  }
  Sfx.play('wave');
  return { ok: true };
}
