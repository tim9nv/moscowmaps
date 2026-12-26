// Interactive Future Metro & MCD 2027-2035 map (v2)
// Full smoothly-curved existing rail network + seamless extensions + distinct Metro/MCD grammar.
import { mountBase } from './atlas-base.js?v=20261205b';

const STATUS_META = {
  building: { label: 'Строится', cls: 'is-building' },
  design: { label: 'Проект / АИП', cls: 'is-design' },
  plan: { label: 'План до 2035', cls: 'is-plan' },
};

const PRICE_BANDS = [
  [360, 'до 360 тыс.', '#8beab5'],
  [420, '360–420', '#3db88f'],
  [500, '420–500', '#f4d76e'],
  [650, '500–650', '#f5a04e'],
  [Infinity, '650+ тыс.', '#ec5b4c'],
];

const QUICK_PICKS = [
  { id: 'bir-biryulevo', label: 'Бирюлёво · ~250к/м²', color: '#E84A7F' },
  { id: 'apl-golyanovo', label: 'Гольяново · ~377к/м²', color: '#258CE8' },
  { id: 'krl-mytischi', label: 'Мытищи · 2033', color: '#F07E24' },
  { id: 'fl-skolkovo', label: 'Сколково · 2031', color: '#28C2F4' },
  { id: 'ksl-volkhonka', label: 'Волхонка · КСЛ', color: '#FFCD1C' },
];

const LINE_GROUPS = [
  { key: 'all', label: 'Все', color: '#FFD86B' },
  { key: 'ral', label: 'РАЛ', color: '#9FB0C8' },
  { key: 'bir', label: 'Бирюлёвская', color: '#E84A7F' },
  { key: 'tr', label: 'Троицкая', color: '#22C58E' },
  { key: 'fl', label: 'Сколково (ФЛ)', color: '#28C2F4' },
  { key: 'ksl', label: 'КСЛ центр', color: '#FFCD1C' },
  { key: 'apl', label: 'Гольяново · Балашиха', color: '#258CE8' },
  { key: 'mytischi', label: 'Мытищи', color: '#F07E24' },
  { key: 'khimki', label: 'Химки · Куркино', color: '#AE54A9' },
  { key: 'sl', label: 'Ярославский (СЛ)', color: '#E42313' },
  { key: 'center', label: 'Встройки', color: '#B8734B' },
  { key: 'mcd', label: 'МЦД', color: '#E74683' },
];

const GROUP_PARENT_LINES = {
  ral: ['Рублёво-Архангельская'],
  bir: [],
  tr: ['Троицкая'],
  fl: ['Филевская'],
  ksl: ['Калининская', 'Солнцевская'],
  apl: ['Арбатско-Покровская'],
  mytischi: ['Калужско-Рижская'],
  khimki: ['Таганско-Краснопресненская'],
  sl: ['Сокольническая'],
  center: ['Кольцевая', 'Люблинско-Дмитровская'],
  mcd: ['МЦД-1', 'МЦД-2', 'МЦД-3', 'МЦД-4'],
};

const DEFAULT_BOUNDS = [[55.475, 37.26], [55.925, 37.94]];
const MAX_BOUNDS = [[55.34, 37.04], [56.06, 38.12]];

const FLAGSHIP_LABELS = new Set([
  'krl-mytischi', 'tkl-khimki', 'apl-balashikha', 'apl-golyanovo',
  'bir-biryulevo', 'bir-scherbinka', 'fl-skolkovo', 'tr-troitsk',
  'ral-izumrudnye', 'ral-novorizhskaya', 'sl-mgsu',
  'kl-dostoevskaya', 'ksl-volkhonka', 'ldl-yuzhnyy-port',
  'mcd-kotlyakovo', 'mcd-rizhskaya',
]);

const motionOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const norm = s => String(s || '').trim().toLowerCase().replace(/ё/g, 'е');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtNum = v => v == null ? '—' : Math.round(v).toLocaleString('ru-RU');
const fmtMln = hp => hp == null ? '—' : (hp * 54 / 1000).toFixed(1).replace('.', ',') + ' млн';

const state = {
  mounted: false,
  mounting: null,
  map: null,
  data: null,
  layersData: null,
  cmpMap: {},
  districtGeoBySlug: new Map(),
  districtLayer: null,
  suburbLayer: null,
  existingLayer: null,
  lineLayer: null,
  markerLayer: null,
  labelLayer: null,
  walkLayer: null,
  hoverPill: null,
  horizon: 2035,
  showBuilding: true,
  showDesign: true,
  showPlan: true,
  showMetro: true,
  showMcd: true,
  showExisting: true,
  underlay: 'impact', // 'impact' | 'prices' | 'streets'
  lineGroup: 'all',
  selectedId: null,
  selectedDistrictSlug: null,
  hoveredId: null,
  hoveredGroup: null,
  districtImpactMap: new Map(),
};

function statusAllowed(status) {
  if (status === 'building') return state.showBuilding;
  if (status === 'design') return state.showDesign;
  if (status === 'plan') return state.showPlan;
  return true;
}

function isStationHardFiltered(st) {
  if (st.kind === 'metro' && !state.showMetro) return true;
  if (st.kind === 'mcd' && !state.showMcd) return true;
  if (!statusAllowed(st.status)) return true;
  return false;
}

function isStationVisible(st) {
  if (isStationHardFiltered(st)) return false;
  if (st.year > state.horizon) return false;
  if (state.lineGroup !== 'all' && st.group !== state.lineGroup) return false;
  return true;
}

function isLineHardFiltered(ln) {
  if (!state.showMetro) return true;
  if (!statusAllowed(ln.status)) return true;
  return false;
}

function activeHighlightSet() {
  // Returns { parents: Set<string>, group: string | null } or null if default view
  if (state.hoveredId) {
    const st = state.stationById.get(state.hoveredId);
    if (st) {
      return { parents: new Set(st.parentLines || []), group: st.group || null };
    }
  }
  if (state.hoveredGroup) {
    return { parents: new Set(GROUP_PARENT_LINES[state.hoveredGroup] || []), group: state.hoveredGroup };
  }
  if (state.selectedId) {
    const st = state.stationById.get(state.selectedId);
    if (st) {
      return { parents: new Set(st.parentLines || []), group: st.group || null };
    }
  }
  if (state.lineGroup !== 'all') {
    return { parents: new Set(GROUP_PARENT_LINES[state.lineGroup] || []), group: state.lineGroup };
  }
  return null;
}

function priceColor(hp) {
  if (hp == null) return '#425178';
  for (const [max, , col] of PRICE_BANDS) {
    if (hp < max) return col;
  }
  return '#ec5b4c';
}

function computeDistrictImpact() {
  const map = new Map();
  for (const st of state.data.stations) {
    if (!st.district) continue;
    if (isStationHardFiltered(st) || st.year > state.horizon) continue;
    const prev = map.get(st.district);
    if (st.firstMetro) map.set(st.district, 'first');
    else if (!prev) map.set(st.district, 'upgrade');
  }
  state.districtImpactMap = map;
}

