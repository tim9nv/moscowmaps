// Shared thematic layers of the continuous map. Data is built from the published Atlas maps.
const rankBands = [
  [26, '1–25', '#8beab5'], [51, '26–50', '#3db88f'], [76, '51–75', '#f4d76e'],
  [101, '76–100', '#f5a04e'], [126, '101–125', '#ec5b4c']
];
const ecoBands = [
  [3, 'до 3', '#87bc83'], [4.5, '3–4,4', '#bed787'], [6, '4,5–5,9', '#f4d76e'],
  [7.5, '6–7,4', '#f5a04e'], [11, 'от 7,5', '#ec5b4c']
];
const heightBands = [
  [130, 'до 130', '#6fbc8a'], [150, '130–149', '#a4c58b'], [170, '150–169', '#d9dfa0'],
  [190, '170–189', '#ead196'], [215, '190–214', '#dcac76'], [241, '215–240', '#bd885e'],
  [Infinity, 'от 241', '#97684d']
];
const kinds = {metro: 'Метро', mcc: 'МЦК', mcd: 'МЦД'};
const names = {
  districts: 'Место района в рейтинге для жизни', terrain: 'Высота поверхности, м',
  prices: 'Вторичное жильё, тыс. ₽/м²', ecology: 'Экологическая нагрузка, баллы',
  transport: 'Метро, МЦК и МЦД'
};
let dataPromise;
let surfacePromise;

function getData() {
  if (!dataPromise) dataPromise = fetch(new URL('atlas-layers.json?v=20261129-environment', import.meta.url)).then(response => {
    if (!response.ok) throw new Error('Не удалось загрузить данные карты');
    return response.json();
  }).catch(error => { dataPromise = null; throw error; });
  return dataPromise;
}

function node(tag, value, cls) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  if (cls) el.className = cls;
  return el;
}

function link(href, title) {
  const a = node('a', title);
  a.href = href;
  return a;
}

function band(value, bands) {
  return value == null ? null : bands.find(row => value < row[0]);
}

function legend(rows) {
  const list = node('ul', '', 'al-legend');
  for (const [, title, color] of rows) {
    const item = node('li');
    const swatch = node('i');
    swatch.style.setProperty('--swatch', color);
    item.append(swatch, title);
    list.append(item);
  }
  return list;
}

const locale = value => value.toLocaleString('ru-RU', {maximumFractionDigits: 1});
const motionOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function makeDistrictCard(feature, mode) {
  const p = feature.properties;
  const card = node('div', '', 'al-card');
  card.append(node('strong', p.name + ' · ' + p.okrug));
  let value;
  if (mode === 'prices') value = p.price == null ? 'Нет данных о цене' : locale(p.price) + ' ₽/м² · медиана района';
  else if (mode === 'ecology') value = p.eco == null ? 'Нет данных об экологии' : locale(p.eco) + ' из 10 · нагрузка в районе';
  else value = locale(p.score) + ' из 10 · ' + p.rank + '-е место из 125';
  card.append(node('p', value));
  const meta = typeof window !== 'undefined' ? window.__homeDistrictMeta?.[p.slug] : null;
  if (meta) {
    const sub = [
      mode !== 'prices' && meta.hp ? '~' + meta.hp + ' тыс. ₽/м²' : '',
      meta.tc ? meta.tc + ' мин до центра' : '',
      mode !== 'districts' && meta.rk ? '#' + meta.rk + ' в рейтинге' : ''
    ].filter(Boolean).join(' · ');
    if (sub) card.append(node('p', sub, 'al-sub'));
  }
  const actions = node('div', '', 'al-card-actions');
  actions.append(link('rayon/' + encodeURIComponent(p.slug) + '/', meta ? 'Открыть район →' : 'Подробнее о районе'));
  if (meta) {
    const cmp = document.createElement('button');
    cmp.type = 'button';
    cmp.className = 'cmp-toggle';
    cmp.dataset.compare = p.slug;
    cmp.dataset.compareLabel = 'short';
    cmp.setAttribute('aria-label', 'Сравнить район ' + p.name);
    cmp.textContent = '⇄ Сравнить';
    actions.append(cmp);
    card.append(actions);
    window.AtlasCompare?.syncButtons(card);
  } else {
    card.append(actions);
  }
  return card;
}

function containsRing(ring, [lat, lon]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i], [x2, y2] = ring[j];
    if ((y > lat) !== (y2 > lat) && lon < (x2 - x) * (lat - y) / (y2 - y) + x) inside = !inside;
  }
  return inside;
}

