const svgMap = document.getElementById('house-map');
const results = document.getElementById('nearby-results');
const heading = document.getElementById('nearby-heading');
const list = document.getElementById('nearby-list');
const status = document.getElementById('nearby-status');
const filters = document.getElementById('nearby-filters');
const category = document.getElementById('nearby-category');
const serviceSource = document.getElementById('nearby-service-source');
const method = document.getElementById('nearby-method');
const ecologyNote = document.getElementById('nearby-eco-note');
const radiusInput = document.getElementById('nearby-radius');
const legend = document.getElementById('house-legend');
const groups = {
  station: {name: 'Метро, МЦК и МЦД', color: '#589eff'},
  park: {name: 'Парки и скверы', color: '#4dbe89'},
  ecology: {name: 'Объекты экокарты', color: '#f5ad65'}
};
const services = {
  schools: {name: 'Школы', color: '#b59aff', label: 'Школа'},
  kindergartens: {name: 'Детские сады', color: '#f5ad65', label: 'Детский сад'},
  clinics: {name: 'Клиники и больницы', color: '#66d6e7', label: 'Клиника или больница'}
};
const stationLabels = {metro: 'Метро', mcc: 'МЦК', mcd: 'МЦД'};
let request;
let serviceRequest;
let futureRequest;
let renderSequence = 0;
let selected;
let pendingSelection;
let mapLayers;
let routeLayer;
let walkLoader;

function loadWalkModule() {
  walkLoader ??= import(new URL('./atlas-walk.js?v=20261221', import.meta.url).href)
    .then(() => window.AtlasWalk)
    .catch(err => { walkLoader = undefined; throw err; });
  return walkLoader;
}

function houseHash(current, extra = {}) {
  const params = new URLSearchParams({p: current.point.map(v => v.toFixed(6)).join(',')});
  if (current.id && current.cell) {
    params.set('id', current.id);
    params.set('cell', current.cell);
  }
  if (current.title) params.set('address', current.title);
  for (const [k, v] of Object.entries(extra)) {
    if (v) params.set(k, v);
  }
  return '#' + params.toString();
}

async function json(name) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error('Не удалось загрузить данные');
  return response.json();
}

function loadPlaces() {
  request ??= Promise.all([
    json('./nearby-home.json?v=20261221'),
    json('./district-parks.json?v=20261221'),
    json('./park-entrances.json?v=20261221').catch(() => ({}))
  ]).catch(error => {
    request = undefined;
    throw error;
  });
  return request;
}

function loadServices() {
  serviceRequest ??= json('./nearby-services.json?v=20261123').catch(error => {
    serviceRequest = undefined;
    throw error;
  });
  return serviceRequest;
}

function loadFutureStations() {
  futureRequest ??= json('./future-transport-data.json?v=20261228')
    .then(data => Array.isArray(data?.stations) ? data.stations : [])
    .catch(() => {
      futureRequest = undefined;
      return [];
    });
  return futureRequest;
}

const futureStatusLabel = {building: 'Строят', design: 'Проект', plan: 'План'};

