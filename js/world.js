// world.js — turns map data into collision, line of sight and pathfinding grids.
const HC = 8;    // edge hash cell (m)
const MR = 0.5;  // line-of-sight mask resolution (m)
const GR = 2;    // path grid cell (m)

let WD = null;   // the built world

function segClosest(ax, ay, bx, by, x, y, out) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = ax + dx * t; out[1] = ay + dy * t;
}

function fillPoly(mask, w, res, q, val) {
  let miny = 1e9, maxy = -1e9;
  for (let i = 1; i < q.length; i += 2) { if (q[i] < miny) miny = q[i]; if (q[i] > maxy) maxy = q[i]; }
  const r0 = Math.max(0, Math.floor(miny / res)), r1 = Math.min(w - 1, Math.floor(maxy / res)), xs = [];
  for (let r = r0; r <= r1; r++) {
    const y = (r + 0.5) * res;
    xs.length = 0;
    for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
      const yi = q[i + 1], yj = q[j + 1];
      if ((yi > y) !== (yj > y)) xs.push(q[i] + (y - yi) * (q[j] - q[i]) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil(xs[k] / res - 0.5)), c1 = Math.min(w - 1, Math.floor(xs[k + 1] / res - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * w + c] = val;
    }
  }
}

// Calls fn(cellIndex) for every grid cell whose centre lies within d of segment a-b.
function cellsNearSeg(w, res, ax, ay, bx, by, d, fn) {
  const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - d) / res)), c1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + d) / res));
  const r0 = Math.max(0, Math.floor((Math.min(ay, by) - d) / res)), r1 = Math.min(w - 1, Math.floor((Math.max(ay, by) + d) / res));
  const p = [0, 0], d2 = d * d;
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const x = (c + 0.5) * res, y = (r + 0.5) * res;
      segClosest(ax, ay, bx, by, x, y, p);
      if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < d2) fn(r * w + c);
    }
}

function buildWorld(M) {
  const S = M.S;
  const solids = M.buildings.concat(M.cars);       // block movement and sight
  const polys = solids.concat(M.water);             // block movement
  // --- edge hash for circle collision ---
  const hw = Math.ceil(S / HC) + 1, buckets = Array.from({ length: hw * hw }, () => []);
  const E = [], EP = [];
  polys.forEach((p, pi) => {
    const q = p.pts;
    for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
      const ax = q[j], ay = q[j + 1], bx = q[i], by = q[i + 1];
      if (Math.max(ax, bx) < -HC || Math.min(ax, bx) > S + HC || Math.max(ay, by) < -HC || Math.min(ay, by) > S + HC) continue;
      const k = EP.length;
      E.push(ax, ay, bx, by); EP.push(pi);
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx) / HC)), c1 = Math.min(hw - 1, Math.floor(Math.max(ax, bx) / HC));
      const r0 = Math.max(0, Math.floor(Math.min(ay, by) / HC)), r1 = Math.min(hw - 1, Math.floor(Math.max(ay, by) / HC));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * hw + c].push(k);
    }
  });
  // --- sight mask (buildings + cars) ---
  const mw = Math.ceil(S / MR), mask = new Uint8Array(mw * mw);
  for (const p of solids) fillPoly(mask, mw, MR, p.pts, 1);
  // --- path grid ---
  const gw = Math.ceil(S / GR), N = gw * gw, blocked = new Uint8Array(N), road = new Uint8Array(N);
  for (const p of polys) fillPoly(blocked, gw, GR, p.pts, 1);
  for (let k = 0; k < EP.length; k++) cellsNearSeg(gw, GR, E[k * 4], E[k * 4 + 1], E[k * 4 + 2], E[k * 4 + 3], 1.0, i => { blocked[i] = 1; });
  for (let i = 0; i < gw; i++) { blocked[i] = blocked[N - 1 - i] = blocked[i * gw] = blocked[i * gw + gw - 1] = 1; }
  for (const rd of M.roads) {
    if (rd.w < 4) continue;
    const q = rd.pts;
    for (let i = 0; i + 3 < q.length; i += 2) cellsNearSeg(gw, GR, q[i], q[i + 1], q[i + 2], q[i + 3], rd.w / 2, c => { road[c] = 1; });
  }
  // --- connected components: everything happens in the biggest walkable area ---
  const comp = new Int32Array(N).fill(-1), queue = new Int32Array(N);
  let main = -1, biggest = 0, id = 0;
  for (let s = 0; s < N; s++) {
    if (blocked[s] || comp[s] >= 0) continue;
    let h = 0, t = 0;
    queue[t++] = s; comp[s] = id;
    while (h < t) {
      const i = queue[h++], x = i % gw, y = (i / gw) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gw) continue;
        const j = ny * gw + nx;
        if (blocked[j] || comp[j] >= 0) continue;
        if (dx && dy && (blocked[y * gw + nx] || blocked[ny * gw + x])) continue;
        comp[j] = id; queue[t++] = j;
      }
    }
    if (t > biggest) { biggest = t; main = id; }
    id++;
  }
  // walkable cells of the main area, for spawning people and outbreaks
  const open = [], openRoad = [];
  for (let i = 0; i < N; i++) if (comp[i] === main) { open.push(i); if (road[i]) openRoad.push(i); }
  WD = {
    M, S, solids, polys, hw, buckets, E: new Float32Array(E), EP: new Int32Array(EP), stamp: new Int32Array(EP.length), stampN: 0,
    mw, mask, gw, N, blocked, road, comp, main, open, openRoad, queue,
  };
  return WD;
}