function districtStyle(feature) {
  const slug = feature.properties.slug;
  const zoom = state.map ? state.map.getZoom() : 11;
  const isClose = zoom >= 14.5;
  const isMid = zoom >= 13;
  const isSel = state.selectedDistrictSlug && slug === state.selectedDistrictSlug;

  if (state.underlay === 'streets') {
    return {
      color: isSel ? '#FFD86B' : '#465e8c',
      weight: isSel ? 2.4 : 0.75,
      opacity: isSel ? 0.95 : 0.30,
      fillOpacity: 0,
    };
  }

  if (state.underlay === 'prices') {
    const hp = state.cmpMap[slug]?.hp;
    return {
      color: isSel ? '#FFD86B' : '#1b2c4e',
      weight: isSel ? 2.5 : 0.75,
      opacity: isSel ? 0.98 : 0.45,
      fillColor: priceColor(hp),
      fillOpacity: isClose ? (isSel ? 0.14 : 0.04) : isMid ? (isSel ? 0.24 : 0.14) : (isSel ? 0.40 : 0.30),
    };
  }

  // Subtle 'impact' tint so full colored lines pop cleanly
  const imp = state.districtImpactMap.get(slug);
  if (imp === 'first') {
    return {
      color: isSel ? '#FFD86B' : '#2AD39B',
      weight: isSel ? 2.6 : 1.15,
      opacity: isSel ? 0.98 : 0.56,
      fillColor: '#2AD39B',
      fillOpacity: isClose ? 0.06 : isMid ? 0.11 : 0.16,
    };
  }
  if (imp === 'upgrade') {
    return {
      color: isSel ? '#FFD86B' : '#7b93c2',
      weight: isSel ? 2.4 : 0.75,
      opacity: isSel ? 0.95 : 0.34,
      fillColor: '#FFD86B',
      fillOpacity: isClose ? 0.02 : isMid ? 0.05 : 0.07,
    };
  }
  return {
    color: isSel ? '#FFD86B' : '#283d66',
    weight: isSel ? 2.2 : 0.6,
    opacity: isSel ? 0.9 : 0.26,
    fillColor: '#132242',
    fillOpacity: isClose ? 0 : 0.04,
  };
}

function updateLegend() {
  const el = document.getElementById('ft-legend');
  if (!el) return;
  let extra = '';
  if (state.underlay === 'impact') {
    extra = `<span><i class="ft-leg-sw" style="background:rgba(42,211,155,.32);border:1px solid #2AD39B"></i>Первое метро</span>`;
  } else if (state.underlay === 'prices') {
    extra = PRICE_BANDS.map(([, lbl, c]) => `<span><i class="ft-leg-sw" style="background:${c};opacity:.78"></i>${lbl}</span>`).join('');
  }
  el.innerHTML =
    `<span><i class="ft-leg-dot is-build"></i>Строится</span>` +
    `<span><i class="ft-leg-dot is-design"></i>Проект / АИП</span>` +
    `<span><i class="ft-leg-dot is-plan"></i>План до 2035</span>` +
    `<span><i class="ft-leg-mcd">D2</i>МЦД (хабы)</span>` +
    extra;
}

function syncYearCounts() {
  const btns = document.querySelectorAll('#ft-years button[data-year]');
  btns.forEach(btn => {
    const y = Number(btn.dataset.year);
    const cnt = state.data.stations.filter(s => {
      if (isStationHardFiltered(s)) return false;
      return s.year <= y;
    }).length;
    const sm = btn.querySelector('small');
    if (sm) sm.textContent = `${cnt} ст.`;
    btn.setAttribute('aria-pressed', String(y === state.horizon));
  });
  const noteEl = document.getElementById('ft-horizon-note');
  if (noteEl) {
    noteEl.textContent = state.horizon >= 2035
      ? 'вся программа 2027–2035'
      : state.horizon === 2027
        ? 'ближайшие пуски'
        : `до ${state.horizon} года`;
  }
}

function renderSuburbLabels(occupied = []) {
  state.suburbLayer.clearLayers();
  const zoom = state.map.getZoom();
  if (zoom > 12.2 || !state.data.context?.suburbLabels) return;
  for (const s of state.data.context.suburbLabels) {
    const px = state.map.latLngToContainerPoint([s.lat, s.lon]);
    const w = s.n.length * 8 + 14;
    const h = 16;
    const rect = L.bounds([px.x - w / 2, px.y - h / 2], [px.x + w / 2, px.y + h / 2]);
    if (occupied.some(o => o.intersects(rect))) continue;
    occupied.push(rect);
    const el = document.createElement('span');
    el.className = 'ft-suburb-lbl';
    el.textContent = s.n;
    L.marker([s.lat, s.lon], {
      pane: 'ft-context',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: '', html: el, iconSize: [w, h], iconAnchor: [w / 2, h / 2] }),
    }).addTo(state.suburbLayer);
  }
}

