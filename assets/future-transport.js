// Interactive Future Metro & MCD 2027-2035 map on MskAtlas vector street base.
import { mountBase } from './atlas-base.js?v=20261205b';

const STATUS_META = {
  opened: { label: 'Открыто (2026)', cls: 'is-first' },
  building: { label: 'Строится', cls: 'is-building' },
  design: { label: 'Проектируется', cls: 'is-design' },
  plan: { label: 'Перспектива', cls: 'is-plan' },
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
  { id: 'apl-golyanovo', label: 'Гольяново · ~377к/м²', color: '#3B9EFF' },
  { id: 'bir-lipetskaya', label: 'Липецкая · ~361к/м²', color: '#E84A7F' },
  { id: 'ral-serebryanyy-bor', label: 'Серебряный Бор · 2027', color: '#9FB0C8' },
  { id: 'kl-dostoevskaya', label: 'Достоевская · 2030', color: '#C87A4B' },
];

const LINE_GROUPS = [
  { key: 'all', label: 'Все', color: '#FFD86B' },
  { key: 'ral', label: 'РАЛ 2027', color: '#9FB0C8' },
  { key: 'bir', label: 'Бирюлёвская 2028–29', color: '#E84A7F' },
  { key: 'tr', label: 'Троицкая 2029–30', color: '#2AD39B' },
  { key: 'apl', label: 'Гольяново 2028', color: '#3B9EFF' },
  { key: 'ldl', label: 'Южный порт 2030', color: '#BED12C' },
  { key: 'kl', label: 'Достоевская 2030', color: '#C87A4B' },
  { key: 'vsm', label: 'МЦД / ВСМ', color: '#FFD86B' },
  { key: 'sl', label: 'СЛ 2035', color: '#F04E45' },
];

const DEFAULT_BOUNDS = [[55.465, 37.24], [55.90, 37.86]];
const MAX_BOUNDS = [[55.34, 37.02], [56.10, 38.12]];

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
  lineLayer: null,
  markerLayer: null,
  labelLayer: null,
  walkLayer: null,
  hoverPill: null,
  horizon: 2030,
  showMetro: true,
  showVsm: true,
  showPlan: false,
  underlay: 'impact', // 'impact' | 'prices' | 'streets'
  lineGroup: 'all',
  selectedId: null,
  selectedDistrictSlug: null,
  districtImpactMap: new Map(), // slug -> 'first' | 'upgrade'
};

function isStationVisible(st) {
  if (st.kind === 'metro' && !state.showMetro) return false;
  if (st.kind === 'mcd_vsm' && !state.showVsm) return false;
  if (st.status === 'plan' && !state.showPlan && state.horizon < 2035) return false;
  if (st.year > state.horizon) return false;
  if (state.lineGroup !== 'all') {
    const ln = state.lineById.get(st.line);
    if (ln && ln.group !== state.lineGroup) return false;
  }
  return true;
}

function isStationHardFiltered(st) {
  if (st.kind === 'metro' && !state.showMetro) return true;
  if (st.kind === 'mcd_vsm' && !state.showVsm) return true;
  if (st.status === 'plan' && !state.showPlan && state.horizon < 2035) return true;
  return false;
}

