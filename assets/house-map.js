import {addressMatches, bucket, displayAddress, label} from './house-address.js';
import {showSunLink} from './house-sun.js';
import {mountBase} from './atlas-base.js?v=20261205b';

const ui = Object.fromEntries(['search', 'address', 'status', 'matches', 'card', 'title', 'year',
  'detail', 'source', 'district', 'map', 'reset', 'legend', 'close'].map(name =>
  [name, document.getElementById('house-' + name)]));
const neighborhoodMode = ui.map.hasAttribute('data-neighborhood');
const atlasMode = ui.map.hasAttribute('data-atlas');
const houseLinks = Array.from(document.querySelectorAll('a[data-house-link]'), link =>
  [link, link.getAttribute('href')]);
const periods = [[1956, 'до 1957', '#b08cff'], [1968, '1957–1968', '#f2a65a'],
  [1980, '1969–1980', '#e8e08a'], [1991, '1981–1991', '#9fd8a0'],
  [2010, '1992–2010', '#5cc8d6'], [Infinity, 'с 2011', '#ff7fb0']];
const unknown = '#69779c';
const motionOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const assets = new URL('./house-map/', import.meta.url);
const zoomForHouses = 16;
const tileCache = new Map();
let sequence = 0;
let ready = false;
let pendingSearch = false;
let visibleRun = 0;
let selected = null;
let review;
let map, info, layer, highlight, choiceMarkers, available;
let ageColors = !neighborhoodMode;
let activeEra = null;
const nearby = new Map();

function json(url) {
  return fetch(url).then(response => {
    if (!response.ok) throw new Error('Не удалось загрузить данные');
    return response.json();
  });
}

function data(name) {
  return json(new URL(name + '.json?v=20270101a', assets));
}

function getTile(cell) {
  let request = tileCache.get(cell);
  if (!request) {
    request = data('t' + cell).catch(error => {
      tileCache.delete(cell);
      throw error;
    });
  }
  tileCache.delete(cell);
  tileCache.set(cell, request);
  if (tileCache.size > 80) tileCache.delete(tileCache.keys().next().value);
  return request;
}

function decode(encoded) {
  return encoded.map(polygon => polygon.map(ring => {
    let lon = 0;
    let lat = 0;
    const points = [];
    for (let i = 0; i < ring.length; i += 2) {
      lon += ring[i];
      lat += ring[i + 1];
      points.push([lat / 100000, lon / 100000]);
    }
    return points;
  }));
}

function houseShape(feature, options) {
  return L.polygon(decode(feature[1]), options);
}

function updateHouseLinks(hash = '') {
  for (const [link, url] of houseLinks) link.setAttribute('href', url + hash);
}

