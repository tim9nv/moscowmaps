(() => {
  const root = document.getElementById("myr");
  const { keys, rows, cap, levels, defaults } = JSON.parse(document.getElementById("myr-data").textContent);
  const sliders = [...root.querySelectorAll("input[type=range]")];
  const budget = root.querySelector("select");
  const list = root.querySelector(".myr-list");
  const more = root.querySelector(".more");
  const panel = root.querySelector(".myr-map-panel");
  const nav = document.querySelector(".topbar");
  const selection = root.querySelector(".myr-selection");
  const message = root.querySelector(".myr-map-message");
  const bySlug = new Map(rows.map(row => [row[0], row]));
  const bands = [
    { min: 8, color: "#76d9a2", label: "8–10" },
    { min: 6, color: "#ded572", label: "6–7,9" },
    { min: 4, color: "#e5a265", label: "4–5,9" },
    { min: 0, color: "#d87578", label: "до 4" }
  ];
  const neutral = { color: "#344670", label: "Вне списка" };
  const areas = new Map();
  let ranked = [];
  let results = new Map();
  let selected = null;
  let showAll = false;
  let map;

  function element(tag, className, content) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  }

  function score(row, weights) {
    let sum = 0;
    let total = 0;
    keys.forEach((key, index) => {
      const value = row[4][index];
      if (value >= 0 && weights[key]) {
        sum += value * weights[key];
        total += weights[key];
      }
    });
    if (!total) return null;
    let value = sum / total;
    for (const key of ["eco", "tr"]) {
      const limit = row[4][keys.indexOf(key)];
      if (weights[key] && limit >= 0) value = Math.min(value, limit + cap);
    }
    return value;
  }

  const formatScore = value => value.toFixed(1).replace(".", ",");
  const formatPrice = price => price ? price + " тыс. ₽/м²" : "цены нет";
  const withinBudget = row => !Number(budget.value) || (row[3] && row[3] <= Number(budget.value));

  function colorFor(slug) {
    const result = results.get(slug);
    return result ? bands.find(band => Number(result.value.toFixed(1)) >= band.min).color : neutral.color;
  }

  function districtLink(row) {
    const link = element("a", "", row[1]);
    link.href = "../rayon/" + row[0] + "/";
    return link;
  }

  function renderList() {
    list.replaceChildren(...ranked.slice(0, showAll ? ranked.length : 15).map(({ row, value }) => {
      const item = element("li", "myr-row", "");
      const name = element("span", "myr-name", "");
      name.append(districtLink(row), element("span", "o", row[2]));
      const price = element("span", "pr", formatPrice(row[3]));
      const result = element("span", "sc", formatScore(value));
      result.style.setProperty("--score-color", colorFor(row[0]));
      item.append(name, price, result);

      if (areas.has(row[0])) {
        const button = element("button", "myr-locate", "");
        button.type = "button";
        button.setAttribute("aria-label", "Показать на карте: " + row[1]);
        button.title = "Показать на карте";
        button.append(element("span", "myr-pin", ""));
        button.addEventListener("click", () => {
          select(row[0]);
          map.fitBounds(areas.get(row[0]).getBounds(), { maxZoom: 12, padding: [32, 32] });
          panel.scrollIntoView({ block: "nearest" });
        });
        item.append(button);
      }
      return item;
    }));
    more.hidden = ranked.length <= 15;
    more.textContent = showAll ? "Показать первые 15" : "Показать все (" + ranked.length + ")";
  }

  function paintArea(slug, layer) {
    const active = slug === selected;
    layer.setStyle({
      fillColor: colorFor(slug),
      fillOpacity: results.has(slug) ? 0.92 : 0.7,
      color: active ? "#fff3c6" : "#101b38",
      weight: active ? 3 : 1
    });
  }

  function renderSelection() {
    const row = bySlug.get(selected);
    if (!row) return;
    const result = results.get(selected);
    let summary = "Выберите хотя бы один важный критерий.";
    if (result) {
      summary = formatScore(result.value) + " из 10 · " + result.rank + "-е место";
    } else if (!withinBudget(row)) {
      summary = row[3] ? "Выше выбранного бюджета" : "Цена неизвестна при выбранном бюджете";
    } else if (sliders.some(slider => Number(slider.value))) {
      summary = "Недостаточно данных по выбранным критериям";
    }
    const detail = element("span", "myr-detail", summary);
    selection.replaceChildren(districtLink(row), detail, element("span", "myr-selection-price", formatPrice(row[3])));
  }

  function select(slug) {
    const previous = selected;
    selected = slug;
    if (areas.has(previous)) paintArea(previous, areas.get(previous));
    const layer = areas.get(slug);
    paintArea(slug, layer);
    layer.bringToFront();
    renderSelection();
  }

  function update() {
    const weights = Object.fromEntries(sliders.map(slider => {
      const level = Number(slider.value);
      root.querySelector("#v-" + slider.dataset.k).textContent = levels[level];
      slider.setAttribute("aria-valuetext", levels[level]);
      return [slider.dataset.k, level];
    }));
    ranked = rows.filter(withinBudget)
      .map(row => ({ row, value: score(row, weights) }))
      .filter(result => result.value !== null)
      .sort((a, b) => b.value - a.value);
    results = new Map(ranked.map((result, index) => [result.row[0], { ...result, rank: index + 1 }]));

    root.querySelector(".cnt").textContent = ranked.length
      ? "Подходит районов: " + ranked.length + "."
      : !Object.values(weights).some(Boolean)
        ? "Выберите хотя бы один важный критерий."
        : "Под выбранные условия районы не найдены.";
    renderList();
    areas.forEach((layer, slug) => paintArea(slug, layer));
    renderSelection();
    try {
      localStorage.setItem("myr", JSON.stringify({ w: weights, b: Number(budget.value) }));
    } catch {}
  }

  try {
    const saved = JSON.parse(localStorage.getItem("myr"));
    if (saved) {
      sliders.forEach(slider => {
        const value = saved.w?.[slider.dataset.k];
        if (Number.isInteger(value) && value >= 0 && value <= 5) slider.value = value;
      });
      if ([...budget.options].some(option => Number(option.value) === saved.b)) budget.value = saved.b;
    }
  } catch {}

  sliders.forEach(slider => slider.addEventListener("input", update));
  budget.addEventListener("change", update);
  more.addEventListener("click", () => {
    showAll = !showAll;
    renderList();
  });
  root.querySelector(".bud .rs").addEventListener("click", () => {
    sliders.forEach(slider => { slider.value = defaults[slider.dataset.k] || 0; });
    budget.value = 0;
    update();
  });
  update();

  async function loadMap() {
    if (!window.L) throw new Error("Leaflet unavailable");
    const response = await fetch("../assets/atlas-layers.json");
    if (!response.ok) throw new Error("District boundaries unavailable");
    const { districts } = await response.json();
    map = L.map("myr-map", {
      scrollWheelZoom: false, attributionControl: false, zoomControl: false,
      zoomSnap: 0.25, minZoom: 7, maxZoom: 14
    });
    L.control.attribution({ prefix: false }).addAttribution(
      'Границы © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    ).addTo(map);
    L.control.zoom({ zoomInTitle: "Приблизить", zoomOutTitle: "Отдалить" }).addTo(map);
    const geometry = L.geoJSON(districts, {
      filter: feature => bySlug.has(feature.properties.slug),
      onEachFeature(feature, layer) {
        const slug = feature.properties.slug;
        areas.set(slug, layer);
        layer.on("click", () => {
          select(slug);
          const card = selection.getBoundingClientRect();
          if (window.matchMedia("(max-width: 760px)").matches && card.bottom > window.innerHeight) {
            selection.scrollIntoView({ block: "nearest" });
          }
        });
      }
    }).addTo(map);
    const fit = () => map.fitBounds(geometry.getBounds(), { padding: [15, 20] });
    fit();
    const resetView = element("button", "myr-fit", "Вся карта");
    resetView.type = "button";
    resetView.addEventListener("click", fit);
    message.parentElement.append(resetView);
    areas.forEach((layer, slug) => paintArea(slug, layer));
    root.querySelector(".myr-key").replaceChildren(...[...bands, neutral].map(band => {
      const item = element("li", "", band.label);
      item.style.setProperty("--band", band.color);
      return item;
    }));
    panel.classList.add("myr-map-ready");
    message.hidden = true;
    const measureLayout = () => {
      root.style.setProperty("--myr-sticky-top", Math.ceil(nav?.getBoundingClientRect().height || 0) + "px");
      root.style.setProperty("--myr-panel-height", Math.ceil(panel.getBoundingClientRect().height) + "px");
    };
    measureLayout();
    const layoutObserver = new ResizeObserver(measureLayout);
    layoutObserver.observe(panel);
    if (nav) layoutObserver.observe(nav);
    renderList();
  }

  loadMap().catch(() => {
    panel.classList.add("myr-map-unavailable");
    message.textContent = "Границы районов не загрузились. Обновите страницу, чтобы открыть карту.";
  });
})();