function contains(geometry, point) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some(([outer, ...holes]) => containsRing(outer, point) && !holes.some(ring => containsRing(ring, point)));
}

function layerPane(map) {
  const name = 'atlas-themes';
  if (!map.getPane(name)) map.createPane(name).style.zIndex = '380';
  return name;
}

function listen(context, event, callback) {
  context.map.on(event, callback);
  context.group.once('remove', () => context.map.off(event, callback));
}

function districts(context, data, bands, cardSlot) {
  const {mode, map, group, point, directDistrictNav} = context;
  const key = {districts:'rank', prices:'price', ecology:'eco'}[mode];
  const lookup = (latlng) => data.districts.find(feature => contains(feature.geometry, latlng));
  const selected = point && lookup(point);
  let focus = selected;
  let hovered = null;
  const style = feature => {
    const close = map.getZoom() >= 15;
    const isSel = feature === focus;
    const isHov = feature === hovered && !isSel;
    return {
      pane: layerPane(map),
      interactive: false,
      weight: isSel ? 2.75 : isHov ? 2.2 : 1.15,
      color: isSel ? '#ffd86b' : isHov ? '#fff2c2' : '#344760',
      opacity: isSel ? .98 : isHov ? .92 : .64,
      fillColor: band(feature.properties[key], bands)?.[2] || '#718098',
      fillOpacity: close ? (isSel ? .24 : isHov ? .2 : .12) : (isHov ? .84 : isSel ? .78 : .71)
    };
  };
  const geo = L.geoJSON(data.districts, {interactive: false, pane:layerPane(map), style}).addTo(group);
  const pill = node('div', '', 'atlas-hover-pill');
  pill.setAttribute('aria-hidden', 'true');
  pill.hidden = true;
  map.getContainer().append(pill);
  context.group.once('remove', () => pill.remove());
  const updatePill = f => {
    if (!f) {
      pill.hidden = true;
      return;
    }
    const p = f.properties;
    const sw = node('i');
    sw.style.setProperty('--swatch', band(p[key], bands)?.[2] || '#718098');
    let metric = '';
    if (mode === 'prices') metric = p.price == null ? 'нет данных' : locale(p.price) + ' ₽/м²';
    else if (mode === 'ecology') metric = p.eco == null ? 'нет данных' : locale(p.eco) + ' / 10';
    else metric = locale(p.score) + ' · #' + p.rank;
    pill.replaceChildren(
      sw,
      node('strong', p.name),
      node('span', p.okrug, 'ahp-okr'),
      node('b', metric, 'ahp-val')
    );
    pill.hidden = false;
  };
  const render = f => cardSlot.replaceChildren(f ? makeDistrictCard(f, mode) : node('p', 'Нажмите на район или найдите дом по адресу.'));
  render(selected);
  const focusDistrict = e => {
    const f = data.districts.find(feature => feature.properties.slug === e.detail?.slug);
    if (!f || !context.active()) return;
    focus = f;
    geo.setStyle(style);
    render(f);
    map.closePopup();
    const b = L.geoJSON(f).getBounds();
    if (motionOk()) map.flyToBounds(b, {maxZoom: 13.5, padding: [36, 36], duration: .6, easeLinearity: .35});
    else map.fitBounds(b, {maxZoom: 13.5, padding: [36, 36], animate: false});
  };
  map.getContainer().addEventListener('atlas-focus-district', focusDistrict);
  context.group.once('remove', () => map.getContainer().removeEventListener('atlas-focus-district', focusDistrict));
  const onLeave = () => {
    if (hovered) {
      hovered = null;
      geo.setStyle(style);
    }
    if (directDistrictNav) map.getContainer().style.cursor = '';
    updatePill(null);
  };
  map.getContainer().addEventListener('mouseleave', onLeave);
  context.group.once('remove', () => {
    map.getContainer().removeEventListener('mouseleave', onLeave);
    if (directDistrictNav) map.getContainer().style.cursor = '';
  });
  listen(context, 'zoomend', () => {
    if (map.getZoom() >= 16) onLeave();
    geo.setStyle(style);
  });
  listen(context, 'mousemove', e => {
    if (!context.active() || !window.matchMedia('(hover: hover)').matches || map.getZoom() >= 16) return;
    const f = lookup([e.latlng.lat, e.latlng.lng]) || null;
    if (directDistrictNav) map.getContainer().style.cursor = f ? 'pointer' : '';
    if (f !== hovered) {
      hovered = f;
      geo.setStyle(style);
      updatePill(f);
    }
  });
  listen(context, 'click', e => {
    // The address controller owns house clicks; clicking empty space still reads the district.
    if (!context.active() || (map.getZoom() >= 16 && e.propagatedFrom instanceof L.Path)) return;
    const f = lookup([e.latlng.lat, e.latlng.lng]);
    if (!f) return;
    if (directDistrictNav && map.getZoom() < 16 && f.properties?.slug) {
      const url = 'rayon/' + encodeURIComponent(f.properties.slug) + '/';
      if (e.originalEvent?.ctrlKey || e.originalEvent?.metaKey) {
        window.open(url, '_blank', 'noopener');
      } else {
        location.href = url;
      }
      return;
    }
    focus = f;
    geo.setStyle(style);
    render(f);
    if (map.getZoom() < 16) L.popup({maxWidth:240}).setLatLng(e.latlng).setContent(makeDistrictCard(f, mode)).openOn(map);
  });
}