function isLineHardFiltered(ln) {
  if (ln.status === 'opened') return !state.showMetro;
  if (ln.kind === 'metro' && !state.showMetro) return true;
  if (ln.kind === 'mcd_vsm' && !state.showVsm) return true;
  if (ln.status === 'plan' && !state.showPlan && state.horizon < 2035) return true;
  return false;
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
      color: isSel ? '#FFD86B' : '#536c9e',
      weight: isSel ? 2.4 : 0.85,
      opacity: isSel ? 0.95 : 0.35,
      fillOpacity: 0,
    };
  }

  if (state.underlay === 'prices') {
    const hp = state.cmpMap[slug]?.hp;
    return {
      color: isSel ? '#FFD86B' : '#1f3358',
      weight: isSel ? 2.6 : 0.85,
      opacity: isSel ? 0.98 : 0.55,
      fillColor: priceColor(hp),
      fillOpacity: isClose ? (isSel ? 0.14 : 0.05) : isMid ? (isSel ? 0.24 : 0.14) : (isSel ? 0.42 : 0.32),
    };
  }

  // Default: 'impact'
  const imp = state.districtImpactMap.get(slug);
  if (imp === 'first') {
    return {
      color: isSel ? '#FFD86B' : '#2AD39B',
      weight: isSel ? 2.6 : 1.55,
      opacity: isSel ? 0.98 : 0.82,
      fillColor: '#2AD39B',
      fillOpacity: isClose ? 0.08 : isMid ? 0.18 : 0.30,
    };
  }
  if (imp === 'upgrade') {
    return {
      color: isSel ? '#FFD86B' : '#FFD86B',
      weight: isSel ? 2.4 : 1.05,
      opacity: isSel ? 0.96 : 0.48,
      fillColor: '#FFD86B',
      fillOpacity: isClose ? 0.04 : isMid ? 0.09 : 0.16,
    };
  }
  return {
    color: isSel ? '#FFD86B' : '#2b4269',
    weight: isSel ? 2.2 : 0.7,
    opacity: isSel ? 0.9 : 0.34,
    fillColor: '#132242',
    fillOpacity: isClose ? 0 : 0.06,
  };
}

function updateLegend() {
  const el = document.getElementById('ft-legend');
  if (!el) return;
  let extra = '';
  if (state.underlay === 'impact') {
    extra = `<span><i class="ft-leg-sw" style="background:rgba(42,211,155,.45);border:1px solid #2AD39B"></i>Первое метро</span><span><i class="ft-leg-sw" style="background:rgba(255,216,107,.28);border:1px solid #FFD86B"></i>Новая линия / ТПУ</span>`;
  } else if (state.underlay === 'prices') {
    extra = PRICE_BANDS.map(([, lbl, c]) => `<span><i class="ft-leg-sw" style="background:${c};opacity:.78"></i>${lbl}</span>`).join('');
  }
  el.innerHTML =
    `<span><i class="ft-leg-line"></i>Строится</span>` +
    `<span><i class="ft-leg-line is-design"></i>Проектируется</span>` +
    `<span><i class="ft-leg-line is-plan"></i>Перспектива 2035</span>` +
    `<span><i class="ft-leg-line is-open"></i>Открыто 2026</span>` +
    `<span><i class="ft-leg-diamond"></i>ТПУ МЦД / ВСМ-1</span>` +
    extra;
}

function syncYearCounts() {
  const btns = document.querySelectorAll('#ft-years button[data-year]');
  btns.forEach(btn => {
    const y = Number(btn.dataset.year);
    const cnt = state.data.stations.filter(s => {
      if (s.kind === 'metro' && !state.showMetro) return false;
      if (s.kind === 'mcd_vsm' && !state.showVsm) return false;
      if (y < 2035 && s.status === 'plan') return false;
      return s.year <= y;
    }).length;
    const sm = btn.querySelector('small');
    if (sm) sm.textContent = `${cnt} ст.`;
    btn.setAttribute('aria-pressed', String(y === state.horizon));
  });
  const noteEl = document.getElementById('ft-horizon-note');
  if (noteEl) {
    noteEl.textContent = state.horizon >= 2035
      ? 'включая перспективу 2031–2035'
      : state.horizon === 2027
        ? 'ближайшие пуски'
        : `подтверждённые планы до ${state.horizon}`;
  }
}

