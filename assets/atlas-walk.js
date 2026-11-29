(() => {
  'use strict';

  const source = new URL('atlas-walk.json', import.meta.url);
  const metersPerMinute = 75;
  const bands = [[15, '#a095db'], [10, '#57aceb'], [5, '#2fdbad']];
  const generations = new WeakMap();
  let pending;

  function meters(a, b) {
    return Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 62550);
  }

  function interpolate(a, b, ratio) {
    return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
  }

  function prepare(raw) {
    const coords = [];
    const adjacent = [];
    for (let i = 0; i < raw.nodes.length; i += 2) {
      coords.push([raw.origin[0] + raw.nodes[i] / 1e6, raw.origin[1] + raw.nodes[i + 1] / 1e6]);
      adjacent.push([]);
    }
    const edges = [];
    for (let i = 0; i < raw.edges.length; i += 3) {
      const a = raw.edges[i], b = raw.edges[i + 1], flags = raw.edges[i + 2];
      const length = meters(coords[a], coords[b]);
      if (!length) continue;
      const edge = {a, b, flags, length};
      if (flags & 1) adjacent[a].push([b, length]);
      if (flags & 2) adjacent[b].push([a, length]);
      edges.push(edge);
    }
    return {coords, adjacent, edges, targets: raw.targets, pilot: raw.pilot, timestamp: raw.timestamp};
  }

  function load() {
    if (!pending) {
      pending = fetch(source).then(response => {
        if (!response.ok) throw Error('Walking network unavailable');
        return response.json();
      }).then(prepare).catch(error => { pending = null; throw error; });
    }
    return pending;
  }

  function snap(net, point) {
    let best = null;
    let nearest = 100;
    for (const edge of net.edges) {
      if (edge.flags & (4 | 8)) continue;
      const a = net.coords[edge.a], b = net.coords[edge.b];
      if (point[0] < Math.min(a[0], b[0]) - 0.001 || point[0] > Math.max(a[0], b[0]) + 0.001 ||
          point[1] < Math.min(a[1], b[1]) - 0.002 || point[1] > Math.max(a[1], b[1]) + 0.002) continue;
      const dx = (b[1] - a[1]) * 62550, dy = (b[0] - a[0]) * 111320;
      const px = (point[1] - a[1]) * 62550, py = (point[0] - a[0]) * 111320;
      const ratio = Math.max(0, Math.min(1, (px * dx + py * dy) / (edge.length ** 2)));
      const xy = interpolate(a, b, ratio), distance = meters(point, xy);
      if (distance < nearest) {
        nearest = distance;
        best = {edge, xy, ratio, offset: distance};
      }
    }
    return best;
  }

  // Ordered by network distance. Stale entries are skipped when popped.
  function push(heap, item) {
    let i = heap.length;
    heap.push(item);
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (heap[parent][0] <= item[0]) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = item;
  }

  function pop(heap) {
    const result = heap[0], last = heap.pop();
    if (!heap.length) return result;
    let i = 0;
    while (2 * i + 1 < heap.length) {
      let child = 2 * i + 1;
      if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
      if (last[0] <= heap[child][0]) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
    return result;
  }

  function solve(net, start) {
    const distances = new Float64Array(net.coords.length).fill(Infinity);
    const previous = new Int32Array(net.coords.length).fill(-1);
    const queue = [];
    const {edge, ratio} = start;
    function seed(node, length) { distances[node] = length; push(queue, [length, node]); }
    if ((edge.flags & 2) || ratio === 0) seed(edge.a, ratio * edge.length);
    if ((edge.flags & 1) || ratio === 1) seed(edge.b, (1 - ratio) * edge.length);
    while (queue.length) {
      const [cost, node] = pop(queue);
      if (cost !== distances[node]) continue;
      for (const [next, length] of net.adjacent[node]) {
        const value = cost + length;
        if (value >= distances[next]) continue;
        distances[next] = value;
        previous[next] = node;
        push(queue, [value, next]);
      }
    }
    return {distances, previous};
  }

  function reachable(net, start, distances, limit) {
    const lines = [];
    for (const edge of net.edges) {
      const {a, b, flags, length} = edge;
      const fromA = (flags & 1) ? Math.min(1, (limit - distances[a]) / length) : 0;
      const fromB = (flags & 2) ? Math.min(1, (limit - distances[b]) / length) : 0;
      const pa = net.coords[a], pb = net.coords[b];
      if (fromA + Math.max(0, fromB) >= 1 || fromB >= 1) {
        lines.push([pa, pb]);
      } else {
        if (fromA > 0) lines.push([pa, interpolate(pa, pb, fromA)]);
        if (fromB > 0) lines.push([pb, interpolate(pb, pa, fromB)]);
      }
      if (edge === start.edge) {
        const low = (flags & 2) ? Math.max(0, start.ratio - limit / length) : start.ratio;
        const high = (flags & 1) ? Math.min(1, start.ratio + limit / length) : start.ratio;
        if (high > low) lines.push([interpolate(pa, pb, low), interpolate(pa, pb, high)]);
      }
    }
    return lines;
  }

  function describeDistance(value) {
    return value < 1000 ? Math.round(value) + ' м' : (value / 1000).toLocaleString('ru-RU', {maximumFractionDigits: 2}) + ' км';
  }

  function draw({map, group, panel}, net, start) {
    const {distances, previous} = solve(net, start);
    let outer;
    for (const [minutes, color] of bands) {
      const parts = reachable(net, start, distances, minutes * metersPerMinute);
      if (!parts.length) continue;
      const line = L.polyline(parts, {color, weight: 3, opacity: .9, interactive: false, smoothFactor: .5}).addTo(group);
      if (!outer) outer = line.getBounds();
    }
    let target;
    for (const item of net.targets) {
      if (Number.isFinite(distances[item[0]]) && (!target || distances[item[0]] < distances[target[0]])) target = item;
    }
    let routeBounds;
    if (target) {
      const path = [];
      for (let n = target[0]; n !== -1; n = previous[n]) path.push(net.coords[n]);
      path.push(start.xy);
      path.reverse();
      L.polyline(path, {color: '#282238', weight: 8, opacity: .92, interactive: false}).addTo(group);
      routeBounds = L.polyline(path, {color: '#ffc268', weight: 4, opacity: 1, interactive: false}).addTo(group).getBounds();
      L.circleMarker(net.coords[target[0]], {radius: 7, color: '#362a1e', fillColor: '#ffc268', fillOpacity: 1, weight: 2})
        .bindTooltip('Подход к долине Чермянки').addTo(group);
    }
    L.circleMarker(start.xy, {radius: 5, color: '#22324c', fillColor: '#fff', fillOpacity: 1, weight: 2})
      .bindTooltip('Начало пути').addTo(group);
    const top = document.createElement('div');
    if (target) {
      const length = distances[target[0]];
      const summary = document.createElement('p');
      const heading = document.createElement('strong');
      heading.textContent = 'До дорожек парка «Яуза» · ' + Math.max(1, Math.ceil(length / metersPerMinute)) + ' мин';
      summary.append(heading, document.createElement('br'),
        describeDistance(length) + ' по сети, ' + describeDistance(meters(start.xy, net.coords[target[0]])) +
        ' по прямой до той же точки.');
      top.append(summary);
    } else {
      const text = document.createElement('p');
      text.textContent = 'От выбранного места связного пути к парку в данных нет.';
      top.append(text);
    }
    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:.4rem';
    function addFit(label, bounds) {
      if (!bounds || !bounds.isValid()) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => {
        const frame = map.getContainer();
        frame.dispatchEvent(new Event('atlas-map-show-area'));
        map.fitBounds(bounds, {padding: [22, 22], maxZoom: 17, animate: false});
        if (matchMedia('(max-width: 760px)').matches) frame.scrollIntoView({block: 'start'});
      });
      controls.append(button);
    }
    addFit('Показать путь целиком', routeBounds);
    addFit('Охват за 15 минут', outer);
    top.append(controls);
    const legend = document.createElement('p');
    legend.setAttribute('aria-label', 'Пешая доступность по дорожкам');
    for (const [minutes, color] of [...bands].reverse()) {
      const item = document.createElement('span');
      item.style.cssText = 'display:inline-flex;align-items:center;margin-right:.8rem;gap:.3rem';
      const swatch = document.createElement('i');
      swatch.style.cssText = 'width:1rem;height:4px;display:inline-block;background:' + color;
      item.append(swatch, 'до ' + minutes + ' мин');
      legend.append(item);
    }
    top.append(legend);
    const details = document.createElement('details');
    details.innerHTML = '<summary>Откуда путь и время</summary>';
    const notes = document.createElement('p');
    notes.textContent = 'Начало расчёта — ближайший нанесённый путь, в ' + Math.round(start.offset) +
      ' м от выбранной точки по прямой. Выход из подъезда и ожидание светофоров в расчёт не входят. Скорость — 4,5 км/ч. Возможны лестницы и временные перекрытия.';
    details.append(notes);
    const footnote = document.createElement('p');
    footnote.append('Цель — ближайшая по сети из ' + net.targets.length +
      ' отмеченных дорожек, пересекающих контур долины Чермянки. Границу взяли из карты Атласа, проходы — из ');
    const osm = document.createElement('a');
    osm.href = 'https://www.openstreetmap.org/copyright';
    osm.textContent = '© OpenStreetMap (ODbL)';
    footnote.append(osm, ' на ' + net.timestamp.slice(0,10).split('-').reverse().join('.') + '. ');
    if (target) {
      const targetMap = document.createElement('a');
      targetMap.href = 'https://www.openstreetmap.org/way/' + target[2];
      targetMap.textContent = 'Дорожка на исходной карте';
      footnote.append(targetMap);
    }
    details.append(footnote);
    top.append(details);
    panel.replaceChildren(top);
  }

  async function show(options) {
    const {point, panel, active} = options;
    const generation = (generations.get(panel) || 0) + 1;
    generations.set(panel, generation);
    const current = () => generations.get(panel) === generation && active();
    if (!point) {
      panel.textContent = 'Выберите адрес в Отрадном или у долины Чермянки, чтобы увидеть дорожки на 5, 10 и 15 минут.';
      return;
    }
    panel.textContent = 'Загружаем пешеходные пути…';
    try {
      const net = await load();
      if (!current()) return;
      const [west, south, east, north] = net.pilot;
      if (point[0] < south || point[0] > north || point[1] < west || point[1] > east) {
        panel.textContent = 'Пеший расчёт пока доступен в Отрадном и соседних кварталах у долины Чермянки.';
        return;
      }
      const start = snap(net, point);
      if (!start) {
        panel.textContent = 'В пределах 100 м от этой точки нет связного пешеходного пути в данных.';
        return;
      }
      draw(options, net, start);
    } catch {
      if (current()) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Загрузить пути ещё раз';
        retry.onclick = () => show(options);
        panel.replaceChildren('Не удалось загрузить пешеходную сеть. ', retry);
      }
    }
  }

  window.AtlasWalk = {show};
})();