function renderExistingLines() {
  state.existingLayer.clearLayers();
  if (!state.showExisting || !state.data.existingLines) return;
  const hi = activeHighlightSet();
  const renderer = state._exRenderer;

  // Draw dimmed lines first, highlighted parent lines on top
  const ordered = [...state.data.existingLines].sort((a, b) => {
    const ah = hi && hi.parents.has(a.name) ? 1 : 0;
    const bh = hi && hi.parents.has(b.name) ? 1 : 0;
    return ah - bh;
  });

  for (const ln of ordered) {
    const isMcd = ln.kind === 'mcd';
    const isParentHi = Boolean(hi && hi.parents.has(ln.name));
    const isDim = Boolean(hi && !isParentHi);

    const casingW = isParentHi ? 6.2 : isMcd ? 2.6 : 3.6;
    const strokeW = isParentHi ? (isMcd ? 3.2 : 3.8) : isMcd ? 1.55 : 2.15;
    const opacity = isParentHi ? 0.96 : isDim ? (isMcd ? 0.08 : 0.12) : isMcd ? 0.30 : 0.44;
    const dashArray = isMcd ? (isParentHi ? '7 4' : '5 4') : undefined;

    for (const pts of ln.paths) {
      if (isParentHi || !isDim) {
        L.polyline(pts, {
          pane: 'ft-existing',
          renderer,
          color: '#060c1f',
          weight: casingW,
          opacity: isParentHi ? 0.85 : 0.42,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(state.existingLayer);
      }
      L.polyline(pts, {
        pane: 'ft-existing',
        renderer,
        color: ln.color,
        weight: strokeW,
        opacity,
        dashArray,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(state.existingLayer);
    }
  }
}

function renderLines() {
  state.lineLayer.clearLayers();
  const hi = activeHighlightSet();

  for (const ln of state.data.lines) {
    if (isLineHardFiltered(ln)) continue;
    const beyondYear = ln.year > state.horizon;
    const otherGroup = Boolean(hi && hi.group && ln.group !== hi.group);
    const isHot = Boolean(hi && hi.group && ln.group === hi.group && !beyondYear);
    const dim = beyondYear || otherGroup;

    const dashArray = ln.status === 'design' ? '10 6' : ln.status === 'plan' ? '4 6' : undefined;
    const baseW = ln.status === 'building' ? 4.4 : ln.status === 'design' ? 3.6 : 2.9;
    const haloWeight = isHot ? baseW + 4.4 : dim ? baseW + 1.8 : baseW + 3.0;
    const strokeWeight = isHot ? baseW + 1.0 : dim ? baseW * 0.72 : baseW;

    L.polyline(ln.path, {
      pane: 'ft-lines',
      color: '#060c1f',
      weight: haloWeight,
      opacity: dim ? 0.18 : 0.9,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(state.lineLayer);

    const line = L.polyline(ln.path, {
      pane: 'ft-lines',
      color: ln.color,
      weight: strokeWeight,
      opacity: dim ? 0.16 : ln.status === 'plan' ? 0.86 : 0.98,
      dashArray,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: !dim,
    }).addTo(state.lineLayer);

    if (!dim) {
      line.on('mouseover', () => {
        if (!window.matchMedia('(hover: hover)').matches) return;
        state.hoveredGroup = ln.group;
        renderExistingLines();
        showHoverPill(`<strong>${esc(ln.name)}</strong><span>${ln.year} · ${esc(STATUS_META[ln.status].label)}</span>`);
      });
      line.on('mouseout', () => {
        state.hoveredGroup = null;
        renderExistingLines();
        hideHoverPill();
      });
      line.on('click', () => {
        selectLineGroup(state.lineGroup === ln.group ? 'all' : ln.group);
      });
    }
  }
}

function renderWalkRings() {
  state.walkLayer.clearLayers();
  const st = state.selectedId ? state.stationById.get(state.selectedId) : null;
  if (!st) return;
  const center = [st.lat, st.lon];
  L.circle(center, {
    pane: 'ft-walk',
    radius: 1200,
    color: '#8FD0FF',
    weight: 1.5,
    dashArray: '5 5',
    opacity: 0.72,
    fillColor: '#8FD0FF',
    fillOpacity: 0.05,
    interactive: false,
  }).addTo(state.walkLayer);

  L.circle(center, {
    pane: 'ft-walk',
    radius: 800,
    color: '#FFD86B',
    weight: 2,
    opacity: 0.88,
    fillColor: '#FFD86B',
    fillOpacity: 0.11,
    interactive: false,
  }).addTo(state.walkLayer);

  if (state.map.getZoom() >= 12) {
    const lbl10 = document.createElement('span');
    lbl10.className = 'ft-walk-lbl';
    lbl10.textContent = '10 мин · 800 м';
    L.marker([st.lat + 800 / 111320, st.lon], {
      pane: 'ft-labels',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: '', html: lbl10, iconSize: [96, 18], iconAnchor: [48, 16] }),
    }).addTo(state.walkLayer);

    const lbl15 = document.createElement('span');
    lbl15.className = 'ft-walk-lbl is-15';
    lbl15.textContent = '15 мин · 1,2 км';
    L.marker([st.lat + 1200 / 111320, st.lon], {
      pane: 'ft-labels',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: '', html: lbl15, iconSize: [104, 18], iconAnchor: [52, 16] }),
    }).addTo(state.walkLayer);
  }
}

function stationColor(st) {
  if (st.color) return st.color;
  return state.lineById.get(st.line)?.color || '#FFD86B';
}

function mcdTextFg(hex) {
  const m = String(hex).replace('#', '');
  if (m.length !== 6) return '#070D22';
  const ch = [0, 2, 4].map(i => {
    const c = parseInt(m.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]) > 0.22 ? '#070D22' : '#FFFFFF';
}

function renderMarkersAndLabels() {
  state.markerLayer.clearLayers();
  state.labelLayer.clearLayers();
  const zoom = state.map.getZoom();
  const size = state.map.getSize();
  const bounds = state.map.getBounds().pad(0.08);
  const occupied = [];
  const labelCandidates = [];

  for (const st of state.data.stations) {
    if (isStationHardFiltered(st)) continue;
    const color = stationColor(st);
    const vis = isStationVisible(st);
    const isSel = st.id === state.selectedId;
    const isMcd = st.kind === 'mcd';

    if (isSel) {
      L.marker([st.lat, st.lon], {
        pane: 'ft-walk',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: 'ft-pulse-ring', iconSize: [36, 36], iconAnchor: [18, 18] }),
      }).addTo(state.markerLayer);
    }

    let marker;
    if (isMcd) {
      const badgeText = st.mcdBadge || 'D';
      const w = Math.max(26, badgeText.length * 6.5 + 10);
      const pill = document.createElement('span');
      pill.className = 'ft-mcd-marker' + (isSel ? ' is-sel' : !vis ? ' is-dim' : '') + (st.status === 'design' ? ' is-design' : st.status === 'plan' ? ' is-plan' : '');
      pill.style.background = color;
      pill.style.color = mcdTextFg(color);
      pill.textContent = badgeText;
      marker = L.marker([st.lat, st.lon], {
        pane: 'ft-markers',
        title: `${st.name} (${badgeText}, ${st.year})`,
        icon: L.divIcon({
          className: '',
          html: pill,
          iconSize: [w, 17],
          iconAnchor: [w / 2, 8.5],
        }),
      });
    } else if (st.status === 'building') {
      marker = L.circleMarker([st.lat, st.lon], {
        pane: 'ft-markers',
        radius: isSel ? 8.5 : vis ? (st.firstMetro ? 6.2 : 5.4) : 3.8,
        color: isSel ? '#FFFFFF' : '#060c1f',
        weight: isSel ? 2.6 : 1.9,
        fillColor: color,
        fillOpacity: vis || isSel ? 1 : 0.24,
        opacity: vis || isSel ? 1 : 0.30,
      });
    } else if (st.status === 'design') {
      marker = L.circleMarker([st.lat, st.lon], {
        pane: 'ft-markers',
        radius: isSel ? 8.2 : vis ? 5.6 : 3.8,
        color: isSel ? '#FFFFFF' : color,
        weight: isSel ? 2.8 : 2.5,
        fillColor: '#0F1A3C',
        fillOpacity: vis || isSel ? 0.96 : 0.30,
        opacity: vis || isSel ? 1 : 0.30,
      });
    } else {
      // 'plan' (2031-2035)
      marker = L.circleMarker([st.lat, st.lon], {
        pane: 'ft-markers',
        radius: isSel ? 7.8 : vis ? 5.0 : 3.4,
        color: isSel ? '#FFFFFF' : color,
        weight: isSel ? 2.5 : 2.0,
        fillColor: '#070D22',
        fillOpacity: vis || isSel ? 0.92 : 0.25,
        opacity: vis || isSel ? 0.9 : 0.25,
      });
    }

    marker.on('click', e => {
      L.DomEvent.stopPropagation(e);
      selectStation(st.id, true);
    });
    marker.on('mouseover', () => {
      if (!window.matchMedia('(hover: hover)').matches) return;
      state.hoveredId = st.id;
      renderExistingLines();
      const kindLbl = isMcd ? `МЦД (${st.mcdBadge})` : STATUS_META[st.status].label;
      showHoverPill(`<strong>${esc(st.name)}</strong><span>${st.year} · ${esc(kindLbl)}</span>`);
    });
    marker.on('mouseout', () => {
      state.hoveredId = null;
      renderExistingLines();
      hideHoverPill();
    });
    marker.addTo(state.markerLayer);

    if ((vis || isSel) && bounds.contains([st.lat, st.lon])) {
      const isFlagship = FLAGSHIP_LABELS.has(st.id);
      const prio = isSel ? 100
        : isFlagship ? 80
        : st.firstMetro ? 60
        : 35;
      // Clean uncluttered overview: show flagship labels (or whole selected branch); reveal all at zoom >= 12.2
      if (isSel || state.lineGroup !== 'all' || zoom >= 12.2 || prio >= 80) {
        labelCandidates.push({ st, prio, isSel, isMcd });
      }
    }
  }

  labelCandidates.sort((a, b) => b.prio - a.prio);
  for (const cand of labelCandidates) {
    const { st, isSel, isMcd } = cand;
    const shortName = st.name.replace(' (Кольцевая)', '');
    const px = state.map.latLngToContainerPoint([st.lat, st.lon]);
    const showYear = isSel || zoom >= 12.8 || state.lineGroup !== 'all';
    const labelText = showYear ? `${shortName} · ${st.year}` : shortName;
    const w = Math.min(210, labelText.length * 6.5 + 18);
    const h = 19;
    const yOff = isSel ? 23 : isMcd ? 19 : 16;
    const rect = L.bounds([px.x - w / 2, px.y - yOff - h / 2], [px.x + w / 2, px.y - yOff + h / 2]);

    if (!isSel) {
      if (px.x < 24 || px.x > size.x - 24 || px.y < 32 || px.y > size.y - 14) continue;
      if (rect.intersects(L.bounds([size.x - 62, 0], [size.x, 190]))) continue;
      if (rect.intersects(L.bounds([0, 0], [210, 46]))) continue;
      if (occupied.some(o => o.intersects(rect))) continue;
    }
    occupied.push(rect);
    const el = document.createElement('span');
    el.className = 'ft-st-lbl' + (isSel ? ' is-sel' : isMcd ? ' is-mcd' : st.firstMetro ? ' is-first' : '');
    el.innerHTML = `${esc(shortName)}${showYear ? ` <small>${st.year}</small>` : ''}`;
    L.marker([st.lat, st.lon], {
      pane: 'ft-labels',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: '', html: el, iconSize: [w, h], iconAnchor: [w / 2, yOff + h / 2] }),
    }).addTo(state.labelLayer);
  }
  // Reserve space around visible station dots/badges so suburb labels never sit underneath them
  const markerOccupied = [...occupied];
  for (const st of state.data.stations) {
    if (isStationHardFiltered(st) || !isStationVisible(st)) continue;
    const mpx = state.map.latLngToContainerPoint([st.lat, st.lon]);
    const hw = st.kind === 'mcd' ? Math.max(18, (st.mcdBadge || 'D').length * 4 + 8) : 12;
    const hh = 12;
    markerOccupied.push(L.bounds([mpx.x - hw, mpx.y - hh], [mpx.x + hw, mpx.y + hh]));
  }
  renderSuburbLabels(markerOccupied);
}

