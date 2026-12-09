// game.js — the simulation: civilians, zombies, defences, air support and outbreaks.
const DIFF = {
  easy: { name: 'Easy', money: 2300, income: 6, zhp: 0.85, zspd: 0.9, sites: [0, 150, 300], evac: 540, mutate: 50 },
  normal: { name: 'Normal', money: 1650, income: 6, zhp: 1, zspd: 1, sites: [0, 100, 210, 330], evac: 600, mutate: 40 },
  hard: { name: 'Hard', money: 1250, income: 4, zhp: 1.2, zspd: 1.1, sites: [0, 70, 150, 240, 340], evac: 660, mutate: 25 },
};
const UNITS = {
  sniper: { name: 'Sniper', key: '1', cost: 250, up: 200, place: 'roof', range: 75, dmg: 110, rate: 1.6, desc: 'Rooftop marksman: long range, brutes first. Zombies can’t reach them.', lv2: { range: 95, rate: 1.05, dmg: 140 } },
  turret: { name: 'MG turret', key: '2', cost: 300, up: 250, place: 'ground', r: 1.6, hp: 500, range: 28, dmg: 13, rate: 0.1, desc: 'Shreds crowds at short range. Needs a clear line of fire.', lv2: { dmg: 19, hp: 850 } },
  mortar: { name: 'Mortar', key: '3', cost: 450, up: 350, place: 'ground', r: 1.5, hp: 260, range: 100, min: 16, dmg: 95, blast: 6, rate: 3.2, desc: 'Lobs shells over rooftops. Avoids crowds of civilians, but not always.', lv2: { rate: 2.2, blast: 8 } },
  garrison: { name: 'Garrison', key: '4', cost: 400, up: 300, place: 'building', range: 32, dmg: 20, rate: 0.17, desc: 'Soldiers hold a building, fire from the windows and take in civilians.', lv2: { dmg: 28, hpMul: 1.6 } },
  zone: { name: 'Safe zone', key: '5', cost: 500, up: 300, place: 'zone', R: 13, hp: 2000, cap: 150, desc: 'Fenced compound. Civilians run in; zombies have to break the fence.', lv2: { hp: 3200, range: 22, dmg: 12, rate: 0.3 } },
};
const AIR = {
  heli: { name: 'Gunship', key: '6', cost: 350, cd: 25, desc: 'Circles a spot for 18 s, firing only at zombies.' },
  bomber: { name: 'Airstrike', key: '7', cost: 600, cd: 45, desc: 'Carpet-bombs a 90 m strip. Drag to aim. Kills anyone under it.' },
};
const ZT = {
  walker: { hp: 60, spd: 200.0, r: 0.7, bite: 1.0, sdmg: 5, bounty: 3 },
  runner: { hp: 40, spd: 4.3, r: 0.65, bite: 0.8, sdmg: 4, bounty: 4 },
  brute: { hp: 650, spd: 1.5, r: 1.25, bite: 1.4, sdmg: 40, bounty: 25 },
};
const HS = 8; // entity hash cell (m)
const SITE_R = 30; // radius of an outbreak area (m)

const G = { state: 'menu', speed: 1, paused: false };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const _fd = [0, 0];

function newMatch(world, opts) {
  const W = WD && WD.M === world ? WD : buildWorld(world), D = DIFF[opts.diff] || DIFF.normal, S = W.S, N = W.N;
  for (const b of world.buildings) { b.unit = null; b.ruined = false; }
  Object.assign(G, {
    state: 'play', phase: 'prep', D, diff: opts.diff, world, time: 0, t: 0, money: D.money, spent: 0,
    civs: [], zs: [], units: [], air: [], shells: [], bombs: [], tracers: [], booms: [], fx: [], flags: [], log: [], stains: [],
    shelters: [], kills: 0, infected: 0, dead: 0, uid: 1, cd: { heli: 0, bomber: 0 }, mutT: D.mutate + 30, hordeT: 3, huntT: 0,
    hunt: new Int16Array(N).fill(-1), sh: new Int16Array(N).fill(-1), shOwner: new Int16Array(N).fill(-1), zblock: new Uint8Array(N),
    zDirty: true, shDirty: true, result: null, sndT: 0,
  });
  G.hw = Math.ceil(S / HS) + 1;
  G.cHead = new Int32Array(G.hw * G.hw).fill(-1); G.zHead = new Int32Array(G.hw * G.hw).fill(-1);
  const pool = W.openRoad.length > 200 ? W.openRoad : W.open;
  G.total = Math.round(Math.min(700, Math.max(150, S * S / 720, pool.length / 12)));
  for (let i = 0; i < G.total; i++) {
    const c = pick(pool);
    G.civs.push(makeCiv(cellX(c) + rnd(-0.7, 0.7), cellY(c) + rnd(-0.7, 0.7)));
  }
  G.cNext = new Int32Array(G.total + 64); G.zNext = new Int32Array(G.total + 600);
  // outbreak sites: spread out, away from the edges
  const sites = [];
  for (const t of D.sites) {
    let best = null, bestD = -1;
    for (let k = 0; k < 120; k++) {
      const c = pick(pool), x = cellX(c), y = cellY(c);
      if (x < S * 0.12 || y < S * 0.12 || x > S * 0.88 || y > S * 0.88) continue;
      const d = Math.min(1e9, ...sites.map(s => Math.hypot(s.x - x, s.y - y)));
      if (d > bestD) { bestD = d; best = { x, y }; }
      if (d > S * 0.35) break;
    }
    if (!best) { const c = pick(pool); best = { x: cellX(c), y: cellY(c) }; }
    sites.push({ ...best, t, warned: t === 0, done: false, n: 7 + sites.length * 3 });
  }
  G.sites = sites;
  addFlag(sites[0].x, sites[0].y, 'Patient zero', 'site', 1e9);
  logMsg('Intelligence points to an outbreak here. Prepare your defences, then start the outbreak.', 0);
}

