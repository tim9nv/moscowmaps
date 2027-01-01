// Сплошная 3D/2D-карта солнца и теней всей Москвы (190 000+ зданий, 125 районов, Новая Москва, Зеленоград).
const LON0 = 37.6176;
const LAT0 = 55.7558;
const R_EQ = 6378137.0;
const RAD = Math.PI / 180;
const K0 = Math.cos(LAT0 * RAD);
const MERC0 = Math.log(Math.tan(Math.PI / 4 + (LAT0 * RAD) / 2));

const $ = (s) => document.querySelector(s);
const cv = $('#sun-canvas');
const ctx = cv.getContext('2d');
const qInput = $('#sun-address');
const form = $('#sun-address-form');
const statusEl = $('#sun-status');
const matchesEl = $('#sun-matches');
const dateInput = $('#sun-date');
const minuteInput = $('#sun-minute');
const floorSelect = $('#sun-floor');

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SEASONS = [
  ['2026-03-21', 'Весна'],
  ['2026-06-21', 'Лето'],
  ['2026-09-23', 'Осень'],
  ['2026-12-21', 'Зима'],
];
const PRESETS = {
  moscow: { overview: true },
  city: { lon: 37.537, lat: 55.749, k: 0.72, angle: -0.35, pitch: 0.88 },
  otradnoe: { lon: 37.60507, lat: 55.86427, k: 0.52, angle: -0.32, pitch: 0.85 },
  ostozhenka: { lon: 37.5965, lat: 55.7418, k: 0.72, angle: -0.28, pitch: 0.85 },
  ostankino: { lon: 37.6117, lat: 55.8197, k: 0.62, angle: -0.30, pitch: 0.88 },
  msu: { lon: 37.5308, lat: 55.7033, k: 0.52, angle: -0.25, pitch: 0.85 },
  kommunarka: { lon: 37.484, lat: 55.568, k: 0.58, angle: -0.28, pitch: 0.85 },
  zelenograd: { lon: 37.205, lat: 55.986, k: 0.50, angle: -0.28, pitch: 0.85 },
};

const SUN_BANDS = [
  [6.6, 'до 6,5 ч', '#5c5594'],
  [7.3, '6,6–7,2 ч', '#856eb5'],
  [8.0, '7,3–7,9 ч', '#d19d66'],
  [8.7, '8,0–8,6 ч', '#f0c45d'],
  [99, 'от 8,7 ч', '#ffe68c'],
];
const HEIGHT_BANDS = [
  [8.5, 'до 8,5 эт.', '#52c7ae'],
  [11.5, '8,5–11,4 эт.', '#9fd8a0'],
  [14.0, '11,5–13,9 эт.', '#f4d76e'],
  [17.0, '14–16,9 эт.', '#f5a04e'],
  [99, 'от 17 эт.', '#ec5b4c'],
];

// Projection helpers
function toXY(lon, lat) {
  return [
    (lon - LON0) * RAD * R_EQ * K0,
    -(Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) - MERC0) * R_EQ * K0,
  ];
}

function toLonLat(x, y) {
  return [
    LON0 + x / (RAD * R_EQ * K0),
    (2 * Math.atan(Math.exp(MERC0 - y / (R_EQ * K0))) - Math.PI / 2) / RAD,
  ];
}

function tileOf(lon, lat) {
  const n = 32768;
  return [
    Math.floor(((lon + 180) / 360) * n),
    Math.floor(((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * n),
  ];
}

function ensureCCW(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    const [u, v] = ring[(i + 1) % ring.length];
    sum += x * v - y * u;
  }
  if (sum < 0) ring.reverse();
  return ring;
}

function boundsOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

// Camera & application state
let W = 0, H = 0, k = 0.017, angle = -0.22, pitch = 0.68, x0 = 0, y0 = 0;
let mode3d = true, theme = 'atlas', ovLayer = 'live', showArc = true;
let frame = 0, camAnim = 0, dayTimer = 0, playSpeed = 1, streamTimer = 0;
let sunFrame = null, sunRiseSet = null;
let selected = null, probe = null, blocker = null, hovered = null, hoveredDist = null;
let hits = [];
let loadedBuildings = [];
let gpsPoint = null;

// Datasets
let overview = null, heightsMap = {}, hmIndex = null, availableTiles = new Set();
let baseOutline = [], baseRivers = [], baseRails = [], baseRoads = [], parksList = [];
const tileCache = new Map();
const dmapCache = new Map();
const streetCache = new Map();
const bucketCache = new Map();
let activeDmaps = [];
let activeStreets = [];
let addrModPromise = null;

function fetchJson(url) {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  });
}

function getAddrMod() {
  if (!addrModPromise) addrModPromise = import('./house-address.js');
  return addrModPromise;
}

// NOAA solar math
function sunVector(dateStr, minutes, latDeg = LAT0, lonDeg = LON0) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const y = d.getUTCFullYear();
  const t0 = Date.UTC(y, 0, 1);
  const gamma = (2 * Math.PI * (d - t0 + (minutes - 720) * 60000)) / (Date.UTC(y + 1, 0, 1) - t0);
  const c = Math.cos, s = Math.sin;
  const eq = 229.18 * (0.000075 + 0.001868 * c(gamma) - 0.032077 * s(gamma) - 0.014615 * c(2 * gamma) - 0.040849 * s(2 * gamma));
  const dec = 0.006918 - 0.399912 * c(gamma) + 0.070257 * s(gamma) - 0.006758 * c(2 * gamma) + 0.000907 * s(2 * gamma) - 0.002697 * c(3 * gamma) + 0.00148 * s(3 * gamma);
  const lat = latDeg * RAD;
  const ha = ((minutes + eq + 4 * lonDeg - 180) / 4 - 180) * RAD;
  const east = -c(dec) * s(ha);
  const south = s(lat) * c(dec) * c(ha) - c(lat) * s(dec);
  const up = s(lat) * s(dec) + c(lat) * c(dec) * c(ha);
  const horiz = Math.hypot(east, south) || 1e-9;
  const az = ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360;
  return { x: east / horiz, y: south / horiz, grade: up / horiz, alt: Math.asin(Math.max(-1, Math.min(1, up))) / RAD, az };
}

function sunTimes(dateStr) {
  let rise = null, set = null;
  for (let m = 0; m < 1440; m += 4) {
    const v = sunVector(dateStr, m);
    if (v.alt >= -0.5) {
      if (rise === null) rise = m;
      set = m;
    }
  }
  return { rise, set };
}

const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const period = (m) => (m < 60 ? m + ' мин' : Math.floor(m / 60) + ' ч' + (m % 60 ? ' ' + (m % 60) + ' мин' : ''));
function compassName(az) {
  const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
  return dirs[Math.round(az / 45) % 8];
}

// Camera projection
function rotate([x, y]) {
  const ca = Math.cos(angle), sa = Math.sin(angle), cp = Math.cos(pitch);
  return [x * ca - y * sa, (x * sa + y * ca) * cp];
}

function invRotate([rx, ry]) {
  const cp = Math.cos(pitch) || 1e-4;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const ux = rx, uy = ry / cp;
  return [ux * ca + uy * sa, -ux * sa + uy * ca];
}

function screen(p) {
  const [rx, ry] = rotate(p);
  return [W / 2 + x0 + k * rx, H * 0.52 + y0 + k * ry];
}

function invScreen(sx, sy) {
  const rx = (sx - W / 2 - x0) / k;
  const ry = (sy - H * 0.52 - y0) / k;
  return invRotate([rx, ry]);
}

function request() {
  if (!frame) frame = requestAnimationFrame(draw);
}

function flyTo(cx, cy, tk, tangle = angle, tpitch = pitch) {
  cancelAnimationFrame(camAnim);
  const sk = k, sx0 = x0, sy0 = y0, sa = angle, sp = pitch;
  const tp = mode3d ? Math.max(0.32, Math.min(1.18, tpitch)) : 0;
  const [rcx, rcy] = [
    cx * Math.cos(tangle) - cy * Math.sin(tangle),
    (cx * Math.sin(tangle) + cy * Math.cos(tangle)) * Math.cos(tp),
  ];
  const tx0 = -rcx * tk;
  const ty0 = -rcy * tk;
  const da = Math.atan2(Math.sin(tangle - sa), Math.cos(tangle - sa));
  const start = performance.now();
  function step(now) {
    const u = reduceMotion ? 1 : Math.min(1, (now - start) / 480);
    const p = u * u * (3 - 2 * u);
    k = Math.exp(Math.log(sk) * (1 - p) + Math.log(tk) * p);
    x0 = sx0 + (tx0 - sx0) * p;
    y0 = sy0 + (ty0 - sy0) * p;
    angle = sa + da * p;
    pitch = sp + (tp - sp) * p;
    request();
    if (u < 1) {
      camAnim = requestAnimationFrame(step);
    } else {
      scheduleStream();
      syncHash();
    }
  }
  camAnim = requestAnimationFrame(step);
}

function fitMoscow(animate = false) {
  const targetPitch = mode3d ? 0.68 : 0;
  const targetAngle = mode3d ? -0.22 : 0;
  const isMob = W < 640;
  const padX = isMob ? 24 : 80;
  const padY = isMob ? 135 : 180;
  const spanX = isMob ? 41000 : 48000;
  const spanY = isMob ? 40000 : 44000;
  const cy = isMob ? 400 : 1200;
  const tk = Math.max(0.011, Math.min((W - padX) / spanX, (H - padY) / (spanY * Math.cos(targetPitch))));
  if (animate) {
    flyTo(0, cy, tk, targetAngle, targetPitch);
  } else {
    angle = targetAngle;
    pitch = targetPitch;
    k = tk;
    const [rx, ry] = rotate([0, cy]);
    x0 = -rx * k;
    y0 = -ry * k;
    request();
  }
}