function redrawAll() {
  if (!state.map) return;
  computeDistrictImpact();
  if (state.districtLayer) state.districtLayer.setStyle(districtStyle);
  renderExistingLines();
  renderLines();
  renderWalkRings();
  renderMarkersAndLabels();
  syncYearCounts();
  updateLegend();

  document.querySelectorAll('#ft-line-strip button[data-group]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.group === state.lineGroup));
  });
  document.querySelectorAll('#ft-underlays button[data-u]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.u === state.underlay));
  });
  const bindState = (id, val) => { const el = document.getElementById(id); if (el) el.setAttribute('aria-pressed', String(val)); };
  bindState('ft-st-building', state.showBuilding);
  bindState('ft-st-design', state.showDesign);
  bindState('ft-st-plan', state.showPlan);
  bindState('ft-tog-metro', state.showMetro);
  bindState('ft-tog-mcd', state.showMcd);
  bindState('ft-tog-existing', state.showExisting);
}

function showHoverPill(html) {
  if (!state.hoverPill) return;
  state.hoverPill.innerHTML = html;
  state.hoverPill.hidden = false;
}

function hideHoverPill() {
  if (!state.hoverPill) return;
  state.hoverPill.hidden = true;
}

function renderCardIntro() {
  const card = document.getElementById('ft-card');
  if (!card) return;
  const shown = state.data.stations.filter(isStationVisible);
  const metroCnt = shown.filter(s => s.kind === 'metro').length;
  const mcdCnt = shown.filter(s => s.kind === 'mcd').length;
  card.innerHTML = `
    <div class="ft-card-intro">
      <h2>Нажмите на станцию или ветку</h2>
      <p>На карте показаны <b>${metroCnt}</b> будущих станций метро и <b>${mcdCnt}</b> узлов МЦД до ${state.horizon} года. Выберите точку — подсветятся вся её ветка, круги 10 и 15 мин пешком и цены района.</p>
      <div class="ft-quick-chips">
        ${QUICK_PICKS.map(p => `<button type="button" data-pick="${p.id}"><i style="background:${p.color}"></i>${esc(p.label)}</button>`).join('')}
      </div>
    </div>
  `;
  card.querySelectorAll('button[data-pick]').forEach(btn => {
    btn.onclick = () => selectStation(btn.dataset.pick, true);
  });
}