function makeCiv(x, y) {
  return { x, y, r: 0.45, vx: 0, vy: 0, st: 0, t: 0, wt: 0, hx: 0, hy: 0, think: Math.random() * 0.4, useSh: false,
    walk: rnd(1.0, 1.5), run: rnd(2.5, 3.1), stam: rnd(5, 8), stamMax: rnd(5, 8), dead: false, ph: Math.random() * 6 };
}
function makeZombie(x, y, type) {
  const T = ZT[type], D = G.D, hp = T.hp * D.zhp * (1 + Math.min(0.5, G.t / 900));
  const z = { x, y, type, r: T.r, hp, max: hp, spd: T.spd * D.zspd * rnd(0.85, 1.15), vx: 0, vy: 0, atk: 0.5, think: Math.random() * 0.3,
    prey: null, struct: null, hx: rnd(-1, 1), hy: rnd(-1, 1), wt: 0, flash: 0, dead: false, ph: Math.random() * 6 };
  G.zs.push(z); // the hash arrays grow at the start of the next step, never mid-step
  return z;
}

function addFlag(x, y, txt, kind, life = 22) {
  const f = G.flags.find(f => f.kind === kind && Math.hypot(f.x - x, f.y - y) < 30);
  if (f) { f.t = Math.max(f.t, life); f.txt = txt; return; }
  G.flags.push({ x, y, txt, kind, t: life, born: G.time });
}
function logMsg(txt, bad) {
  G.log.unshift({ txt, bad, at: G.phase === 'outbreak' ? G.t : 0 });
  if (G.log.length > 6) G.log.pop();
}
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- spatial hash ----------
function hashCell(x, y) {
  const c = Math.max(0, Math.min(G.hw - 1, (x / HS) | 0)), r = Math.max(0, Math.min(G.hw - 1, (y / HS) | 0));
  return r * G.hw + c;
}
function buildHash(list, head, next) {
  head.fill(-1);
  for (let i = 0; i < list.length; i++) { const c = hashCell(list[i].x, list[i].y); next[i] = head[c]; head[c] = i; }
}
// Calls fn(entity, dist2) for entities within R of (x,y); fn may return true to stop.
function near(list, head, next, x, y, R, fn) {
  const c0 = Math.max(0, ((x - R) / HS) | 0), c1 = Math.min(G.hw - 1, ((x + R) / HS) | 0);
  const r0 = Math.max(0, ((y - R) / HS) | 0), r1 = Math.min(G.hw - 1, ((y + R) / HS) | 0), R2 = R * R;
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++)
      for (let i = head[r * G.hw + c]; i >= 0; i = next[i]) {
        const e = list[i];
        if (!e || e.dead) continue; // between steps the list may already be compacted

        const d2 = (e.x - x) ** 2 + (e.y - y) ** 2;
        if (d2 <= R2 && fn(e, d2)) return;
      }
}
function nearest(list, head, next, x, y, R, filter) {
  let best = null, bd = Infinity;
  near(list, head, next, x, y, R, (e, d2) => { if (d2 < bd && (!filter || filter(e))) { bd = d2; best = e; } });
  return best;
}
const nearZ = (x, y, R, f) => nearest(G.zs, G.zHead, G.zNext, x, y, R, f);
const nearC = (x, y, R, f) => nearest(G.civs, G.cHead, G.cNext, x, y, R, f);

// ---------- fields ----------
function rebuildZBlock() {
  G.zblock.set(WD.blocked);
  for (const u of G.units) if (u.kind === 'zone' && !u.breached) for (const c of u.inner) G.zblock[c] = 1;
  G.zDirty = false;
}
function rebuildShelter() {
  const src = [];
  G.shOwner.fill(-1);
  G.shelters = G.units.filter(u => (u.kind === 'zone' && !u.breached) || u.kind === 'garrison');
  G.shelters.forEach((u, k) => {
    if (u.count >= u.cap) return;
    for (const c of (u.kind === 'zone' ? u.inner : u.ring)) { src.push(c); G.shOwner[c] = k; }
  });
  bfs(src, WD.blocked, G.sh, 220);
  G.shDirty = false;
}
function rebuildHunt() {
  const src = [];
  for (const c of G.civs) if (c.st !== 3) src.push(cellOf(c.x, c.y));
  for (const u of G.units) {
    if (u.kind === 'sniper') continue;
    if (u.kind === 'zone') { if (!u.breached) src.push(...u.ring); else if (u.count > 0) src.push(...u.inner); }
    else src.push(...u.ring);
  }
  bfs(src, G.zblock, G.hunt, 600);
}
