/* Shared pan, zoom and label layout for thematic maps. */
function atlasMapControls(svg, features, projection, parks = []) {
  const node = svg.node();
  const width = node.viewBox.baseVal.width;
  const height = node.viewBox.baseVal.height;
  const container = node.closest('.map');
  container.classList.add('interactive-map');
  const layers = svg.selectAll(':scope > g');
  const labels = [];
  svg.selectAll('.ov-lbl').each(function () {
    labels.push({x: +this.getAttribute('x'), y: +this.getAttribute('y'), text: this.textContent, kind: 'okr', min: 1});
  }).remove();
  svg.selectAll('.plabels').remove();
  features.forEach(feature => {
    const point = projection(d3.geoCentroid(feature));
    if (point && point.every(Number.isFinite)) labels.push({x: point[0], y: point[1], text: feature.properties.n, kind: 'district', min: 2});
  });
  parks.filter(park => park.n && !park.dup).sort((a, b) => b.a - a.a).forEach((park, index) => {
    const point = projection(park.c);
    labels.push({x: point[0], y: point[1], text: park.s || park.n, kind: 'park', min: index < 12 ? 1 : index < 40 ? 1.8 : 3});
  });
  const labelLayer = svg.append('g').attr('class', 'atlas-map-labels').attr('aria-hidden', 'true');
  const text = labelLayer.selectAll('text').data(labels).join('text')
    .attr('class', label => 'atlas-label atlas-label-' + label.kind)
    .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
    .text(label => label.text);
  let transform = d3.zoomIdentity;
  function layoutLabels() {
    const renderedWidth = node.getBoundingClientRect().width;
    if (!renderedWidth) return;
    const scale = Math.max(1, width / renderedWidth * .85);
    const boxes = [];
    text.each(function (label) {
      const candidate = d3.select(this);
      const eligible = transform.k >= label.min && !(label.kind === 'okr' && transform.k >= 2.5);
      if (!eligible) {
        candidate.attr('visibility', 'hidden');
        return;
      }
      const x = transform.applyX(label.x), y = transform.applyY(label.y);
      const size = (label.kind === 'okr' ? 13 : label.kind === 'park' ? 10 : 11) * scale;
      candidate.attr('x', x).attr('y', y).style('font-size', size + 'px');
      const box = this.getBBox();
      const collides = boxes.some(other => box.x < other.x + other.width + 5 && box.x + box.width + 5 > other.x && box.y < other.y + other.height + 4 && box.y + box.height + 4 > other.y);
      const visible = box.x >= 5 && box.x + box.width <= width - 5 && box.y >= 5 && box.y + box.height <= height - 5 && !collides;
      candidate.attr('visibility', visible ? null : 'hidden');
      if (visible) boxes.push(box);
    });
  }
  const zoom = d3.zoom().scaleExtent([1, 8]).extent([[0, 0], [width, height]])
    .translateExtent([[0, 0], [width, height]])
    .clickDistance(4)
    .wheelDelta(e => Math.max(-0.42, Math.min(0.42, -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022))))
    .filter(event => {
      if (event.type === 'wheel') {
        if (transform.k <= 1.001 && event.deltaY > 0 && !event.ctrlKey && !event.metaKey) return false;
        return true;
      }
      if (event.type === 'touchstart') return event.touches.length > 1 || transform.k > 1.01;
      return !event.button;
    })
    .on('start', () => { if (transform.k > 1.01) node.style.cursor = 'grabbing'; })
    .on('end', () => { node.style.cursor = transform.k > 1.01 ? 'grab' : ''; })
    .on('zoom', event => {
      transform = event.transform;
      layers.attr('transform', transform);
      node.style.cursor = transform.k > 1.01 ? 'grab' : '';
      node.style.touchAction = transform.k > 1.01 ? 'none' : 'pan-y';
      svg.selectAll('.geo-labels').attr('visibility', transform.k >= 2 ? 'hidden' : null);
      svg.selectAll('.sights .sd circle').attr('r', sight => (sight.t === 'a' ? 2.2 : 3.2) / Math.sqrt(transform.k));
      layoutLabels();
      node.dispatchEvent(new CustomEvent('atlas:zoom', { detail: { k: transform.k } }));
    });
  svg.call(zoom).on('dblclick.zoom', null).style('touch-action', 'pan-y');
  let controls = container.querySelector(':scope > .atlas-zoom');
  if (!controls) {
    controls = document.createElement('div');
    controls.className = 'atlas-zoom';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Масштаб карты');
    [['+', 'Приблизить карту (+)', 1.55], ['−', 'Отдалить карту (−)', 1 / 1.55], ['↺', 'Показать всю карту (0)', 0]].forEach(([symbol, label, factor]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = symbol;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.onclick = () => factor ? svg.transition().duration(180).call(zoom.scaleBy, factor) : svg.transition().duration(200).call(zoom.transform, d3.zoomIdentity);
      controls.append(button);
    });
    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.textContent = '⛶';
    fsBtn.title = 'На весь экран';
    fsBtn.setAttribute('aria-label', 'На весь экран');
    fsBtn.setAttribute('aria-pressed', 'false');
    const setFs = on => {
      container.classList.toggle('atlas-map-fs', on);
      document.body.classList.toggle('atlas-fs-open', on);
      fsBtn.textContent = on ? '⤡' : '⛶';
      fsBtn.title = on ? 'Свернуть (Esc)' : 'На весь экран';
      fsBtn.setAttribute('aria-label', on ? 'Свернуть карту' : 'На весь экран');
      fsBtn.setAttribute('aria-pressed', String(on));
      requestAnimationFrame(layoutLabels);
      setTimeout(layoutLabels, 150);
    };
    fsBtn.onclick = async () => {
      const on = container.classList.contains('atlas-map-fs') || document.fullscreenElement === container;
      if (on) {
        if (document.fullscreenElement === container) await document.exitFullscreen?.().catch(() => {});
        setFs(false);
      } else {
        setFs(true);
        if (container.requestFullscreen) await container.requestFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && container.classList.contains('atlas-map-fs')) setFs(false);
      else if (document.fullscreenElement === container) setFs(true);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && container.classList.contains('atlas-map-fs') && !document.fullscreenElement) setFs(false);
    });
    controls.append(fsBtn);
    (node.parentNode || container).insertBefore(controls, node);
  }
  let hovered = false;
  container.addEventListener('pointerenter', () => { hovered = true; });
  container.addEventListener('pointerleave', () => { hovered = false; });
  document.addEventListener('keydown', e => {
    if (!hovered && !container.contains(document.activeElement)) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); svg.transition().duration(180).call(zoom.scaleBy, 1.55); }
    else if (e.key === '-') { e.preventDefault(); svg.transition().duration(180).call(zoom.scaleBy, 1 / 1.55); }
    else if (e.key === '0') { e.preventDefault(); svg.transition().duration(200).call(zoom.transform, d3.zoomIdentity); }
  });
  if (!container.nextElementSibling?.classList.contains('atlas-zoom-hint')) {
    const hint = document.createElement('p');
    hint.className = 'atlas-zoom-hint';
    hint.textContent = 'Приближайте колёсиком мыши, кнопками +/− или двумя пальцами. При увеличении появятся названия районов и парков.';
    if (!parks.length) hint.textContent = 'Приближайте колёсиком мыши, кнопками +/− или двумя пальцами, чтобы увидеть названия районов.';
    container.insertAdjacentElement('afterend', hint);
  }
  new ResizeObserver(layoutLabels).observe(node);
  document.fonts.ready.then(layoutLabels);
  layoutLabels();
  node.dispatchEvent(new CustomEvent('atlas:zoom', { detail: { k: 1 } }));
  return function fitBounds([[left, top], [right, bottom]]) {
    const scale = Math.max(1, Math.min(8, width / (right - left + 24), height / (bottom - top + 24)));
    const view = d3.zoomIdentity.translate(width / 2, height / 2).scale(scale)
      .translate(-(left + right) / 2, -(top + bottom) / 2);
    svg.call(zoom.transform, zoom.constrain()(view, [[0, 0], [width, height]], zoom.translateExtent()));
  };
}