function renderLines() {
  state.lineLayer.clearLayers();
  for (const ln of state.data.lines) {
    if (isLineHardFiltered(ln)) continue;
    const beyondYear = ln.year > state.horizon;
    const otherGroup = state.lineGroup !== 'all' && ln.group !== state.lineGroup;
    const dim = beyondYear || otherGroup;
    const dashArray = ln.status === 'design' ? '9 6' : ln.status === 'plan' ? '3 7' : undefined;
    const haloWeight = ln.status === 'opened' ? 5.5 : dim ? 4.5 : 7.5;
    const strokeWeight = ln.status === 'opened' ? 2.8 : ln.kind === 'mcd_vsm' ? 2.8 : dim ? 2.4 : 4.2;

    L.polyline(ln.path, {
      pane: 'ft-lines',
      color: '#070D22',
      weight: haloWeight,
      opacity: dim ? 0.25 : 0.9,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(state.lineLayer);

    const line = L.polyline(ln.path, {
      pane: 'ft-lines',
      color: ln.color,
      weight: strokeWeight,
      opacity: ln.status === 'opened' ? 0.65 : dim ? 0.2 : 0.98,
      dashArray,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: !dim && ln.status !== 'opened',
    }).addTo(state.lineLayer);

    if (ln.status !== 'opened' && !dim) {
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
    // 1 deg latitude ≈ 111,320 m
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
    const ln = state.lineById.get(st.line);
    const color = ln?.color || '#FFD86B';
    const vis = isStationVisible(st);
    const isSel = st.id === state.selectedId;
    const isHub = st.kind === 'mcd_vsm';

    if (isSel) {
      L.marker([st.lat, st.lon], {
        pane: 'ft-walk',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: 'ft-pulse-ring', iconSize: [34, 34], iconAnchor: [17, 17] }),
      }).addTo(state.markerLayer);
    }

    let marker;
    if (isHub) {
      const div = document.createElement('div');
      div.className = 'ft-marker-hub' + (isSel ? ' is-sel' : !vis ? ' is-dim' : '');
      marker = L.marker([st.lat, st.lon], {
        pane: 'ft-markers',
        title: `${st.name} (${st.year})`,
        icon: L.divIcon({
          className: '',
          html: div,
          iconSize: [isSel ? 17 : 14, isSel ? 17 : 14],
          iconAnchor: [isSel ? 8.5 : 7, isSel ? 8.5 : 7],
        }),
      });
    } else {
      marker = L.circleMarker([st.lat, st.lon], {
        pane: 'ft-markers',
        radius: isSel ? 8.5 : vis ? (st.firstMetro ? 6.5 : 5.5) : 4,
        color: isSel ? '#FFFFFF' : '#070D22',
        weight: isSel ? 2.6 : 1.9,
        fillColor: color,
        fillOpacity: vis || isSel ? 1 : 0.25,
        opacity: vis || isSel ? 1 : 0.35,
      });
    }

    marker.on('click', e => {
      L.DomEvent.stopPropagation(e);
      selectStation(st.id, true);
    });
    marker.on('mouseover', () => {
      if (!window.matchMedia('(hover: hover)').matches) return;
      showHoverPill(`<strong>${esc(st.name)}</strong><span>${st.year} · ${esc(STATUS_META[st.status].label)}</span>`);
    });
    marker.on('mouseout', () => {
      hideHoverPill();
    });
    marker.addTo(state.markerLayer);

    if ((vis || isSel) && bounds.contains([st.lat, st.lon])) {
      const prio = isSel ? 100
        : (st.id === 'bir-biryulevo' || st.id === 'apl-golyanovo' || st.id === 'ral-novorizhskaya' || st.id === 'tr-troitsk' || st.id === 'kl-dostoevskaya' || st.id === 'sl-kholmogorskaya') ? 80
        : st.firstMetro ? 65
        : (st.id === 'ral-serebryanyy-bor' || st.id === 'bir-kuryanovo' || st.id === 'ldl-yuzhnyy-port' || st.id === 'hub-kryukovo') ? 55
        : 30;
      if (isSel || zoom >= 12.5 || prio >= 55) {
        labelCandidates.push({ st, prio, isSel, isHub });
      }
    }
  }

  labelCandidates.sort((a, b) => b.prio - a.prio);
  for (const cand of labelCandidates) {
    const { st, isSel, isHub } = cand;
    const shortName = st.name.replace(' (ТПУ / ВСМ-1)', '').replace(' (ТПУ D1+D4)', '').replace(' (ТПУ D2+D4)', '').replace(' (ВСМ-1)', '').replace(' (Кольцевая)', '');
    const px = state.map.latLngToContainerPoint([st.lat, st.lon]);
    const labelText = isSel ? `${shortName} · ${st.year}` : shortName;
    const w = Math.min(200, labelText.length * 6.8 + 18);
    const h = 20;
    const yOff = isSel ? 22 : 16;
    const rect = L.bounds([px.x - w / 2, px.y - yOff - h / 2], [px.x + w / 2, px.y - yOff + h / 2]);

    // Avoid top-right controls and edge clipping (except selected station)
    if (!isSel) {
      if (px.x < 18 || px.x > size.x - 18 || px.y < 36 || px.y > size.y - 16) continue;
      if (rect.intersects(L.bounds([size.x - 62, 0], [size.x, 190]))) continue;
      if (rect.intersects(L.bounds([0, 0], [210, 48]))) continue;
      if (occupied.some(o => o.intersects(rect))) continue;
    }
    occupied.push(rect);
    const el = document.createElement('span');
    el.className = 'ft-st-lbl' + (isSel ? ' is-sel' : st.firstMetro ? ' is-first' : '');
    el.innerHTML = `${esc(shortName)}${isSel || zoom >= 13 || isHub ? ` <small>${st.year}</small>` : ''}`;
    L.marker([st.lat, st.lon], {
      pane: 'ft-labels',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: '', html: el, iconSize: [w, h], iconAnchor: [w / 2, yOff + h / 2] }),
    }).addTo(state.labelLayer);
  }
}