function clearSelection() {
  selected = null;
  highlight.clearLayers();
  ui.card.hidden = true;
  updateHouseLinks();
  if (!atlasMode && location.hash.includes('p=')) {
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (neighborhoodMode || atlasMode) ui.map.dispatchEvent(new Event('atlas-house-cleared'));
}

function clearChoices() {
  ui.matches.replaceChildren();
  ui.matches.hidden = true;
  choiceMarkers.clearLayers();
}

// A district scene may lack the selected outline. Only offer the panorama
// after its stable house id has been verified, never via a nearby address.
const perspectiveIDs = new Map();
async function offerPerspective(slug, id, selection) {
  if (!slug || !id) return;
  const base = new URL('./district-view/' + encodeURIComponent(slug), import.meta.url).href;
  if (!perspectiveIDs.has(slug)) {
    perspectiveIDs.set(slug, json(base + '.json?v=20261231d').then(({ids, aliases}) => ({
      ids: new Set(ids), aliases: aliases || {}
    })));
  }
  try {
    const index = await perspectiveIDs.get(slug);
    if (selected !== selection) return;
    const key = index.aliases[id] || String(id);
    if (!index.ids.has(key)) return;
    const link = document.createElement('a');
    link.className = 'house-panorama';
    link.href = base + '.html?v=20270101a#view/' + encodeURIComponent(key);
    link.textContent = 'Панорама ↗';
    link.style.cssText = 'display:inline-flex;align-items:center;margin:0 0 0 7px;padding:5px 8px;min-height:30px;font:600 15px/1 var(--label,"Fira Sans Extra Condensed",sans-serif);white-space:nowrap;color:#111b38;background:#ffd86b;border-radius:4px;text-decoration:none';
    ui.year.append(' ', link);
  } catch {
    perspectiveIDs.delete(slug);
  }
}

function showCard(feature, title, districtId, point, cell, address = title) {
  const current = {};
  selected = current;
  highlight.clearLayers();
  const [slug, district] = info.districts[districtId];
  const year = feature?.[2];
  const floors = feature?.[3];
  const citation = feature?.[4];
  const details = [
    district,
    floors ? 'Этажей: ' + floors : '',
    !feature ? 'Адресная точка' : (!year && (address || floors) ? 'нет года в OSM и Дом.МинЖКХ' : '')
  ].filter(Boolean);
  ui.title.textContent = title;
  ui.year.textContent = year ? 'Год постройки ' + year : 'Год постройки неизвестен';
  if (feature) offerPerspective(slug, feature[0], current);
  ui.detail.textContent = details.join(' · ');
  ui.source.hidden = !year;
  if (citation === 'gis') {
    ui.source.textContent = 'ГИС ЖКХ';
    ui.source.href = 'https://dom.gosuslugi.ru/';
  } else if (typeof citation === 'string' && citation.startsWith('wd:')) {
    ui.source.textContent = 'Викиданные';
    ui.source.href = 'https://www.wikidata.org/wiki/' + encodeURIComponent(citation.slice(3));
  } else if (citation < 0) {
    ui.source.textContent = 'Поадресная сверка';
    ui.source.href = 'https://dom.mingkh.ru/moskva/';
  } else if (citation > 0) {
    ui.source.textContent = 'Дом.МинЖКХ';
    ui.source.href = 'https://dom.mingkh.ru/moskva/';
  } else {
    ui.source.textContent = 'OpenStreetMap';
    ui.source.href = 'https://www.openstreetmap.org/copyright';
  }
  ui.district.hidden = !slug;
  if (slug) ui.district.href = 'rayon/' + slug + '/#dm';
  ui.card.querySelector('.sun-link')?.remove();
  if (feature) {
    const sun = document.createElement('a');
    sun.className = 'sun-link';
    sun.hidden = true;
    ui.district.after(sun);
    showSunLink(sun, slug, feature[0], point);
  }
  if (houseLinks.length) {
    const params = new URLSearchParams({p: point.map(value => value.toFixed(6)).join(',')});
    if (feature && cell) {
      params.set('id', feature[0]);
      params.set('cell', cell);
    }
    if (address) params.set('address', address);
    updateHouseLinks('#' + params);
  }
  if (!atlasMode) {
    const stateParams = new URLSearchParams({p: point.map(value => value.toFixed(6)).join(',')});
    if (feature && cell) {
      stateParams.set('id', feature[0]);
      stateParams.set('cell', cell);
    }
    if (address) stateParams.set('address', address);
    history.replaceState(null, '', '#' + stateParams);
  }
  ui.card.hidden = false;
  map.invalidateSize({pan: false});
  const shape = feature
    ? houseShape(feature, {pane: 'house-selection', color: '#fff', weight: 3, fillColor: '#ffd86b', fillOpacity: .88, interactive: false})
    : L.circleMarker(point, {pane: 'house-selection', radius: 10, color: '#fff', weight: 3, fillColor: '#ffd86b', fillOpacity: 1, interactive: false});
  highlight.addLayer(shape);
  highlight.addLayer(L.marker(point, {
    pane: 'house-selection',
    interactive: false,
    keyboard: false,
    icon: L.divIcon({className: 'house-pulse-pin', iconSize: [44, 44], iconAnchor: [22, 22]})
  }));
  if (neighborhoodMode || atlasMode) {
    const outline = feature ? shape.getLatLngs().map(polygon =>
      polygon[0].map(vertex => [vertex.lat, vertex.lng])) : undefined;
    ui.map.dispatchEvent(new CustomEvent('atlas-house-selected', {detail: {map, point, cell, id: feature?.[0], title, outline}}));
  }
  if(citation==='gis'){
    ui.source.textContent='ГИС ЖКХ / «Если быть точным»';
    ui.source.href='https://tochno.st/datasets/gisgkh';
  } else if(typeof citation === 'string' && citation.startsWith('wd:')){
    ui.source.textContent='Викиданные';
    ui.source.href='https://www.wikidata.org/wiki/' + encodeURIComponent(citation.slice(3));
  } else if(citation==='review2026'){
    ui.source.textContent='КРОСТ · ввод в эксплуатацию';
    ui.source.href='https://krost.ru/news/shedevr-zavershen-dom-malevich-poluchil-razresheni';
  } else if (citation < 0) {
    review ??= json(new URL('../tools/data/house_year_review.json?v=20270101a', import.meta.url)).catch(() => null);
    review.then(records => {
      const record = records?.[-citation];
      if (selected !== current || !record) return;
      if (record.reconstruction_year) ui.detail.textContent = [...details, 'Реконструкция ' + record.reconstruction_year].join(' · ');
      const source = record.sources?.find(url => url.startsWith('https://dompassport.ru/'))
        || record.sources?.find(url => url.startsWith('https://'));
      if (source) ui.source.href = source;
    });
  }
  return shape;
}

// Keep a long building above the details sheet. For the neighbourhood
// page the services layer manages its own radius and camera.
function fitHouse(shape, point, animate) {
  const mapBox = ui.map.getBoundingClientRect();
  const card = ui.card.getBoundingClientRect();
  const embedded = mapBox.bottom > card.top && card.bottom > mapBox.top &&
    card.right > mapBox.left && card.left < mapBox.right;
  const covered = embedded && card.width >= mapBox.width * .49
    ? Math.max(0, Math.min(mapBox.height - 138, mapBox.bottom - card.top)) : 0;
  const maxZoom = atlasMode ? 17 : 18;
  if (shape?.getBounds && !neighborhoodMode) {
    const options = {
      paddingTopLeft: [24, atlasMode ? 60 : 21],
      paddingBottomRight: [24, covered + 22], maxZoom
    };
    if (animate) map.flyToBounds(shape.getBounds(), {...options, duration: .65, easeLinearity: .35});
    else map.fitBounds(shape.getBounds(), {...options, animate: false});
  } else if (animate) map.flyTo(point, maxZoom, {duration: .65, easeLinearity: .35});
  else map.setView(point, maxZoom, {animate: false});
}

async function openResult(result, focus = true) {
  const request = ++sequence;
  const {name, number, hit} = result;
  const [lat, lon, districtId, cell, featureId] = hit;
  clearChoices();
  ui.status.textContent = cell ? 'Загружаем контур дома…' : '';
  let feature;
  if (cell) {
    try {
      feature = (await getTile(cell)).find(row => row[0] === featureId);
    } catch {
      if (!neighborhoodMode && !atlasMode) {
        if (request === sequence) ui.status.textContent = 'Не удалось загрузить контур. Повторите поиск.';
        return;
      }
    }
  }
  if (request !== sequence) return;
  ui.status.textContent = '';
  ui.address.value = label(name, number);
  const shape = showCard(feature, ui.address.value, districtId, [lat, lon], cell);
  if (focus) fitHouse(feature && shape, [lat, lon], motionOk());
}

function choices(results, message = 'Найдено несколько совпадений. Выберите адрес.') {
  ui.status.textContent = message;
  const positions = [];
  for (const [index, result] of results.entries()) {
    const position = result.hit.slice(0, 2);
    positions.push(position);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const district = document.createElement('small');
    district.textContent = info.districts[result.hit[2]][1];
    if (!result.hit[3]) district.textContent += ' · адресная точка';
    button.append((index + 1) + '. ' + label(result.name, result.number), district);
    button.onclick = () => openResult(result);
    item.append(button);
    ui.matches.append(item);
    L.marker(position, {
      icon: L.divIcon({className: 'house-choice-marker', html: String(index + 1), iconSize: [28, 28]}),
      title: button.textContent
    }).on('click', button.onclick).addTo(choiceMarkers);
  }
  ui.matches.hidden = false;
  map.invalidateSize({pan: false});
  if (motionOk()) map.flyToBounds(positions, {padding: [35, 35], maxZoom: 17, duration: .55, easeLinearity: .35});
  else map.fitBounds(positions, {padding: [35, 35], maxZoom: 17, animate: false});
  ui.matches.querySelector('button').focus({preventScroll: true});
}

async function search(event, restorePoint) {
  event?.preventDefault();
  if (!info) return;
  const request = ++sequence;
  clearSelection();
  clearChoices();
  const address = displayAddress(ui.address.value.trim());
  if (!address) {
    ui.status.textContent = 'Введите название улицы и номер дома.';
    return;
  }
  ui.address.blur();
  ui.status.textContent = 'Ищем адрес…';
  try {
    const rows = await data('a' + bucket(address.street));
    if (request !== sequence) return;
    const {results, variants} = addressMatches(rows, address, hit => !atlasMode || info.districts[hit[2]]?.[0]);
    if (restorePoint) {
      const match = results.find(result => map.distance(restorePoint, result.hit.slice(0, 2)) < 4);
      ui.status.textContent = match ? '' : 'Сохранённый адрес больше не найден.';
      if (match) await openResult(match, !atlasMode);
    }
    else if (results.length === 1) await openResult(results[0]);
    else if (results.length) {
      // Keep homonymous addresses available, with the 125 mapped districts first.
      const covered = result => Boolean(info.districts[result.hit[2]]?.[0]);
      choices(results.sort((a, b) => Number(covered(b)) - Number(covered(a))));
    }
    else if (variants.size) {
      const ordered = [...variants.values()].sort((a, b) => a.number.localeCompare(b.number, 'ru', {numeric: true}));
      choices(ordered, 'Точного совпадения нет. Выберите корпус, строение или номер с буквой.');
    } else ui.status.textContent = 'Адрес не найден. Проверьте улицу, номер, корпус или строение.';
  } catch {
    if (request === sequence) ui.status.textContent = 'Не удалось загрузить адреса. Повторите поиск.';
  }
}

function cellAt(location) {
  const pixel = map.project(location, info.zoom);
  return [Math.floor(pixel.x / 256), Math.floor(pixel.y / 256)];
}

function classifyBuilding(row) {
  if (row[2]) return {era: periods.findIndex(p => row[2] <= p[0]), aux: false};
  return {era: 6, aux: !row[3] || row[3] <= 2};
}

function buildingStyle(row) {
  if (!ageColors) {
    return {color: '#263656', weight: 1, opacity: .85, fillColor: '#72839b', fillOpacity: .22};
  }
  const {era, aux} = classifyBuilding(row);
  if (aux) {
    return {
      color: '#243554',
      weight: .6,
      opacity: activeEra === null ? .45 : .15,
      fillColor: '#253352',
      fillOpacity: activeEra === null ? .28 : .08
    };
  }
  const fillColor = era < 6 ? periods[era][2] : '#5c6b90';
  if (activeEra !== null) {
    if (era === activeEra) {
      return {color: '#f2f5ff', weight: 1.2, opacity: .95, fillColor, fillOpacity: .92};
    }
    return {color: '#243554', weight: .5, opacity: .22, fillColor, fillOpacity: .1};
  }
  return {
    color: '#1b2740',
    weight: .9,
    opacity: .9,
    fillColor,
    fillOpacity: era < 6 ? .84 : .48
  };
}

function applyEraStyles() {
  for (const {polygon, row} of nearby.values()) polygon.setStyle(buildingStyle(row));
}

async function drawVisible() {
  const run = ++visibleRun;
  if (map.getZoom() < zoomForHouses) {
    layer.clearLayers();
    nearby.clear();
    return;
  }
  const bounds = map.getBounds();
  const [left, top] = cellAt(bounds.getNorthWest());
  const [right, bottom] = cellAt(bounds.getSouthEast());
  const cells = [];
  for (let x = left; x <= right; x++) {
    for (let y = top; y <= bottom; y++) {
      const cell = x + '-' + y;
      if (available.has(cell)) cells.push({cell, request: getTile(cell)});
    }
  }
  const responses = await Promise.allSettled(cells.map(entry => entry.request));
  if (run !== visibleRun) return;
  const features = new Map();
  for (const [i, result] of responses.entries()) {
    if (result.status === 'fulfilled') for (const row of result.value) {
      if (!atlasMode || info.districts[row[6]]?.[0]) features.set(row[0], {row, cell: cells[i].cell});
    }
  }
  for (const [id, entry] of nearby) {
    if (features.has(id)) continue;
    layer.removeLayer(entry.polygon);
    nearby.delete(id);
  }
  for (const [id, {row, cell}] of features) {
    if (nearby.has(id)) continue;
    const polygon = houseShape(row, buildingStyle(row));
    polygon.on('click', event => {
      sequence++;
      clearChoices();
      ui.status.textContent = '';
      const names = row[5].map(([name, number]) => label(name, number));
      const point = [event.latlng.lat, event.latlng.lng];
      if (atlasMode) ui.address.value = names[0] || '';
      showCard(row, names.join(' · ') || 'Дом на карте', row[6], point, cell, names[0] || '');
    });
    layer.addLayer(polygon);
    nearby.set(id, {polygon, row});
  }
}

function syncLegendButtons() {
  for (const btn of ui.legend.querySelectorAll('.era-btn')) {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.era) === activeEra));
  }
}

