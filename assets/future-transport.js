// Interactive Future Metro & MCD 2027-2035 map (v3 — calm, human-first)
// Keeps all 49 verified stations intact while simplifying controls to 4 clear actions
// and calming the background network so the selected branch and future lines stand out immediately.
import { mountBase } from './atlas-base.js?v=20261205b';

const STATUS_META = {
  building: { label: 'Строят сейчас', cls: 'is-building' },
  design: { label: 'Утверждён проект', cls: 'is-design' },
  plan: { label: 'В планах до 2035', cls: 'is-plan' },
};

const PRICE_BANDS = [
  [360, 'до 360 тыс.', '#8beab5'],
  [420, '360–420', '#3db88f'],
  [500, '420–500', '#f4d76e'],
  [650, '500–650', '#f5a04e'],
  [Infinity, '650+ тыс.', '#ec5b4c'],
];

const QUICK_PICKS = [
  { id: 'bir-biryulevo', label: 'Бирюлёво · 2029', color: '#E84A7F' },
  { id: 'apl-golyanovo', label: 'Гольяново · 2028', color: '#258CE8' },
  { id: 'krl-mytischi', label: 'Мытищи · план', color: '#F07E24' },
  { id: 'fl-skolkovo', label: 'Сколково · проект', color: '#28C2F4' },
];

const HUMAN_LINE_NAMES = {
  'Сокольническая': 'Сокольническая линия (красная)',
  'Замоскворецкая': 'Замоскворецкая линия (зелёная)',
  'Арбатско-Покровская': 'Арбатско-Покровская линия (синяя)',
  'Филевская': 'Филёвская линия (голубая)',
  'Филёвская': 'Филёвская линия (голубая)',
  'Кольцевая': 'Кольцевая линия (коричневая)',
  'Калужско-Рижская': 'Калужско-Рижская линия (оранжевая)',
  'Таганско-Краснопресненская': 'Таганско-Краснопресненская линия (фиолетовая)',
  'Калининская': 'Калининская линия (жёлтая)',
  'Солнцевская': 'Солнцевская линия (жёлтая)',
  'Серпуховско-Тимирязевская': 'Серпуховско-Тимирязевская линия (серая)',
  'Люблинско-Дмитровская': 'Люблинско-Дмитровская линия (салатовая)',
  'Большая кольцевая линия': 'Большая кольцевая линия',
  'Бутовская': 'Бутовская линия',
  'Некрасовская': 'Некрасовская линия (розовая)',
  'Троицкая': 'Троицкая линия (изумрудная)',
  'Рублёво-Архангельская': 'Рублёво-Архангельская линия',
  'МЦК': 'МЦК (городская электричка)',
  'МЦД-1': 'МЦД-1 (жёлтый диаметр)',
  'МЦД-2': 'МЦД-2 (розовый диаметр)',
  'МЦД-3': 'МЦД-3 (оранжевый диаметр)',
  'МЦД-4': 'МЦД-4 (зелёный диаметр)',
};

const HUMAN_FUTURE_LINES = {
  'ral-2': 'Рублёво-Архангельская линия (2-й участок)',
  'ral-krasnogorsk': 'Продление в Красногорск (Рублёво-Архангельская)',
  'bir-1': 'Бирюлёвская линия (1-й участок)',
  'bir-2': 'Бирюлёвская линия (2-й участок)',
  'bir-scherbinka': 'Продление Бирюлёвской линии в Щербинку',
  'tr-south': 'Троицкая линия (юг до Троицка)',
  'apl-golyanovo': 'Синяя линия до Гольянова',
  'apl-balashikha': 'Продление синей линии в Восточный и Балашиху',
  'fl-skolkovo': 'Голубая (Филёвская) линия в Сколково',
  'ksl-center': 'Соединение жёлтой линии в центре',
  'krl-mytischi': 'Оранжевая линия в Мытищи',
  'tkl-khimki': 'Фиолетовая линия в Химки и Куркино',
  'sl-north': 'Красная линия в Ярославский район',
  'sl-south': 'Продление красной линии в Остафьево',
};

const DEFAULT_BOUNDS = [[55.475, 37.26], [55.925, 37.94]];
const MAX_BOUNDS = [[55.34, 37.04], [56.06, 38.12]];