// Tile & building decoding
function decodeHouseMapTile(cell, rawRows) {
  const out = [];
  for (const r of rawRows) {
    const [id, polys, yr, fl, cit, names, distId] = r;
    if (!polys || !polys.length || !polys[0].length) continue;
    let x = 0, y = 0;
    const ringLL = [];
    const enc = polys[0][0];
    for (let i = 0; i < enc.length; i += 2) {
      x += enc[i];
      y += enc[i + 1];
      ringLL.push([x / 1e5, y / 1e5]);
    }
    if (ringLL.length < 3) continue;
    const ring = ensureCCW(ringLL.map(([lon, lat]) => toXY(lon, lat)));
    const [bx0, by0, bx1, by1] = boundsOf(ring);
    const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    const radius = Math.hypot(bx1 - bx0, by1 - by0) / 2;
    const avgLat = ringLL.reduce((s, p) => s + p[1], 0) / ringLL.length;
    const avgLon = ringLL.reduce((s, p) => s + p[0], 0) / ringLL.length;
    const hf = heightsMap[id];
    const m = hf && hf[0] ? hf[0] : (fl ? fl * 3 : 0);
    const roof = hf ? hf[1] : 0;
    const ctbuh = hf && hf[2] ? hf[2] : 0;
    const title = names && names.length ? names.map(([st, num]) => st + ', ' + num).join(' · ') : '';
    out.push({
      id: String(id),
      cell,
      ring,
      c: [cx, cy],
      radius,
      lat: avgLat,
      lon: avgLon,
      f: fl || 0,
      m,
      roof,
      ctbuh,
      yr: yr || 0,
      cit: cit || 0,
      title,
      distId,
      src: 'hm',
    });
  }
  return out;
}

function getTile(cell) {
  if (tileCache.has(cell)) {
    const val = tileCache.get(cell);
    tileCache.delete(cell);
    tileCache.set(cell, val);
    return val;
  }
  const req = fetchJson('assets/house-map/t' + cell + '.json?v=20270101a')
    .then((rows) => decodeHouseMapTile(cell, rows))
    .catch(() => {
      tileCache.delete(cell);
      return [];
    });
  tileCache.set(cell, req);
  if (tileCache.size > 160) tileCache.delete(tileCache.keys().next().value);
  return req;
}

function getDmap(slug) {
  if (dmapCache.has(slug)) {
    const val = dmapCache.get(slug);
    dmapCache.delete(slug);
    dmapCache.set(slug, val);
    return val;
  }
  const req = fetchJson('assets/dmap/' + encodeURIComponent(slug) + '.json?v=20270101a')
    .then((dm) => {
      const [ox, oy] = dm.o;
      const nonRes = [];
      for (const b of dm.b) {
        if (b[3] || !b[1]) continue;
        let ix = Math.round(ox * 1e5), iy = Math.round(oy * 1e5);
        const enc = b[0];
        const ringLL = [];
        for (let i = 0; i < enc.length; i += 2) {
          ix += enc[i];
          iy += enc[i + 1];
          ringLL.push([ix / 1e5, iy / 1e5]);
        }
        if (ringLL.length < 3) continue;
        const ring = ensureCCW(ringLL.map(([lon, lat]) => toXY(lon, lat)));
        const [bx0, by0, bx1, by1] = boundsOf(ring);
        const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
        const avgLat = ringLL.reduce((s, p) => s + p[1], 0) / ringLL.length;
        const avgLon = ringLL.reduce((s, p) => s + p[0], 0) / ringLL.length;
        nonRes.push({
          id: 'dm-' + slug + '-' + nonRes.length,
          ring,
          c: [cx, cy],
          radius: Math.hypot(bx1 - bx0, by1 - by0) / 2,
          lat: avgLat,
          lon: avgLon,
          f: b[1],
          m: b[1] * 3,
          roof: 0,
          ctbuh: 0,
          yr: b[2] || 0,
          cit: b[5] || 0,
          title: '',
          distId: -1,
          slug,
          src: 'dmap',
        });
      }
      const greens = (dm.g || []).map((enc) => {
        let ix = Math.round(ox * 1e5), iy = Math.round(oy * 1e5);
        const ring = [];
        for (let i = 0; i < enc.length; i += 2) {
          ix += enc[i];
          iy += enc[i + 1];
          ring.push(toXY(ix / 1e5, iy / 1e5));
        }
        return ring;
      });
      return { nonRes, greens };
    })
    .catch(() => {
      dmapCache.delete(slug);
      return { nonRes: [], greens: [] };
    });
  dmapCache.set(slug, req);
  if (dmapCache.size > 10) dmapCache.delete(dmapCache.keys().next().value);
  return req;
}

function getStreets(slug) {
  if (streetCache.has(slug)) {
    const val = streetCache.get(slug);
    streetCache.delete(slug);
    streetCache.set(slug, val);
    return val;
  }
  const req = fetchJson('assets/district-streets/' + encodeURIComponent(slug) + '.json')
    .then((rows) =>
      rows.map(([type, name, coords]) => {
        const pts = coords.map(([lon, lat]) => toXY(lon, lat));
        return { type, name, pts, box: boundsOf(pts) };
      })
    )
    .catch(() => {
      streetCache.delete(slug);
      return [];
    });
  streetCache.set(slug, req);
  if (streetCache.size > 12) streetCache.delete(streetCache.keys().next().value);
  return req;
}

function viewportWorldBounds() {
  if (!W || !H) return [0, 0, 0, 0];
  const corners = [invScreen(0, 0), invScreen(W, 0), invScreen(0, H), invScreen(W, H)];
  return boundsOf(corners);
}

let streamSeq = 0;
async function streamViewport() {
  if (!hmIndex || k < 0.16) {
    if (k < 0.14) {
      loadedBuildings = [];
      activeDmaps = [];
      activeStreets = [];
    }
    return;
  }
  const seq = ++streamSeq;
  const [vx0, vy0, vx1, vy1] = viewportWorldBounds();
  const sunPad = sunFrame && sunFrame.grade > 0 ? Math.min(420, 130 / Math.max(0.25, sunFrame.grade)) : 120;
  const px0 = vx0 - (sunFrame && sunFrame.x < 0 ? 0 : sunPad) - 100;
  const px1 = vx1 + (sunFrame && sunFrame.x > 0 ? 0 : sunPad) + 100;
  const py0 = vy0 - (sunFrame && sunFrame.y < 0 ? 0 : sunPad) - 100;
  const py1 = vy1 + (sunFrame && sunFrame.y > 0 ? 0 : sunPad) + 100;

  const [lon0, lat1] = toLonLat(px0, py0);
  const [lon1, lat0] = toLonLat(px1, py1);
  const [tx0, ty0] = tileOf(lon0, lat1);
  const [tx1, ty1] = tileOf(lon1, lat0);
  const [vcx, vcy] = invScreen(W / 2, H * 0.52);
  const [ctxX, ctxY] = tileOf(...toLonLat(vcx, vcy));

  const cells = [];
  for (let tx = Math.min(tx0, tx1); tx <= Math.max(tx0, tx1); tx++) {
    for (let ty = Math.min(ty0, ty1); ty <= Math.max(ty0, ty1); ty++) {
      const cell = tx + '-' + ty;
      if (availableTiles.has(cell)) {
        cells.push({ cell, dist: Math.hypot(tx - ctxX, ty - ctxY) });
      }
    }
  }
  cells.sort((a, b) => a.dist - b.dist);
  const slice = cells.slice(0, 40);

  const visibleDists = overview
    ? overview.districts
        .filter((d) => !(d.b[2] < vx0 - 200 || d.b[0] > vx1 + 200 || d.b[3] < vy0 - 200 || d.b[1] > vy1 + 200))
        .slice(0, 4)
    : [];

  const [tileLists, dmLists, stLists] = await Promise.all([
    Promise.all(slice.map((c) => getTile(c.cell))),
    k >= 0.22 ? Promise.all(visibleDists.map((d) => getDmap(d.s))) : Promise.resolve([]),
    k >= 0.24 ? Promise.all(visibleDists.map((d) => getStreets(d.s))) : Promise.resolve([]),
  ]);
  if (seq !== streamSeq) return;

  const byId = new Map();
  const grid = new Map();
  const cellSz = 80;
  for (const list of tileLists) {
    for (const b of list) {
      if (byId.has(b.id)) continue;
      byId.set(b.id, b);
      const gk = Math.floor(b.c[0] / cellSz) + ',' + Math.floor(b.c[1] / cellSz);
      if (!grid.has(gk)) grid.set(gk, []);
      grid.get(gk).push(b);
    }
  }
  const merged = Array.from(byId.values());
  for (const dm of dmLists) {
    for (const b of dm.nonRes) {
      const gx = Math.floor(b.c[0] / cellSz);
      const gy = Math.floor(b.c[1] / cellSz);
      let dup = false;
      for (let dx = -1; dx <= 1 && !dup; dx++) {
        for (let dy = -1; dy <= 1 && !dup; dy++) {
          const arr = grid.get(gx + dx + ',' + (gy + dy));
          if (!arr) continue;
          for (const ob of arr) {
            if (Math.hypot(ob.c[0] - b.c[0], ob.c[1] - b.c[1]) < 14) {
              dup = true;
              break;
            }
          }
        }
      }
      if (!dup) merged.push(b);
    }
  }
  loadedBuildings = merged;
  activeDmaps = dmLists;
  activeStreets = stLists.flat();
  if (selected) {
    const match = byId.get(selected.id);
    if (match) selected = match;
  }
  request();
}

function scheduleStream() {
  clearTimeout(streamTimer);
  streamTimer = setTimeout(streamViewport, 85);
}

async function ensureSunContext(b) {
  const radDegLon = 0.008;
  const radDegLat = 0.005;
  const [tx0, ty0] = tileOf(b.lon - radDegLon, b.lat + radDegLat);
  const [tx1, ty1] = tileOf(b.lon + radDegLon, b.lat - radDegLat);
  const reqs = [];
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      const cell = tx + '-' + ty;
      if (availableTiles.has(cell)) reqs.push(getTile(cell));
    }
  }
  const lists = await Promise.all(reqs);
  const byId = new Map(loadedBuildings.map((item) => [item.id, item]));
  for (const list of lists) {
    for (const item of list) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
  }
  loadedBuildings = Array.from(byId.values());
  const match = byId.get(b.id);
  return match || b;
}

// Ray-tracing & wall analysis
function effMetres(b) {
  return b.m ? (b.m * K0) / Math.cos(b.lat * RAD) : 0;
}

function wallsOf(b) {
  if (b.walls) return b.walls;
  const v = b.ring;
  const faces = [];
  for (let i = 0; i < v.length; i++) {
    const [x, y] = v[i];
    const [u, w] = v[(i + 1) % v.length];
    const dx = u - x, dy = w - y, L = Math.hypot(dx, dy);
    if (!L) continue;
    const nx = dy / L, ny = -dx / L;
    faces.push({ i, x: (x + u) / 2 + nx * 0.08, y: (y + w) / 2 + ny * 0.08, nx, ny, L, dx, dy });
  }
  return (b.walls = faces.sort((a, c) => c.L * Math.max(0.06, 0.6 + c.ny) - a.L * Math.max(0.06, 0.6 + a.ny)));
}

