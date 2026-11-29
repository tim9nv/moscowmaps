(() => {
  const url = new URL("atlas-profile.json", import.meta.url);
  const svgNS = "http://www.w3.org/2000/svg";
  const ink = "#ffd780";
  const water = "#80e4ed";
  let data;

  function getData() {
    if (!data) {
      data = fetch(url).then(response => {
        if (!response.ok) throw new Error("Profile data unavailable");
        return response.json();
      }).catch(error => {
        data = null;
        throw error;
      });
    }
    return data;
  }

  function svgNode(parent, tag, attrs, label) {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (label !== undefined) node.textContent = label;
    parent.append(node);
    return node;
  }

  const formatKm = metres => (metres / 1000).toLocaleString("ru-RU", {maximumFractionDigits: 2});

  function makeChart(svg, samples, marks) {
    const right = 348, left = 36, top = 27, bottom = 108;
    const elevations = samples.map(sample => sample[2]);
    const lo = Math.floor(Math.min(...elevations) / 10) * 10;
    const hi = Math.ceil(Math.max(...elevations) / 10) * 10;
    const total = samples.at(-1)[0];
    const x = d => left + d / total * (right - left);
    const y = h => bottom - (h - lo) / (hi - lo) * (bottom - top);
    for (let h = lo; h <= hi; h += 10) {
      svgNode(svg, "line", {class: "ap-grid", x1: left, x2: right, y1: y(h), y2: y(h)});
      svgNode(svg, "text", {class: "ap-axis", x: left - 6, y: y(h) + 3, "text-anchor": "end"}, h);
    }
    svgNode(svg, "text", {class: "ap-axis", x: left - 6, y: 13, "text-anchor": "end"}, "м");
    for (const d of [0, 1000, 2000]) {
      svgNode(svg, "text", {class: "ap-axis", x: x(d), y: 125, "text-anchor": d ? "middle" : "start"}, formatKm(d));
    }
    svgNode(svg, "text", {class: "ap-axis", x: right, y: 125, "text-anchor": "end"}, "км");

    const line = samples.map(([d, , h], i) =>
      (i ? "L" : "M") + x(d).toFixed(2) + " " + y(h).toFixed(2)).join(" ");
    svgNode(svg, "path", {class: "ap-fill", d: line + " L" + right + " " + bottom + " H" + left + " Z"});
    svgNode(svg, "path", {class: "ap-line", d: line});
    for (const mark of marks.filter(mark => mark.kind === "river")) {
      const [d, , h] = samples[mark.i];
      const cx = x(d), cy = y(h);
      svgNode(svg, "line", {class: "ap-river-guide", x1: cx, x2: cx, y1: top - 7, y2: cy});
      svgNode(svg, "circle", {class: "ap-river-dot", cx, cy, r: 2.6});
      svgNode(svg, "text", {class: "ap-river-name", x: cx, y: 13, "text-anchor": "middle"}, mark.short);
    }
    const guide = svgNode(svg, "line", {class: "ap-guide", y1: top, y2: bottom});
    const dot = svgNode(svg, "circle", {class: "ap-dot", r: 4.5});
    return {
      move(sample) {
        const cx = x(sample[0]);
        guide.setAttribute("x1", cx);
        guide.setAttribute("x2", cx);
        dot.setAttribute("cx", cx);
        dot.setAttribute("cy", y(sample[2]));
      },
      distance(event) {
        const point = svg.createSVGPoint();
        point.x = event.clientX;
        point.y = event.clientY;
        const local = point.matrixTransform(svg.getScreenCTM().inverse());
        return (local.x - left) / (right - left) * total;
      },
    };
  }

  async function show({map, group, panel, active}) {
    panel.textContent = "Загружаем профиль высот…";
    let profile;
    try {
      profile = await getData();
    } catch {
      if (active()) {
        panel.innerHTML = '<p>Не удалось загрузить высоты. <button type="button">Попробовать ещё раз</button></p>';
        panel.querySelector("button").onclick = () => show({map, group, panel, active});
      }
      return;
    }
    if (!active()) return;
    const {latitude, samples, marks} = profile;
    panel.innerHTML = `<section class="atlas-profile" aria-label="Поперечный профиль высот">
      <h3>Через две речные долины</h3>
      <p class="ap-deck">От улицы Бестужевых через Чермянку и Яузу до Чукотского проезда. Прямая линия с запада на восток.</p>
      <button type="button" class="ap-show">Показать разрез на карте</button>
      <div class="ap-chart">
        <div class="ap-readout"><strong></strong><span></span></div>
        <svg viewBox="0 0 360 134" aria-hidden="true"></svg>
        <label>Положение на разрезе
          <input type="range" min="0" step="1">
        </label>
      </div>
      <details><summary>Как измеряли высоту</summary>
        <p class="ap-method"></p>
        <p>Модель учитывает крыши зданий и кроны деревьев. Для исходного продукта 90 % абсолютных ошибок по высоте меньше 4 м. У отдельной точки ошибка может быть больше.</p>
        <p><a class="ap-source">Паспорт Copernicus DEM</a> · <a class="ap-tile">Исходный GeoTIFF</a></p>
        <small lang="en">Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.</small>
      </details>
    </section>`;
    const el = panel.querySelector(".atlas-profile");
    const find = selector => el.querySelector(selector);
    find(".ap-method").textContent = profile.source + ". " + samples.length +
      " точки примерно через 30 м. Для каждой взята ближайшая исходная ячейка. Высоты округлены до метра и отсчитаны от геоида EGM2008.";
    find(".ap-source").href = profile.sourceUrl;
    find(".ap-tile").href = profile.tileUrl;
    const slider = find("input");
    slider.max = samples.length - 1;
    const strong = find(".ap-readout strong"), detail = find(".ap-readout span");
    const svg = find("svg");
    const chart = makeChart(svg, samples, marks);
    const positions = samples.map(([, lon]) => [latitude, lon]);
    const bounds = L.latLngBounds(positions);
    L.polyline(positions, {color: "#192b37", opacity: .95, weight: 7, interactive: false}).addTo(group);
    const trace = L.polyline(positions, {color: ink, weight: 3, opacity: 1}).addTo(group);

    const labels = marks.map(mark => {
      const node = document.createElement("span");
      node.textContent = mark.short + " · " + samples[mark.i][2] + " м";
      const marker = L.circleMarker(positions[mark.i], {
        color: "#192b37", weight: 2, fillOpacity: 1, radius: 5,
        fillColor: mark.kind === "river" ? water : ink,
      }).bindTooltip(node, {
        className: "ap-map-label", direction: "top", offset: [0, -5], opacity: 1,
      }).addTo(group);
      marker.on("click", () => select(mark.i));
      return {marker, mark};
    });
    const current = L.circleMarker(positions[0], {
      color: "#192b37", weight: 3, radius: 7, fillColor: "#fff", fillOpacity: 1, interactive: false,
    }).addTo(group);

    function refreshLabels() {
      let lastRight = -Infinity;
      const zoom = map.getZoom();
      for (const {marker, mark} of labels) {
        const size = (mark.short.length + 8) * 3.7 + 8;
        const x = map.latLngToContainerPoint(positions[mark.i]).x;
        if (zoom >= 13 && x - size > lastRight + 4) {
          marker.openTooltip();
          lastRight = x + size;
        } else {
          marker.closeTooltip();
        }
      }
    }
    map.on("zoomend", refreshLabels);
    group.once("remove", () => map.off("zoomend", refreshLabels));
    refreshLabels();

    function select(index) {
      const sample = samples[index];
      const mark = marks.find(item => item.i === index);
      slider.value = index;
      strong.textContent = sample[2] + " м";
      detail.textContent = (mark ? mark.name + " · " : "") + formatKm(sample[0]) + " км от начала";
      slider.setAttribute("aria-valuetext", detail.textContent + ", высота " + sample[2] + " м");
      chart.move(sample);
      current.setLatLng(positions[index]);
    }
    function closest(value, column) {
      let best = 0;
      for (let i = 1; i < samples.length; i++) {
        if (Math.abs(samples[i][column] - value) < Math.abs(samples[best][column] - value)) best = i;
      }
      return best;
    }
    trace.on("click", event => select(closest(event.latlng.lng, 1)));
    slider.oninput = () => select(Number(slider.value));
    svg.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      svg.setPointerCapture(event.pointerId);
      select(closest(chart.distance(event), 0));
    };
    svg.onpointermove = event => {
      if (svg.hasPointerCapture(event.pointerId) || event.pointerType === "mouse") {
        select(closest(chart.distance(event), 0));
      }
    };
    const showButton = find(".ap-show");
    showButton.onclick = () => {
      map.fitBounds(bounds, {padding: [26, 24], maxZoom: 16, animate: false});
      if (narrow.matches) map.getContainer().scrollIntoView({block: "start"});
      refreshLabels();
    };
    // On a phone the map and the section line must remain visible together.
    const narrow = window.matchMedia("(max-width: 760px)");
    const frame = map.getContainer().closest(".house-map-frame");
    const chartBox = find(".ap-chart");
    const dock = document.createElement("div");
    dock.className = "ap-mobile-profile";
    function placeChart() {
      if (narrow.matches && frame) {
        frame.after(dock);
        dock.append(showButton, chartBox);
      } else {
        find("details").before(showButton, chartBox);
        dock.remove();
      }
    }
    placeChart();
    narrow.addEventListener("change", placeChart);
    group.once("remove", () => {
      narrow.removeEventListener("change", placeChart);
      dock.remove();
    });
    select(marks.find(mark => mark.kind === "river").i);
  }

  window.AtlasProfile = {show};
})();