function legend() {
  for (const [idx, [, title, color]] of [...periods, [0, 'год неизвестен', unknown]].entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'era-btn';
    button.dataset.era = String(idx);
    button.setAttribute('aria-pressed', 'false');
    const swatch = document.createElement('i');
    swatch.style.setProperty('--swatch', color);
    swatch.setAttribute('aria-hidden', 'true');
    button.append(swatch, title);
    button.onclick = () => {
      activeEra = activeEra === idx ? null : idx;
      syncLegendButtons();
      applyEraStyles();
    };
    ui.legend.append(button);
  }
}

async function restore({id, cell, point, address}) {
  // The initial atlas view must not replace an address typed during the download.
  if (!ready && ui.address.value.trim()) return;
  const request = ++sequence;
  clearChoices();
  clearSelection();
  ui.address.value = '';
  ui.status.textContent = '';
  if (!point) return;
  const districtId = info.districts.findIndex(([slug]) => slug && slug === cell);
  if (/^district-\d+$/.test(id) && districtId >= 0) {
    const district = await json(new URL('../assets/dmap/' + cell + '.json', import.meta.url)).catch(() => null);
    if (request !== sequence || !district) return;
    const candidates = district.b.filter(building => building[3] && id === 'district-' +
      building[0].reduce((hash, value) => (Math.imul(hash, 31) + value) >>> 0, 0));
    for (const [outline, floors, year, , , source] of candidates) {
      const ring = outline.slice();
      ring[0] += Math.round(district.o[0] * 100000);
      ring[1] += Math.round(district.o[1] * 100000);
      const feature = [id, [[ring]], year, floors, source, [], districtId];
      if (!houseShape(feature).getBounds().pad(.01).contains(point)) continue;
      if (!atlasMode) map.setView(point, 18, {animate: false});
      showCard(feature, 'Дом на карте', districtId, point, cell, '');
      return;
    }
  }
  if (id && available.has(cell)) {
    let rows;
    try {
      rows = await getTile(cell);
    } catch (error) {
      if (atlasMode) throw error;
    }
    if (request !== sequence) return;
    const row = rows?.find(feature => feature[0] === id);
    if (row && (!atlasMode || info.districts[row[6]]?.[0]) && houseShape(row).getBounds().pad(.1).contains(point)) {
      const names = row[5].map(([name, number]) => label(name, number));
      ui.address.value = names.includes(address) ? address : names[0] || '';
      if (!atlasMode) map.setView(point, 18, {animate: false});
      const title = atlasMode ? names.join(' · ') : ui.address.value;
      showCard(row, title || 'Дом на карте', row[6], point, cell, ui.address.value);
      return;
    }
  }
  if (address) {
    ui.address.value = address;
    await search(null, point);
  } else if (!atlasMode) ui.status.textContent = 'Дом по ссылке больше не найден. Введите адрес.';
}