function renderStationCard(st) {
  const card = document.getElementById('ft-card');
  if (!card) return;
  const ln = st.line ? state.lineById.get(st.line) : null;
  const parentName = ln ? ln.name : (st.parentLines || []).join(' + ');
  const stMeta = STATUS_META[st.status] || STATUS_META.building;
  const color = stationColor(st);
  const d = st.district ? state.cmpMap[st.district] : null;
  const isMcd = st.kind === 'mcd';
  const houseUrl = `house-map.html#p=${st.lat.toFixed(6)},${st.lon.toFixed(6)}&address=${encodeURIComponent('Будущая ст. ' + st.name)}`;

  const statsHtml = d
    ? `<div class="ft-stats">
        <div class="ft-stat"><div class="l">Цена сейчас</div><div class="v is-gold">~${fmtNum(d.hp)} тыс.</div><div class="s">₽/м² · двушка 54 м² ≈ ${fmtMln(d.hp)}</div></div>
        <div class="ft-stat"><div class="l">Экономия в пути</div><div class="v is-good">${st.saveMin ? `−${st.saveMin} мин` : 'новый хаб'}</div><div class="s">сейчас до центра ~${d.tc} мин · пешком ${d.wk} мин</div></div>
      </div>`
    : `<div class="ft-stats">
        <div class="ft-stat"><div class="l">Локация</div><div class="v" style="font-size:15.5px">${esc(st.areaLabel || 'ТиНАО / МО')}</div><div class="s">за пределами 125 районов старой Москвы</div></div>
        <div class="ft-stat"><div class="l">Экономия в пути</div><div class="v is-good">${st.saveMin ? `−${st.saveMin} мин` : 'быстрая связь'}</div><div class="s">расчётная оценка после запуска</div></div>
      </div>`;

  const trHtml = st.transfers && st.transfers.length
    ? `<div class="ft-card-transfers"><b>Пересадки:</b> ${st.transfers.map(esc).join(' · ')}</div>`
    : '';

  const aliasHtml = st.aliases && st.aliases.length
    ? `<div class="ft-card-sub">Также известна как: ${st.aliases.map(esc).join(', ')}</div>`
    : '';

  card.innerHTML = `
    <div class="ft-badges">
      <span class="ft-badge is-year">${st.year} · план</span>
      <span class="ft-badge ${stMeta.cls}">${esc(stMeta.label)}</span>
      ${isMcd ? `<span class="ft-badge is-mcd">МЦД ${esc(st.mcdBadge)}</span>` : ''}
      ${st.firstMetro ? '<span class="ft-badge is-first">Первое метро</span>' : ''}
    </div>
    <div class="ft-card-head">
      <div class="ft-card-title">
        ${isMcd
          ? `<span class="ft-leg-mcd" style="background:${color};color:${mcdTextFg(color)}">${esc(st.mcdBadge)}</span>`
          : `<i class="ft-line-dot" style="background:${color}"></i>`}
        <h2>${esc(st.name)}</h2>
      </div>
      <div class="ft-card-sub">${esc(parentName)}${d ? ` · район <b>${esc(d.n)}</b> (${esc(d.o)})` : st.areaLabel ? ` · ${esc(st.areaLabel)}` : ''}</div>
      <div class="ft-card-sub">Ориентир: ${esc(st.street)}</div>
      ${aliasHtml}
    </div>
    <p class="ft-card-impact">${esc(st.impact)}</p>
    ${trHtml}
    ${statsHtml}
    <div class="ft-card-actions">
      ${st.district ? `<a class="ft-btn-primary" href="rayon/${encodeURIComponent(st.district)}/">Открыть район →</a>` : ''}
      <a class="${st.district ? 'ft-btn-sec' : 'ft-btn-primary'}" href="${houseUrl}">Дома вокруг →</a>
      ${st.district ? `<button type="button" class="cmp-toggle" data-compare="${esc(st.district)}" data-compare-label="short">⇄ Сравнить</button>` : ''}
      <button type="button" class="ft-btn-sec" id="ft-share-btn">Поделиться</button>
    </div>
    <p class="ft-card-note">Круги на карте: 800 м (≈10 мин пешком) и 1,2 км (≈15 мин). Вся родительская ветка подсвечена ярко.</p>
  `;

  window.AtlasCompare?.syncButtons(card);
  const shareBtn = document.getElementById('ft-share-btn');
  if (shareBtn) {
    shareBtn.onclick = async () => {
      const url = `${location.origin}${location.pathname}?st=${encodeURIComponent(st.id)}#future`;
      try { history.replaceState(null, '', url); } catch {}
      let ok = false;
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        try {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.append(ta);
          ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        } catch {}
      }
      shareBtn.textContent = ok ? '✓ Скопировано' : 'Ссылка обновлена';
      clearTimeout(shareBtn._t);
      shareBtn._t = setTimeout(() => { shareBtn.textContent = 'Поделиться'; }, 2200);
    };
  }
}

function renderDistrictCard(slug) {
  const card = document.getElementById('ft-card');
  const d = state.cmpMap[slug];
  if (!card || !d) return;
  const nearSt = state.data.stations.filter(s => s.district === slug);
  const chips = nearSt.length
    ? `<div class="ft-quick-chips">${nearSt.map(s => `<button type="button" data-pick="${s.id}"><i style="background:${stationColor(s)}"></i>${esc(s.name)} (${s.year})</button>`).join('')}</div>`
    : `<p class="ft-card-note">В границах этого района новых станций в программе 2027–2035 нет — проверьте соседние ветки или вкладку «До вашей станции».</p>`;
  card.innerHTML = `
    <div class="ft-card-head">
      <div class="ft-card-title"><h2>${esc(d.n)}</h2></div>
      <div class="ft-card-sub">${esc(d.o)} · ${d.rk}-е место из 125 · медиана ~${fmtNum(d.hp)} тыс. ₽/м²</div>
    </div>
    <div class="ft-stats">
      <div class="ft-stat"><div class="l">До центра сейчас</div><div class="v">${d.tc} мин</div><div class="s">пешком до станции ${d.wk} мин</div></div>
      <div class="ft-stat"><div class="l">Двушка 54 м²</div><div class="v is-gold">≈ ${fmtMln(d.hp)}</div><div class="s">по медиане района</div></div>
    </div>
    ${chips}
    <div class="ft-card-actions">
      <a class="ft-btn-primary" href="rayon/${encodeURIComponent(slug)}/">Открыть район →</a>
      <button type="button" class="cmp-toggle" data-compare="${esc(slug)}" data-compare-label="short">⇄ Сравнить</button>
    </div>
  `;
  window.AtlasCompare?.syncButtons(card);
  card.querySelectorAll('button[data-pick]').forEach(btn => {
    btn.onclick = () => selectStation(btn.dataset.pick, true);
  });
}

function selectStation(id, fly = true, updateUrl = true) {
  const st = state.stationById.get(id);
  if (!st || !state.map) return;
  if (st.status === 'building') state.showBuilding = true;
  if (st.status === 'design') state.showDesign = true;
  if (st.status === 'plan') state.showPlan = true;
  if (st.kind === 'metro') state.showMetro = true;
  if (st.kind === 'mcd') state.showMcd = true;
  if (st.year > state.horizon) state.horizon = st.year <= 2027 ? 2027 : st.year <= 2028 ? 2028 : st.year <= 2029 ? 2029 : st.year <= 2030 ? 2030 : 2035;
  if (state.lineGroup !== 'all' && st.group !== state.lineGroup) state.lineGroup = 'all';

  state.selectedId = st.id;
  state.selectedDistrictSlug = st.district || null;
  if (updateUrl) {
    try {
      const p = new URLSearchParams(location.search);
      p.set('st', st.id);
      history.replaceState(null, '', `${location.pathname}?${p.toString()}#future`);
    } catch {}
  }
  redrawAll();
  renderStationCard(st);
  if (fly) {
    const targetZoom = Math.max(state.map.getZoom(), 12.8);
    if (motionOk()) state.map.flyTo([st.lat, st.lon], targetZoom, { duration: 0.65, easeLinearity: 0.35 });
    else state.map.setView([st.lat, st.lon], targetZoom, { animate: false });
  }
}