// Max ~12 flagship labels on the overview zoom so the map breathes like a clean editorial poster
const FLAGSHIP_LABELS = new Set([
  'krl-mytischi',
  'tkl-khimki',
  'apl-golyanovo',
  'apl-balashikha',
  'fl-skolkovo',
  'tr-troitsk',
  'bir-biryulevo',
  'bir-scherbinka',
  'ral-novorizhskaya',
  'sl-mgsu',
  'kl-dostoevskaya',
  'ksl-volkhonka',
]);

const motionOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const norm = s => String(s || '').trim().toLowerCase().replace(/ё/g, 'е');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtNum = v => v == null ? '—' : Math.round(v).toLocaleString('ru-RU');
const fmtMln = hp => hp == null ? '—' : (hp * 54 / 1000).toFixed(1).replace('.', ',') + ' млн';

function humanizeText(raw) {
  let s = String(raw || '');
  s = s.replace(/АИП\s*2026–2031/g, 'городская программа строительства 2026–2031');
  s = s.replace(/АИП/g, 'городская программа строительства');
  s = s.replace(/ППТ/g, 'проект планировки');
  s = s.replace(/ТПУ/g, 'пересадочный узел');
  s = s.replace(/ВСМ-1/g, 'высокоскоростная дорога Москва — Петербург');
  s = s.replace(/\bРАЛ\b/g, 'Рублёво-Архангельская линия');
  s = s.replace(/\bКСЛ\b/g, 'жёлтая линия');
  s = s.replace(/\bАПЛ\b/g, 'синяя линия');
  s = s.replace(/\bКРЛ\b/g, 'оранжевая линия');
  s = s.replace(/\bТКЛ\b/g, 'фиолетовая линия');
  s = s.replace(/\bЛДЛ\b/g, 'салатовая линия');
  s = s.replace(/\bСТЛ\b/g, 'серая линия');
  s = s.replace(/\bФЛ\b/g, 'голубая линия');
  s = s.replace(/\bСЛ\b/g, 'красная линия');
  s = s.replace(/\bБКЛ\b/g, 'Большая кольцевая');
  s = s.replace(/\s*\(\d+\)/g, '');
  return s;
}

function humanLineTitle(st) {
  if (st.line && HUMAN_FUTURE_LINES[st.line]) return HUMAN_FUTURE_LINES[st.line];
  const parents = st.parentLines || [];
  if (parents.includes('Калининская') && parents.includes('Солнцевская')) {
    return 'Жёлтая линия (соединение центра)';
  }
  if (parents.length) {
    return parents.map(p => HUMAN_LINE_NAMES[p] || p).join(' · ');
  }
  const ln = st.line ? state.lineById.get(st.line) : null;
  return ln ? ln.name : 'Новая линия метро';
}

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
  filter: 'all', // 'all' | 'building' | 'mcd'
  showPrices: false,
  selectedId: null,
  selectedDistrictSlug: null,
  hoveredId: null,
  hoveredGroup: null,
  stationById: new Map(),
  lineById: new Map(),
};

function isStationVisible(st) {
  if (state.filter === 'building') return st.status === 'building';
  if (state.filter === 'mcd') return st.kind === 'mcd';
  return true;
}

function isLineVisible(ln) {
  if (state.filter === 'mcd') return false;
  if (state.filter === 'building') return ln.status === 'building';
  return true;
}