function redrawAll() {
  if (!state.map) return;
  computeDistrictImpact();
  if (state.districtLayer) state.districtLayer.setStyle(districtStyle);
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
  const btnMetro = document.getElementById('ft-tog-metro');
  const btnVsm = document.getElementById('ft-tog-vsm');
  const btnPlan = document.getElementById('ft-tog-plan');
  if (btnMetro) btnMetro.setAttribute('aria-pressed', String(state.showMetro));
  if (btnVsm) btnVsm.setAttribute('aria-pressed', String(state.showVsm));
  if (btnPlan) btnPlan.setAttribute('aria-pressed', String(state.showPlan || state.horizon >= 2035));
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
  const totalShown = state.data.stations.filter(isStationVisible).length;
  const firstCount = state.data.stations.filter(s => isStationVisible(s) && s.firstMetro).length;
  card.innerHTML = `
    <div class="ft-card-intro">
      <h2>Нажмите на будущую станцию</h2>
      <p>На карте показаны <b>${totalShown}</b> станций и ТПУ до ${state.horizon} года (${firstCount} — впервые дадут пешее метро кварталам). При клике на улицах появятся круги 10 и 15 минут пешком и цены района.</p>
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
  const ln = state.lineById.get(st.line);
  const stMeta = STATUS_META[st.status] || STATUS_META.building;
  const d = st.district ? state.cmpMap[st.district] : null;
  const isHub = st.kind === 'mcd_vsm';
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

  card.innerHTML = `
    <div class="ft-badges">
      <span class="ft-badge is-year">${st.year} · план</span>
      <span class="ft-badge ${stMeta.cls}">${esc(stMeta.label)}</span>
      ${st.firstMetro ? '<span class="ft-badge is-first">Первое метро</span>' : ''}
    </div>
    <div class="ft-card-head">
      <div class="ft-card-title">
        <i class="ft-line-dot${isHub ? ' is-hub' : ''}" style="background:${ln?.color || '#FFD86B'}"></i>
        <h2>${esc(st.name)}</h2>
      </div>
      <div class="ft-card-sub">${esc(ln?.name || '')}${d ? ` · район <b>${esc(d.n)}</b> (${esc(d.o)})` : st.areaLabel ? ` · ${esc(st.areaLabel)}` : ''}</div>
      <div class="ft-card-sub">Ориентир: ${esc(st.street)}</div>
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
    <p class="ft-card-note">Круги на карте: 800 м (≈10 мин пешком) и 1,2 км (≈15 мин). Сроки — по планам стройкомплекса Москвы.</p>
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
  const nearSt = state.data.stations.filter(s => s.district === slug && !isStationHardFiltered(s));
  const chips = nearSt.length
    ? `<div class="ft-quick-chips">${nearSt.map(s => `<button type="button" data-pick="${s.id}"><i style="background:${state.lineById.get(s.line)?.color || '#FFD86B'}"></i>${esc(s.name)} (${s.year})</button>`).join('')}</div>`
    : `<p class="ft-card-note">В границах этого района новых станций в выбранном горизонте нет — проверьте соседние ветки или вкладку «До вашей станции».</p>`;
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
  if (st.status === 'plan') {
    state.showPlan = true;
    if (state.horizon < 2035) state.horizon = 2035;
  } else if (st.year > state.horizon) {
    state.horizon = st.year <= 2027 ? 2027 : st.year <= 2028 ? 2028 : st.year <= 2029 ? 2029 : st.year <= 2030 ? 2030 : 2035;
  }
  if (st.kind === 'metro' && !state.showMetro) state.showMetro = true;
  if (st.kind === 'mcd_vsm' && !state.showVsm) state.showVsm = true;
  if (state.lineGroup !== 'all') {
    const ln = state.lineById.get(st.line);
    if (ln && ln.group !== state.lineGroup) state.lineGroup = 'all';
  }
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
    const targetZoom = Math.max(state.map.getZoom(), 13.5);
    if (motionOk()) state.map.flyTo([st.lat, st.lon], targetZoom, { duration: 0.65, easeLinearity: 0.35 });
    else state.map.setView([st.lat, st.lon], targetZoom, { animate: false });
  }
}