function init(index) {
  info = index;
  available = new Set(info.tiles);
  map = L.map(ui.map, {
    zoomControl: false,
    scrollWheelZoom: true,
    touchZoom: true,
    doubleClickZoom: true,
    zoomAnimation: true,
    minZoom: 8,
    maxZoom: 20,
    zoomSnap: 0.25,
    zoomDelta: 0.75,
    wheelPxPerZoomLevel: 60,
    wheelDebounceTime: 20
  });
  map.attributionControl.setPrefix(false);
  map.setMaxBounds([[54.8, 36.05], [56.55, 38.85]]);
  const zc = L.control.zoom({position: 'topright', zoomInTitle: 'Приблизить (+)', zoomOutTitle: 'Отдалить (−)'}).addTo(map);
  const zEl = zc.getContainer();
  if (zEl) {
    const rb = document.createElement('a');
    rb.className = 'leaflet-control-atlas-reset';
    rb.href = '#';
    rb.title = 'Показать всю карту (0)';
    rb.setAttribute('aria-label', 'Показать всю карту');
    rb.textContent = '↺';
    rb.onclick = e => { e.preventDefault(); ui.reset?.click(); };
    zEl.appendChild(rb);
    const fsBtn = document.createElement('a');
    fsBtn.className = 'leaflet-control-atlas-fs';
    fsBtn.href = '#';
    fsBtn.title = 'На весь экран';
    fsBtn.setAttribute('aria-label', 'На весь экран');
    fsBtn.setAttribute('aria-pressed', 'false');
    fsBtn.textContent = '⛶';
    const setFs = on => {
      ui.map.classList.toggle('atlas-map-fs', on);
      document.body.classList.toggle('atlas-fs-open', on);
      fsBtn.textContent = on ? '⤡' : '⛶';
      fsBtn.title = on ? 'Свернуть (Esc)' : 'На весь экран';
      fsBtn.setAttribute('aria-pressed', String(on));
      map.invalidateSize();
      setTimeout(() => map.invalidateSize(), 120);
      setTimeout(() => map.invalidateSize(), 300);
    };
    fsBtn.onclick = async e => {
      e.preventDefault();
      const on = ui.map.classList.contains('atlas-map-fs') || document.fullscreenElement === ui.map;
      if (on) {
        if (document.fullscreenElement === ui.map) await document.exitFullscreen?.().catch(() => {});
        setFs(false);
      } else {
        setFs(true);
        if (ui.map.requestFullscreen) await ui.map.requestFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && ui.map.classList.contains('atlas-map-fs')) setFs(false);
      else if (document.fullscreenElement === ui.map) setFs(true);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && ui.map.classList.contains('atlas-map-fs') && !document.fullscreenElement) setFs(false);
    });
    zEl.appendChild(fsBtn);
  }
  L.control.scale({imperial: false}).addTo(map);
  let hmHovered = false;
  ui.map.addEventListener('pointerenter', () => { hmHovered = true; });
  ui.map.addEventListener('pointerleave', () => { hmHovered = false; });
  document.addEventListener('keydown', e => {
    if (!hmHovered && !ui.map.contains(document.activeElement)) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); map.zoomIn(); }
    else if (e.key === '-') { e.preventDefault(); map.zoomOut(); }
    else if (e.key === '0') { e.preventDefault(); ui.reset?.click(); }
  });
  mountBase(map).catch(() => {
    if (!ui.status.textContent) ui.status.textContent = 'Не удалось загрузить подложку. Обновите страницу.';
  });
  const selectionPane = map.createPane('house-selection');
  selectionPane.style.zIndex = '450';
  selectionPane.style.pointerEvents = 'none';
  const bounds = L.latLngBounds([55.48, 37.13], [56.025, 37.97]);
  const restoreBounds = L.latLngBounds([54.8, 36.05], [56.55, 38.85]);
  layer = L.layerGroup().addTo(map);
  map.options.renderer = L.canvas({padding: .25});
  highlight = L.layerGroup().addTo(map);
  choiceMarkers = L.layerGroup().addTo(map);
  const closeCard = atlasMode ? () => { ui.card.hidden = true; } : clearSelection;
  ui.close.onclick = closeCard;
  ui.card.addEventListener('keydown', event => { if (event.key === 'Escape') closeCard(); });
  const reset = (animate = false) => animate && motionOk()
    ? map.flyToBounds(bounds, {padding: [14, 14], duration: .55, easeLinearity: .35})
    : map.fitBounds(bounds, {padding: [14, 14], animate: false});
  reset(false);
  map.on('moveend', drawVisible);
  ui.reset.disabled = false;
  ui.reset.onclick = () => {
    sequence++;
    ui.status.textContent = '';
    ui.address.value = '';
    clearChoices();
    clearSelection();
    reset(true);
  };
  ui.status.textContent = '';
  ui.address.addEventListener('input', () => {
    sequence++;
    clearChoices();
    ui.status.textContent = '';
  });
  if (!neighborhoodMode) legend();
  if (atlasMode) {
    const setAgeColors = enabled => {
      if (ageColors === enabled) return;
      ageColors = enabled;
      if (!enabled) {
        activeEra = null;
        syncLegendButtons();
      }
      layer.clearLayers();
      nearby.clear();
      drawVisible();
    };
    ui.map.dispatchEvent(new CustomEvent('atlas-map-ready', {detail: {map, setAgeColors, restore}}));
  } else {
    if (ui.address.value.trim()) return;
    const params = new URLSearchParams(location.hash.slice(1));
    const coordinates = params.get('p');
    if (coordinates && /^\d{2}\.\d{1,7},\d{2}\.\d{1,7}$/.test(coordinates)) {
      const point = coordinates.split(',').map(Number);
      if (restoreBounds.contains(point)) {
        restore({point, id: params.get('id'), cell: params.get('cell'), address: params.get('address')?.slice(0, 180)})
          .then(() => {
            if (neighborhoodMode && !ui.card.hidden) {
              ui.map.dispatchEvent(new Event('atlas-house-restored'));
            }
          });
      }
      return;
    }
    const qDist = new URLSearchParams(location.search).get('district');
    if (qDist && /^[a-z0-9-]+$/.test(qDist)) {
      const dHit = info.districts.find(([slug]) => slug === qDist);
      if (dHit) {
        json(new URL('../assets/dmap/' + qDist + '.json', import.meta.url)).then(dm => {
          if (!dm || !dm.o || !dm.b || !dm.b.length) return;
          let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
          const [oLon, oLat] = dm.o;
          for (const b of dm.b) {
            const p = b && b[0];
            if (!p || p.length < 2) continue;
            const lon = oLon + p[0] / 1e5, lat = oLat + p[1] / 1e5;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lon < minLon) minLon = lon;
            if (lon > maxLon) maxLon = lon;
          }
          if (minLat <= maxLat && minLon <= maxLon) {
            map.fitBounds([[minLat, minLon], [maxLat, maxLon]], {padding: [24, 24], maxZoom: 16, animate: false});
            ui.status.textContent = 'Район ' + dHit[1] + ' — нажмите на дом, чтобы увидеть год постройки.';
          }
        }).catch(() => {});
      }
    }
  }
}

// A fast Enter can arrive before index.json, including on the home page.
// Run only the last submitted query. Editing it cancels that pending search.
ui.search.addEventListener('submit', event => {
  event.preventDefault();
  if (ready) search(event);
  else pendingSearch = true;
});
ui.address.addEventListener('input', () => { pendingSearch = false; });
ui.status.textContent = 'Загружаем карту…';
data('index').then(index => {
  if (!window.L) throw new Error('Leaflet');
  init(index);
  ready = true;
  if (pendingSearch) {
    pendingSearch = false;
    search();
  }
}).catch(() => {
  ui.status.textContent = 'Не удалось загрузить карту. Обновите страницу.';
});