function activeHighlightSet() {
  if (state.hoveredId) {
    const st = state.stationById.get(state.hoveredId);
    if (st) return { parents: new Set(st.parentLines || []), group: st.group || null };
  }
  if (state.hoveredGroup) {
    const ln = state.data.lines.find(l => l.group === state.hoveredGroup);
    return { parents: new Set(ln?.parentLines || []), group: state.hoveredGroup };
  }
  if (state.selectedId) {
    const st = state.stationById.get(state.selectedId);
    if (st) return { parents: new Set(st.parentLines || []), group: st.group || null };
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

function districtStyle(feature) {
  const slug = feature.properties.slug;
  const zoom = state.map ? state.map.getZoom() : 11;
  const isClose = zoom >= 14;
  const isMid = zoom >= 12.8;
  const isSel = state.selectedDistrictSlug && slug === state.selectedDistrictSlug;

  if (!state.showPrices) {
    return {
      color: isSel ? '#FFD86B' : '#2b416a',
      weight: isSel ? 2.4 : 0.65,
      opacity: isSel ? 0.96 : 0.30,
      fillOpacity: 0,
    };
  }

  const hp = state.cmpMap[slug]?.hp;
  return {
    color: isSel ? '#FFD86B' : '#1b2c4e',
    weight: isSel ? 2.4 : 0.7,
    opacity: isSel ? 0.96 : 0.42,
    fillColor: priceColor(hp),
    fillOpacity: isClose ? (isSel ? 0.14 : 0.05) : isMid ? (isSel ? 0.24 : 0.15) : (isSel ? 0.36 : 0.26),
  };
}

function updateLegend() {
  const el = document.getElementById('ft-legend');
  if (!el) return;
  const pricesHtml = state.showPrices
    ? `<span class="ft-leg-sep" aria-hidden="true"></span>` +
      PRICE_BANDS.map(([, lbl, c]) => `<span><i class="ft-leg-sw" style="background:${c};opacity:.8"></i>${lbl}</span>`).join('')
    : '';
  el.innerHTML =
    `<span><i class="ft-leg-dot is-build"></i>Строят сейчас (2027–2030)</span>` +
    `<span><i class="ft-leg-dot is-plan"></i>Проект и планы (2030–2035)</span>` +
    `<span><i class="ft-leg-sq"></i>МЦД</span>` +
    pricesHtml;
}

function renderSuburbLabels(occupied = []) {
  state.suburbLayer.clearLayers();
  const zoom = state.map.getZoom();
  if (zoom > 12.2 || !state.data.context?.suburbLabels) return;
  for (const s of state.data.context.suburbLabels) {
    const px = state.map.latLngToContainerPoint([s.lat, s.lon]);
    const w = s.n.length * 8 + 14;
    const h = 16;
    const rect = L.bounds([px.x - w / 2 - 4, px.y - h / 2 - 4], [px.x + w / 2 + 4, px.y + h / 2 + 4]);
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
  if (!state.data.existingLines) return;
  const hi = activeHighlightSet();
  const isMcdMode = state.filter === 'mcd';
  const renderer = state._exRenderer;

  // Draw background calm lines first, highlighted real-color lines on top
  const ordered = [...state.data.existingLines].sort((a, b) => {
    const ah = (hi && hi.parents.has(a.name)) || (isMcdMode && a.kind === 'mcd') ? 1 : 0;
    const bh = (hi && hi.parents.has(b.name)) || (isMcdMode && b.kind === 'mcd') ? 1 : 0;
    return ah - bh;
  });

  for (const ln of ordered) {
    const isMcd = ln.kind === 'mcd';
    const isParentHi = Boolean(hi && hi.parents.has(ln.name));
    const isMcdHi = isMcdMode && isMcd;

    let color;
    let weight;
    let opacity;
    let dashArray;
    let casingOpacity = 0;

    if (isParentHi) {
      color = ln.color;
      weight = isMcd ? 3.2 : 3.6;
      opacity = 0.94;
      dashArray = isMcd ? '7 4' : undefined;
      casingOpacity = 0.85;
    } else if (isMcdHi) {
      color = ln.color;
      weight = 2.8;
      opacity = 0.78;
      dashArray = undefined;
      casingOpacity = 0.55;
    } else if (hi) {
      color = isMcd ? '#506694' : '#6079ad';
      weight = isMcd ? 1.0 : 1.5;
      opacity = isMcd ? 0.08 : 0.10;
      dashArray = isMcd ? '4 4' : undefined;
    } else if (isMcdMode) {
      color = '#6079ad';
      weight = 1.4;
      opacity = 0.14;
      dashArray = undefined;
    } else {
      color = isMcd ? '#506694' : '#6079ad';
      weight = isMcd ? 1.2 : 1.8;
      opacity = isMcd ? 0.16 : 0.34;
      dashArray = isMcd ? '4 4' : undefined;
    }

    for (const pts of ln.paths) {
      if (casingOpacity > 0) {
        L.polyline(pts, {
          pane: 'ft-existing',
          renderer,
          color: '#060c1f',
          weight: weight + 2.6,
          opacity: casingOpacity,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(state.existingLayer);
      }
      L.polyline(pts, {
        pane: 'ft-existing',
        renderer,
        color,
        weight,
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
    if (!isLineVisible(ln)) continue;
    const isHot = Boolean(hi && hi.group && ln.group === hi.group);
    const isDim = Boolean(hi && hi.group && ln.group !== hi.group);
    const isBuilding = ln.status === 'building';

    const baseW = isBuilding ? 4.4 : 3.2;
    const dashArray = isBuilding ? undefined : '7 5';
    const strokeW = isHot ? baseW + 0.9 : isDim ? baseW * 0.72 : baseW;
    const opacity = isDim ? 0.22 : isBuilding ? 0.98 : 0.88;

    L.polyline(ln.path, {
      pane: 'ft-lines',
      color: '#060c1f',
      weight: strokeW + (isHot ? 4.0 : 2.8),
      opacity: isDim ? 0.14 : 0.88,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(state.lineLayer);

    const line = L.polyline(ln.path, {
      pane: 'ft-lines',
      color: ln.color,
      weight: strokeW,
      opacity,
      dashArray,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: true,
    }).addTo(state.lineLayer);

    line.on('mouseover', () => {
      if (!window.matchMedia('(hover: hover)').matches) return;
      state.hoveredGroup = ln.group;
      renderExistingLines();
      const title = HUMAN_FUTURE_LINES[ln.id] || ln.name;
      const stLbl = STATUS_META[ln.status]?.label || 'План';
      showHoverPill(`<strong>${esc(title)}</strong><span>${ln.year} · ${esc(stLbl)}</span>`);
    });
    line.on('mouseout', () => {
      state.hoveredGroup = null;
      renderExistingLines();
      hideHoverPill();
    });
    line.on('click', e => {
      L.DomEvent.stopPropagation(e);
      const firstSt = state.data.stations.find(s => s.line === ln.id) || state.data.stations.find(s => s.group === ln.group);
      if (firstSt) selectStation(firstSt.id, true);
    });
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
  const hi = activeHighlightSet();
  const isMcdMode = state.filter === 'mcd';
  const showMcdPills = isMcdMode || zoom >= 12.2;

  const visibleStations = [];

  for (const st of state.data.stations) {
    const isSel = st.id === state.selectedId;
    if (!isSel && !isStationVisible(st)) continue;
    visibleStations.push(st);

    const color = stationColor(st);
    const isMcd = st.kind === 'mcd';
    const isDim = Boolean(!isSel && hi && hi.group && st.group !== hi.group);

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
      if (showMcdPills || isSel) {
        const badgeText = st.mcdBadge || 'D';
        const w = Math.max(26, badgeText.length * 6.6 + 10);
        const pill = document.createElement('span');
        pill.className = 'ft-mcd-marker' + (isSel ? ' is-sel' : isDim ? ' is-dim' : '');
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
      } else {
        const sq = document.createElement('span');
        sq.className = 'ft-mcd-sq' + (isDim ? ' is-dim' : '');
        sq.style.background = color;
        marker = L.marker([st.lat, st.lon], {
          pane: 'ft-markers',
          title: `${st.name} (МЦД ${st.mcdBadge || ''}, ${st.year})`,
          icon: L.divIcon({
            className: '',
            html: sq,
            iconSize: [14, 14],
            iconAnchor: [7, 7],
          }),
        });
      }
    } else if (st.status === 'building') {
      marker = L.circleMarker([st.lat, st.lon], {
        pane: 'ft-markers',
        radius: isSel ? 8.5 : 6,
        color: isSel ? '#FFFFFF' : '#060c1f',
        weight: isSel ? 2.6 : 1.9,
        fillColor: color,
        fillOpacity: isDim ? 0.30 : 1,
        opacity: isDim ? 0.35 : 1,
      });
    } else {
      // 'design' or 'plan' — crisp hollow ring
      marker = L.circleMarker([st.lat, st.lon], {
        pane: 'ft-markers',
        radius: isSel ? 8.2 : 5.5,
        color: isSel ? '#FFFFFF' : color,
        weight: isSel ? 2.6 : 2.3,
        fillColor: '#0A1429',
        fillOpacity: isDim ? 0.30 : 0.96,
        opacity: isDim ? 0.35 : 0.95,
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
      const kindLbl = isMcd ? `МЦД ${st.mcdBadge}` : STATUS_META[st.status].label;
      showHoverPill(`<strong>${esc(st.name)}</strong><span>${st.year} · ${esc(kindLbl)}</span>`);
    });
    marker.on('mouseout', () => {
      state.hoveredId = null;
      renderExistingLines();
      hideHoverPill();
    });
    marker.addTo(state.markerLayer);

    if (bounds.contains([st.lat, st.lon])) {
      const isFlagship = FLAGSHIP_LABELS.has(st.id);
      const showAtOverview = isMcdMode ? isMcd : (isFlagship && (!hi || !hi.group || st.group === hi.group));
      if (isSel || zoom >= 12.2 || showAtOverview) {
        const prio = isSel ? 100 : isMcdMode && isMcd ? 90 : isFlagship ? 80 : st.firstMetro ? 60 : 35;
        labelCandidates.push({ st, prio, isSel, isMcd });
      }
    }
  }

  // Reserve every visible station's dot/pill box first so labels never cover another station's badge
  const markerBoxes = [];
  for (const st of visibleStations) {
    const mpx = state.map.latLngToContainerPoint([st.lat, st.lon]);
    const isMcd = st.kind === 'mcd';
    const hw = isMcd && (showMcdPills || st.id === state.selectedId)
      ? Math.max(16, (st.mcdBadge || 'D').length * 3.8 + 7)
      : 9;
    const hh = isMcd && (showMcdPills || st.id === state.selectedId) ? 10 : 9;
    const box = L.bounds([mpx.x - hw, mpx.y - hh], [mpx.x + hw, mpx.y + hh]);
    markerBoxes.push({ id: st.id, box });
  }

  const labelOccupied = [...occupied];
  labelCandidates.sort((a, b) => b.prio - a.prio);
  for (const cand of labelCandidates) {
    const { st, isSel, isMcd } = cand;
    const shortName = st.name.replace(' (Кольцевая)', '');
    const px = state.map.latLngToContainerPoint([st.lat, st.lon]);
    const showYear = isSel || zoom >= 12.8 || isMcdMode;
    const labelText = showYear ? `${shortName} · ${st.year}` : shortName;
    const w = Math.min(220, labelText.length * 6.5 + 18);
    const h = 19;
    const isPill = isMcd && (showMcdPills || isSel);
    const halfMarkerW = isPill ? Math.max(16, (st.mcdBadge || 'D').length * 3.8 + 8) : 10;
    const yOff = isSel ? 23 : isPill ? 20 : 16;

    // Try 4 clean anchor positions around the station so nearby labels & badges never collide
    const slots = isSel
      ? [{ ax: w / 2, ay: yOff + h / 2, cx: px.x, cy: px.y - yOff }]
      : [
          { ax: w / 2, ay: yOff + h / 2, cx: px.x, cy: px.y - yOff }, // above
          { ax: -halfMarkerW - 6, ay: h / 2, cx: px.x + halfMarkerW + 6 + w / 2, cy: px.y }, // right
          { ax: w + halfMarkerW + 6, ay: h / 2, cx: px.x - halfMarkerW - 6 - w / 2, cy: px.y }, // left
          { ax: w / 2, ay: -yOff + h / 2 + 4, cx: px.x, cy: px.y + yOff }, // below
        ];

    let chosen = null;
    for (const s of slots) {
      const rect = L.bounds(
        [s.cx - w / 2 - 4, s.cy - h / 2 - 4],
        [s.cx + w / 2 + 4, s.cy + h / 2 + 4]
      );
      if (!isSel) {
        if (rect.min.x < 8 || rect.max.x > size.x - 8 || rect.min.y < 10 || rect.max.y > size.y - 8) continue;
        if (rect.intersects(L.bounds([size.x - 62, 0], [size.x, 190]))) continue;
        if (rect.intersects(L.bounds([0, 0], [210, 46]))) continue;
        if (labelOccupied.some(o => o.intersects(rect))) continue;
        if (markerBoxes.some(m => m.id !== st.id && m.box.intersects(rect))) continue;
      }
      chosen = { slot: s, rect };
      break;
    }
    if (!chosen) continue;
    labelOccupied.push(chosen.rect);
    const el = document.createElement('span');
    el.className = 'ft-st-lbl' + (isSel ? ' is-sel' : isMcd ? ' is-mcd' : '');
    el.innerHTML = `${esc(shortName)}${showYear ? ` <small>${st.year}</small>` : ''}`;
    L.marker([st.lat, st.lon], {
      pane: 'ft-labels',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: '', html: el, iconSize: [w, h], iconAnchor: [chosen.slot.ax, chosen.slot.ay] }),
    }).addTo(state.labelLayer);
  }

  // Reserve space for both placed labels and visible dots/badges before drawing suburb names
  const suburbOccupied = [...labelOccupied, ...markerBoxes.map(m => m.box)];
  renderSuburbLabels(suburbOccupied);
}

function redrawAll() {
  if (!state.map) return;
  if (state.districtLayer) state.districtLayer.setStyle(districtStyle);
  renderExistingLines();
  renderLines();
  renderWalkRings();
  renderMarkersAndLabels();
  updateLegend();

  document.querySelectorAll('#ft-filter button[data-f]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.f === state.filter));
  });
  const chk = document.getElementById('ft-prices-chk');
  if (chk) chk.checked = state.showPrices;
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
  card.innerHTML = `
    <div class="ft-card-intro">
      <p>Нажмите на любую цветную точку на карте — покажем 10–15 минут пешком по улицам и цены жилья рядом.</p>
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
  const lineTitle = humanLineTitle(st);
  const stMeta = STATUS_META[st.status] || STATUS_META.building;
  const color = stationColor(st);
  const d = st.district ? state.cmpMap[st.district] : null;
  const isMcd = st.kind === 'mcd';
  const houseUrl = `house-map.html#p=${st.lat.toFixed(6)},${st.lon.toFixed(6)}&address=${encodeURIComponent('Будущая ст. ' + st.name)}`;

  const statsHtml = d
    ? `<div class="ft-stats">
        <div class="ft-stat"><div class="l">Цена жилья рядом</div><div class="v is-gold">~${fmtNum(d.hp)} тыс./м²</div><div class="s">двушка 54 м² ≈ ${fmtMln(d.hp)}</div></div>
        <div class="ft-stat"><div class="l">Экономия в пути</div><div class="v is-good">${st.saveMin ? `−${st.saveMin} мин` : 'новый хаб'}</div><div class="s">сейчас до центра ~${d.tc} мин</div></div>
      </div>`
    : `<div class="ft-stats">
        <div class="ft-stat"><div class="l">Где находится</div><div class="v" style="font-size:15.5px">${esc(st.areaLabel || 'За МКАД')}</div><div class="s">ориентир: ${esc(st.street)}</div></div>
        <div class="ft-stat"><div class="l">Экономия в пути</div><div class="v is-good">${st.saveMin ? `−${st.saveMin} мин` : 'быстрая связь'}</div><div class="s">оценка после запуска</div></div>
      </div>`;

  const trList = (st.transfers || []).map(humanizeText);
  const trHtml = trList.length
    ? `<div class="ft-card-transfers"><b>Пересадки:</b> ${trList.map(esc).join(' · ')}</div>`
    : '';

  const statusLine = `${stMeta.label} · ${st.year} · ${isMcd ? `МЦД ${st.mcdBadge}` : lineTitle}`;

  card.innerHTML = `
    <div class="ft-card-head">
      <div class="ft-card-title">
        ${isMcd
          ? `<span class="ft-leg-mcd" style="background:${color};color:${mcdTextFg(color)}">${esc(st.mcdBadge)}</span>`
          : `<i class="ft-line-dot" style="background:${color}"></i>`}
        <h2>${esc(st.name)}</h2>
      </div>
      <div class="ft-card-meta">${esc(statusLine)}</div>
    </div>
    <p class="ft-card-impact">${esc(humanizeText(st.impact))}</p>
    ${trHtml}
    ${statsHtml}
    <div class="ft-card-actions">
      ${st.district ? `<a class="ft-btn-primary" href="rayon/${encodeURIComponent(st.district)}/">О районе →</a>` : ''}
      <a class="${st.district ? 'ft-btn-sec' : 'ft-btn-primary'}" href="${houseUrl}">Дома рядом →</a>
    </div>
    <div class="ft-card-subactions">
      ${st.district ? `<button type="button" class="cmp-toggle ft-link-btn" data-compare="${esc(st.district)}" data-compare-label="short">⇄ Сравнить</button>` : ''}
      <button type="button" class="ft-link-btn" id="ft-share-btn">Поделиться</button>
    </div>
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
      shareBtn.textContent = ok ? '✓ Ссылка скопирована' : 'Ссылка обновлена';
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
    ? `<div class="ft-quick-chips">${nearSt.map(s => `<button type="button" data-pick="${s.id}"><i style="background:${stationColor(s)}"></i>${esc(s.name)} · ${s.year}</button>`).join('')}</div>`
    : `<p class="ft-card-note">В этом районе новых станций до 2035 года не запланировано — посмотрите соседей или вкладку «До моей станции».</p>`;
  card.innerHTML = `
    <div class="ft-card-head">
      <div class="ft-card-title"><h2>${esc(d.n)}</h2></div>
      <div class="ft-card-meta">${esc(d.o)} · ${d.rk}-е место из 125</div>
    </div>
    <div class="ft-stats">
      <div class="ft-stat"><div class="l">Цена жилья рядом</div><div class="v is-gold">~${fmtNum(d.hp)} тыс./м²</div><div class="s">двушка 54 м² ≈ ${fmtMln(d.hp)}</div></div>
      <div class="ft-stat"><div class="l">До центра сейчас</div><div class="v">${d.tc} мин</div><div class="s">пешком до станции ${d.wk} мин</div></div>
    </div>
    ${chips}
    <div class="ft-card-actions">
      <a class="ft-btn-primary" href="rayon/${encodeURIComponent(slug)}/">О районе →</a>
    </div>
    <div class="ft-card-subactions">
      <button type="button" class="cmp-toggle ft-link-btn" data-compare="${esc(slug)}" data-compare-label="short">⇄ Сравнить</button>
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

  // Automatically reveal the right filter view if the user searches/clicks a station hidden by the active filter
  if (!isStationVisible(st)) state.filter = 'all';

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
      { slug: 'biryulevo-zapadnoe', stId: 'bir-biryulevo', tag: 'Строят · 2029', isAlt: false, desc: 'Первое метро в самом доступном районе старой Москвы' },
      { slug: 'biryulevo-vostochnoe', stId: 'bir-lipetskaya', tag: 'Строят · 3 ст.', isAlt: false, desc: 'Каспийская, Липецкая, Лебедянская (2029) — выход к Большому кольцу и МЦК' },
      { slug: 'vostochnyy', stId: 'apl-vostochnyy', tag: 'План · 2033', isAlt: true, desc: 'Продление синей линии через Гольяново (сейчас 77 мин пешком до метро)' },
      { slug: 'kurkino', stId: 'tkl-kurkino', tag: 'План · 2033', isAlt: true, desc: 'Продление фиолетовой линии в Химки и Куркино (сейчас 53 мин до метро)' },
      { slug: 'yaroslavskiy', stId: 'sl-mgsu', tag: 'Проект · 2032', isAlt: true, desc: 'Станции МГСУ и Холмогорская на красной линии (сейчас 41 мин до метро; ППТ утверждён в мае 2026)' },
      { slug: 'golyanovo', stId: 'apl-golyanovo', tag: 'Строят · 2028', isAlt: false, desc: 'Первое метро внутри Гольянова для 164 тыс. жителей' },
      { slug: 'mozhayskiy', stId: 'fl-vereyskaya', tag: 'Проект · 2031', isAlt: true, desc: 'Верейская, Сколковское шоссе, Марфино и Сколково (проект утверждён в июне 2026)' },
      { slug: 'pechatniki', stId: 'bir-kuryanovo', tag: 'Строят · 2 ст.', isAlt: false, desc: 'Курьяново (2028) и Южный порт (2029–2030, стройка с июня 2026) на салатовой линии' },
      { slug: 'strogino', stId: 'ral-strogino', tag: 'Строят · 2027', isAlt: false, desc: 'Вторая ветка в район: прямой путь до Москва-Сити за ~16 мин' },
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
            <a href="rayon/${encodeURIComponent(r.slug)}/">О районе →</a>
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
  document.querySelectorAll('#ft-filter button[data-f]').forEach(btn => {
    btn.onclick = () => {
      const next = btn.dataset.f;
      state.filter = next;
      if (state.selectedId) {
        const st = state.stationById.get(state.selectedId);
        if (st && !isStationVisible(st)) {
          state.selectedId = null;
          state.selectedDistrictSlug = null;
        }
      }
      redrawAll();
      if (!state.selectedId && !state.selectedDistrictSlug) renderCardIntro();
    };
  });

  const pricesChk = document.getElementById('ft-prices-chk');
  if (pricesChk) {
    pricesChk.addEventListener('change', () => {
      state.showPrices = pricesChk.checked;
      redrawAll();
    });
  }

  const inp = document.getElementById('ft-search');
  const sug = document.getElementById('ft-suggest');
  if (inp && sug) {
    const draw = () => {
      const q = norm(inp.value);
      if (!q) { sug.hidden = true; sug.replaceChildren(); return; }
      const stHits = state.data.stations.filter(s => {
        const hay = norm([
          s.name,
          ...(s.aliases || []),
          ...(s.parentLines || []),
          humanLineTitle(s),
          s.street || '',
          s.areaLabel || '',
        ].join(' '));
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
          return `<button type="button" data-st="${s.id}"><i class="${s.kind === 'mcd' ? 'is-mcd' : ''}" style="background:${c}"></i><span>${esc(s.name)}${esc(aliasNote)}</span><small>${s.year} · ${s.kind === 'mcd' ? `МЦД ${esc(s.mcdBadge)}` : 'метро'}</small></button>`;
        }).join('') +
        dHits.map(([slug, d]) =>
          `<button type="button" data-dist="${slug}"><i style="background:#5a72ad"></i><span>${esc(d.n)}</span><small>${esc(d.o)} · ~${d.hp} тыс./м²</small></button>`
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
    redrawAll();
    renderCardIntro();
    const pad = window.innerWidth < 640 ? [6, 6] : [20, 20];
    if (motionOk()) map.flyToBounds(DEFAULT_BOUNDS, { padding: pad, duration: 0.55 });
    else map.fitBounds(DEFAULT_BOUNDS, { padding: pad, animate: false });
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
    fetch('assets/future-transport-data.json?v=20261227').then(r => { if (!r.ok) throw new Error('ft-data'); return r.json(); }),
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
    minZoom: 9.5,
    maxZoom: 17,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
  });
  state.map = map;

  // Set initial bounds BEFORE adding any Canvas layers so Leaflet Canvas._bounds exists
  const initPad = window.innerWidth < 640 ? [6, 6] : [20, 20];
  map.fitBounds(DEFAULT_BOUNDS, { padding: initPad, animate: false });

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
      style: { fillColor: '#122235', fillOpacity: 0.86, color: '#3f5775', weight: 0.9, opacity: 0.55 },
    }).addTo(map);
  }
  if (ftData.context?.roads) {
    L.polyline(ftData.context.roads.map(r => r.c.map(([lon, lat]) => [lat, lon])), {
      pane: 'ft-context',
      renderer: ctxRenderer,
      interactive: false,
      color: '#8f7b58',
      weight: 1.15,
      opacity: 0.20,
    }).addTo(map);
  }

  // 2. Shared MskAtlas vector street base
  mountBase(map, { parkInteractive: false }).catch(() => {});

  // 3. 125 district polygons (borders only by default; price fill when toggled ON)
  state.districtLayer = L.geoJSON(layersData.districts, {
    pane: 'ft-districts',
    style: districtStyle,
    onEachFeature: (feature, layer) => {
      const slug = feature.properties.slug;
      layer.on('mouseover', () => {
        if (!window.matchMedia('(hover: hover)').matches) return;
        const d = state.cmpMap[slug];
        if (!d) return;
        showHoverPill(`<strong>${esc(d.n)}</strong><span>${esc(d.o)}</span><b>~${fmtNum(d.hp)} тыс./м²</b>`);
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
        card.innerHTML = `<p class="ft-card-note">Не удалось загрузить карту будущего метро. Обновите страницу или перейдите на вкладку «До моей станции».</p>`;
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