function wallRuns(b) {
  if (b.runs) return b.runs;
  const edges = wallsOf(b).slice().sort((a, c) => a.i - c.i);
  const runs = [];
  const aligned = (a, c) => a.nx * c.nx + a.ny * c.ny > 0.985;
  for (const f of edges) {
    const last = runs.at(-1);
    if (last && aligned(last[0], f)) last.push(f);
    else runs.push([f]);
  }
  if (runs.length > 1 && runs.at(-1).every((f) => aligned(runs[0][0], f))) {
    runs[0].unshift(...runs.pop());
  }
  return (b.runs = runs);
}

function targetFor(b, face, floor) {
  const m = effMetres(b);
  const z = b.f ? ((floor - 0.5) * m) / b.f : 1.5;
  const near = [];
  for (const a of loadedBuildings) {
    if (a === b) continue;
    const high = effMetres(a) - z;
    if (high <= 0) continue;
    const dx = a.c[0] - face.x, dy = a.c[1] - face.y;
    if (dx * face.nx + dy * face.ny < -a.radius) continue;
    if (dx * dx + dy * dy > (520 + a.radius) ** 2) continue;
    near.push({ a, dx, dy, high });
  }
  return { b, face, z, near };
}

function traceSun(target, sun) {
  if (sun.grade <= 0) return 'night';
  const { face, near } = target;
  const { x, y, grade } = sun;
  if (x * face.nx + y * face.ny <= 0) return 'back';
  let first = null, best = Infinity;
  for (const { a, dx, dy, high } of near) {
    const along = dx * x + dy * y;
    if (along + a.radius <= 0 || along - a.radius >= Math.min(best, high / grade) || Math.abs(dx * y - dy * x) > a.radius) continue;
    const v = a.ring;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
      const ux = v[i][0] - v[j][0], uy = v[i][1] - v[j][1];
      const den = x * uy - y * ux;
      if (Math.abs(den) < 1e-8) continue;
      const ax = v[j][0] - face.x, ay = v[j][1] - face.y;
      const t = (ax * uy - ay * ux) / den;
      const frac = (ax * y - ay * x) / den;
      if (t > 0.01 && t < best && frac >= 0 && frac <= 1 && t * grade < high) {
        best = t;
        first = a;
      }
    }
  }
  return first;
}

function daily(target, dateStr) {
  let lit = 0, possible = 0;
  const hours = [];
  for (let m = 5; m < 1440; m += 10) {
    const shade = traceSun(target, sunVector(dateStr, m));
    hours.push(shade);
    if (!shade) lit += 10;
    if (shade !== 'night' && shade !== 'back') possible += 10;
  }
  return { lit, possible, hours };
}

function nearestWall(b, click) {
  let face = wallsOf(b)[0], distance = Infinity;
  for (const w of wallsOf(b)) {
    const [x, y] = screen([w.x, w.y]);
    const u = click[0] - x, v = click[1] - y;
    const d = Math.hypot(Math.max(0, Math.abs((u * w.dx + v * w.dy) / w.L) - (k * w.L) / 2), u * w.nx + v * w.ny);
    if (d < distance) {
      distance = d;
      face = w;
    }
  }
  return { face, distance };
}

// UI updates
function syncSliderCss() {
  minuteInput.style.setProperty('--attr-min', minuteInput.min || '0');
  minuteInput.style.setProperty('--attr-max', minuteInput.max || '1430');
  minuteInput.style.setProperty('--control-value', minuteInput.value);
}

function updateSunFrame() {
  const m = +minuteInput.value;
  const d = dateInput.value;
  sunFrame = sunVector(d, m);
  sunRiseSet = sunTimes(d);
  $('#sun-clock').textContent = hm(m) + ((W || window.innerWidth) <= 420 ? '' : ' МСК');
  const dateBtn = $('#btn-dock-date');
  if (dateBtn) {
    const seasonHit = SEASONS.find(([sd]) => sd === d);
    const shortD = d.slice(8, 10) + '.' + d.slice(5, 7);
    dateBtn.textContent = (seasonHit ? `${shortD} · ${seasonHit[1]}` : shortD) + ' ▾';
  }
  const bEarlier = $('#btn-earlier'), bLater = $('#btn-later');
  if (bEarlier) bEarlier.disabled = m <= +minuteInput.min;
  if (bLater) bLater.disabled = m >= +minuteInput.max;
  minuteInput.setAttribute('aria-valuetext', hm(m) + ' МСК');
  syncSliderCss();

  const dir = compassName(sunFrame.az);
  const altTxt = sunFrame.grade <= 0 ? 'Ночь' : `☀ ${sunFrame.alt.toFixed(0)}° · ${dir}`;
  $('#sun-alt').textContent = altTxt;
  $('#sun-badge').textContent = sunFrame.grade <= 0 ? `${hm(m)} · Ночь` : `☀ ${hm(m)} · ${dir} ${Math.round(sunFrame.az)}° · ${sunFrame.alt.toFixed(0)}°`;
  if (sunRiseSet.rise !== null && sunRiseSet.set !== null) {
    $('#sun-sunriseset').textContent = `↑ ${hm(sunRiseSet.rise)} · ↓ ${hm(sunRiseSet.set)}`;
  }

  for (const btn of document.querySelectorAll('.season-pill')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.date === d));
  }

  if (probe) {
    const shade = traceSun(probe, sunFrame);
    blocker = typeof shade === 'object' && shade !== null ? shade : null;
    if (shade === 'night') $('#sc-shade-status').textContent = 'Солнце за горизонтом';
    else if (shade === 'back') $('#sc-shade-status').textContent = 'Солнце с другой стороны дома';
    else if (blocker) {
      const dist = Math.round(Math.hypot(blocker.c[0] - probe.face.x, blocker.c[1] - probe.face.y));
      const bm = Math.round(blocker.m || 0);
      const bname = blocker.title || (blocker.f ? `Здание ${blocker.f} эт.` : 'Соседнее здание');
      $('#sc-shade-status').textContent = `Тень · ${bname}${bm ? ` (${bm} м, ${dist} м)` : ''}`;
    } else {
      $('#sc-shade-status').textContent = 'Прямое солнце';
    }
    $('#btn-influence').hidden = !blocker;
    $('#sc-timeline').style.setProperty('--pos', m / 14.4 + '%');
  }
  request();
}

function updateProbe(b, face) {
  if (!b) {
    probe = null;
    blocker = null;
    $('#sun-card').hidden = true;
    updateSunFrame();
    return;
  }
  const floors = Math.floor(b.f || 0);
  const f = Math.max(1, Math.min(+floorSelect.value || 1, floors || 1));
  if (probe?.b !== b) {
    floorSelect.replaceChildren(
      ...Array.from({ length: floors || 1 }, (_, i) => new Option(floors ? i + 1 + ' этаж' : '1,5 м', i + 1))
    );
  }
  floorSelect.value = String(f);
  floorSelect.disabled = floors < 2;
  $('#btn-floor-down').disabled = f <= 1;
  $('#btn-floor-up').disabled = f >= floors;

  const chosenFace = face || wallsOf(b)[0];
  probe = targetFor(b, chosenFace, f);

  $('#sc-name').textContent = b.title || (b.f ? `Здание · ${b.f} эт.` : 'Здание на карте');
  const distInfo = hmIndex?.districts?.[b.distId];
  const distName = distInfo?.[1] || '';
  const distSlug = distInfo?.[0] || '';
  const wallAz = Math.round(((Math.atan2(chosenFace.nx, -chosenFace.ny) * 180) / Math.PI + 360) % 360);
  const parts = [
    distName,
    b.yr ? b.yr + ' г.' : '',
    b.f ? b.f + ' эт.' : '',
    b.m ? (b.ctbuh ? `${b.m.toLocaleString('ru-RU')} м · CTBUH` : `≈ ${Math.round(b.m)} м`) : '',
    `Окна: ${compassName(wallAz)} ${wallAz}°`,
  ].filter(Boolean);
  $('#sc-meta').textContent = parts.join(' · ');

  const dl = $('#link-district');
  if (distSlug) {
    dl.href = 'rayon/' + encodeURIComponent(distSlug) + '/';
    dl.hidden = false;
  } else {
    dl.hidden = true;
  }

  const day = daily(probe, dateInput.value);
  const pct = day.possible ? Math.round((day.lit / day.possible) * 100) : 0;
  $('#sc-hours').textContent = `≈ ${period(day.lit)} · ${pct}%`;
  $('#sc-timeline').replaceChildren(
    ...day.hours.map((a) => {
      const i = document.createElement('i');
      i.style.background = !a ? '#ffcf68' : a === 'night' ? '#060f22' : a === 'back' ? '#334663' : '#927bbf';
      return i;
    })
  );

  // 4-season direct sunlight strip
  const sWrap = $('#sc-seasons');
  sWrap.replaceChildren();
  for (const [sDate, sLabel] of SEASONS) {
    const sDay = daily(probe, sDate);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sc-season-btn';
    btn.setAttribute('aria-pressed', String(dateInput.value === sDate));
    btn.innerHTML = `<span>${sLabel}</span><b>${period(sDay.lit)}</b>`;
    btn.onclick = () => {
      dateInput.value = sDate;
      updateProbe(selected, probe?.face);
    };
    sWrap.append(btn);
  }

  const card = $('#sun-card');
  card.classList.remove('is-folded');
  const foldBtn = $('#btn-fold-card');
  if (foldBtn) {
    foldBtn.setAttribute('aria-expanded', 'true');
    foldBtn.textContent = '▾';
  }
  card.hidden = false;
  updateSunFrame();
  syncHash();
}

async function selectBuilding(b, focus = false, click = null) {
  selected = await ensureSunContext(b);
  const faces = wallsOf(selected);
  if (!faces.length) return;
  const face = click ? nearestWall(selected, click).face : faces[0];
  updateProbe(selected, face);
  if (focus) {
    const tk = Math.max(k, 1.35);
    flyTo(selected.c[0], selected.c[1], Math.min(2.6, tk));
  }
}

// Rendering helpers
function path(pts) {
  const p = new Path2D();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) p.moveTo(pts[i][0], pts[i][1]);
    else p.lineTo(pts[i][0], pts[i][1]);
  }
  return p;
}