function selectLineGroup(group) {
  state.lineGroup = group;
  state.selectedId = null;
  if (group === 'all') {
    redrawAll();
    renderCardIntro();
    if (motionOk()) state.map.flyToBounds(DEFAULT_BOUNDS, { padding: [20, 20], duration: 0.55 });
    else state.map.fitBounds(DEFAULT_BOUNDS, { padding: [20, 20], animate: false });
    return;
  }
  if (group === 'mcd') state.showMcd = true;
  else state.showMetro = true;

  // Ensure stations of this group are not hidden by status/horizon
  const groupSts = state.data.stations.filter(s => s.group === group);
  for (const s of groupSts) {
    if (s.status === 'building') state.showBuilding = true;
    if (s.status === 'design') state.showDesign = true;
    if (s.status === 'plan') state.showPlan = true;
    if (s.year > state.horizon) state.horizon = 2035;
  }
  redrawAll();
  if (groupSts.length) {
    const b = L.latLngBounds(groupSts.map(s => [s.lat, s.lon]));
    for (const ln of state.data.lines) {
      if (ln.group === group) ln.path.forEach(p => b.extend(p));
    }
    if (motionOk()) state.map.flyToBounds(b, { padding: [54, 54], maxZoom: 13.0, duration: 0.6 });
    else state.map.fitBounds(b, { padding: [54, 54], maxZoom: 13.0, animate: false });
    renderCardIntro();
  }
}

function focusDistrict(slug) {
  const f = state.districtGeoBySlug.get(slug);
  if (!f || !state.map) return;
  state.selectedId = null;
  state.selectedDistrictSlug = slug;
  redrawAll();
  renderDistrictCard(slug);
  const b = L.geoJSON(f).getBounds();
  if (motionOk()) state.map.flyToBounds(b, { padding: [40, 40], maxZoom: 13.5, duration: 0.55 });
  else state.map.fitBounds(b, { padding: [40, 40], maxZoom: 13.5, animate: false });
}

function renderAnalytics() {
  const benEl = document.getElementById('ft-beneficiaries');
  if (benEl) {
    const rows = [
      { slug: 'biryulevo-zapadnoe', stId: 'bir-biryulevo', tag: 'Строится · 2029', isAlt: false, desc: 'Первое метро в самом доступном районе старой Москвы' },
      { slug: 'biryulevo-vostochnoe', stId: 'bir-lipetskaya', tag: 'Строится · 3 ст.', isAlt: false, desc: 'Каспийская, Липецкая, Лебедянская (2029) — выход к БКЛ и МЦК' },
      { slug: 'vostochnyy', stId: 'apl-vostochnyy', tag: 'План 2033', isAlt: true, desc: 'Продление АПЛ через Гольяново в пос. Восточный (сейчас 77 мин пешком)' },
      { slug: 'kurkino', stId: 'tkl-kurkino', tag: 'План 2033', isAlt: true, desc: 'Продление ТКЛ в Химки и Куркино (сейчас 53 мин до станции)' },
      { slug: 'yaroslavskiy', stId: 'sl-mgsu', tag: 'План 2032', isAlt: true, desc: 'МГСУ и Холмогорская (СЛ) — сейчас 41 мин до станции' },
      { slug: 'golyanovo', stId: 'apl-golyanovo', tag: 'Строится · 2028', isAlt: false, desc: 'Первое метро внутри Гольянова для 164 тыс. жителей' },
      { slug: 'mozhayskiy', stId: 'fl-vereyskaya', tag: 'Проект · 2031', isAlt: true, desc: 'Верейская, Сколковское ш., Марфино и Сколково (ППТ июня 2026)' },
      { slug: 'pechatniki', stId: 'bir-kuryanovo', tag: '2 новые станции', isAlt: false, desc: 'Курьяново (2028) и Южный порт (2030) на перегоне ЛДЛ' },
      { slug: 'strogino', stId: 'ral-strogino', tag: 'Строится · 2027', isAlt: false, desc: 'Вторая ветка (РАЛ): прямой путь до Москва-Сити за ~16 мин' },
    ];
    benEl.innerHTML = rows.map(r => {
      const d = state.cmpMap[r.slug];
      if (!d) return '';
      return `
        <article class="ft-ben-card">
          <div class="ft-ben-top">
            <strong>${esc(d.n)}</strong>
            <small class="${r.isAlt ? 'is-alt' : ''}">${esc(r.tag)}</small>
          </div>
          <div class="ft-ben-st">${esc(r.desc)}</div>
          <div class="ft-ben-nums">
            <span><b>~${fmtNum(d.hp)}</b> тыс. ₽/м²</span>
            <span>пешком ${d.wk} мин</span>
            <em>до центра ${d.tc} мин</em>
          </div>
          <div class="ft-ben-actions">
            <button type="button" data-fly="${r.stId}">На карте</button>
            <a href="rayon/${encodeURIComponent(r.slug)}/">Карточка района →</a>
          </div>
        </article>`;
    }).join('');
    benEl.querySelectorAll('button[data-fly]').forEach(btn => {
      btn.onclick = () => {
        selectStation(btn.dataset.fly, true);
        document.getElementById('ft-map-stage')?.scrollIntoView({ behavior: motionOk() ? 'smooth' : 'auto', block: 'center' });
      };
    });
  }

  const tlEl = document.getElementById('ft-timeline');
  if (tlEl) {
    const groups = [
      { title: '2027', isPlan: false, items: state.data.stations.filter(s => s.year === 2027) },
      { title: '2028', isPlan: false, items: state.data.stations.filter(s => s.year === 2028) },
      { title: '2029', isPlan: false, items: state.data.stations.filter(s => s.year === 2029) },
      { title: '2030', isPlan: false, items: state.data.stations.filter(s => s.year === 2030) },
      { title: '2031–2035', isPlan: true, items: state.data.stations.filter(s => s.year > 2030) },
    ];
    tlEl.innerHTML = groups.map(g => `
      <div class="ft-tl-col${g.isPlan ? ' is-plan' : ''}">
        <h3>${g.title}</h3>
        <ul>
          ${g.items.map(s => {
            const c = stationColor(s);
            const tag = s.kind === 'mcd' ? s.mcdBadge : s.status === 'plan' ? 'план' : s.status === 'design' ? 'проект' : '';
            return `<li><button type="button" data-fly="${s.id}"><i class="${s.kind === 'mcd' ? 'is-mcd' : ''}" style="background:${c}"></i><span>${esc(s.name)}</span>${tag ? `<small>${esc(tag)}</small>` : ''}</button></li>`;
          }).join('')}
        </ul>
      </div>`).join('');
    tlEl.querySelectorAll('button[data-fly]').forEach(btn => {
      btn.onclick = () => {
        selectStation(btn.dataset.fly, true);
        document.getElementById('ft-map-stage')?.scrollIntoView({ behavior: motionOk() ? 'smooth' : 'auto', block: 'center' });
      };
    });
  }
}

