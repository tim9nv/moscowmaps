// The timeline shows the present residential stock grouped by construction year.
// The SVG, house search and selected address stay with the district map.
const asset = path => new URL(path, import.meta.url).href;

export function mount({data, info, nearbyLink, bar, strip, sv, houses, selectAge}) {
  const residential = data.b.filter(row=>row[3]);
  const known = residential.map(row=>row[2]).filter(Boolean);
  if (!known.length) throw Error('Нет дат застройки');
  const first = Math.min(...known), last = Math.max(...known);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'og-toggle';
  toggle.textContent = 'Хронология застройки';
  toggle.setAttribute('aria-pressed', 'false');
  toggle.setAttribute('aria-controls', 'og-timeline');
  bar.append(toggle);
  const panel = document.createElement('div');
  panel.id = 'og-timeline';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="og-summary">
      <label for="og-year">К <b></b> году</label>
      <span class="og-count"></span><button type="button" class="og-play">Запустить</button>
    </div>
    <div class="og-graph" aria-hidden="true"></div>
    <input id="og-year" type="range" min="${first}" max="${last}" value="${last}" aria-label="Год постройки, не позднее">
    <div class="og-ticks"></div>
    <div class="og-explain">Сохранившиеся жилые дома на карте с окрестностями. Серым показаны ${residential.length - known.length} без даты. Снесённые здания не учтены.</div>`;
  strip.after(panel);
  const slider = panel.querySelector('input'), play = panel.querySelector('.og-play');
  const graph = panel.querySelector('.og-graph');
  const histogram = Array(last - first + 1).fill(0);
  known.forEach(year => histogram[year - first]++);
  const max = Math.max(...histogram);
  for (const n of histogram) {
    const column = document.createElement('i');
    column.style.height = (n ? Math.max(12, 100 * n / max) : 3) + '%';
    graph.append(column);
  }
  const ticks = panel.querySelector('.og-ticks');
  for (const year of [first, 1970, 1980, 1991, 2010, last]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = year;
    b.onclick = () => { stop(); slider.value = year; paint(); };
    ticks.append(b);
  }
  let active = false, pickedYear = null, outline, timer;
  const warning = document.createElement('div');
  warning.className = 'og-warning';
  nearbyLink.before(warning);
  function house(year, rings) {
    pickedYear = year || null;
    outline = rings;
    warning.textContent = active && pickedYear > +slider.value
      ? 'Выбранный дом построен позже и показан для ориентира.' : '';
  }
  function paint() {
    const year = +slider.value;
    let count = 0;
    for (const [index, shape] of houses().entries()) {
      const date = residential[index][2];
      shape.classList.toggle('og-future', active && date > year);
      if (date && date <= year) count++;
    }
    panel.querySelector('b').textContent = year;
    panel.querySelector('.og-count').textContent = count + ' из ' + known.length + ' с датой';
    slider.setAttribute('aria-valuetext', year + ' год. Домов с известной датой — ' + count);
    for (let i = 0; i < histogram.length; i++) graph.children[i].classList.toggle('og-built', first+i <= year);
    house(pickedYear, outline);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    play.textContent = 'Запустить';
  }
  function onMode() {
    if (!active) return;
    stop();
    active = false;
    panel.hidden = true;
    toggle.setAttribute('aria-pressed', 'false');
    paint();
  }
  toggle.onclick = () => {
    if (active) return selectAge();
    selectAge();
    active = true;
    for (const button of bar.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button === toggle));
    panel.hidden = false;
    paint();
  };
  slider.oninput = () => { stop(); paint(); };
  play.onclick = () => {
    if (timer) return stop();
    if (+slider.value === last) slider.value = first;
    paint();
    play.textContent = 'Пауза';
    timer = setInterval(() => {
      slider.value = +slider.value + 1;
      paint();
      if (+slider.value === last) stop();
    }, 215);
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  const observer = new ResizeObserver(() => {
    if (!info.hidden) info.style.top = sv.offsetTop + 12 + 'px';
  });
  observer.observe(panel);
  observer.observe(bar);
  observer.observe(strip);

  const walk = document.createElement('button');
  walk.type = 'button';
  walk.className = 'og-walk';
  walk.textContent = 'Пешком от дома';
  nearbyLink.after(walk);
  walk.onclick = () => {
    if (!nearbyLink.hidden) openWalk(new URL(nearbyLink.href), outline, data);
  };
  return {panel, house, onMode};
}

let dependencies;
function walkingTools() {
  if (!dependencies) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = asset('leaflet/leaflet.css');
    document.head.append(css);
    dependencies = Promise.all([import('./leaflet/leaflet.js'), import('./atlas-walk.js?v=20261221')]);
  }
  return dependencies;
}

async function openWalk(link, outline, data) {
  const params = new URLSearchParams(link.hash.slice(1));
  const point = params.get('p').split(',').map(Number);
  const dialog = document.createElement('dialog');
  dialog.className = 'og-dialog';
  dialog.setAttribute('aria-labelledby', 'og-address');
  dialog.innerHTML = `
    <div class="og-heading"><strong id="og-address"></strong>
      <button type="button" aria-label="Вернуться к дому">×</button></div>
    <div class="og-frame" aria-label="Пешие пути от дома"></div>
    <div class="og-result" role="status">Загружаем дорожки…</div>
    <a class="og-near">Парки и другие места рядом →</a>`;
  dialog.querySelector('strong').textContent = params.get('address') || 'Выбранный дом в Отрадном';
  dialog.querySelector('a').href = link.href;
  dialog.querySelector('button').onclick = () => dialog.close();
  const frame = dialog.querySelector('.og-frame'), panel = dialog.querySelector('.og-result');
  document.body.append(dialog);
  let map;
  dialog.onclose = () => { map?.remove(); dialog.remove(); };
  dialog.showModal();
  try {
    await walkingTools();
    if (!dialog.open) return;
    const L = window.L;
    map = L.map(frame, {preferCanvas:true, attributionControl:false, zoomControl:false, scrollWheelZoom:true, touchZoom:true, doubleClickZoom:true, zoomAnimation:true, zoomSnap:0.25, zoomDelta:0.75, wheelPxPerZoomLevel:60, wheelDebounceTime:20, minZoom:13, maxZoom:19}).setView(point, 15);
    const zc = L.control.zoom({position:'topright', zoomInTitle:'Приблизить (+)', zoomOutTitle:'Отдалить (−)'}).addTo(map);
    if (zc.getContainer()) {
      const fsBtn = document.createElement('a');
      fsBtn.className = 'leaflet-control-atlas-fs'; fsBtn.href = '#'; fsBtn.title = 'На весь экран'; fsBtn.setAttribute('aria-label', 'На весь экран'); fsBtn.textContent = '⛶';
      const setFs = on => { frame.classList.toggle('atlas-map-fs', on); fsBtn.textContent = on ? '⤡' : '⛶'; map.invalidateSize(); setTimeout(() => map.invalidateSize(), 120); };
      fsBtn.onclick = async e => { e.preventDefault(); const on = frame.classList.contains('atlas-map-fs') || document.fullscreenElement === frame; if (on) { if (document.fullscreenElement === frame) await document.exitFullscreen?.().catch(() => {}); setFs(false); } else { setFs(true); if (frame.requestFullscreen) await frame.requestFullscreen().catch(() => {}); } };
      document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && frame.classList.contains('atlas-map-fs')) setFs(false); else if (document.fullscreenElement === frame) setFs(true); });
      zc.getContainer().appendChild(fsBtn);
    }
    const attribution = L.control.attribution({prefix:false}).addTo(map);
    attribution.addAttribution('<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>');
    function ring(encoded) {
      let [lon,lat] = data.o;
      const coordinates = [];
      for (let i=0; i<encoded.length; i+=2) {
        lon += encoded[i]/1e5;
        lat += encoded[i+1]/1e5;
        coordinates.push([lat,lon]);
      }
      return coordinates;
    }
    function context(rows, color) {
      if (rows.length) L.polygon(rows.map(row=>[ring(row)]), {stroke:false, fillColor:color, fillOpacity:.9, interactive:false}).addTo(map);
    }
    context(data.g, '#235b47');
    context(data.b.map(row=>row[0]), '#414e74');
    if (outline?.length) L.polygon(outline, {weight:2, color:'#fff', fillColor:'#ffe27c', fillOpacity:.9, interactive:false}).addTo(map);
    L.circleMarker(point, {radius:5, color:'#fff',fillColor:'#f65f3e',fillOpacity:1, weight:2}).bindTooltip('Выбранный дом').addTo(map);
    const group = L.layerGroup().addTo(map);
    addStation(point, map, dialog).catch(() => {}); // The walking graph also works without station data.
    await window.AtlasWalk.show({map,group,point,outline,panel,active:()=>dialog.open,returnParams:link.hash.slice(1)});
  } catch (error) {
    panel.textContent = 'Схему не удалось загрузить. Места у дома доступны по ссылке ниже.';
  }
}

async function addStation(point, map, dialog) {
  const request = await fetch(asset('nearby-home.json?v=20261129-environment'));
  if (!request.ok) return;
  const {stations} = await request.json();
  if (!dialog.open) return;
  const nearest = stations.filter(row=>row[2]==='metro')
    .map(([lon, lat, , name]) => ({name, lat, lon, distance: map.distance(point,[lat,lon])}))
    .sort((a,b)=>a.distance-b.distance)[0];
  if (!nearest) return;
  const {lat, lon, name, distance} = nearest;
  window.L.circleMarker([lat,lon], {color:'#fff', weight:2, fillColor:'#bc3741', fillOpacity:1, radius:6})
    .bindTooltip('м. '+name, {permanent:true, direction:'top'}).addTo(map);
  const station = document.createElement('p');
  station.className = 'og-station';
  const route = document.createElement('a');
  const url = new URL('https://yandex.ru/maps/');
  url.searchParams.set('rtext', point.join(',')+'~'+[lat,lon].join(','));
  url.searchParams.set('rtt','pd');
  route.href = url.href;
  route.target = '_blank';
  route.rel = 'noopener noreferrer';
  route.textContent = 'Пеший маршрут в Яндекс Картах ↗';
  station.append('Метро «'+name+'» · '+Math.round(distance)+' м по прямой. ',route);
  dialog.querySelector('.og-near').before(station);
}
