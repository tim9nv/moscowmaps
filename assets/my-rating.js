(() => {
  const root = document.getElementById("myr");
  if (!root) return;
  const { keys, labels = {}, rows, cap, levels, defaults, presets = {} } = JSON.parse(document.getElementById("myr-data").textContent);
  const sliders = [...root.querySelectorAll("input[type=range]")];
  const presetBtns = [...root.querySelectorAll(".myr-preset")];
  const budget = root.querySelector("select");
  const list = root.querySelector(".myr-list");
  const top5 = root.querySelector(".myr-top5");
  const liveCnt = root.querySelector(".myr-live-cnt");
  const more = root.querySelector(".more");
  const panel = root.querySelector(".myr-map-panel");
  const nav = document.querySelector(".topbar");
  const selection = root.querySelector(".myr-selection");
  const message = root.querySelector(".myr-map-message");
  const bySlug = new Map(rows.map(row => [row[0], row]));
  const bands = [
    { min: 6.4, color: "#8BEAB5", text: "#0B1330", label: "6,4+ · лидеры" },
    { min: 5.8, color: "#3DB88F", text: "#071612", label: "5,8–6,3 · хорошо" },
    { min: 5.2, color: "#F4D76E", text: "#0B1330", label: "5,2–5,7 · средне" },
    { min: 4.5, color: "#F5A04E", text: "#0B1330", label: "4,5–5,1 · ниже среднего" },
    { min: 0,   color: "#EC5B4C", text: "#0B1330", label: "до 4,5 · слабо" }
  ];
  const neutral = { color: "#223056", text: "#B4C1E4", label: "Вне бюджета" };
  const areas = new Map();
  let ranked = [];
  let results = new Map();
  let currentWeights = {};
  let selected = null;
  let showAll = false;
  let map;

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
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
  const formatPrice = price => price ? "~" + price + " тыс. ₽/м²" : "цены нет";
  const formatFlat = price => price ? "двушка 54 м² ≈ " + (price * 54 / 1000).toFixed(1).replace(".", ",") + " млн ₽" : "";
  const withinBudget = row => !Number(budget.value) || (row[3] && row[3] <= Number(budget.value));

  function bandFor(slug) {
    const result = results.get(slug);
    return result ? bands.find(band => Number(result.value.toFixed(1)) >= band.min) : neutral;
  }

  function colorFor(slug) {
    return bandFor(slug).color;
  }

  function topStrengths(row) {
    const active = keys
      .map((k, idx) => ({ k, w: currentWeights[k] || 0, v: row[4][idx] }))
      .filter(x => x.w > 0 && x.v >= 0)
      .sort((a, b) => (b.v * (1 + b.w * 0.12)) - (a.v * (1 + a.w * 0.12)))
      .slice(0, 2);
    const parts = active.map(x => (labels[x.k] || x.k) + " " + formatScore(x.v));
    if (row[5]) parts.push("до центра " + row[5] + " мин");
    return parts.join(" · ");
  }

  function districtLink(row) {
    const link = element("a", "", row[1]);
    link.href = "../rayon/" + row[0] + "/";
    return link;
  }

  function syncPresetButtons(weights) {
    presetBtns.forEach(btn => {
      const target = presets[btn.dataset.preset];
      const match = target && keys.every(k => (weights[k] || 0) === (target[k] || 0));
      btn.setAttribute("aria-pressed", String(Boolean(match)));
    });
  }

  function renderTop5() {
    if (!top5) return;
    if (liveCnt) {
      liveCnt.textContent = ranked.length ? `из ${ranked.length} районов` : "нет совпадений";
    }
    if (!ranked.length) {
      top5.replaceChildren(element("li", "myr-top5-empty", "Нет районов под выбранный бюджет или критерии."));
      return;
    }
    top5.replaceChildren(...ranked.slice(0, 5).map(({ row, value }, idx) => {
      const li = element("li", "myr-top5-row");
      const rk = element("span", "myr-top5-rk", String(idx + 1));
      const info = element("span", "myr-top5-info");
      const link = districtLink(row);
      const meta = element("small", "", [row[2], row[3] ? `~${row[3]}к/м²` : null, row[5] ? `${row[5]} мин` : null].filter(Boolean).join(" · "));
      info.append(link, meta);
      const badge = element("b", "myr-badge", formatScore(value));
      const b = bandFor(row[0]);
      badge.style.background = b.color;
      badge.style.color = b.text;
      const actions = element("span", "myr-row-actions");
      if (areas.has(row[0])) {
        const loc = element("button", "myr-locate", "");
        loc.type = "button";
        loc.setAttribute("aria-label", "Показать на карте: " + row[1]);
        loc.title = "Показать на карте";
        loc.append(element("span", "myr-pin", ""));
        loc.addEventListener("click", () => {
          select(row[0]);
          map.fitBounds(areas.get(row[0]).getBounds(), { maxZoom: 12, padding: [32, 32] });
        });
        actions.append(loc);
      }
      const cmp = element("button", "cmp-toggle", "⇄");
      cmp.type = "button";
      cmp.dataset.compare = row[0];
      cmp.setAttribute("aria-label", "Сравнить район " + row[1]);
      cmp.title = "Добавить к сравнению";
      actions.append(cmp);
      li.append(rk, info, badge, actions);
      return li;
    }));
    window.AtlasCompare?.syncButtons(top5);
  }

  function renderList() {
    list.replaceChildren(...ranked.slice(0, showAll ? ranked.length : 15).map(({ row, value }) => {
      const item = element("li", "myr-row", "");
      const nameBox = element("span", "myr-name", "");
      const topLine = element("span", "myr-name-top", "");
      topLine.append(districtLink(row), element("span", "o", row[2]));
      const subLine = element("small", "myr-strengths", topStrengths(row));
      nameBox.append(topLine, subLine);

      const priceBox = element("span", "pr", "");
      priceBox.append(element("span", "", formatPrice(row[3])));
      const flat = formatFlat(row[3]);
      if (flat) priceBox.append(element("small", "", flat));

      const b = bandFor(row[0]);
      const result = element("span", "sc", formatScore(value));
      result.style.background = b.color;
      result.style.color = b.text;

      const actions = element("span", "myr-row-actions");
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
        actions.append(button);
      }
      const cmp = element("button", "cmp-toggle", "⇄");
      cmp.type = "button";
      cmp.dataset.compare = row[0];
      cmp.setAttribute("aria-label", "Сравнить район " + row[1]);
      cmp.title = "Добавить к сравнению";
      actions.append(cmp);

      item.append(nameBox, priceBox, result, actions);
      return item;
    }));
    more.hidden = ranked.length <= 15;
    more.textContent = showAll ? "Свернуть до первых 15" : "Показать все районы (" + ranked.length + ")";
    window.AtlasCompare?.syncButtons(list);
  }

  function tooltipText(slug) {
    const row = bySlug.get(slug);
    if (!row) return "";
    const res = results.get(slug);
    const sc = res ? `${formatScore(res.value)} из 10 (#${res.rank})` : "вне выбранного бюджета";
    return `<b>${row[1]}</b> (${row[2]})<br>${sc} · ${formatPrice(row[3])}`;
  }

  function paintArea(slug, layer) {
    const active = slug === selected;
    const inList = results.has(slug);
    layer.setStyle({
      fillColor: colorFor(slug),
      fillOpacity: inList ? 0.88 : 0.42,
      color: active ? "#FFD86B" : "#0B1330",
      weight: active ? 2.8 : 1.05
    });
    if (layer.getTooltip()) {
      layer.setTooltipContent(tooltipText(slug));
    }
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
    const cmp = element("button", "cmp-toggle", "⇄ Сравнить");
    cmp.type = "button";
    cmp.dataset.compare = row[0];
    cmp.dataset.compareLabel = "short";
    selection.replaceChildren(
      districtLink(row),
      element("span", "myr-sel-okr", row[2]),
      detail,
      element("span", "myr-selection-price", formatPrice(row[3]) + (row[5] ? ` · ${row[5]} мин до центра` : "")),
      cmp
    );
    window.AtlasCompare?.syncButtons(selection);
  }

  function select(slug) {
    const previous = selected;
    selected = slug;
    if (areas.has(previous)) paintArea(previous, areas.get(previous));
    const layer = areas.get(slug);
    if (layer) {
      paintArea(slug, layer);
      layer.bringToFront();
    }
    renderSelection();
  }

  function update() {
    currentWeights = Object.fromEntries(sliders.map(slider => {
      const level = Number(slider.value);
      root.querySelector("#v-" + slider.dataset.k).textContent = levels[level];
      slider.setAttribute("aria-valuetext", levels[level]);
      return [slider.dataset.k, level];
    }));
    syncPresetButtons(currentWeights);
    ranked = rows.filter(withinBudget)
      .map(row => ({ row, value: score(row, currentWeights) }))
      .filter(result => result.value !== null)
      .sort((a, b) => b.value - a.value);
    results = new Map(ranked.map((result, index) => [result.row[0], { ...result, rank: index + 1 }]));

    root.querySelector(".cnt").textContent = ranked.length
      ? "Подходит районов: " + ranked.length + (Number(budget.value) ? ` (вторичка до ${budget.value} тыс. ₽/м²).` : " из 125.")
      : !Object.values(currentWeights).some(Boolean)
        ? "Выберите хотя бы один важный критерий."
        : "Под выбранный бюджет районы не найдены — увеличьте потолок цены метра.";
    renderTop5();
    renderList();
    areas.forEach((layer, slug) => paintArea(slug, layer));
    renderSelection();
    try {
      localStorage.setItem("myr", JSON.stringify({ w: currentWeights, b: Number(budget.value) }));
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

  presetBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const target = presets[btn.dataset.preset];
      if (!target) return;
      sliders.forEach(slider => {
        slider.value = target[slider.dataset.k] ?? 0;
      });
      update();
    });
  });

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
        layer.bindTooltip(() => tooltipText(slug), {
          sticky: true,
          className: "myr-tooltip",
          direction: "top",
          offset: [0, -6]
        });
        layer.on("click", () => {
          select(slug);
          const card = selection.getBoundingClientRect();
          if (window.matchMedia("(max-width: 760px)").matches && card.bottom > window.innerHeight) {
            selection.scrollIntoView({ block: "nearest" });
          }
        });
      }
    }).addTo(map);
    const fit = () => map.fitBounds(geometry.getBounds(), { padding: [14, 18] });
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
    renderTop5();
    renderList();
  }

  loadMap().catch(() => {
    panel.classList.add("myr-map-unavailable");
    message.textContent = "Границы районов не загрузились. Обновите страницу, чтобы открыть карту.";
  });
})();