function showFutureRoute(place, current, summaryBox, button) {
  const map = current.map;
  routeLayer?.clearLayers();
  routeLayer ??= L.layerGroup().addTo(map);
  button.disabled = true;
  summaryBox.hidden = false;
  summaryBox.textContent = 'Строим пеший маршрут до будущей станции…';
  loadWalkModule()
    .then(walk => walk.routeTo({point: current.point, outline: current.outline, targetPoint: place.point}))
    .then(result => {
      if (current !== selected) return;
      if (!result) {
        summaryBox.replaceChildren(
          `По дорожкам путь не построился (${distanceLabel(place.distance)} по прямой). `,
          link('Яндекс Карты ↗', walkingRoute(current.point, place.point))
        );
        return;
      }
      L.polyline(result.path, {color: '#282238', weight: 8, opacity: .92, interactive: false}).addTo(routeLayer);
      const line = L.polyline(result.path, {color: '#ffc268', weight: 4, opacity: 1, dashArray: '8 6', interactive: false}).addTo(routeLayer);
      const pin = L.circleMarker(place.point, {radius: 7, color: place.color || '#ffd86b', fillColor: '#0b1330', fillOpacity: .9, weight: 2})
        .bindTooltip(`${place.name} · ${place.year} (план)`, {direction: 'bottom', offset: [0, 10]}).addTo(routeLayer);
      svgMap.scrollIntoView({block: 'nearest'});
      map.invalidateSize({pan: false});
      map.fitBounds(line.getBounds(), {padding: [36, 36], maxZoom: 16, animate: false});
      pin.openTooltip();
      const head = document.createElement('strong');
      head.textContent = `${place.name} (${place.year}) — ${result.minutes} мин пешком (${distanceLabel(result.meters)})`;
      const meta = document.createElement('p');
      meta.textContent = 'До точки будущей станции, без светофоров и входов. Сроки плановые, могут меняться.';
      const links = document.createElement('div');
      links.className = 'nearby-actions';
      const mapLink = link('На карте метро →', 'transport.html?st=' + encodeURIComponent(place.id) + '#future');
      mapLink.className = 'nearby-action';
      const yxLink = link('Яндекс Карты ↗', walkingRoute(current.point, place.point));
      yxLink.className = 'nearby-action';
      links.append(mapLink, yxLink);
      summaryBox.replaceChildren(head, meta, links);
    })
    .catch(() => {
      if (current !== selected) return;
      summaryBox.replaceChildren(
        `Сеть дорожек недоступна (${distanceLabel(place.distance)} по прямой). `,
        link('Яндекс Карты ↗', walkingRoute(current.point, place.point))
      );
    })
    .finally(() => {
      button.disabled = false;
    });
}

