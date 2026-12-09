// map.js — map data: procedurally generated towns, and real places from OpenStreetMap.
// World units are metres. Origin is the top-left corner; the map is S x S metres.
const SMap = (() => {
  const rng = seed => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const ROOFS = ['#5d5750', '#6b5f55', '#525863', '#5f5b68', '#6e5547', '#565d53', '#64615b', '#73665b', '#4d525a', '#7c5c4d', '#585048', '#6a6e72'];
  const CARS = ['#8e3232', '#3d5c7a', '#c8c3b6', '#2f3c34', '#6c7077', '#9b7c3b', '#4b3b5d', '#22262b', '#a6a39a'];

  const empty = (name, S) => ({ name, S, buildings: [], water: [], green: [], paved: [], roads: [], rivers: [], trees: [], cars: [] });

  function bbox(p) {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    const q = p.pts;
    for (let i = 0; i < q.length; i += 2) {
      if (q[i] < a) a = q[i]; if (q[i] > c) c = q[i];
      if (q[i + 1] < b) b = q[i + 1]; if (q[i + 1] > d) d = q[i + 1];
    }
    p.minx = a; p.miny = b; p.maxx = c; p.maxy = d; p.cx = (a + c) / 2; p.cy = (b + d) / 2;
    return p;
  }
  function pip(q, x, y) {
    let c = false;
    for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
      const yi = q[i + 1], yj = q[j + 1];
      if ((yi > y) !== (yj > y) && x < (q[j] - q[i]) * (y - yi) / (yj - yi) + q[i]) c = !c;
    }
    return c;
  }
  function area(q) {
    let s = 0;
    for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) s += q[j] * q[i + 1] - q[i] * q[j + 1];
    return Math.abs(s / 2);
  }
  const inAny = (list, x, y) => list.some(p => x >= p.minx && x <= p.maxx && y >= p.miny && y <= p.maxy && pip(p.pts, x, y));
  const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];

  function makeCar(cx, cy, ang, R) {
    const c = Math.cos(ang), s = Math.sin(ang), L = 2.25, H = 0.98, pts = [];
    for (const [u, v] of [[-L, -H], [L, -H], [L, H], [-L, H]]) pts.push(cx + u * c - v * s, cy + u * s + v * c);
    return { pts, kind: 'car', ang, cx, cy, lv: 0.4, color: CARS[Math.floor(R() * CARS.length)], searched: false };
  }

  // Shared post-processing: bounding boxes, roof colours, parked cars, trees.
  function finalize(W, R) {
    const S = W.S;
    for (const list of [W.buildings, W.water, W.green, W.paved]) list.forEach(bbox);
    W.buildings.forEach(b => { b.kind = 'b'; b.searched = false; b.color = ROOFS[Math.floor(R() * ROOFS.length)]; });
    W.water.forEach(w => { w.kind = 'w'; });
    // Parked and abandoned cars along the wider roads.
    const maxCars = Math.round(S * S / 3500);
    const near = (x, y) => W.cars.some(c => (c.cx - x) ** 2 + (c.cy - y) ** 2 < 30);
    for (const rd of W.roads) {
      if (rd.w < 7 || W.cars.length >= maxCars) continue;
      const q = rd.pts;
      let gap = 20 + R() * 60;
      for (let i = 0; i + 3 < q.length; i += 2) {
        const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], len = Math.hypot(dx, dy);
        if (len < 1) continue;
        for (let d = gap; d < len; d += 25 + R() * 70) {
          if (R() < 0.45 || W.cars.length >= maxCars) continue;
          const ux = dx / len, uy = dy / len, side = R() < 0.5 ? 1 : -1, off = rd.w / 2 - 1.3;
          const cx = q[i] + ux * d - uy * off * side, cy = q[i + 1] + uy * d + ux * off * side;
          if (cx < 8 || cy < 8 || cx > S - 8 || cy > S - 8 || near(cx, cy) || inAny(W.buildings, cx, cy) || inAny(W.water, cx, cy)) continue;
          const crashed = R() < 0.15 ? (R() - 0.5) * 1.4 : 0;
          W.cars.push(makeCar(cx, cy, Math.atan2(uy, ux) + crashed, R));
        }
        gap = 10;
      }
    }
    W.cars.forEach(bbox);
    // Trees scattered through green areas (scenery, drawn above everything).
    const dens = { wood: 1 / 70, park: 1 / 230, grass: 1 / 700 };
    for (const g of W.green) {
      if (W.trees.length > 1600) break;
      const want = Math.min(400, area(g.pts) * (dens[g.kind] || 0));
      for (let k = 0, made = 0; k < want * 2 && made < want; k++) {
        const x = g.minx + R() * (g.maxx - g.minx), y = g.miny + R() * (g.maxy - g.miny);
        if (x < 0 || y < 0 || x > S || y > S || !pip(g.pts, x, y)) continue;
        if (inAny(W.buildings, x, y) || inAny(W.water, x, y)) continue;
        W.trees.push({ x, y, r: 2.2 + R() * 2.4, t: R() });
        made++;
      }
    }
    W.roads.sort((a, b) => a.w - b.w);
    return W;
  }

  // ---------- Procedural town ----------
  function generate(seed, S) {
    const R = rng(seed), W = empty('a nameless town', S);
    const lines = () => {
      const a = [];
      for (let p = -6 + R() * 25; p < S + 30; p += 64 + R() * 48) a.push({ p, w: R() < 0.28 ? 11 : 7 });
      return a;
    };
    const vx = lines(), hy = lines();
    const kindOf = w => (w > 9 ? 'primary' : 'residential');
    for (const l of vx) W.roads.push({ pts: [l.p, -30, l.p, S + 30], w: l.w, kind: kindOf(l.w) });
    for (const l of hy) W.roads.push({ pts: [-30, l.p, S + 30, l.p], w: l.w, kind: kindOf(l.w) });

    const building = (x0, y0, x1, y1, lv) => {
      const w = x1 - x0, h = y1 - y0;
      if (w < 5 || h < 5) return;
      let pts = rect(x0, y0, x1, y1);
      if (w > 10 && h > 10 && R() < 0.3) {
        const cw = w * (0.3 + R() * 0.25), ch = h * (0.3 + R() * 0.25), k = Math.floor(R() * 4);
        pts = [
          [x0, y0, x1 - cw, y0, x1 - cw, y0 + ch, x1, y0 + ch, x1, y1, x0, y1],
          [x0, y0, x1, y0, x1, y1 - ch, x1 - cw, y1 - ch, x1 - cw, y1, x0, y1],
          [x0, y0, x1, y0, x1, y1, x0 + cw, y1, x0 + cw, y1 - ch, x0, y1 - ch],
          [x0 + cw, y0, x1, y0, x1, y1, x0, y1, x0, y0 + ch, x0 + cw, y0 + ch],
        ][k];
      }
      W.buildings.push({ pts, lv });
    };
    const split = (x0, y0, x1, y1, depth) => {
      const w = x1 - x0, h = y1 - y0;
      if ((w < 32 && h < 32) || depth > 5) {
        if (R() < 0.12) { if (R() < 0.6) W.trees.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: 2.5 + R() * 2, t: R() }); return; }
        const ins = () => 2 + R() * 2.5;
        building(x0 + ins(), y0 + ins(), x1 - ins(), y1 - ins(), 1 + Math.floor(R() * 3));
        return;
      }
      if (w > h) { const m = x0 + w * (0.35 + R() * 0.3); split(x0, y0, m, y1, depth + 1); split(m, y0, x1, y1, depth + 1); }
      else { const m = y0 + h * (0.35 + R() * 0.3); split(x0, y0, x1, m, depth + 1); split(x0, m, x1, y1, depth + 1); }
    };
    const park = (x0, y0, x1, y1) => {
      W.green.push({ pts: rect(x0 - 2, y0 - 2, x1 + 2, y1 + 2), kind: 'park' });
      W.roads.push({ pts: [x0 - 2, y0 - 2, x1 + 2, y1 + 2], w: 2.5, kind: 'footway' });
      const w = x1 - x0, h = y1 - y0;
      if (Math.min(w, h) > 36 && R() < 0.65) {
        const cx = x0 + w * (0.3 + R() * 0.4), cy = y0 + h * (0.3 + R() * 0.4), rx = w * 0.18, ry = h * 0.16, pts = [];
        for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, j = 0.85 + R() * 0.3; pts.push(cx + Math.cos(a) * rx * j, cy + Math.sin(a) * ry * j); }
        W.water.push({ pts });
      }
    };
    const parking = (x0, y0, x1, y1) => {
      W.paved.push({ pts: rect(x0 - 2, y0 - 2, x1 + 2, y1 + 2), kind: 'lot' });
      for (let y = y0 + 3; y < y1 - 3; y += 9)
        for (let x = x0 + 2; x < x1 - 2; x += 2.9)
          if (R() < 0.33) W.cars.push(makeCar(x, y, Math.PI / 2 + (R() - 0.5) * 0.2, R));
    };
    for (let i = 0; i < vx.length - 1; i++)
      for (let j = 0; j < hy.length - 1; j++) {
        const x0 = vx[i].p + vx[i].w / 2 + 3, x1 = vx[i + 1].p - vx[i + 1].w / 2 - 3;
        const y0 = hy[j].p + hy[j].w / 2 + 3, y1 = hy[j + 1].p - hy[j + 1].w / 2 - 3;
        if (x1 - x0 < 14 || y1 - y0 < 14) continue;
        const r = R();
        if (r < 0.11) park(x0, y0, x1, y1);
        else if (r < 0.17) parking(x0, y0, x1, y1);
        else if (r < 0.26) { const ins = 4 + R() * 3; building(x0 + ins, y0 + ins, x1 - ins, y1 - ins, 3 + Math.floor(R() * 6)); }
        else if (x1 - x0 > 72 && R() < 0.5) {
          const m = (x0 + x1) / 2;
          W.roads.push({ pts: [m, y0 - 3, m, y1 + 3], w: 4.5, kind: 'service' });
          split(x0, y0, m - 2.5, y1, 1); split(m + 2.5, y0, x1, y1, 1);
        } else split(x0, y0, x1, y1, 0);
      }
    return finalize(W, R);
  }

  // ---------- Network helpers ----------
  async function fetchT(url, opt, ms) {
    const ac = new AbortController(), id = setTimeout(() => ac.abort(), ms);
    try { return await fetch(url, { ...opt, signal: ac.signal }); }
    finally { clearTimeout(id); }
  }
  async function readJSON(res, onBytes) {
    if (!res.body || !res.body.getReader) return res.json();
    const rd = res.body.getReader(), chunks = [];
    let n = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      chunks.push(value); n += value.length; onBytes(n);
    }
    const buf = new Uint8Array(n);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    return JSON.parse(new TextDecoder().decode(buf));
  }

  // A fetch that never reached the server fails with a bare TypeError; say what that usually means.
  const netMsg = e => (e instanceof TypeError ? 'the map servers could not be reached (offline, or this page is not allowed to connect to them).' : e.message);

  // "48.8566, 2.3522" style input
  function parseLatLon(s) {
    const m = String(s).trim().match(/^(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const lat = +m[1], lon = +m[2];
    return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon, name: `${lat.toFixed(4)}, ${lon.toFixed(4)}` } : null;
  }

  async function geocode(q) {
    const lang = encodeURIComponent((navigator.language || 'en').slice(0, 5));
    try {
      const r = await fetchT(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=${lang}&q=${encodeURIComponent(q)}`, {}, 12000);
      if (r.ok) {
        const j = await r.json();
        if (j.length) return j.map(e => ({ name: e.display_name, lat: +e.lat, lon: +e.lon }));
      }
    } catch (e) { /* fall through to Photon */ }
    let r;
    try { r = await fetchT(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}`, {}, 12000); }
    catch (e) { throw new Error(e.name === 'AbortError' ? 'the search service timed out.' : netMsg(e)); }
    if (!r.ok) throw new Error('the search service did not answer.');
    const j = await r.json();
    return j.features.map(f => {
      const p = f.properties;
      const parts = [p.name, p.street && p.street + (p.housenumber ? ' ' + p.housenumber : ''), p.city, p.state, p.country].filter(Boolean);
      return { name: parts.filter((v, i) => parts.indexOf(v) === i).join(', '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    });
  }

  const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
  const ROADW = { motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 9, residential: 7, unclassified: 7, living_street: 6, road: 6, service: 4.5, pedestrian: 5, track: 3.5, footway: 2.5, path: 2, cycleway: 2.5, steps: 2.5, bridleway: 2 };
  const SKIP_ROAD = new Set(['proposed', 'construction', 'abandoned', 'platform', 'raceway', 'bus_stop', 'elevator', 'corridor', 'razed']);
  const SKIP_BUILD = new Set(['roof', 'carport', 'canopy', 'no', 'ruins', 'construction', 'collapsed']);
  const WOOD = /^(wood|scrub|forest|orchard)$/, PARK = /^(park|garden|common|nature_reserve|golf_course|village_green|recreation_ground|cemetery|allotments)$/;

  async function fetchOSM(lat, lon, S, name, onStatus) {
    const mLat = 111320, mLon = 111320 * Math.cos(lat * Math.PI / 180), half = S / 2 + 40;
    const b = [lat - half / mLat, lon - half / mLon, lat + half / mLat, lon + half / mLon].map(v => v.toFixed(6)).join(',');
    const q = `[out:json][timeout:40];(way["building"](${b});relation["building"](${b});way["highway"](${b});` +
      `way["natural"~"^(water|wood|scrub|grassland|heath|beach)$"](${b});relation["natural"="water"](${b});` +
      `way["waterway"~"^(river|canal|stream|riverbank|dock)$"](${b});relation["waterway"="riverbank"](${b});` +
      `way["landuse"~"^(grass|forest|meadow|recreation_ground|cemetery|village_green|reservoir|basin|allotments|orchard)$"](${b});` +
      `way["leisure"~"^(park|garden|pitch|playground|golf_course|nature_reserve|common)$"](${b});relation["leisure"="park"](${b});relation["landuse"="forest"](${b}););out geom;`;
    onStatus(`Asking OpenStreetMap for the streets around ${name}… busy cities can take up to a minute.`);
    const data = await hedged(q, onStatus);
    onStatus('Building streets…');
    await new Promise(r => setTimeout(r, 30));
    return parseOSM(data, lat, lon, S, name);
  }

  // Ask the first map server; if it hasn't answered in 12 s, ask the next one too. The first real answer wins.
  function hedged(q, onStatus) {
    return new Promise((resolve, reject) => {
      const ctrls = [];
      let started = 0, failed = 0, done = false, lastErr = null;
      const launch = () => {
        if (done || started >= ENDPOINTS.length) return;
        const url = ENDPOINTS[started++], ac = new AbortController(), kill = setTimeout(() => ac.abort(), 90000);
        ctrls.push(ac);
        fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal })
          .then(res => {
            if (!res.ok) throw new Error('map server busy (' + res.status + ')');
            return readJSON(res, n => { if (!done) onStatus(`Downloading map data… ${(n / 1024).toFixed(0)} KB`); });
          })
          .then(data => {
            if (!data || !data.elements || !data.elements.length) throw new Error('empty');
            if (done) return;
            done = true;
            ctrls.forEach(c => { if (c !== ac) c.abort(); });
            resolve(data);
          })
          .catch(e => {
            if (done) return;
            lastErr = e;
            if (++failed >= ENDPOINTS.length) {
              done = true;
              reject(new Error(e.message === 'empty' ? 'No streets or buildings were found there. Try a town or a city.'
                : 'Could not download map data: ' + (e.name === 'AbortError' ? 'the map servers timed out.' : netMsg(lastErr))));
            } else launch();
          })
          .finally(() => clearTimeout(kill));
        setTimeout(launch, 12000);
      };
      launch();
    });
  }

  function parseOSM(data, lat, lon, S, name) {
    const mLat = 111320, mLon = 111320 * Math.cos(lat * Math.PI / 180);
    const W = empty(name, S), R = rng(Math.round(Math.abs(lat * 1e5 + lon * 1e3)));
    const eq = (a, c) => a.lat === c.lat && a.lon === c.lon;
    const closed = g => g.length > 3 && eq(g[0], g[g.length - 1]);
    const P = g => { const a = []; for (const c of g) a.push((c.lon - lon) * mLon + S / 2, (lat - c.lat) * mLat + S / 2); return a; };
    const ring = g => { const a = P(g); a.length -= 2; return a; };
    const joinRings = list => {
      const out = [], ws = list.map(g => g.slice());
      while (ws.length) {
        let cur = ws.shift(), guard = 0;
        while (!closed(cur) && guard++ < 2000) {
          const end = cur[cur.length - 1], i = ws.findIndex(g => eq(g[0], end) || eq(g[g.length - 1], end));
          if (i < 0) break;
          let g = ws.splice(i, 1)[0];
          if (!eq(g[0], end)) g = g.reverse();
          cur = cur.concat(g.slice(1));
        }
        if (closed(cur)) out.push(cur);
      }
      return out;
    };
    const inView = q => {
      for (let i = 0; i < q.length; i += 2) if (q[i] > -60 && q[i] < S + 60 && q[i + 1] > -60 && q[i + 1] < S + 60) return true;
      return false;
    };
    for (const el of data.elements || []) {
      const t = el.tags || {};
      let rings = [];
      if (el.type === 'way' && el.geometry && closed(el.geometry)) rings = [ring(el.geometry)];
      else if (el.type === 'relation' && el.members) rings = joinRings(el.members.filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry)).map(ring);
      rings = rings.filter(r => r.length >= 6 && inView(r));
      if (t.building) {
        if (SKIP_BUILD.has(t.building) || (t.layer && +t.layer < 0)) continue;
        let lv = parseFloat(t['building:levels']);
        if (!(lv > 0)) { const h = parseFloat(t.height); lv = h > 0 ? h / 3 : /^(house|detached|garage|garages|shed|hut|bungalow)$/.test(t.building) ? 1 : 2; }
        for (const r of rings) W.buildings.push({ pts: r, lv: Math.max(1, Math.min(30, lv)) });
      } else if (t.highway && el.type === 'way' && el.geometry) {
        if (t.area === 'yes') { for (const r of rings) W.paved.push({ pts: r, kind: 'plaza' }); continue; }
        if (SKIP_ROAD.has(t.highway) || (t.tunnel && t.tunnel !== 'no')) continue;
        const pts = P(el.geometry);
        if (inView(pts)) W.roads.push({ pts, w: ROADW[t.highway] || (/_link$/.test(t.highway) ? 7 : 4), kind: t.highway });
      } else if (t.waterway && el.type === 'way' && !/^(riverbank|dock)$/.test(t.waterway)) {
        if (t.tunnel && t.tunnel !== 'no') continue;
        const pts = P(el.geometry || []);
        if (pts.length >= 4 && inView(pts)) W.rivers.push({ pts, w: t.waterway === 'river' ? 14 : t.waterway === 'canal' ? 9 : 2.5 });
      } else if (t.natural === 'water' || t.waterway || /^(reservoir|basin)$/.test(t.landuse || '')) {
        for (const r of rings) W.water.push({ pts: r });
      } else {
        const v = t.natural || t.landuse || t.leisure || '';
        const kind = WOOD.test(v) ? 'wood' : PARK.test(v) ? 'park' : 'grass';
        for (const r of rings) W.green.push({ pts: r, kind });
      }
    }
    if (W.buildings.length < 4 && W.roads.length < 4) throw new Error('No streets or buildings were found there. Try a town or a city.');
    return finalize(W, R);
  }

  return { generate, fetchOSM, parseOSM, geocode, parseLatLon, pip, rng, area };
})();
