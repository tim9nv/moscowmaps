// City landmarks, then district street geometry and collision-checked labels at street scale.
const local = path => new URL(path, import.meta.url);
const geo = ([lon, lat]) => [lat, lon];

async function read(path) {
  const response = await fetch(local(path));
  if (!response.ok) throw new Error(path);
  return response.json();
}

function measured(coords) {
  const points = coords.map(geo);
  return {points, bounds: L.latLngBounds(points)};
}

function labelPosition(map, road) {
  const size = map.getSize();
  const frame = L.bounds([8, 8], [size.x - 8, size.y - 8]);
  let best = null;
  let longest = 0;
  let previous = map.latLngToContainerPoint(road.points[0]);
  for (const point of road.points.slice(1)) {
    const next = map.latLngToContainerPoint(point);
    const part = L.LineUtil.clipSegment(previous, next, frame);
    if (part) {
      const length = part[0].distanceTo(part[1]);
      if (length > longest) {
        longest = length;
        best = part[0].add(part[1]).divideBy(2);
      }
    }
    previous = next;
  }
  return best && map.containerPointToLatLng(best);
}

export async function mountBase(map, opts = {}) {
  const interactiveParks = opts.parkInteractive !== false;
  const parkPrefix = opts.parkPrefix ?? 'parks/';
  const [base, parkData] = await Promise.all([read('atlas-base.json'), read('district-parks.json')]);
  map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  map.createPane('atlas-ground').style.zIndex = '300';
  map.createPane('atlas-names').style.zIndex = '440';
  map.getPane('atlas-names').style.pointerEvents = 'none';
  const renderer = L.canvas({pane: 'atlas-ground', padding: .2});
  const ground = {renderer, pane: 'atlas-ground', interactive: false};
  L.geoJSON(base.outline, {style: {...ground, fillColor: '#1b3041', fillOpacity: 1,
    weight: 1.3, color: '#738998'}, interactive: false}).addTo(map);
  const overview = {};
  for (const kind of ['river', 'rail', 'road']) overview[kind] = base[kind].map(measured);
  const parks = parkData.map(([name, slug, , rings]) => {
    const parts = rings.map(ring => ring.map(geo));
    return {name, slug, parts, bounds: L.latLngBounds(parts.flat())};
  });
  const areas = base.areas.map(([slug, name, bounds, location]) =>
    ({slug, name, bounds: L.latLngBounds(bounds.map(geo)), center: geo(location)}));
  const streets = new Map();
  let version = 0;
  const drawing = L.layerGroup().addTo(map);
  const labels = L.layerGroup().addTo(map);

  function streetFile(slug) {
    if (!streets.has(slug)) {
      const task = read('district-streets/' + slug + '.json').then(rows =>
        rows.map(([rank, name, coords]) => ({rank, name, ...measured(coords)}))).catch(error => {
          streets.delete(slug);
          throw error;
        });
      streets.set(slug, task);
    }
    return streets.get(slug);
  }

  async function paint() {
    const current = ++version;
    const zoom = map.getZoom();
    const bounds = map.getBounds().pad(.12);
    const visible = areas.filter(a => bounds.intersects(a.bounds));
    const files = zoom >= 13 ? await Promise.allSettled(visible.map(a => streetFile(a.slug))) : [];
    if (current !== version) return;
    drawing.clearLayers();
    labels.clearLayers();
    for (const park of parks) {
      if (!bounds.intersects(park.bounds)) continue;
      for (const polygon of park.parts) {
        const shape = L.polygon(polygon, {...ground, interactive: interactiveParks && zoom >= 13, color:'#68ae89',
          weight: zoom >= 14 ? 1.6 : .65, fillColor:'#285f54', fillOpacity:.83}).addTo(drawing);
        if (interactiveParks && zoom >= 13) {
          const link = document.createElement('a');
          link.href = parkPrefix + park.slug;
          link.textContent = park.name;
          shape.bindPopup(link);
        }
      }
    }
    function lineSet(lines, color, weight, dashArray) {
      const paths = lines.filter(l => bounds.intersects(l.bounds)).map(l => l.points);
      if (paths.length) L.polyline(paths, {...ground, color, weight, dashArray}).addTo(drawing);
    }
    lineSet(overview.river, '#61aac7', zoom < 12 ? 1.1 : 2.8);
    lineSet(overview.rail, '#a99eaa', zoom < 12 ? .8 : 1.7, '5 4');
    if (zoom < 13) lineSet(overview.road, '#cfaf78', zoom < 11 ? 1 : 1.65);
    const near = files.filter(f => f.status === 'fulfilled').flatMap(f => f.value)
      .filter(row => bounds.intersects(row.bounds));
    for (const rank of [4, 3, 2, 1]) {
      lineSet(near.filter(row => row.rank === rank), ['','#e4b96e','#c5a97e','#9e978d','#77828a'][rank],
        (zoom >= 16 ? 2.8 : 1.3) * (1.5 - rank / 6));
    }
    const occupied = [];
    const usedNames = new Set();
    function nameAt(point, name, street = false) {
      if (!name || usedNames.has(name)) return;
      const pixel = map.latLngToContainerPoint(point);
      const width = Math.min(188, name.length * 7.6 + 10);
      const size = map.getSize();
      if (pixel.x < width / 2 || pixel.x > size.x - width / 2 || pixel.y < 18 || pixel.y > size.y - 18) return;
      const rect = L.bounds([pixel.x - width / 2 - 4, pixel.y - 12], [pixel.x + width / 2 + 4, pixel.y + 12]);
      if (rect.intersects(L.bounds([6, 6], [59, 104])) ||
          rect.intersects(L.bounds([size.x - 125, 6], [size.x - 6, 63]))) return;
      if (occupied.some(other => rect.intersects(other))) return;
      occupied.push(rect);
      usedNames.add(name);
      const span = document.createElement('span');
      span.textContent = name;
      const icon = L.divIcon({className: 'atlas-label' + (street ? ' street' : ''), html: span,
        iconSize: [width, 20], iconAnchor: [width / 2, 10]});
      L.marker(point, {icon, pane:'atlas-names', interactive:false, keyboard:false}).addTo(labels);
    }
    if (zoom >= 15) {
      near.sort((a,b) => a.rank - b.rank || b.points.length - a.points.length);
      for (const road of near) {
        if (!road.name || usedNames.has(road.name)) continue;
        const position = labelPosition(map, road);
        if (position) nameAt(position, road.name, true);
      }
    } else if (zoom >= 11) {
      for (const area of visible) nameAt(area.center, area.name);
    } else {
      nameAt([55.75,37.61], 'Москва');
      nameAt([55.964,37.22], 'Зеленоград');
    }
  }
  map.on('moveend resize', paint);
  await paint();
}