function transport(context, data, detail) {
  const {map, group, point} = context;
  const lines = L.layerGroup();
  const dots = L.layerGroup().addTo(group);
  const pane = layerPane(map);
  const linesByColor = new Map();
  const dotsByColor = new Map();
  for (const [color, , points] of data.rail.segments) {
    const poly = L.polyline(points.map(([x,y]) => [y,x]), {pane, color, weight:2.5, opacity:.92, interactive:false}).addTo(lines);
    if (!linesByColor.has(color)) linesByColor.set(color, []);
    linesByColor.get(color).push(poly);
  }
  let activeColor = null;
  const baseRadius = () => map.getZoom() < 11 ? 2.1 : map.getZoom() < 13 ? 3 : 6;
  const syncHighlight = () => {
    const r = baseRadius();
    for (const [color, arr] of linesByColor) {
      const hit = !activeColor || color === activeColor;
      const w = activeColor && color === activeColor ? 4.4 : activeColor ? 1.8 : 2.5;
      const op = hit ? .96 : .2;
      for (const poly of arr) poly.setStyle({weight: w, opacity: op});
    }
    for (const [color, arr] of dotsByColor) {
      const hot = activeColor && color === activeColor;
      const op = !activeColor || hot ? 1 : .3;
      for (const marker of arr) {
        marker.setRadius(hot ? r + 1.6 : r);
        marker.setStyle({color: hot ? '#ffffff' : '#17213b', weight: hot ? 1.8 : 1.2, fillOpacity: op, opacity: op});
      }
    }
  };
  const setZoom = () => {
    if (map.getZoom() <= 13 && !group.hasLayer(lines)) group.addLayer(lines);
    if (map.getZoom() > 13 && group.hasLayer(lines)) group.removeLayer(lines);
    syncHighlight();
  };
  for (const [lng, lat, color, kind, name] of data.rail.stations) {
    const label = name + ' · ' + kinds[kind];
    const marker = L.circleMarker([lat,lng], {pane, color:'#17213b', weight:1.2, fillColor:color,
      fillOpacity:1, bubblingMouseEvents:false}).addTo(dots);
    if (!dotsByColor.has(color)) dotsByColor.set(color, []);
    dotsByColor.get(color).push(marker);
    marker.bindTooltip(node('span', label), {direction:'top'});
    marker.bindPopup(node('strong', label));
    marker.on('mouseover', () => { activeColor = color; syncHighlight(); });
    marker.on('mouseout', () => { activeColor = null; syncHighlight(); });
  }
  if (point) {
    let nearest;
    for (const [lng,lat,,kind,name] of data.rail.stations) {
      const meters = map.distance(point, [lat,lng]);
      if (!nearest || meters < nearest.meters) nearest = {kind,name,meters};
    }
    if (nearest) detail.append(node('p', 'Ближайшая станция на этой карте — ' + nearest.name + ' (' + kinds[nearest.kind] +
      '), ' + locale(nearest.meters / 1000) + ' км по прямой от выбранной точки.'));
  }
  setZoom();
  listen(context, 'zoomend', setZoom);
  const focusDistrict = e => {
    const f = data.districts.find(feature => feature.properties.slug === e.detail?.slug);
    if (!f || !context.active()) return;
    map.closePopup();
    const b = L.geoJSON(f).getBounds();
    if (motionOk()) map.flyToBounds(b, {maxZoom: 13.5, padding: [36, 36], duration: .6, easeLinearity: .35});
    else map.fitBounds(b, {maxZoom: 13.5, padding: [36, 36], animate: false});
    detail.replaceChildren(makeDistrictCard(f, 'districts'));
  };
  map.getContainer().addEventListener('atlas-focus-district', focusDistrict);
  context.group.once('remove', () => map.getContainer().removeEventListener('atlas-focus-district', focusDistrict));
}

