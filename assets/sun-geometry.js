// Общая геометрия карт Атласа. X направлен на восток, Y на юг. Время московское.
const LON0 = 37.6176;
const LAT0 = 55.7558;
const R_EQ = 6378137.0;
const RAD = Math.PI / 180;
const K0 = Math.cos(LAT0 * RAD);
const MERC0 = Math.log(Math.tan(Math.PI / 4 + (LAT0 * RAD) / 2));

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

function decodeHouseMapTile(cell, rawRows, heightsMap) {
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

function decodeDistrict(dm, slug) {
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
}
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

function targetFor(b, face, floor, buildings) {
  const m = effMetres(b);
  const z = b.f ? ((floor - 0.5) * m) / b.f : 1.5;
  const near = [];
  for (const a of buildings) {
    if (a === b || a.id === b.id) continue;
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

export {
  toXY, toLonLat, tileOf, boundsOf, sunVector, sunTimes, hm, period, compassName,
  decodeHouseMapTile, decodeDistrict, effMetres, wallsOf, wallRuns, targetFor, traceSun, ensureCCW, K0, RAD
};