function getPalette() {
  const alt = sunFrame ? sunFrame.alt : 45;
  const isPaper = theme === 'paper';
  const night = alt <= -2;
  const twilight = !night && alt < 9;
  if (isPaper) {
    return {
      bg: night ? '#1b243b' : '#CFD5C0',
      ground: night ? '#27314c' : '#EDE6D0',
      border: night ? '#55658b' : '#8F9B7B',
      park: night ? '#23423e' : '#A9CA9D',
      parkEdge: night ? '#38635c' : '#7ea372',
      water: night ? '#1d3a5c' : '#96C2DE',
      roadEdge: night ? '#12192b' : '#9ca38c',
      roadFill: night ? '#3c486b' : '#FFFDF5',
      shadow: night ? 'rgba(6, 12, 28, 0.45)' : 'rgba(20, 31, 63, 0.34)',
      litRoof: '#FFF9E8',
      midRoof: '#D7D6CD',
      darkRoof: '#B5B8AD',
      litWall: '#F7EBD1',
      shadeWall: '#8C95A8',
      winGlow: 'rgba(255, 214, 120, 0.72)',
      winDark: 'rgba(13, 26, 48, 0.45)',
      text: night ? '#F2F5FF' : '#132237',
      textHalo: night ? '#070D22' : '#EDE6D0',
    };
  }
  return {
    bg: '#070D22',
    ground: night ? '#0a1228' : twilight ? '#343c5c' : '#2c3f63',
    border: night ? '#2e416e' : '#5874ad',
    park: night ? '#142F25' : '#1B3E30',
    parkEdge: night ? '#234C3D' : '#2C5D49',
    water: night ? '#0f2744' : '#205482',
    roadEdge: night ? '#070e20' : '#1b2b4a',
    roadFill: night ? '#1c2a4a' : '#435984',
    shadow: night ? 'rgba(3, 7, 20, 0.65)' : 'rgba(4, 8, 22, 0.78)',
    litRoof: twilight ? '#FFE0A3' : '#F8EED8',
    midRoof: night ? '#3b4e74' : '#B8C5DE',
    darkRoof: night ? '#273554' : '#7b8cad',
    litWall: twilight ? '#E8C58E' : '#DCE4F5',
    shadeWall: '#31446b',
    winGlow: 'rgba(255, 210, 110, 0.85)',
    winDark: 'rgba(8, 16, 36, 0.72)',
    text: '#F2F5FF',
    textHalo: '#070D22',
  };
}

function choroplethColor(val, bands) {
  for (const [lim, , col] of bands) {
    if (val < lim) return col;
  }
  return bands.at(-1)[2];
}