function wireControls() {
  const yearsEl = document.getElementById('ft-years');
  if (yearsEl) {
    yearsEl.innerHTML = [2027, 2028, 2029, 2030, 2035].map(y =>
      `<button type="button" data-year="${y}" aria-pressed="${y === state.horizon}">${y}<small></small></button>`
    ).join('');
    yearsEl.querySelectorAll('button[data-year]').forEach(btn => {
      btn.onclick = () => {
        state.horizon = Number(btn.dataset.year);
        if (state.selectedId) {
          const st = state.stationById.get(state.selectedId);
          if (st && st.year > state.horizon) {
            state.selectedId = null;
            state.selectedDistrictSlug = null;
          }
        }
        redrawAll();
        if (!state.selectedId && !state.selectedDistrictSlug) renderCardIntro();
      };
    });
  }

  const toggle = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.onclick = () => {
      state[key] = !state[key];
      if (state.selectedId && isStationHardFiltered(state.stationById.get(state.selectedId))) {
        state.selectedId = null;
        state.selectedDistrictSlug = null;
      }
      redrawAll();
      if (!state.selectedId && !state.selectedDistrictSlug) renderCardIntro();
    };
  };
  toggle('ft-st-building', 'showBuilding');
  toggle('ft-st-design', 'showDesign');
  toggle('ft-st-plan', 'showPlan');
  toggle('ft-tog-metro', 'showMetro');
  toggle('ft-tog-mcd', 'showMcd');
  toggle('ft-tog-existing', 'showExisting');

  document.querySelectorAll('#ft-underlays button[data-u]').forEach(btn => {
    btn.onclick = () => {
      state.underlay = btn.dataset.u;
      redrawAll();
    };
  });

  const strip = document.getElementById('ft-line-strip');
  if (strip) {
    strip.innerHTML = LINE_GROUPS.map(g =>
      `<button type="button" data-group="${g.key}" aria-pressed="${g.key === state.lineGroup}">${g.key === 'all' ? '' : `<i style="background:${g.color}"></i>`}${esc(g.label)}</button>`
    ).join('');
    strip.querySelectorAll('button[data-group]').forEach(btn => {
      btn.onclick = () => selectLineGroup(btn.dataset.group);
    });
  }

  const inp = document.getElementById('ft-search');
  const sug = document.getElementById('ft-suggest');
  if (inp && sug) {
    const draw = () => {
      const q = norm(inp.value);
      if (!q) { sug.hidden = true; sug.replaceChildren(); return; }
      const stHits = state.data.stations.filter(s => {
        const hay = norm([s.name, ...(s.aliases || []), ...(s.parentLines || []), s.street || '', s.areaLabel || ''].join(' '));
        return hay.includes(q);
      }).slice(0, 8);
      const dHits = Object.entries(state.cmpMap).filter(([, d]) => norm(d.n).includes(q)).slice(0, 4);

      if (!stHits.length && !dHits.length) {
        sug.innerHTML = '<button type="button" disabled>Ничего не найдено</button>';
        sug.hidden = false;
        return;
      }
      sug.innerHTML =
        stHits.map(s => {
          const c = stationColor(s);
          const aliasHit = s.aliases?.find(a => norm(a).includes(q) && !norm(s.name).includes(q));
          const aliasNote = aliasHit ? ` (${aliasHit})` : '';
          return `<button type="button" data-st="${s.id}"><i class="${s.kind === 'mcd' ? 'is-mcd' : ''}" style="background:${c}"></i><span>${esc(s.name)}${esc(aliasNote)}</span><small>${s.year} · ${s.kind === 'mcd' ? esc(s.mcdBadge) : 'метро'}</small></button>`;
        }).join('') +
        dHits.map(([slug, d]) =>
          `<button type="button" data-dist="${slug}"><i style="background:#5a72ad"></i><span>${esc(d.n)}</span><small>${esc(d.o)} · ~${d.hp}к/м²</small></button>`
        ).join('');
      sug.hidden = false;
      sug.querySelectorAll('button[data-st]').forEach(b => {
        b.onclick = () => {
          const st = state.stationById.get(b.dataset.st);
          if (st) inp.value = st.name;
          sug.hidden = true;
          selectStation(b.dataset.st, true);
        };
      });
      sug.querySelectorAll('button[data-dist]').forEach(b => {
        b.onclick = () => {
          inp.value = state.cmpMap[b.dataset.dist]?.n || '';
          sug.hidden = true;
          focusDistrict(b.dataset.dist);
        };
      });
    };
    inp.addEventListener('input', draw);
    inp.addEventListener('focus', () => { if (inp.value.trim()) draw(); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const first = sug.querySelector('button[data-st], button[data-dist]');
        if (first) { e.preventDefault(); first.click(); }
      } else if (e.key === 'Escape') {
        sug.hidden = true;
      }
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('.ft-search-wrap')) sug.hidden = true;
    });
  }
}

function addMapControls(map, mapFrame) {
  const zoomCtrl = L.control.zoom({ position: 'topright', zoomInTitle: 'Приблизить (+)', zoomOutTitle: 'Отдалить (−)' }).addTo(map);
  const zEl = zoomCtrl.getContainer();

  const resetBtn = document.createElement('a');
  resetBtn.className = 'leaflet-control-atlas-reset';
  resetBtn.href = '#';
  resetBtn.title = 'Вся карта (0)';
  resetBtn.setAttribute('aria-label', 'Показать всю карту');
  resetBtn.textContent = '↺';
  resetBtn.onclick = e => {
    e.preventDefault();
    state.selectedId = null;
    state.selectedDistrictSlug = null;
    state.lineGroup = 'all';
    redrawAll();
    renderCardIntro();
    if (motionOk()) map.flyToBounds(DEFAULT_BOUNDS, { padding: [20, 20], duration: 0.55 });
    else map.fitBounds(DEFAULT_BOUNDS, { padding: [20, 20], animate: false });
  };
  zEl.appendChild(resetBtn);

  const fsBtn = document.createElement('a');
  fsBtn.className = 'leaflet-control-atlas-fs';
  fsBtn.href = '#';
  fsBtn.title = 'На весь экран';
  fsBtn.setAttribute('aria-label', 'На весь экран');
  fsBtn.setAttribute('aria-pressed', 'false');
  fsBtn.textContent = '⛶';
  const setFs = on => {
    mapFrame.classList.toggle('atlas-map-fs', on);
    document.body.classList.toggle('atlas-fs-open', on);
    fsBtn.textContent = on ? '⤡' : '⛶';
    fsBtn.title = on ? 'Свернуть (Esc)' : 'На весь экран';
    fsBtn.setAttribute('aria-pressed', String(on));
    map.invalidateSize();
    setTimeout(() => map.invalidateSize(), 120);
    setTimeout(() => { map.invalidateSize(); renderMarkersAndLabels(); }, 280);
  };
  fsBtn.onclick = async e => {
    e.preventDefault();
    const on = mapFrame.classList.contains('atlas-map-fs') || document.fullscreenElement === mapFrame;
    if (on) {
      if (document.fullscreenElement === mapFrame) await document.exitFullscreen?.().catch(() => {});
      setFs(false);
    } else {
      setFs(true);
      if (mapFrame.requestFullscreen) await mapFrame.requestFullscreen().catch(() => {});
    }
  };
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && mapFrame.classList.contains('atlas-map-fs')) setFs(false);
    else if (document.fullscreenElement === mapFrame) setFs(true);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (mapFrame.classList.contains('atlas-map-fs') || document.fullscreenElement === mapFrame)) {
      if (document.fullscreenElement === mapFrame) document.exitFullscreen?.().catch(() => {});
      setFs(false);
    }
  });
  zEl.appendChild(fsBtn);

  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

  let hovered = false;
  mapFrame.addEventListener('pointerenter', () => { hovered = true; });
  mapFrame.addEventListener('pointerleave', () => { hovered = false; });
  document.addEventListener('keydown', e => {
    if (!document.body.classList.contains('tab-future')) return;
    if (!hovered && !mapFrame.contains(document.activeElement)) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); map.zoomIn(); }
    else if (e.key === '-') { e.preventDefault(); map.zoomOut(); }
    else if (e.key === '0') { e.preventDefault(); resetBtn.click(); }
  });
}