const cellOf = (x, y) => {
  const c = Math.max(0, Math.min(WD.gw - 1, (x / GR) | 0)), r = Math.max(0, Math.min(WD.gw - 1, (y / GR) | 0));
  return r * WD.gw + c;
};
const cellX = i => (i % WD.gw + 0.5) * GR;
const cellY = i => (((i / WD.gw) | 0) + 0.5) * GR;
const solidAt = (x, y) => x >= 0 && y >= 0 && x < WD.S && y < WD.S && WD.mask[((y / MR) | 0) * WD.mw + ((x / MR) | 0)] === 1;

// Line of sight. Shooters inside a building see out of it: solid samples at the start are skipped.
function los(x0, y0, x1, y1, fromInside) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 0.5);
  let leaving = !!fromInside;
  for (let i = 1; i < n; i++) {
    const s = solidAt(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n);
    if (leaving) { if (!s) leaving = false; continue; }
    if (s) return false;
  }
  return true;
}
// Can a walker go straight from a to b without clipping a corner?
function clearWalk(block, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 1);
  for (let i = 1; i < n; i++) if (block[cellOf(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)]) return false;
  return true;
}

// Push a circle {x,y,r} out of every wall it overlaps. Returns true on contact.
const _cp = [0, 0];
function collide(e) {
  const W = WD, r = e.r, E = W.E;
  let x = e.x, y = e.y, hit = false;
  const c0 = Math.max(0, Math.floor((x - r) / HC)), c1 = Math.min(W.hw - 1, Math.floor((x + r) / HC));
  const r0 = Math.max(0, Math.floor((y - r) / HC)), r1 = Math.min(W.hw - 1, Math.floor((y + r) / HC));
  const st = ++W.stampN;
  for (let rr = r0; rr <= r1; rr++)
    for (let cc = c0; cc <= c1; cc++)
      for (const k of W.buckets[rr * W.hw + cc]) {
        if (W.stamp[k] === st) continue;
        W.stamp[k] = st;
        const ax = E[k * 4], ay = E[k * 4 + 1], bx = E[k * 4 + 2], by = E[k * 4 + 3];
        segClosest(ax, ay, bx, by, x, y, _cp);
        const dx = x - _cp[0], dy = y - _cp[1], d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) { x = _cp[0] + dx / d * r; y = _cp[1] + dy / d * r; }
        else { const l = Math.hypot(bx - ax, by - ay) || 1; x += -(by - ay) / l * r; y += (bx - ax) / l * r; }
        hit = true;
      }
  e.x = Math.max(r, Math.min(W.S - r, x));
  e.y = Math.max(r, Math.min(W.S - r, y));
  return hit;
}
function moveEntity(e, dx, dy) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.35));
  let hit = false;
  for (let i = 0; i < n; i++) { e.x += dx / n; e.y += dy / n; if (collide(e)) hit = true; }
  return hit;
}