function drawSunPath() {
  if (!selected || !probe || !sunFrame || sunFrame.grade <= 0) return;
  const [cx, cy] = screen([probe.face.x, probe.face.y]);
  const [rx, ry] = rotate([sunFrame.x, sunFrame.y]);
  const l = Math.hypot(rx, ry) || 1;
  const sx = cx + (rx / l) * 46;
  const sy = cy + (ry / l) * 46;
  ctx.save();
  ctx.strokeStyle = '#FFD86B';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(sx, sy);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FFD86B';
  ctx.fill();
  ctx.strokeStyle = '#070D22';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function updateOverviewBarUI() {
  const bar = $('#sun-overview-bar');
  if (!bar) return;
  const chip = $('#sun-ov-chip');
  const drawer = $('#sun-hud-drawer');
  const isOverview = k < 0.16;
  bar.hidden = !isOverview;
  if (chip) {
    const showChip = isOverview && ovLayer !== 'live' && !drawer?.classList.contains('is-open');
    chip.hidden = !showChip;
    if (showChip) {
      const bands = ovLayer === 'sun' ? SUN_BANDS : HEIGHT_BANDS;
      chip.innerHTML = bands.map(([, lbl, col]) => `<span><i style="background:${col}"></i>${lbl}</span>`).join('');
    }
  }
  if (!isOverview) return;
  for (const btn of bar.querySelectorAll('button[data-layer]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.layer === ovLayer));
  }
  const leg = $('#sun-ov-legend');
  if (ovLayer === 'sun') {
    leg.innerHTML =
      SUN_BANDS.map(([, lbl, col]) => `<span><i style="background:${col}"></i>${lbl}</span>`).join('') +
      '<span>· 21 марта</span>';
  } else if (ovLayer === 'height') {
    leg.innerHTML = HEIGHT_BANDS.map(([, lbl, col]) => `<span><i style="background:${col}"></i>${lbl}</span>`).join('');
  } else {
    leg.innerHTML = '<span>Живые тени 692 высоток · Приблизьте для теней каждого дома</span>';
  }
}

function draw() {
  frame = 0;
  hits = [];
  if (!W || !H || !sunFrame) return;

  const compSvg = $('#btn-compass svg');
  if (compSvg) compSvg.style.transform = `rotate(${-angle}rad)`;
  $('#btn-3d').setAttribute('aria-pressed', String(mode3d));
  $('#btn-3d').textContent = mode3d ? '3D' : '2D';
  $('#btn-sun-arc')?.setAttribute('aria-pressed', String(showArc));
  $('#btn-mob-arc')?.setAttribute('aria-pressed', String(showArc));
  $('#btn-theme')?.setAttribute('aria-pressed', String(theme === 'paper'));
  updateOverviewBarUI();

  const pal = getPalette();
  const isOverview = k < 0.16;
  ctx.fillStyle = isOverview ? pal.bg : pal.ground;
  ctx.fillRect(0, 0, W, H);

  // Moscow ground silhouette (overview only; zoomed-in uses full sunlit ground)
  if (isOverview && baseOutline.length) {
    const outPath = new Path2D();
    for (const ring of baseOutline) {
      const p = path(ring.map(screen));
      p.closePath();
      outPath.addPath(p);
    }
    ctx.fillStyle = pal.ground;
    ctx.fill(outPath, 'evenodd');
  }

  // 125 Districts
  if (overview) {
    for (const d of overview.districts) {
      const dp = new Path2D();
      for (const flat of d.r) {
        const pts = [];
        for (let i = 0; i < flat.length; i += 2) pts.push(screen([flat[i], flat[i + 1]]));
        const p = path(pts);
        p.closePath();
        dp.addPath(p);
      }
      if (isOverview) {
        if (ovLayer === 'sun') {
          ctx.fillStyle = choroplethColor(d.eq, SUN_BANDS);
          ctx.globalAlpha = 0.72;
          ctx.fill(dp);
          ctx.globalAlpha = 1;
        } else if (ovLayer === 'height') {
          ctx.fillStyle = choroplethColor(d.af, HEIGHT_BANDS);
          ctx.globalAlpha = 0.72;
          ctx.fill(dp);
          ctx.globalAlpha = 1;
        } else if (d === hoveredDist) {
          ctx.fillStyle = 'rgba(255, 216, 107, 0.14)';
          ctx.fill(dp);
        }
        ctx.strokeStyle = d === hoveredDist ? '#FFD86B' : pal.border;
        ctx.lineWidth = d === hoveredDist ? 1.8 : 0.7;
        ctx.stroke(dp);
      } else {
        ctx.strokeStyle = pal.border;
        ctx.globalAlpha = 0.38;
        ctx.lineWidth = 1.1;
        ctx.stroke(dp);
        ctx.globalAlpha = 1;
      }
    }
  }

  // Parks & local greenery
  ctx.fillStyle = pal.park;
  ctx.strokeStyle = pal.parkEdge;
  ctx.lineWidth = k >= 0.25 ? 1 : 0.4;
  for (const pk of parksList) {
    for (const ring of pk.rings) {
      const p = path(ring.map(screen));
      p.closePath();
      ctx.fill(p);
      if (k >= 0.08) ctx.stroke(p);
    }
  }
  if (k >= 0.22) {
    for (const dm of activeDmaps) {
      for (const ring of dm.greens) {
        const p = path(ring.map(screen));
        p.closePath();
        ctx.fill(p);
      }
    }
  }

  // Rivers
  ctx.strokeStyle = pal.water;
  ctx.lineWidth = Math.max(1.2, k * 24);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const pts of baseRivers) {
    ctx.stroke(path(pts.map(screen)));
  }

  // Roads: overview highways OR detailed district streets
  if (k < 0.24) {
    ctx.strokeStyle = theme === 'paper' ? 'rgba(130, 120, 95, 0.5)' : 'rgba(100, 125, 175, 0.35)';
    ctx.lineWidth = Math.max(0.8, k * 14);
    for (const pts of baseRoads) ctx.stroke(path(pts.map(screen)));
    ctx.strokeStyle = theme === 'paper' ? 'rgba(90, 90, 90, 0.35)' : 'rgba(169, 158, 170, 0.28)';
    ctx.setLineDash([4, 4]);
    for (const pts of baseRails) ctx.stroke(path(pts.map(screen)));
    ctx.setLineDash([]);
  } else {
    for (const st of activeStreets) {
      const rp = path(st.pts.map(screen));
      const rw = Math.max(1.2, k * (st.type <= 2 ? 16 : 8.5));
      ctx.strokeStyle = pal.roadEdge;
      ctx.lineWidth = rw + 2.5;
      ctx.stroke(rp);
      ctx.strokeStyle = pal.roadFill;
      ctx.lineWidth = rw;
      ctx.stroke(rp);
    }
  }

  // Batched NOAA Shadows + 3D/2D Buildings
  const [vx0, vy0, vx1, vy1] = viewportWorldBounds();
  const nightMode = sunFrame.grade <= 0;

  if (k < 0.16 && overview) {
    // City-scale: 692 skyline towers >= 80 m with real astronomical shadows!
    if (!nightMode) {
      const cast = new Path2D();
      const sdx = -sunFrame.x / sunFrame.grade;
      const sdy = -sunFrame.y / sunFrame.grade;
      for (const [cx, cy, m, rel] of overview.skyline) {
        const [sx0, sy0] = rotate([m * sdx, m * sdy]);
        const dx = sx0 * k, dy = sy0 * k;
        const pts = [];
        for (let i = 0; i < rel.length; i += 2) pts.push(screen([cx + rel[i], cy + rel[i + 1]]));
        for (let i = 0; i < pts.length; i++) {
          const [l, t] = pts[i], [r, s] = pts[(i + 1) % pts.length];
          if ((r - l) * dy - (s - t) * dx <= 0) continue;
          cast.moveTo(l, t);
          cast.lineTo(r, s);
          cast.lineTo(r + dx, s + dy);
          cast.lineTo(l + dx, t + dy);
          cast.closePath();
        }
        const cap = path(pts.map(([u, v]) => [u + dx, v + dy]));
        cap.closePath();
        cast.addPath(cap);
      }
      ctx.fillStyle = pal.shadow;
      ctx.fill(cast);
    }
    // Draw skyline 3D extrusions
    const towers = [];
    for (const t of overview.skyline) {
      const [cx, cy, m, rel] = t;
      const [sx, sy] = screen([cx, cy]);
      towers.push({ cx, cy, m, rel, sx, sy });
    }
    towers.sort((a, b) => a.sy - b.sy);
    for (const tw of towers) {
      const h = mode3d ? Math.max(2, tw.m * k * Math.sin(pitch) * 1.8) : 0;
      const pts = [];
      for (let i = 0; i < tw.rel.length; i += 2) pts.push(screen([tw.cx + tw.rel[i], tw.cy + tw.rel[i + 1]]));
      if (h > 0.8) {
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i], [u, v] = pts[(i + 1) % pts.length];
          if (x <= u) continue;
          const wall = path([[x, y], [u, v], [u, v - h], [x, y - h]]);
          wall.closePath();
          ctx.fillStyle = nightMode ? '#2f4570' : pal.litWall;
          ctx.fill(wall);
        }
      }
      const roof = path(pts.map(([u, v]) => [u, v - h]));
      roof.closePath();
      ctx.fillStyle = nightMode ? '#FFD86B' : '#FFE49B';
      ctx.fill(roof);
      ctx.strokeStyle = '#070D22';
      ctx.lineWidth = 0.6;
      ctx.stroke(roof);
    }
  } else if (loadedBuildings.length) {
    // Neighborhood scale: cast NOAA shadows for ALL loaded buildings
    const stack = [];
    const padWorld = 180;
    for (const b of loadedBuildings) {
      if (b.c[0] + b.radius < vx0 - padWorld || b.c[0] - b.radius > vx1 + padWorld || b.c[1] + b.radius < vy0 - padWorld || b.c[1] - b.radius > vy1 + padWorld) continue;
      const pts = b.ring.map(screen);
      const em = effMetres(b);
      const h = mode3d ? em * k * Math.sin(pitch) : 0;
      const [, sy] = screen(b.c);
      stack.push({ b, pts, h, em, sy });
    }

    if (!nightMode) {
      const cast = new Path2D();
      const { x, y, grade } = sunFrame;
      for (const { pts, em } of stack) {
        if (!em) continue;
        const size = (k * em) / grade;
        const [rx, ry] = rotate([-x * size, -y * size]);
        for (let i = 0; i < pts.length; i++) {
          const [l, t] = pts[i], [r, s] = pts[(i + 1) % pts.length];
          if ((r - l) * ry - (s - t) * rx <= 0) continue;
          cast.moveTo(l, t);
          cast.lineTo(r, s);
          cast.lineTo(r + rx, s + ry);
          cast.lineTo(l + rx, t + ry);
          cast.closePath();
        }
        const cap = path(pts.map(([u, v]) => [u + rx, v + ry]));
        cap.closePath();
        cast.addPath(cap);
      }
      ctx.fillStyle = pal.shadow;
      ctx.fill(cast);
    } else {
      ctx.fillStyle = 'rgba(4, 9, 24, 0.36)';
      ctx.fillRect(0, 0, W, H);
    }

    // Z-sorted buildings
    stack.sort((a, b) => a.sy - b.sy);
    for (const { b, pts, h } of stack) {
      const isSel = b === selected;
      const isBlk = b === blocker;
      const isHov = b === hovered;
      const baseCol = isSel ? '#2374b5' : isBlk ? '#9c62e8' : !b.m ? pal.darkRoof : nightMode ? '#3b4e74' : b.f > 0 ? pal.litRoof : pal.midRoof;

      if (h > 0.5) {
        const faces = [];
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], c = pts[(i + 1) % pts.length];
          if (a[0] > c[0]) {
            const [wx1, wy1] = b.ring[i], [wx2, wy2] = b.ring[(i + 1) % b.ring.length];
            const dx = wx2 - wx1, dy = wy2 - wy1, L = Math.hypot(dx, dy) || 1;
            const nx = dy / L, ny = -dx / L;
            const litDot = nightMode ? -1 : sunFrame.x * nx + sunFrame.y * ny;
            faces.push({ a, c, depth: a[1] + c[1], litDot });
          }
        }
        faces.sort((u, v) => u.depth - v.depth);
        for (const { a, c, litDot } of faces) {
          const [x, y] = a, [u, v] = c;
          const wall = path([[x, y], [u, v], [u, v - h], [x, y - h]]);
          wall.closePath();
          const topY = Math.min(y, v) - h, botY = Math.max(y, v);
          if (Number.isFinite(topY) && Number.isFinite(botY) && botY > topY) {
            const fg = ctx.createLinearGradient(0, topY, 0, botY);
            fg.addColorStop(0, baseCol);
            fg.addColorStop(1, '#091129');
            ctx.fillStyle = fg;
            ctx.fill(wall);
          } else {
            ctx.fillStyle = baseCol;
            ctx.fill(wall);
          }
          // Physical sun shading on wall
          if (!nightMode) {
            ctx.fillStyle = litDot > 0.1 ? `rgba(255, 224, 150, ${Math.min(0.28, litDot * 0.28)})` : 'rgba(8, 17, 42, 0.36)';
            ctx.fill(wall);
          } else {
            ctx.fillStyle = 'rgba(8, 17, 42, 0.42)';
            ctx.fill(wall);
          }
          // Windows when zoomed in
          const w = x - u;
          if (b.f > 0 && w > 3 && h > 4 && k >= 0.45) {
            const slope = (y - v) / w;
            const step = h / b.f;
            if (step >= 2.2) {
              ctx.save();
              ctx.translate(u, v - h);
              ctx.transform(1, slope, 0, 1, 0, 0);
              const cols = Math.max(1, Math.round(w / (3.2 * k)));
              const bay = w / cols;
              ctx.fillStyle = nightMode ? pal.winGlow : pal.winDark;
              for (let j = 0; j < b.f; j++) {
                for (let n = 0; n < cols; n++) {
                  if (nightMode && ((j * 7 + n * 13 + b.f) % 3 === 0)) continue;
                  ctx.fillRect((n + 0.22) * bay, (j + 0.24) * step, bay * 0.56, step * 0.48);
                }
              }
              ctx.restore();
            }
          }
          if (b.src === 'hm') hits.push([b, wall]);
        }
      }

      const roof = path(pts.map(([u, v]) => [u, v - h]));
      roof.closePath();
      ctx.fillStyle = baseCol;
      ctx.fill(roof);
      ctx.strokeStyle = isSel ? '#fff' : isHov ? '#FFD86B' : isBlk ? '#d7b8ff' : '#1b2b4d';
      ctx.lineWidth = isSel || isHov || isBlk ? 2 : 0.6;
      ctx.stroke(roof);
      if (b.src === 'hm') hits.push([b, roof]);
    }
  }

  // Highlight selected facade wall & sun ray
  if (selected && probe) {
    const [wx, wy] = screen([probe.face.x, probe.face.y]);
    const ring = selected.ring;
    const run = wallRuns(selected).find((parts) => parts.includes(probe.face));
    if (run && run.length) {
      ctx.save();
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      const startPt = screen(ring[run[0].i]);
      ctx.moveTo(startPt[0], startPt[1]);
      for (const f of run) {
        const ep = screen(ring[(f.i + 1) % ring.length]);
        ctx.lineTo(ep[0], ep[1]);
      }
      ctx.strokeStyle = '#070D22';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#FFD86B';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(wx, wy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFD86B';
    ctx.fill();
    ctx.strokeStyle = '#070D22';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawSunPath();

  // GPS marker
  if (gpsPoint) {
    const [gx, gy] = screen(gpsPoint);
    ctx.beginPath();
    ctx.arc(gx, gy, 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 216, 107, 0.25)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(gx, gy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFD86B';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Labels with collision avoidance
  const labels = [];
  ctx.save();
  ctx.textAlign = 'center';
  const botPad = W < 640 ? 94 : 120;
  if (isOverview && overview) {
    ctx.font = '600 11px "Fira Sans Extra Condensed", system-ui, sans-serif';
    for (const d of overview.districts) {
      const [lx, ly] = screen(d.c);
      if (W >= 800 && lx < 415 && ly < 235) continue;
      if (lx < 40 || lx > W - 40 || ly < 60 || ly > H - botPad) continue;
      const w = ctx.measureText(d.n).width / 2 + 4;
      if (labels.some(([u, v, rw]) => Math.abs(u - lx) < w + rw && Math.abs(v - ly) < 16)) continue;
      ctx.strokeStyle = pal.textHalo;
      ctx.lineWidth = 3;
      ctx.strokeText(d.n, lx, ly);
      ctx.fillStyle = pal.text;
      ctx.fillText(d.n, lx, ly);
      labels.push([lx, ly, w]);
    }
  } else if (overview) {
    if (k >= 0.48) {
      ctx.font = '500 11px "IBM Plex Sans", system-ui, sans-serif';
      const usedSt = new Set();
      for (const st of activeStreets) {
        if (!st.name || usedSt.has(st.name) || usedSt.size >= 14) continue;
        const pts = st.pts.map(screen);
        const tw = ctx.measureText(st.name).width + 12;
        for (let i = 1; i < pts.length; i++) {
          const [a, b] = pts[i - 1], [c, d] = pts[i];
          const mx = (a + c) / 2, my = (b + d) / 2;
          if (Math.hypot(a - c, b - d) < tw || mx < 40 || mx > W - 40 || my < 40 || my > H - botPad) continue;
          if (labels.some(([u, v, rw]) => Math.abs(u - mx) < tw / 2 + rw && Math.abs(v - my) < 18)) continue;
          let ang = Math.atan2(d - b, c - a);
          if (Math.abs(ang) > Math.PI / 2) ang += Math.PI;
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(ang);
          ctx.strokeStyle = pal.textHalo;
          ctx.lineWidth = 3;
          ctx.strokeText(st.name, 0, 3);
          ctx.fillStyle = pal.text;
          ctx.fillText(st.name, 0, 3);
          ctx.restore();
          labels.push([mx, my, tw / 2]);
          usedSt.add(st.name);
          break;
        }
      }
    }
    ctx.font = '600 11.5px "IBM Plex Sans", system-ui, sans-serif';
    for (const [mx, my, col, kind, name] of overview.metro) {
      if (kind !== 0 && k < 0.35) continue;
      const [sx, sy] = screen([mx, my]);
      if (sx < 30 || sx > W - 30 || sy < 40 || sy > H - botPad) continue;
      const lbl = 'Ⓜ ' + name;
      const w = ctx.measureText(lbl).width / 2 + 6;
      if (labels.some(([u, v, rw]) => Math.abs(u - sx) < w + rw && Math.abs(v - sy) < 18)) continue;
      ctx.strokeStyle = pal.textHalo;
      ctx.lineWidth = 3.5;
      ctx.strokeText(lbl, sx, sy);
      ctx.fillStyle = '#FFD86B';
      ctx.fillText(lbl, sx, sy);
      labels.push([sx, sy, w]);
    }
  }
  ctx.restore();
}

// Address search across ALL Moscow tiles
function clearMatches() {
  matchesEl.replaceChildren();
  matchesEl.hidden = true;
}

async function jumpToHouseResult(result) {
  const { name, number, hit } = result;
  const [lat, lon, , cell, featureId] = hit;
  const [wx, wy] = toXY(lon, lat);
  qInput.value = name + ', ' + number;
  clearMatches();
  statusEl.textContent = '';

  const tk = Math.max(k, 1.35);
  flyTo(wx, wy, Math.min(2.4, tk));
  if (cell && featureId) {
    const rows = await getTile(cell);
    const b = rows.find((item) => item.id === String(featureId));
    if (b) {
      await selectBuilding(b, false);
      return;
    }
  }
  statusEl.textContent = 'Перелетели к адресу — приблизьтесь или нажмите на контур дома.';
}

function closeMobilePopovers() {
  const drawer = $('#sun-hud-drawer');
  const sheetBtn = $('#btn-hud-sheet');
  if (drawer?.classList.contains('is-open')) {
    drawer.classList.remove('is-open');
    sheetBtn?.setAttribute('aria-expanded', 'false');
    updateOverviewBarUI();
  }
  const dock = $('#sun-dock');
  const dateBtn = $('#btn-dock-date');
  if (dock?.classList.contains('is-dates-open')) {
    dock.classList.remove('is-dates-open');
    dateBtn?.setAttribute('aria-expanded', 'false');
  }
}

$('#btn-hud-sheet')?.addEventListener('click', () => {
  const drawer = $('#sun-hud-drawer');
  const btn = $('#btn-hud-sheet');
  const next = !drawer.classList.contains('is-open');
  closeMobilePopovers();
  if (next) {
    drawer.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
  }
  updateOverviewBarUI();
});

$('#btn-dock-date')?.addEventListener('click', () => {
  const dock = $('#sun-dock');
  const btn = $('#btn-dock-date');
  const next = !dock.classList.contains('is-dates-open');
  closeMobilePopovers();
  if (next) {
    dock.classList.add('is-dates-open');
    btn.setAttribute('aria-expanded', 'true');
  }
});

$('#btn-fold-card')?.addEventListener('click', () => {
  const card = $('#sun-card');
  const btn = $('#btn-fold-card');
  const folded = card.classList.toggle('is-folded');
  btn.setAttribute('aria-expanded', String(!folded));
  btn.textContent = folded ? '▴' : '▾';
});

$('#btn-mob-reset')?.addEventListener('click', () => {
  closeMobilePopovers();
  selected = null;
  updateProbe(null);
  fitMoscow(true);
});
$('#btn-mob-method')?.addEventListener('click', () => {
  closeMobilePopovers();
  $('#btn-method').click();
});

let addressSearch = 0;
form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const search = ++addressSearch;
  closeMobilePopovers();
  clearMatches();
  if (!hmIndex) {
    statusEl.textContent = 'Загружаем карту для поиска…';
    await mapReady;
    if (!hmIndex || search !== addressSearch) return;
  }
  const { bucket, displayAddress, label } = await getAddrMod();
  const { addressMatches } = await getAddrMod();
  if (search !== addressSearch) return;
  const addr = displayAddress(qInput.value.trim());
  if (!addr) {
    statusEl.textContent = 'Введите улицу и номер дома, например: Отрадная, 5.';
    return;
  }
  qInput.blur();
  statusEl.textContent = 'Ищем дом по всей Москве…';
  try {
    const bUrl = 'assets/house-map/a' + bucket(addr.street) + '.json?v=20270101a';
    let req = bucketCache.get(bUrl);
    if (!req) {
      req = fetchJson(bUrl);
      bucketCache.set(bUrl, req);
    }
    const rows = await req;
    if (search !== addressSearch) return;
    const { results, variants } = addressMatches(rows, addr, () => true);
    const list = (results.length ? results : [...variants.values()]).sort(
      (a, b) => Number(Boolean(hmIndex.districts[b.hit[2]]?.[0])) - Number(Boolean(hmIndex.districts[a.hit[2]]?.[0]))
    );
    if (list.length === 1) {
      await jumpToHouseResult(list[0]);
    } else if (list.length > 1) {
      statusEl.textContent = results.length ? 'Найдено несколько адресов:' : 'Уточните корпус или строение:';
      matchesEl.replaceChildren();
      for (const r of list.slice(0, 10)) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        const dName = hmIndex.districts[r.hit[2]]?.[1] || 'Москва';
        const small = document.createElement('small');
        small.textContent = dName;
        btn.append(label(r.name, r.number), small);
        btn.onclick = () => jumpToHouseResult(r);
        li.append(btn);
        matchesEl.append(li);
      }
      matchesEl.hidden = false;
    } else {
      statusEl.textContent = 'Адрес не найден. Попробуйте другой дом или выберите на карте.';
    }
  } catch {
    if (search === addressSearch) statusEl.textContent = 'Не удалось загрузить базу адресов.';
  }
});