function readSurface(grid) {
  if (surfacePromise) return surfacePromise;
  surfacePromise = (async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + grid.png;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, img.width, img.height);
    const values = new Uint8Array(img.width * img.height);
    const colors = Array.from({length:256}, (_, i) => {
      if (!i) return [0,0,0,0];
      const hex = band(grid.offset + i - 1, heightBands)[2].slice(1);
      const rgb = parseInt(hex,16);
      return [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255];
    });
    for (let i = 0; i < values.length; i++) {
      values[i] = image.data[i*4];
      image.data.set(colors[values[i]], i*4);
    }
    ctx.putImageData(image,0,0);
    return {width:img.width, height:img.height, values, image:canvas.toDataURL('image/png')};
  })().catch(error => {surfacePromise = null; throw error;});
  return surfacePromise;
}

async function terrain(context, grid, cardSlot) {
  const surface = await readSurface(grid);
  if (!context.active()) return;
  const {map,group,point} = context;
  const [[south,west],[north,east]] = grid.bounds;
  const merc = lat => Math.asinh(Math.tan(Math.PI*lat/180));
  const heightAt = ([lat,lon]) => {
    const x = Math.floor(surface.width * (lon-west)/(east-west));
    const y = Math.floor(surface.height * (merc(north)-merc(lat))/(merc(north)-merc(south)));
    if (x < 0 || y < 0 || x >= surface.width || y >= surface.height) return null;
    const code = surface.values[y*surface.width+x];
    return code ? code + grid.offset - 1 : null;
  };
  const overlay = L.imageOverlay(surface.image, grid.bounds, {pane:layerPane(map), interactive:false}).addTo(group);
  const opacity = () => overlay.setOpacity(map.getZoom() > 14 ? .34 : .76);
  opacity();
  listen(context,'zoomend',opacity);
  const heightLabel = meters => meters === null ? 'Нет данных о высоте этой точки' : 'Высота поверхности в ячейке ≈ ' + meters + ' м';
  cardSlot.append(node('p', point ? heightLabel(heightAt(point)) : 'Нажмите на карту, чтобы узнать высоту поверхности.'));
  listen(context, 'click', e => {
    if (!context.active()) return;
    const label = heightLabel(heightAt([e.latlng.lat,e.latlng.lng]));
    cardSlot.replaceChildren(node('p', label));
    if (map.getZoom() < 16) L.popup({maxWidth:220}).setLatLng(e.latlng).setContent(node('strong',label)).openOn(map);
  });
}

async function show(context) {
  const data = await getData();
  if (!context.active()) return;
  const {mode,panel,group,map} = context;
  group.once('remove', () => map.closePopup());
  const block = node('section','','al-layer');
  const heading = node('h2',names[mode]);
  const detail = node('div','','al-detail');
  const notes = node('p','','al-note');
  block.append(heading);
  panel.replaceChildren(block);
  let bands;
  if (mode === 'terrain') {
    bands = heightBands;
    notes.append('Copernicus GLO‑30 (2021), высота относительно EGM2008. Сетка Атласа около 110 м. В модель входят кроны и здания. ',
      link('climate.html#geo-method','Точность и источники'));
  } else if (mode === 'transport') {
    notes.append('Цвет станции соответствует линии. На обзорном масштабе линии показаны схематично. Координаты из справочника HH, ноябрь 2026. ',
      link('transport.html','Транспортная карта и источники'));
  } else if (mode === 'districts') {
    bands = rankBands;
    notes.append('Выше в рейтинге — выше суммарная оценка для жизни. Балл рассчитан для всего района. ', link('reyting/','Факторы и веса рейтинга'));
  } else if (mode === 'prices') {
    bands = data.priceBands.map(([,max,title,color]) => [max,title.replace(/ тыс\. ₽$/,''),color]);
    notes.append(data.priceCaption[0].toUpperCase() + data.priceCaption.slice(1) +
      '. До 84 свежих объявлений на район. При выборе дома показана медианная цена предложения по его району. ', link('housing.html','Карта цен и методика'));
  } else if (mode === 'ecology') {
    bands = ecoBands;
    notes.append('Выше балл — выше модельная нагрузка в районе. Для расчёта учитываются воздух, вода, магистрали и крупные источники. ',
      link('ecology.html','Экокарта, объекты и проверки'));
  }
  if (bands) block.append(legend(bands));
  block.append(detail,notes);
  if (mode === 'terrain') await terrain(context,data.terrain,detail);
  else if (mode === 'transport') transport(context,data,detail);
  else districts(context,data,bands,detail);
}

window.AtlasLayers = {show};
export {show};