function selectLineGroup(group) {
  state.lineGroup = group;
  if (group === 'sl') {
    state.showPlan = true;
    state.horizon = 2035;
  } else if (group === 'vsm') {
    state.showVsm = true;
  } else if (group !== 'all') {
    state.showMetro = true;
  }
  redrawAll();
  if (!state.map) return;
  if (group === 'all') {
    if (motionOk()) state.map.flyToBounds(DEFAULT_BOUNDS, { padding: [20, 20], duration: 0.55 });
    else state.map.fitBounds(DEFAULT_BOUNDS, { padding: [20, 20], animate: false });
    return;
  }
  const pts = [];
  for (const ln of state.data.lines) {
    if (ln.group === group) pts.push(...ln.path);
  }
  for (const st of state.data.stations) {
    const ln = state.lineById.get(st.line);
    if (ln && ln.group === group) pts.push([st.lat, st.lon]);
  }
  if (pts.length) {
    const b = L.latLngBounds(pts);
    if (motionOk()) state.map.flyToBounds(b, { padding: [46, 46], maxZoom: 13.5, duration: 0.6 });
    else state.map.fitBounds(b, { padding: [46, 46], maxZoom: 13.5, animate: false });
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
      { slug: 'biryulevo-zapadnoe', stId: 'bir-biryulevo', tag: 'Первое метро', isAlt: false, desc: 'Ст. «Бирюлёво» (2029) · самый доступный район старой Москвы' },
      { slug: 'biryulevo-vostochnoe', stId: 'bir-lipetskaya', tag: 'Первое метро · 3 ст.', isAlt: false, desc: 'Каспийская, Липецкая, Лебедянская (2029) — выход на БКЛ и МЦК' },
      { slug: 'golyanovo', stId: 'apl-golyanovo', tag: 'Первое метро', isAlt: false, desc: 'Ст. «Гольяново» (2028) · разгрузит «Щёлковскую» для 164 тыс. жителей' },
      { slug: 'yaroslavskiy', stId: 'sl-mgsu', tag: 'Перспектива 2033', isAlt: true, desc: 'МГСУ и Холмогорская (продление СЛ) — сейчас 41 мин до станции' },
      { slug: 'tsaritsyno', stId: 'bir-luganskaya', tag: 'Новая линия', isAlt: true, desc: 'Ст. «Луганская» (2029) · разгрузит узел «Царицыно»' },
      { slug: 'moskvoreche-saburovo', stId: 'bir-moskvoreche', tag: 'Новая линия', isAlt: true, desc: 'Ст. «Москворечье» (2029) · метро в жилой центр района у МИФИ' },
      { slug: 'pechatniki', stId: 'bir-kuryanovo', tag: '2 новые станции', isAlt: true, desc: 'Курьяново (2028) и Южный порт (2030) · редевелопмент набережных' },
      { slug: 'strogino', stId: 'ral-strogino', tag: 'Вторая ветка', isAlt: true, desc: 'Строгино РАЛ (2027) · прямой путь до Москва-Сити за ~16 мин' },
      { slug: 'kryukovo', stId: 'hub-kryukovo', tag: 'ВСМ-1 · 2028', isAlt: true, desc: 'Остановка высокоскоростных поездов ВСМ-1 в Зеленограде' },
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
            const c = state.lineById.get(s.line)?.color || '#FFD86B';
            const tag = s.kind === 'mcd_vsm' ? 'ТПУ' : s.status === 'plan' ? 'план' : s.status === 'design' ? 'проект' : '';
            return `<li><button type="button" data-fly="${s.id}"><i style="background:${c}"></i><span>${esc(s.name)}</span>${tag ? `<small>${tag}</small>` : ''}</button></li>`;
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
        if (state.horizon >= 2035) state.showPlan = true;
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

  const btnMetro = document.getElementById('ft-tog-metro');
  const btnVsm = document.getElementById('ft-tog-vsm');
  const btnPlan = document.getElementById('ft-tog-plan');
  if (btnMetro) btnMetro.onclick = () => { state.showMetro = !state.showMetro; redrawAll(); };
  if (btnVsm) btnVsm.onclick = () => { state.showVsm = !state.showVsm; redrawAll(); };
  if (btnPlan) btnPlan.onclick = () => {
    const next = !(state.showPlan || state.horizon >= 2035);
    state.showPlan = next;
    if (next && state.horizon < 2035) state.horizon = 2035;
    if (!next && state.horizon >= 2035) state.horizon = 2030;
    redrawAll();
    if (!state.selectedId) renderCardIntro();
  };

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

  // Search box (stations + old aliases + 125 districts)
  const inp = document.getElementById('ft-search');
  const sug = document.getElementById('ft-suggest');
  if (inp && sug) {
    const draw = () => {
      const q = norm(inp.value);
      if (!q) { sug.hidden = true; sug.replaceChildren(); return; }
      const stHits = state.data.stations.filter(s => {
        const hay = norm([s.name, ...(s.aliases || []), state.lineById.get(s.line)?.name || '', s.street || ''].join(' '));
        return hay.includes(q);
      }).slice(0, 7);
      const dHits = Object.entries(state.cmpMap)
        .filter(([, d]) => norm(d.n).includes(q))
        .slice(0, 4);

      if (!stHits.length && !dHits.length) {
        sug.innerHTML = '<button type="button" disabled>Ничего не найдено</button>';
        sug.hidden = false;
        return;
      }
      sug.innerHTML =
        stHits.map(s => {
          const c = state.lineById.get(s.line)?.color || '#FFD86B';
          const aliasNote = s.aliases?.length && !norm(s.name).includes(q) && s.aliases.some(a => norm(a).includes(q))
            ? ` (бывш. ${s.aliases[0]})` : '';
          return `<button type="button" data-st="${s.id}"><i class="${s.kind === 'mcd_vsm' ? 'is-hub' : ''}" style="background:${c}"></i><span>${esc(s.name)}${esc(aliasNote)}</span><small>${s.year} · ${s.kind === 'mcd_vsm' ? 'ТПУ' : 'метро'}</small></button>`;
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
    if (motionOk()) map.flyToBounds(DEFAULT_BOUNDS, { padding: [18, 18], duration: 0.55 });
    else map.fitBounds(DEFAULT_BOUNDS, { padding: [18, 18], animate: false });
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

  const waitLeaflet = async () => {
    if (window.L) return;
    await new Promise(resolve => {
      let tries = 0;
      const t = setInterval(() => {
        if (window.L || ++tries > 100) { clearInterval(t); resolve(); }
      }, 30);
    });
  };
  await waitLeaflet();
  if (!window.L) throw new Error('Leaflet unavailable');

  const [ftData, layersData, cmpData] = await Promise.all([
    fetch('assets/future-transport-data.json?v=20261226a').then(r => { if (!r.ok) throw new Error('ft-data'); return r.json(); }),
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

  // Set initial view BEFORE adding Canvas layers so Leaflet Canvas._bounds is initialized
  map.fitBounds(DEFAULT_BOUNDS, { padding: [18, 18], animate: false });

  // Ordered panes so real streets sit cleanly between backdrop and future lines
  map.createPane('ft-context').style.zIndex = '295';
  map.createPane('ft-districts').style.zIndex = '340';
  map.createPane('ft-existing').style.zIndex = '370';
  map.createPane('ft-walk').style.zIndex = '410';
  map.createPane('ft-lines').style.zIndex = '430';
  map.createPane('ft-markers').style.zIndex = '460';
  map.createPane('ft-labels').style.zIndex = '470';
  map.getPane('ft-labels').style.pointerEvents = 'none';
  map.getPane('ft-walk').style.pointerEvents = 'none';
  map.getPane('ft-existing').style.pointerEvents = 'none';

  // 1. TiNAO & outer highway context (so Troitsk / SberCity never float in empty space)
  const ctxRenderer = L.canvas({ pane: 'ft-context', padding: 0.25 });
  if (ftData.context?.tinao) {
    L.geoJSON(ftData.context.tinao, {
      pane: 'ft-context',
      renderer: ctxRenderer,
      interactive: false,
      style: { fillColor: '#132336', fillOpacity: 0.92, color: '#455c78', weight: 1.0, opacity: 0.7 },
    }).addTo(map);
  }
  if (ftData.context?.roads) {
    L.polyline(ftData.context.roads.map(r => r.c.map(([lon, lat]) => [lat, lon])), {
      pane: 'ft-context',
      renderer: ctxRenderer,
      interactive: false,
      color: '#9c8660',
      weight: 1.5,
      opacity: 0.45,
    }).addTo(map);
  }

  // 2. Shared MskAtlas vector street base (parks, rivers, outline, lazy-loaded district streets)
  mountBase(map, { parkInteractive: false }).catch(() => {});

  // 3. 125 districts overlay (impact / prices / outlines)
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

  // 4. Existing metro/MCC/MCD as quiet blueprint reference layer
  const exRenderer = L.canvas({ pane: 'ft-existing', padding: 0.2 });
  if (layersData.rail?.segments) {
    for (const [, , pts] of layersData.rail.segments) {
      L.polyline(pts.map(([lon, lat]) => [lat, lon]), {
        pane: 'ft-existing',
        renderer: exRenderer,
        color: '#7f97c9',
        weight: 1.25,
        opacity: 0.26,
        interactive: false,
      }).addTo(map);
    }
  }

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

  // Restore deep-linked station (?st=<id>)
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