qInput?.addEventListener('input', () => {
  addressSearch++;
  clearMatches();
  statusEl.textContent = '';
});

// Presets & camera rail
for (const btn of document.querySelectorAll('.sun-preset')) {
  btn.addEventListener('click', () => {
    const p = PRESETS[btn.dataset.preset];
    if (!p) return;
    closeMobilePopovers();
    document.querySelectorAll('.sun-preset').forEach((el) => el.setAttribute('aria-pressed', String(el === btn)));
    selected = null;
    updateProbe(null);
    if (p.overview) {
      fitMoscow(true);
    } else {
      const [wx, wy] = toXY(p.lon, p.lat);
      flyTo(wx, wy, p.k, p.angle, p.pitch);
    }
  });
}

for (const btn of document.querySelectorAll('#sun-overview-bar button[data-layer]')) {
  btn.addEventListener('click', () => {
    ovLayer = btn.dataset.layer;
    request();
  });
}

$('#btn-3d').onclick = () => {
  mode3d = !mode3d;
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  flyTo(cx, cy, k, mode3d ? angle : 0, mode3d ? 0.85 : 0);
};
$('#btn-zoom-in').onclick = () => {
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  flyTo(cx, cy, Math.min(8, k * 1.65));
};
$('#btn-zoom-out').onclick = () => {
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  flyTo(cx, cy, Math.max(0.011, k / 1.65));
};
if ($('#btn-reset')) $('#btn-reset').onclick = () => {
  selected = null;
  updateProbe(null);
  fitMoscow(true);
};
$('#btn-compass').onclick = () => {
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  flyTo(cx, cy, k, 0, pitch);
};
if ($('#btn-rot-l')) $('#btn-rot-l').onclick = () => {
  if (!mode3d) mode3d = true;
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  flyTo(cx, cy, k, angle - Math.PI / 6, Math.max(0.45, pitch));
};
if ($('#btn-rot-r')) $('#btn-rot-r').onclick = () => {
  if (!mode3d) mode3d = true;
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  flyTo(cx, cy, k, angle + Math.PI / 6, Math.max(0.45, pitch));
};
if ($('#btn-sun-arc')) $('#btn-sun-arc').onclick = () => {
  showArc = !showArc;
  request();
};
if ($('#btn-theme')) $('#btn-theme').onclick = () => {
  theme = theme === 'atlas' ? 'paper' : 'atlas';
  request();
  syncHash();
};
$('#btn-full').onclick = () => {
  const ws = $('#sun-workspace');
  const fb = $('#btn-full');
  const on = ws.classList.contains('atlas-map-fs') || document.fullscreenElement === ws;
  const setFs = v => {
    ws.classList.toggle('atlas-map-fs', v);
    document.body.classList.toggle('atlas-fs-open', v);
    if (fb) { fb.textContent = v ? '⤡' : '⛶'; fb.title = v ? 'Свернуть (Esc)' : 'На весь экран'; fb.setAttribute('aria-pressed', String(v)); }
    window.dispatchEvent(new Event('resize'));
  };
  if (on) {
    if (document.fullscreenElement === ws) document.exitFullscreen?.().catch(() => {});
    setFs(false);
  } else {
    setFs(true);
    ws.requestFullscreen?.().catch(() => {});
  }
};
document.addEventListener('fullscreenchange', () => {
  const ws = $('#sun-workspace'), fb = $('#btn-full');
  if (!ws || !fb) return;
  const on = document.fullscreenElement === ws;
  if (!document.fullscreenElement && ws.classList.contains('atlas-map-fs')) {
    ws.classList.remove('atlas-map-fs'); document.body.classList.remove('atlas-fs-open');
    fb.textContent = '⛶'; fb.title = 'На весь экран'; fb.setAttribute('aria-pressed', 'false');
  } else if (on) {
    ws.classList.add('atlas-map-fs'); document.body.classList.add('atlas-fs-open');
    fb.textContent = '⤡'; fb.title = 'Свернуть (Esc)'; fb.setAttribute('aria-pressed', 'true');
  }
});
document.addEventListener('keydown', (e) => {
  const ws = $('#sun-workspace'), fb = $('#btn-full');
  if (e.key === 'Escape' && ws?.classList.contains('atlas-map-fs') && !document.fullscreenElement) {
    ws.classList.remove('atlas-map-fs'); document.body.classList.remove('atlas-fs-open');
    if (fb) { fb.textContent = '⛶'; fb.title = 'На весь экран'; fb.setAttribute('aria-pressed', 'false'); }
  }
});
$('#btn-gps').onclick = () => {
  if (!navigator.geolocation) {
    statusEl.textContent = 'Геолокация не поддерживается браузером.';
    return;
  }
  statusEl.textContent = 'Определяем координаты…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const [wx, wy] = toXY(pos.coords.longitude, pos.coords.latitude);
      gpsPoint = [wx, wy];
      statusEl.textContent = '';
      flyTo(wx, wy, 0.85);
    },
    () => {
      statusEl.textContent = 'Не удалось получить геолокацию.';
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
};