async function initMap() {
  const container = document.getElementById('ft-map');
  const mapFrame = container?.closest('section.map');
  if (!container || !mapFrame) return;

  if (!window.L) {
    await new Promise(resolve => {
      let tries = 0;
      const t = setInterval(() => {
        if (window.L || ++tries > 100) { clearInterval(t); resolve(); }
      }, 30);
    });
  }
  if (!window.L) throw new Error('Leaflet unavailable');

  const [ftData, layersData, cmpData] = await Promise.all([
    fetch('assets/future-transport-data.json?v=20261226b').then(r => { if (!r.ok) throw new Error('ft-data'); return r.json(); }),
    fetch('assets/atlas-layers.json?v=20261129-environment').then(r => { if (!r.ok) throw new Error('layers'); return r.json(); }),
    fetch('assets/compare-data.json?v=20261206a').then(r => r.ok ? r.json() : { districts: {} }).catch(() => ({ districts: {} })),
  ]);

  state.data = ftData;
  state.layersData = layersData;
  state.cmpMap = cmpData.districts || {};
  state.stationById = new Map(ftData.stations.map(s => [s.id, s]));
  state.lineById = new Map(ftData.lines.map(l => [l.id, l]));
  state.districtGeoBySlug = new Map(layersData.districts.map(f => [f.properties.slug, f]));
  state.hoverPill = document.getElementById('ft-hover-pill');

  const map = L.map(container, {
    zoomControl: false,
    scrollWheelZoom: true,
    wheelPxPerZoomLevel: 85,
    preferCanvas: true,
    maxBounds: MAX_BOUNDS,
    maxBoundsViscosity: 0.85,
    minZoom: 10,
    maxZoom: 17,
    zoomSnap: 0.5,
    zoomDelta: 0.5,
  });
  state.map = map;

  // Set initial bounds BEFORE adding any Canvas layers so Leaflet Canvas._bounds exists
  map.fitBounds(DEFAULT_BOUNDS, { padding: [20, 20], animate: false });

  map.createPane('ft-context').style.zIndex = '295';
  map.createPane('ft-districts').style.zIndex = '340';
  map.createPane('ft-existing').style.zIndex = '375';
  map.createPane('ft-walk').style.zIndex = '410';
  map.createPane('ft-lines').style.zIndex = '430';
  map.createPane('ft-markers').style.zIndex = '460';
  map.createPane('ft-labels').style.zIndex = '470';
  map.getPane('ft-labels').style.pointerEvents = 'none';
  map.getPane('ft-walk').style.pointerEvents = 'none';
  map.getPane('ft-existing').style.pointerEvents = 'none';

  // 1. TiNAO landmass & suburban radial highways context
  const ctxRenderer = L.canvas({ pane: 'ft-context', padding: 0.25 });
  if (ftData.context?.tinao) {
    L.geoJSON(ftData.context.tinao, {
      pane: 'ft-context',
      renderer: ctxRenderer,
      interactive: false,
      style: { fillColor: '#122235', fillOpacity: 0.90, color: '#3f5775', weight: 1.0, opacity: 0.65 },
    }).addTo(map);
  }
  if (ftData.context?.roads) {
    L.polyline(ftData.context.roads.map(r => r.c.map(([lon, lat]) => [lat, lon])), {
      pane: 'ft-context',
      renderer: ctxRenderer,
      interactive: false,
      color: '#8f7b58',
      weight: 1.25,
      opacity: 0.24,
    }).addTo(map);
  }

  // 2. Shared MskAtlas vector street base
  mountBase(map, { parkInteractive: false }).catch(() => {});

  // 3. 125 district polygons
  state.districtLayer = L.geoJSON(layersData.districts, {
    pane: 'ft-districts',
    style: districtStyle,
    onEachFeature: (feature, layer) => {
      const slug = feature.properties.slug;
      layer.on('mouseover', () => {
        if (!window.matchMedia('(hover: hover)').matches) return;
        const d = state.cmpMap[slug];
        if (!d) return;
        const imp = state.districtImpactMap.get(slug);
        const tag = imp === 'first' ? ' · первое метро' : imp === 'upgrade' ? ' · новая линия' : '';
        showHoverPill(`<strong>${esc(d.n)}</strong><span>${esc(d.o)}${esc(tag)}</span><b>~${fmtNum(d.hp)}к/м²</b>`);
      });
      layer.on('mouseout', () => hideHoverPill());
      layer.on('click', () => {
        state.selectedId = null;
        state.selectedDistrictSlug = slug;
        redrawAll();
        renderDistrictCard(slug);
      });
    },
  }).addTo(map);

  // 4. Dedicated Canvas renderer for smooth full existing rail network
  state._exRenderer = L.canvas({ pane: 'ft-existing', padding: 0.25 });
  state.suburbLayer = L.layerGroup().addTo(map);
  state.existingLayer = L.layerGroup().addTo(map);
  state.walkLayer = L.layerGroup().addTo(map);
  state.lineLayer = L.layerGroup().addTo(map);
  state.markerLayer = L.layerGroup().addTo(map);
  state.labelLayer = L.layerGroup().addTo(map);

  addMapControls(map, mapFrame);
  wireControls();
  renderAnalytics();

  map.on('zoomend moveend', () => {
    if (state.districtLayer) state.districtLayer.setStyle(districtStyle);
    renderWalkRings();
    renderMarkersAndLabels();
  });

  const qSt = new URLSearchParams(location.search).get('st');
  if (qSt && state.stationById.has(qSt)) {
    selectStation(qSt, true, false);
  } else {
    redrawAll();
    renderCardIntro();
  }

  state.mounted = true;
}

function mount() {
  if (state.mounted) {
    resize();
    return Promise.resolve();
  }
  if (!state.mounting) {
    state.mounting = initMap().catch(err => {
      state.mounting = null;
      const card = document.getElementById('ft-card');
      if (card) {
        card.innerHTML = `<p class="ft-card-note">Не удалось загрузить карту будущего метро. Обновите страницу или перейдите на вкладку «До вашей станции».</p>`;
      }
      console.error(err);
    });
  }
  return state.mounting;
}

function resize() {
  if (!state.map) return;
  requestAnimationFrame(() => {
    state.map.invalidateSize({ pan: false });
    renderMarkersAndLabels();
  });
}

window.AtlasFutureTransport = {
  mount,
  resize,
  focusStationById: id => mount().then(() => selectStation(id, true)),
  _state: state,
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.classList.contains('tab-future')) mount();
  });
} else if (document.body.classList.contains('tab-future')) {
  mount();
}