function renderFutureGroup(futureStations, home, current) {
  if (!futureStations.length) return null;
  const section = document.createElement('section');
  section.className = 'nearby-group nearby-future';
  const heading = document.createElement('h3');
  heading.textContent = 'Строится и планируется (2027–2035)';
  const note = document.createElement('p');
  note.className = 'house-note';
  note.textContent = 'Сроки плановые, могут меняться · данные: дек. 2026';
  section.append(heading, note);
  const items = document.createElement('ul');
  for (const place of futureStations) {
    const color = place.color || '#ffd86b';
    const marker = L.circleMarker(place.point, {
      radius: 8, color, weight: 2, dashArray: place.status === 'building' ? null : '3 3',
      fillColor: color, fillOpacity: place.status === 'building' ? .45 : .18
    }).bindPopup(() => {
      const box = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${place.name} · ${place.year}`;
      const sub = document.createElement('p');
      sub.textContent = `${futureStatusLabel[place.status] || 'План'} · ${distanceLabel(place.distance)} по прямой`;
      const imp = document.createElement('p');
      imp.textContent = place.impact || '';
      box.append(title, sub, imp, link('На карте будущего метро', 'transport.html?st=' + encodeURIComponent(place.id) + '#future'));
      return box;
    }, {maxHeight: 230});
    mapLayers.addLayer(marker);

    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nearby-item';
    const nameWrap = document.createElement('span');
    const headRow = document.createElement('span');
    headRow.className = 'nearby-future-head';
    const nm = document.createElement('strong');
    nm.textContent = `${place.name} · ${place.year}`;
    const badge = document.createElement('span');
    badge.className = 'nearby-fbadge is-' + place.status;
    badge.textContent = futureStatusLabel[place.status] || 'План';
    headRow.append(nm, badge);
    nameWrap.append(headRow);
    if (place.impact) {
      const sub = document.createElement('small');
      sub.textContent = place.impact;
      nameWrap.append(sub);
    }
    const distance = document.createElement('small');
    distance.textContent = distanceLabel(place.distance);
    button.append(nameWrap, distance);
    button.onclick = () => {
      svgMap.scrollIntoView({block: 'nearest'});
      marker.openPopup();
    };
    const actions = document.createElement('div');
    actions.className = 'nearby-actions';
    const routeBtn = document.createElement('button');
    routeBtn.type = 'button';
    routeBtn.className = 'nearby-route-btn';
    routeBtn.textContent = 'Пеший маршрут';
    const summaryBox = document.createElement('div');
    summaryBox.className = 'nearby-route-summary';
    summaryBox.hidden = true;
    summaryBox.setAttribute('role', 'status');
    routeBtn.onclick = () => showFutureRoute(place, current, summaryBox, routeBtn);
    const mapLink = link('На карте метро', 'transport.html?st=' + encodeURIComponent(place.id) + '#future');
    mapLink.className = 'nearby-action';
    actions.append(routeBtn, mapLink);
    item.append(button, actions, summaryBox);
    items.append(item);
  }
  section.append(items);
  return section;
}

function closestBoundary(rings, [lat, lon]) {
  const cos = Math.cos(lat * Math.PI / 180);
  let nearest;
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i];
      const [nextX, nextY] = ring[(i + 1) % ring.length];
      const dx = (nextX - x) * cos;
      const dy = nextY - y;
      const length = dx * dx + dy * dy;
      if (!length) continue;
      const ratio = Math.max(0, Math.min(1, ((lon - x) * cos * dx + (lat - y) * dy) / length));
      const target = [y + dy * ratio, x + (nextX - x) * ratio];
      const score = ((target[1] - lon) * cos) ** 2 + (target[0] - lat) ** 2;
      if (score < best) {
        best = score;
        nearest = target;
      }
    }
  }
  return nearest;
}

function nearestDistinct(places, placeKey, limit, meters, home, map) {
  const within = places.map(place => ({...place, distance: map.distance(home, place.point)}))
    .filter(place => place.distance <= meters)
    .sort((a, b) => a.distance - b.distance);
  const keys = new Set();
  return within.filter(place => {
    const key = placeKey(place);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  }).slice(0, limit);
}

function aroundHome(index, parks, entrances, home, map, meters) {
  const stations = index.stations.map(([lon, lat, kind, name]) => ({
    name, point: [lat, lon], kind, label: stationLabels[kind]
  }));
  const green = parks.flatMap(([name, slug, , rings]) => {
    const verified = entrances?.[slug];
    // The full exhibition guide supports the same place ids as the 3D map.
    const url = slug === 'vystavka-dostizheniy-narodnogo-hozyaystva/' ? 'parks/vdnh/' : 'parks/' + slug;
    if (Array.isArray(verified) && verified.length) {
      const ent = verified
        .map(item => ({...item, d: map.distance(home, [item.lat, item.lon])}))
        .sort((a, b) => a.d - b.d)[0];
      return [{
        name,
        point: [ent.lat, ent.lon],
        url,
        verifiedEntrance: ent,
        label: 'Проверенный вход: ' + ent.short + ' (проверено ' + ent.checked + ')'
      }];
    }
    const point = closestBoundary(rings, home);
    return point ? [{name, point, url, label: 'Ближайшая граница парка (вход не проверен)'}] : [];
  });
  const sites = [...index.ecology, neva, ...ECO_ADDITIONAL_SITES].map(site => ({
    name: site.n,
    point: [site.lat, site.lon],
    record: objectRecords[site.n],
    label: site.t === 'market' ? 'Оптовая торговля и логистика' : 'Площадка из экокарты'
  }));
  return {
    station: nearestDistinct(stations, place => place.kind + ':' + place.name, 3, meters, home, map),
    park: nearestDistinct(green, place => place.url, 3, meters, home, map),
    ecology: nearestDistinct(sites, place => place.name, 5, meters, home, map)
  };
}

function distanceLabel(meters) {
  return meters < 1000 ? Math.max(1, Math.round(meters)) + ' м'
    : new Intl.NumberFormat('ru', {maximumFractionDigits: 1}).format(meters / 1000) + ' км';
}

function walkingRoute(home, destination) {
  const url = new URL('https://yandex.ru/maps/');
  url.searchParams.set('rtext', home.join(',') + '~' + destination.join(','));
  url.searchParams.set('rtt', 'pd');
  return url.href;
}

function showParkRoute(place, current, summaryBox, button) {
  const map = current.map;
  routeLayer?.clearLayers();
  routeLayer ??= L.layerGroup().addTo(map);
  button.disabled = true;
  summaryBox.hidden = false;
  summaryBox.textContent = 'Строим пеший маршрут до входа…';
  loadWalkModule()
    .then(walk => walk.routeTo({point: current.point, outline: current.outline, targetPoint: place.point}))
    .then(result => {
      if (current !== selected) return;
      if (!result) {
        summaryBox.replaceChildren('Не удалось построить путь по дорожкам. ', link('Открыть в Яндекс Картах ↗', walkingRoute(current.point, place.point)));
        return;
      }
      L.polyline(result.path, {color: '#282238', weight: 8, opacity: .92, interactive: false}).addTo(routeLayer);
      const line = L.polyline(result.path, {color: '#ffc268', weight: 4, opacity: 1, interactive: false}).addTo(routeLayer);
      const pin = L.circleMarker(place.point, {radius: 7, color: '#362a1e', fillColor: '#ffc268', fillOpacity: 1, weight: 2})
        .bindTooltip('Проверенный вход: ' + place.verifiedEntrance.short, {direction: 'bottom', offset: [0, 10]}).addTo(routeLayer);
      svgMap.scrollIntoView({block: 'nearest'});
      map.invalidateSize({pan: false});
      map.fitBounds(line.getBounds(), {padding: [36, 36], maxZoom: 17, animate: false});
      pin.openTooltip();
      const head = document.createElement('strong');
      head.textContent = `${place.name} — ${result.minutes} мин пешком (${distanceLabel(result.meters)})`;
      const meta = document.createElement('p');
      meta.textContent = `Вход: ${place.verifiedEntrance.short}. ${place.verifiedEntrance.landmark} Скорость 4,5 км/ч, без светофоров.`;
      const src = document.createElement('p');
      src.className = 'nearby-route-meta';
      src.append(`Проверено ${place.verifiedEntrance.checked} · `, link('OpenStreetMap', place.verifiedEntrance.sourceUrl));
      const links = document.createElement('div');
      links.className = 'nearby-actions';
      const parkLink = link('Карта парка →', place.url + houseHash(current, {ent: place.verifiedEntrance.id}));
      parkLink.className = 'nearby-action';
      const yxLink = link('Яндекс Карты ↗', walkingRoute(current.point, place.point));
      yxLink.className = 'nearby-action';
      links.append(parkLink, yxLink);
      summaryBox.replaceChildren(head, meta, src, links);
    })
    .catch(() => {
      if (current !== selected) return;
      summaryBox.replaceChildren('Сеть дорожек недоступна. ', link('Открыть в Яндекс Картах ↗', walkingRoute(current.point, place.point)));
    })
    .finally(() => {
      button.disabled = false;
    });
}

function popupContent(place, kind, home, current) {
  const content = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = place.name;
  content.append(name);
  const description = document.createElement('p');
  description.textContent = place.label + ' · ' + distanceLabel(place.distance) + ' по прямой';
  content.append(description);
  if (place.address) {
    const address = document.createElement('p');
    address.textContent = place.address;
    content.append(address);
  }
  if (kind === 'station' || services[kind]) {
    content.append(link('Пеший маршрут в Яндекс Картах', walkingRoute(home, place.point)));
  } else if (place.url) {
    const hash = place.verifiedEntrance
      ? houseHash(current, {ent: place.verifiedEntrance.id})
      : houseHash(current);
    content.append(link('Карта и сведения о парке', place.url + hash));
    if (place.verifiedEntrance) {
      const meta = document.createElement('p');
      meta.append('Источник входа: ', link('OpenStreetMap', place.verifiedEntrance.sourceUrl));
      content.append(meta);
    }
  } else if (place.record) {
    for (const [heading, value] of [['Объект', place.record.status], ['Обращения', place.record.appeal],
      ['Отзывы', place.record.reports], ['Проверки', place.record.check], ['Транспорт', place.record.neighborhood]]) {
      if (!value) continue;
      const paragraph = document.createElement('p');
      paragraph.textContent = heading + ' — ' + value;
      content.append(paragraph);
    }
    const source = place.record.links?.[0];
    if (source) content.append(link(source[0], source[1]));
  }
  return content;
}

function link(text, href) {
  const anchor = document.createElement('a');
  anchor.textContent = text;
  anchor.href = href;
  return anchor;
}

function renderGroup(kind, places, home, current) {
  const group = groups[kind] || services[kind];
  const section = document.createElement('section');
  section.className = 'nearby-group';
  const heading = document.createElement('h3');
  heading.textContent = group.name;
  section.append(heading);
  if (!places.length) {
    const empty = document.createElement('p');
    empty.className = 'house-note';
    empty.textContent = 'В этом радиусе нет объектов из набора Атласа.';
    section.append(empty);
    return section;
  }
  const items = document.createElement('ul');
  for (const place of places) {
    const marker = L.circleMarker(place.point, {radius: 8, color: '#fff', weight: 2,
      fillColor: group.color, fillOpacity: 1}).bindPopup(popupContent(place, kind, home, current), {maxHeight: 230});
    mapLayers.addLayer(marker);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nearby-item';
    const name = document.createElement('span');
    name.textContent = place.name;
    if (place.address) {
      const address = document.createElement('small');
      address.textContent = place.address;
      name.append(address);
    } else if (kind === 'park') {
      const sub = document.createElement('small');
      sub.textContent = place.label;
      name.append(sub);
    }
    const distance = document.createElement('small');
    distance.textContent = distanceLabel(place.distance);
    button.append(name, distance);
    button.onclick = () => {
      svgMap.scrollIntoView({block: 'nearest'});
      marker.openPopup();
    };
    item.append(button);
    if (kind === 'station' || services[kind]) {
      const action = link('Пеший маршрут', walkingRoute(home, place.point));
      action.className = 'nearby-action';
      action.setAttribute('aria-label', 'Пеший маршрут: ' + place.name);
      item.append(action);
    } else if (kind === 'park' && place.verifiedEntrance) {
      const actions = document.createElement('div');
      actions.className = 'nearby-actions';
      const routeBtn = document.createElement('button');
      routeBtn.type = 'button';
      routeBtn.className = 'nearby-route-btn';
      routeBtn.textContent = 'Пеший маршрут';
      const summaryBox = document.createElement('div');
      summaryBox.className = 'nearby-route-summary';
      summaryBox.hidden = true;
      summaryBox.setAttribute('role', 'status');
      routeBtn.onclick = () => showParkRoute(place, current, summaryBox, routeBtn);
      const parkPage = link('Карта парка', place.url + houseHash(current, {ent: place.verifiedEntrance.id}));
      parkPage.className = 'nearby-action';
      actions.append(routeBtn, parkPage);
      item.append(actions, summaryBox);
    } else if (kind === 'park' && place.url) {
      const parkPage = link('Карта парка', place.url + houseHash(current));
      parkPage.className = 'nearby-action';
      item.append(parkPage);
    }
    items.append(item);
  }
  section.append(items);
  return section;
}

function setLegend(view) {
  const entries = services[view] ? [services[view]] : Object.values(groups);
  const items = entries.map(group => {
    const item = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.style.setProperty('--swatch', group.color);
    swatch.setAttribute('aria-hidden', 'true');
    item.append(swatch, group.name);
    return item;
  });
  legend.replaceChildren(...items);
}

async function render() {
  const current = selected;
  if (!current) return;
  const run = ++renderSequence;
  const {map, point} = current;
  const view = category.value;
  filters.hidden = false;
  results.hidden = false;
  serviceSource.hidden = true;
  ecologyNote.hidden = view !== 'overview';
  method.textContent = view === 'overview'
    ? 'Для парков с проверенным входом доступен пеший маршрут по дорожкам. Для остальных показана ближайшая граница.'
    : 'Расстояния по прямой. По ссылке можно построить пеший маршрут в Яндекс Картах.';
  status.textContent = 'Подбираем места рядом…';
  list.replaceChildren();
  mapLayers?.clearLayers();
  routeLayer?.clearLayers();
  mapLayers ??= L.layerGroup().addTo(map);
  const meters = Number(radiusInput.value) * 1000;
  setLegend(view);
  try {
    let places;
    let futureNearby = [];
    if (services[view]) {
      const data = await loadServices();
      if (run !== renderSequence) return;
      const candidates = data[view].map(([lon, lat, name, address]) => ({
        name, address, label: services[view].label, point: [lat, lon]
      }));
      places = {[view]: nearestDistinct(candidates,
        place => (place.address ? place.name + ':' + place.address : place.name + ':' + place.point.join(',')),
        5, meters, point, map)};
      serviceSource.textContent = 'Источник: OpenStreetMap, для Отрадного — сверенные городские списки. Набор для 125 районов сформирован ' +
        data.dates.join(', ') + '. Список может быть неполным. В нём есть частные учреждения.';
      serviceSource.hidden = false;
    } else {
      const [[index, parks, entrances], rawFuture] = await Promise.all([loadPlaces(), loadFutureStations()]);
      if (run !== renderSequence) return;
      places = aroundHome(index, parks, entrances, point, map, meters);
      const futCandidates = rawFuture.map(st => ({...st, point: [st.lat, st.lon]}));
      futureNearby = nearestDistinct(futCandidates, st => st.id, 3, meters, point, map);
    }
    const nodes = Object.entries(places).map(([kind, items]) => renderGroup(kind, items, point, current));
    if (futureNearby.length) {
      const fNode = renderFutureGroup(futureNearby, point, current);
      if (fNode) nodes.splice(1, 0, fNode);
    }
    list.replaceChildren(...nodes);
    const bounds = L.latLngBounds([point, ...Object.values(places).flat().map(place => place.point), ...futureNearby.map(place => place.point)]);
    map.invalidateSize({pan: false});
    map.fitBounds(bounds, {maxZoom: 16, padding: [40, 40], animate: false});
    status.textContent = '';
  } catch {
    if (run === renderSequence) status.textContent = 'Не удалось загрузить места рядом. Переключите категорию или повторите поиск.';
  }
}

setLegend(category.value);

svgMap.addEventListener('atlas-house-selected', event => {
  selected = event.detail;
  heading.textContent = 'Рядом: ' + selected.title;
  pendingSelection = render();
});
svgMap.addEventListener('atlas-house-restored', async () => {
  const home = selected;
  await pendingSelection;
  if (!home || home !== selected) return;
  heading.focus({preventScroll: true});
  results.scrollIntoView({block: 'start'});
});
svgMap.addEventListener('atlas-house-cleared', () => {
  selected = null;
  renderSequence++;
  filters.hidden = true;
  results.hidden = true;
  mapLayers?.clearLayers();
  routeLayer?.clearLayers();
});
radiusInput.addEventListener('change', render);
category.addEventListener('change', render);