// Building card & time controls
$('#btn-clear-house').onclick = () => {
  selected = null;
  updateProbe(null);
  syncHash();
};
for (const [id, delta] of [['btn-prev-wall', -1], ['btn-next-wall', 1]]) {
  $('#' + id).onclick = () => {
    if (!selected) return;
    const runs = wallRuns(selected);
    const idx = runs.findIndex((parts) => parts.includes(probe.face));
    const next = runs[(idx + delta + runs.length) % runs.length];
    const f = next.reduce((a, c) => (a.L >= c.L ? a : c));
    updateProbe(selected, f);
  };
}
floorSelect.onchange = () => {
  if (selected && probe) updateProbe(selected, probe.face);
};
$('#btn-floor-down').onclick = () => {
  if (floorSelect.selectedIndex > 0) {
    floorSelect.selectedIndex--;
    floorSelect.onchange();
  }
};
$('#btn-floor-up').onclick = () => {
  if (floorSelect.selectedIndex + 1 < floorSelect.options.length) {
    floorSelect.selectedIndex++;
    floorSelect.onchange();
  }
};

function pauseDay() {
  clearInterval(dayTimer);
  dayTimer = 0;
  $('#btn-play').textContent = '▶';
}

dateInput.onchange = () => {
  if (!dateInput.value || !dateInput.validity.valid) dateInput.value = '2026-06-21';
  if (selected) updateProbe(selected, probe?.face);
  else updateSunFrame();
  syncHash();
};
for (const btn of document.querySelectorAll('.season-pill')) {
  btn.addEventListener('click', () => {
    dateInput.value = btn.dataset.date;
    dateInput.onchange();
    closeMobilePopovers();
  });
}
$('#btn-today').onclick = () => {
  dateInput.value = new Date().toISOString().slice(0, 10);
  dateInput.onchange();
  closeMobilePopovers();
};
minuteInput.oninput = () => {
  pauseDay();
  updateSunFrame();
};
if ($('#btn-earlier')) $('#btn-earlier').onclick = () => {
  minuteInput.stepDown();
  minuteInput.oninput();
};
if ($('#btn-later')) $('#btn-later').onclick = () => {
  minuteInput.stepUp();
  minuteInput.oninput();
};
$('#btn-play').onclick = () => {
  if (dayTimer) return pauseDay();
  $('#btn-play').textContent = 'Ⅱ';
  if (+minuteInput.value > 1250) minuteInput.value = '240';
  dayTimer = setInterval(() => {
    minuteInput.stepUp();
    updateSunFrame();
    if (+minuteInput.value >= 1430) pauseDay();
  }, playSpeed === 2 ? 65 : 130);
};
if ($('#btn-speed')) $('#btn-speed').onclick = () => {
  playSpeed = playSpeed === 1 ? 2 : 1;
  $('#btn-speed').textContent = playSpeed + '×';
  if (dayTimer) {
    pauseDay();
    $('#btn-play').click();
  }
};

// Modals
$('#btn-method').onclick = () => $('#dlg-method').showModal();
$('#btn-influence').onclick = () => {
  if (!probe || !blocker) return;
  pauseDay();
  const without = { ...probe, near: probe.near.filter((o) => o.a !== blocker) };
  $('#impact-title').textContent = blocker.title || (blocker.f ? `Здание · ${blocker.f} эт.` : 'Здание напротив');
  $('#impact-info').textContent =
    (blocker.m ? `Высота ${Math.round(blocker.m)} м. ` : '') +
    `Сравнение прямого солнца для точки на выбранной стене (${selected.title || 'дом на карте'}).`;
  const tbody = $('#impact-rows');
  tbody.replaceChildren();
  const year = dateInput.value.slice(0, 4);
  const dates = new Set([dateInput.value, ...['03-21', '06-21', '09-23', '12-21'].map((md) => year + '-' + md)]);
  for (const d of dates) {
    const tr = tbody.insertRow();
    const a = daily(probe, d).lit;
    const b = daily(without, d).lit;
    for (const txt of [d.slice(5).split('-').reverse().join('.'), period(a), period(b)]) {
      tr.insertCell().textContent = txt;
    }
  }
  $('#dlg-impact').showModal();
};

function yieldToMain() {
  return 'scheduler' in window && 'yield' in scheduler
    ? scheduler.yield()
    : new Promise((r) => setTimeout(r, 0));
}