// The building or car whose wall is nearest to (x,y), within reach; null if none.
function polyNear(x, y, reach) {
  const W = WD, nS = W.solids.length;
  let best = null, bd = reach * reach;
  const c0 = Math.max(0, Math.floor((x - reach) / HC)), c1 = Math.min(W.hw - 1, Math.floor((x + reach) / HC));
  const r0 = Math.max(0, Math.floor((y - reach) / HC)), r1 = Math.min(W.hw - 1, Math.floor((y + reach) / HC));
  for (let rr = r0; rr <= r1; rr++)
    for (let cc = c0; cc <= c1; cc++)
      for (const k of W.buckets[rr * W.hw + cc]) {
        const p = W.EP[k];
        if (p >= nS) continue;
        segClosest(W.E[k * 4], W.E[k * 4 + 1], W.E[k * 4 + 2], W.E[k * 4 + 3], x, y, _cp);
        const d2 = (x - _cp[0]) ** 2 + (y - _cp[1]) ** 2;
        if (d2 < bd) { bd = d2; best = W.solids[p]; }
      }
  return best;
}
// The building under a point (not cars or water).
function buildingAt(x, y) {
  if (!solidAt(x, y)) return null;
  for (const b of WD.M.buildings)
    if (x >= b.minx && x <= b.maxx && y >= b.miny && y <= b.maxy && SMap.pip(b.pts, x, y)) return b;
  return null;
}
// Free path cells hugging a building's walls: where people enter and zombies bash.
function ringCells(poly, d) {
  const out = new Set(), q = poly.pts, W = WD;
  for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2)
    cellsNearSeg(W.gw, GR, q[j], q[j + 1], q[i], q[i + 1], d, c => { if (!W.blocked[c] && W.comp[c] === W.main) out.add(c); });
  return [...out];
}

// Multi-source breadth-first search: every free cell learns its step count to the nearest source.
function bfs(sources, block, dist, maxD) {
  const W = WD, gw = W.gw, q = W.queue;
  dist.fill(-1);
  let h = 0, t = 0;
  for (const s of sources) if (!block[s] && dist[s] < 0) { dist[s] = 0; q[t++] = s; }
  while (h < t) {
    const i = q[h++], x = i % gw, y = (i / gw) | 0, nd = dist[i] + 1;
    if (nd > maxD) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gw) continue;
      const j = ny * gw + nx;
      if (block[j] || dist[j] >= 0) continue;
      if (dx && dy && (block[y * gw + nx] || block[ny * gw + x])) continue;
      dist[j] = nd; q[t++] = j;
    }
  }
}

// Downhill direction on a distance field from (x,y); ties go to heading (hx,hy). False if no way down.
function flowDir(dist, block, x, y, hx, hy, out) {
  const gw = WD.gw, i = cellOf(x, y), cx = i % gw, cy = (i / gw) | 0;
  const here = dist[i] >= 0 ? dist[i] : 1e9;
  const look = (dx, dy) => {
    const nx = cx + dx, ny = cy + dy;
    if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= gw || ny >= gw) return -1;
    if (dx && dy && (block[cy * gw + nx] || block[ny * gw + cx])) return -1;
    return dist[ny * gw + nx];
  };
  let low = here;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const d = look(dx, dy); if (d >= 0 && d < low) low = d; }
  if (low >= here) return false;
  let bs = -9, bx = 0, by = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (look(dx, dy) !== low) continue;
    const ox = (cx + dx + 0.5) * GR - x, oy = (cy + dy + 0.5) * GR - y, ol = Math.hypot(ox, oy) || 1;
    const s = (ox * hx + oy * hy) / ol + Math.random() * 0.3;
    if (s > bs) { bs = s; bx = ox / ol; by = oy / ol; }
  }
  out[0] = bx; out[1] = by;
  return true;
}