if ($('#btn-darker')) $('#btn-darker').onclick = async () => {
  const dlg = $('#dlg-darker');
  const list = $('#darker-list');
  list.textContent = 'Считаем видимые здания…';
  dlg.showModal();
  if (!loadedBuildings.length) {
    list.textContent = 'Приблизьте карту к любому району (или нажмите пресет выше), чтобы проверить здания.';
    return;
  }
  const [vx0, vy0, vx1, vy1] = viewportWorldBounds();
  const visibleHomes = loadedBuildings.filter(
    (b) => b.src === 'hm' && b.f > 0 && b.title && b.c[0] >= vx0 && b.c[0] <= vx1 && b.c[1] >= vy0 && b.c[1] <= vy1
  );
  const sampleVecs = SEASONS.map(([d]) =>
    Array.from({ length: 48 }, (_, i) => sunVector(d, i * 30 + 15)).filter((v) => v.grade > 0)
  );
  const res = [];
  for (let i = 0; i < Math.min(visibleHomes.length, 160); i++) {
    if (i % 15 === 0) {
      await yieldToMain();
      if (!dlg.open) return;
    }
    const b = visibleHomes[i];
    const face = wallsOf(b)[0];
    if (!face) continue;
    const t = targetFor(b, face, 1);
    const fracs = sampleVecs.map((vecs) => {
      const avail = vecs.filter((v) => v.x * face.nx + v.y * face.ny > 0);
      return avail.length < 4 ? 1 : avail.filter((v) => !traceSun(t, v)).length / avail.length;
    });
    const maxF = Math.max(...fracs);
    if (maxF <= 0.55) res.push({ b, maxF });
  }
  list.replaceChildren();
  for (const { b, maxF } of res.sort((a, c) => a.maxF - c.maxF).slice(0, 15)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${b.title} · до ${Math.ceil(maxF * 100)}% солнца`;
    btn.onclick = () => {
      dlg.close();
      floorSelect.value = '1';
      selectBuilding(b, true);
    };
    list.append(btn);
  }
  if (!res.length) list.textContent = 'В видимой области не найдено жилых домов с сильным затенением.';
};

// Share URL & Hash state
function buildShareUrl() {
  const base = location.origin === 'null' ? location.href.split('#')[0] : location.origin + location.pathname;
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  const [lon, lat] = toLonLat(cx, cy);
  const p = new URLSearchParams();
  p.set('at', lat.toFixed(5) + ',' + lon.toFixed(5));
  p.set('k', k.toFixed(3));
  if (selected && probe) {
    p.set('id', selected.id);
    p.set('f', floorSelect.value || '1');
    p.set('w', String(probe.face.i));
  }
  p.set('d', dateInput.value);
  p.set('m', minuteInput.value);
  if (!mode3d) p.set('v', 'plan');
  if (theme === 'paper') p.set('th', 'paper');
  return base + '#' + p.toString();
}

function syncHash() {
  if (!W || !H) return;
  const url = buildShareUrl();
  const hash = url.slice(url.indexOf('#'));
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

let shareTimer = 0;
$('#btn-share').onclick = async () => {
  const url = buildShareUrl();
  const btn = $('#btn-share');
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = 'Скопировано ✓';
  } catch {
    prompt('Скопируйте ссылку на расчёт:', url);
    return;
  }
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => {
    btn.textContent = 'Поделиться';
  }, 2000);
};

// Pointer, wheel & keyboard interactions
function zoomAt(factor, sx, sy) {
  cancelAnimationFrame(camAnim);
  const nk = Math.min(8, Math.max(0.011, k * factor));
  const m = nk / k;
  const u = sx - W / 2;
  const v = sy - H * 0.52;
  k = nk;
  x0 = u + (x0 - u) * m;
  y0 = v + (y0 - v) * m;
  request();
  scheduleStream();
}

function turn(da, dy) {
  if (!mode3d) {
    mode3d = true;
    pitch = 0.7;
  }
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  angle -= da;
  pitch = Math.max(0.25, Math.min(1.22, pitch - dy * 0.005));
  const [rx, ry] = rotate([cx, cy]);
  x0 = -rx * k;
  y0 = -ry * k;
  request();
}

cv.oncontextmenu = (e) => e.preventDefault();
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(Math.exp(Math.max(-0.35, Math.min(0.35, -e.deltaY * 0.0016))), e.offsetX, e.offsetY);
}, { passive: false });
cv.ondblclick = (e) => {
  e.preventDefault();
  zoomAt(e.shiftKey ? 1 / 1.6 : 1.6, e.offsetX, e.offsetY);
};

const fingers = new Map();
let moved = false, origin = [0, 0], rightDrag = false;

function pairInfo() {
  const [[, a], [, b]] = [...fingers.entries()];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return [Math.atan2(dy, dx), Math.hypot(dx, dy), (a[1] + b[1]) / 2];
}

function pointInRing(wx, wy, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > wy !== yj > wy && wx < ((xj - xi) * (wy - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

function districtAtWorld(wx, wy) {
  if (!overview) return null;
  for (const d of overview.districts) {
    if (wx < d.b[0] || wx > d.b[2] || wy < d.b[1] || wy > d.b[3]) continue;
    for (const flat of d.r) {
      const pts = [];
      for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
      if (pointInRing(wx, wy, pts)) return d;
    }
  }
  return null;
}

cv.onpointerdown = (e) => {
  cancelAnimationFrame(camAnim);
  closeMobilePopovers();
  clearMatches();
  qInput.blur();
  $('#hover-tip').hidden = true;
  cv.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
  origin = [e.offsetX, e.offsetY];
  rightDrag = e.button === 2 || (e.button === 0 && e.shiftKey);
  moved = rightDrag || fingers.size > 1;
};

cv.onpointermove = (e) => {
  const prev = fingers.get(e.pointerId);
  if (!prev) {
    if (e.pointerType === 'mouse') {
      const ht = $('#hover-tip');
      if (k >= 0.16) {
        const r = cv.width / W;
        let found = null;
        for (let i = hits.length - 1; i >= 0; i--) {
          if (ctx.isPointInPath(hits[i][1], e.offsetX * r, e.offsetY * r)) {
            found = hits[i][0];
            break;
          }
        }
        if (found !== hovered) {
          hovered = found;
          request();
        }
        if (found) {
          ht.hidden = false;
          ht.firstChild.textContent = found.title || (found.f ? `Здание · ${found.f} эт.` : 'Строение');
          ht.lastChild.textContent = [found.yr ? found.yr + ' г.' : '', found.f ? found.f + ' эт.' : '', found.m ? `≈ ${Math.round(found.m)} м` : ''].filter(Boolean).join(' · ');
          ht.style.left = Math.min(W - 260, Math.max(8, e.offsetX + 14)) + 'px';
          ht.style.top = Math.max(8, e.offsetY - 54) + 'px';
          cv.style.cursor = 'pointer';
        } else {
          ht.hidden = true;
          cv.style.cursor = 'grab';
        }
      } else {
        const [wx, wy] = invScreen(e.offsetX, e.offsetY);
        const d = districtAtWorld(wx, wy);
        if (d !== hoveredDist) {
          hoveredDist = d;
          request();
        }
        if (d) {
          ht.hidden = false;
          ht.firstChild.textContent = d.n + ' · ' + d.o;
          ht.lastChild.textContent = `21.03: ~${d.eq} ч · 21.12: ~${d.wi} ч · ср. ${d.af} эт.`;
          ht.style.left = Math.min(W - 260, Math.max(8, e.offsetX + 14)) + 'px';
          ht.style.top = Math.max(8, e.offsetY - 54) + 'px';
          cv.style.cursor = 'pointer';
        } else {
          ht.hidden = true;
          cv.style.cursor = 'grab';
        }
      }
    }
    return;
  }

  const x = e.offsetX, y = e.offsetY;
  const dx = x - prev[0], dy = y - prev[1];
  const before = fingers.size === 2 && pairInfo();
  if (Math.hypot(x - origin[0], y - origin[1]) > 4) moved = true;
  fingers.set(e.pointerId, [x, y]);
  if (before) {
    const now = pairInfo();
    zoomAt(now[1] / Math.max(1, before[1]), W / 2, H * 0.52);
    turn(before[0] - now[0], now[2] - before[2]);
  } else if (rightDrag) {
    turn(dx * 0.008, dy);
  } else if (moved) {
    x0 += dx;
    y0 += dy;
    request();
    scheduleStream();
  }
};

cv.onpointerleave = () => {
  hovered = null;
  hoveredDist = null;
  $('#hover-tip').hidden = true;
  request();
};
cv.onpointercancel = (e) => fingers.delete(e.pointerId);
cv.onpointerup = async (e) => {
  fingers.delete(e.pointerId);
  if (moved) {
    scheduleStream();
    syncHash();
    return;
  }
  if (k < 0.16) {
    const [wx, wy] = invScreen(e.offsetX, e.offsetY);
    const d = districtAtWorld(wx, wy);
    if (d) flyTo(d.c[0], d.c[1], 0.45);
    return;
  }
  const r = cv.width / W;
  for (let i = hits.length - 1; i >= 0; i--) {
    const [b, p] = hits[i];
    if (ctx.isPointInPath(p, e.offsetX * r, e.offsetY * r)) {
      await selectBuilding(b, false, [e.offsetX, e.offsetY]);
      return;
    }
  }
  if (selected && probe && nearestWall(selected, [e.offsetX, e.offsetY]).distance <= 14) {
    await selectBuilding(selected, false, [e.offsetX, e.offsetY]);
    return;
  }
  selected = null;
  updateProbe(null);
  syncHash();
};

document.addEventListener('keydown', (e) => {
  if (document.activeElement === qInput || document.activeElement === $('#sun-district-filter')) return;
  const [cx, cy] = invScreen(W / 2, H * 0.52);
  if (e.key === '+' || e.key === '=') flyTo(cx, cy, Math.min(8, k * 1.4));
  else if (e.key === '-') flyTo(cx, cy, Math.max(0.011, k / 1.4));
  else if (e.key === '0') { $('#btn-compass')?.click(); }
  else if (e.key === 'q' || e.key === 'Q' || e.key === 'й' || e.key === 'Й') flyTo(cx, cy, k, angle - Math.PI / 12, pitch);
  else if (e.key === 'e' || e.key === 'E' || e.key === 'у' || e.key === 'У') flyTo(cx, cy, k, angle + Math.PI / 12, pitch);
  else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') flyTo(cx, cy, k, angle, pitch + 0.14);
  else if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') flyTo(cx, cy, k, angle, pitch - 0.14);
});

// District directory sorting, filtering, and click-to-fly
const distLinks = Array.from(document.querySelectorAll('.sun-dist-link'));
const distGrid = $('#sun-districts');
const filterInput = $('#sun-district-filter');

filterInput?.addEventListener('input', () => {
  const q = filterInput.value.trim().toLowerCase().replace(/ё/g, 'е');
  for (const el of distLinks) {
    const hay = (el.dataset.name + ' ' + el.dataset.okr).toLowerCase().replace(/ё/g, 'е');
    el.hidden = Boolean(q && !hay.includes(q));
  }
});

for (const btn of document.querySelectorAll('.sun-dir-sort button')) {
  btn.addEventListener('click', () => {
    if (!overview) return;
    const mode = btn.dataset.sort;
    document.querySelectorAll('.sun-dir-sort button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    const bySlug = new Map(overview.districts.map((d) => [d.s, d]));
    const sorted = distLinks.slice().sort((a, b) => {
      const da = bySlug.get(a.dataset.slug);
      const db = bySlug.get(b.dataset.slug);
      if (mode === 'sun') return (db?.eq || 0) - (da?.eq || 0);
      if (mode === 'shade') return (da?.eq || 0) - (db?.eq || 0);
      return a.dataset.name.localeCompare(b.dataset.name, 'ru');
    });
    distGrid.replaceChildren(...sorted);
  });
}

for (const link of distLinks) {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const d = overview?.districts.find((item) => item.s === link.dataset.slug);
    if (d) {
      $('#sun-workspace').scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' });
      flyTo(d.c[0], d.c[1], 0.45);
    }
  });
}

// Safari <dialog closedby="any"> fallback
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
    let out = false;
    d.addEventListener('pointerdown', (e) => { out = outside(e, d); });
    d.addEventListener('pointerup', (e) => { if (out && outside(e, d)) d.close(); });
  }
}

// Deep-link restore
async function restoreFromHash() {
  const h = location.hash.slice(1);
  if (!h) return;
  const p = new URLSearchParams(h);
  if (p.get('d') && /^\d{4}-\d{2}-\d{2}$/.test(p.get('d'))) dateInput.value = p.get('d');
  if (p.get('m') && Number.isFinite(+p.get('m'))) minuteInput.value = String(Math.round(+p.get('m') / 10) * 10);
  if (p.get('v') === 'plan') { mode3d = false; pitch = 0; angle = 0; }
  if (p.get('th') === 'paper') theme = 'paper';

  const distSlug = p.get('district');
  const at = p.get('at');
  const id = p.get('id');
  const targetK = Number(p.get('k')) || (id ? 1.45 : 0.45);

  let targetXY = null;
  if (at && /^\d{2}\.\d+,\d{2}\.\d+$/.test(at)) {
    const [lat, lon] = at.split(',').map(Number);
    targetXY = toXY(lon, lat);
    const [wx, wy] = targetXY;
    const [rx, ry] = rotate([wx, wy]);
    k = Math.max(0.011, Math.min(8, targetK));
    x0 = -rx * k;
    y0 = -ry * k;
    await streamViewport();
  } else if (distSlug && overview) {
    const d = overview.districts.find((item) => item.s === distSlug);
    if (d) {
      const [rx, ry] = rotate(d.c);
      k = Math.max(0.011, Math.min(8, targetK));
      x0 = -rx * k;
      y0 = -ry * k;
      await streamViewport();
    }
  }

  if (id) {
    const found = loadedBuildings.find((b) => b.id === id);
    if (found) {
      if (p.get('f')) floorSelect.value = p.get('f');
      const wi = Number(p.get('w'));
      const face = Number.isFinite(wi) ? wallsOf(found).find((w) => w.i === wi) : undefined;
      await selectBuilding(found, !at);
      if (face || p.get('f')) {
        if (p.get('f') && found.f) floorSelect.value = String(Math.min(found.f, +p.get('f')));
        updateProbe(selected, face || probe?.face);
      }
    }
  }
  updateSunFrame();
}

// Resize & Boot
const sunDock = $('#sun-dock');
const sunWorkspace = $('#sun-workspace');
const measureDock = () => sunWorkspace.style.setProperty('--sun-dock-height', sunDock.offsetHeight + 'px');
new ResizeObserver(measureDock).observe(sunDock);
measureDock();

function resizeCanvas() {
  const prevW = W;
  W = cv.clientWidth;
  H = cv.clientHeight;
  const r = Math.min(2, devicePixelRatio || 1);
  cv.width = W * r;
  cv.height = H * r;
  ctx.setTransform(r, 0, 0, r, 0, 0);
  if (!prevW && !location.hash) fitMoscow(false);
  else request();
}
new ResizeObserver(resizeCanvas).observe(cv);

async function boot() {
  resizeCanvas();
  updateSunFrame();
  try {
    const [ov, hMap, aBase, dParks, hIdx] = await Promise.all([
      fetchJson('assets/sun-overview.json'),
      fetchJson('assets/sun-heights.json'),
      fetchJson('assets/atlas-base.json'),
      fetchJson('assets/district-parks.json'),
      fetchJson('assets/house-map/index.json?v=20270101a'),
    ]);
    overview = ov;
    heightsMap = hMap;
    hmIndex = hIdx;
    availableTiles = new Set(hIdx.tiles || []);

    const geom = aBase.outline.geometry || aBase.outline;
    const outRings = geom.type === 'Polygon'
      ? geom.coordinates
      : geom.coordinates.flat();
    baseOutline = outRings.map((ring) => ring.map(([lon, lat]) => toXY(lon, lat)));
    baseRivers = aBase.river.map((line) => line.map(([lon, lat]) => toXY(lon, lat)));
    baseRails = aBase.rail.map((line) => line.map(([lon, lat]) => toXY(lon, lat)));
    baseRoads = aBase.road.map((line) => line.map(([lon, lat]) => toXY(lon, lat)));
    parksList = dParks.map(([, , , rings]) => ({
      rings: rings.map((ring) => ring.map(([lon, lat]) => toXY(lon, lat))),
    }));

    const bySlug = new Map(overview.districts.map((d) => [d.s, d]));
    for (const el of distLinks) {
      const d = bySlug.get(el.dataset.slug);
      if (d) el.querySelector('small').textContent = `${d.o} · ${d.eq.toFixed(1).replace('.', ',')} ч`;
    }

    if (location.hash) await restoreFromHash();
    else fitMoscow(false);
    request();
  } catch (err) {
    statusEl.textContent = 'Не удалось загрузить карту Москвы. Обновите страницу.';
    console.error(err);
  }
}

const mapReady = boot();
