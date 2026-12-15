(() => {
  const controls = document.getElementById("myr");
  const panel = document.getElementById("myr-map-panel");
  const resultsSec = document.getElementById("myr-results");
  if (!controls || !panel || !resultsSec) return;

  const { keys, labels = {}, rows, cap, levels, defaults, presets = {} } = JSON.parse(
    document.getElementById("myr-data").textContent
  );
  const sliders = [...controls.querySelectorAll("input[type=range]")];
  const presetBtns = [...controls.querySelectorAll(".myr-preset")];
  const budget = controls.querySelector("#myr-budget") || controls.querySelector("select");
  const okrugSelect = controls.querySelector("#myr-okrug");
  const resetBtn = controls.querySelector(".bud .rs");
  const list = resultsSec.querySelector(".myr-list");
  const podiumStrip = document.getElementById("myr-podium-strip");
  const sortBtns = [...resultsSec.querySelectorAll(".myr-sort button[data-sort]")];
  const top5 = resultsSec.querySelector(".myr-top5");
  const liveCnt = resultsSec.querySelector(".myr-live-cnt");
  const cntEl = resultsSec.querySelector(".cnt");
  const more = resultsSec.querySelector(".more");
  const selection = document.getElementById("myr-selection");
  const legendEl = document.getElementById("myr-key");

  const bySlug = new Map(rows.map(row => [row[0], row]));
  const bands = [
    { min: 6.4, color: "#38C493", text: "#061A13", label: "6,4+ · лидеры" },
    { min: 5.8, color: "#228B82", text: "#F2FBF9", label: "5,8–6,3 · хорошо" },
    { min: 5.2, color: "#1D5E86", text: "#F2F7FF", label: "5,2–5,7 · средне" },
    { min: 4.5, color: "#173B6B", text: "#E4EEFF", label: "4,5–5,1 · ниже среднего" },
    { min: 0,   color: "#112347", text: "#B4C1E4", label: "до 4,5 · слабо" }
  ];
  const neutral = { color: "#0B142B", text: "#8B9BC8", label: "Вне фильтра" };
  const capLabels = { eco: "экология", tr: "метро и электрички" };

  const areas = new Map();
  let ranked = [];
  let results = new Map();
  let currentWeights = {};
  let pinnedSlug = null;
  let hoverSlug = null;
  let showAll = false;
  let listSort = "score";
  let mapReady = false;
  let focusDistrict = null;

  function buildShareUrl() {
    const params = new URLSearchParams();
    params.set("w", keys.map(k => `${k}:${currentWeights[k] ?? 0}`).join(","));
    if (Number(budget.value)) params.set("b", String(budget.value));
    if (okrugSelect?.value) params.set("o", okrugSelect.value);
    if (pinnedSlug) params.set("d", pinnedSlug);
    return `${location.origin}${location.pathname}?${params.toString()}`;
  }

  async function copyShareText(text, btn, idleLabel) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.append(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {}
    }
    btn.textContent = ok ? "✓ Ссылка скопирована" : "Ссылка в адресной строке";
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = idleLabel; }, 2200);
  }

  // Поиск района внутри панели управления
  const searchWrap = element("div", "myr-search");
  const searchInput = element("input", "myr-search-inp");
  searchInput.type = "search";
  searchInput.id = "myr-search";
  searchInput.placeholder = "Найти район по названию…";
  searchInput.setAttribute("aria-label", "Найти район");
  searchInput.autocomplete = "off";
  const searchDrop = element("div", "myr-search-drop");
  searchDrop.hidden = true;
  searchWrap.append(searchInput, searchDrop);
  controls.prepend(searchWrap);

  function renderSearchDrop(q) {
    const query = q.trim().toLowerCase().replace(/ё/g, "е");
    if (!query) {
      searchDrop.hidden = true;
      searchDrop.replaceChildren();
      return;
    }
    const matches = rows
      .filter(r => r[1].toLowerCase().replace(/ё/g, "е").includes(query))
      .sort((a, b) => {
        const as = a[1].toLowerCase().replace(/ё/g, "е").startsWith(query) ? 0 : 1;
        const bs = b[1].toLowerCase().replace(/ё/g, "е").startsWith(query) ? 0 : 1;
        return as - bs || a[1].localeCompare(b[1], "ru");
      })
      .slice(0, 8);
    if (!matches.length) {
      searchDrop.replaceChildren(element("div", "myr-search-empty", "Район не найден"));
      searchDrop.hidden = false;
      return;
    }
    searchDrop.replaceChildren(
      ...matches.map(r => {
        const btn = element("button", "myr-search-item");
        btn.type = "button";
        const nm = element("span", "", r[1]);
        const res = results.get(r[0]);
        const meta = element("small", "", `${r[2]}${res ? " · " + formatScore(res.value) : ""}`);
        btn.append(nm, meta);
        btn.addEventListener("click", () => {
          searchInput.value = r[1];
          searchDrop.hidden = true;
          pinDistrict(r[0], true);
        });
        return btn;
      })
    );
    searchDrop.hidden = false;
  }

  searchInput.addEventListener("input", () => renderSearchDrop(searchInput.value));
  searchInput.addEventListener("focus", () => { if (searchInput.value.trim()) renderSearchDrop(searchInput.value); });
  searchInput.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const first = searchDrop.querySelector(".myr-search-item");
      if (first) {
        e.preventDefault();
        first.click();
      }
    } else if (e.key === "Escape") {
      searchDrop.hidden = true;
    }
  });
  document.addEventListener("click", e => {
    if (!searchWrap.contains(e.target)) searchDrop.hidden = true;
  });

  const shareBtn = element("button", "myr-share", "Поделиться");
  shareBtn.type = "button";
  shareBtn.addEventListener("click", () => {
    const url = buildShareUrl();
    try { history.replaceState(null, "", url); } catch {}
    copyShareText(url, shareBtn, "Поделиться");
  });
  resetBtn.after(shareBtn);

  const defaultSelectionHint =
    "Наведите курсор на район для предпросмотра или нажмите, чтобы закрепить разбор его балла.";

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
    const raw = sum / total;
    let value = raw;
    let lim = null;
    for (const key of ["eco", "tr"]) {
      const limit = row[4][keys.indexOf(key)];
      if (weights[key] && limit >= 0 && limit + cap < value) {
        value = limit + cap;
        lim = key;
      }
    }
    return { value, raw, lim };
  }

  const formatScore = value => value.toFixed(1).replace(".", ",");
  const formatPrice = price => (price ? `~${price} тыс. ₽/м²` : "цены нет");
  const formatFlat = price => (price ? `54 м² ≈ ${(price * 54 / 1000).toFixed(1).replace(".", ",")} млн ₽` : "");
  const withinBudget = row => !Number(budget.value) || (row[3] && row[3] <= Number(budget.value));
  const withinOkrug = row => !okrugSelect || !okrugSelect.value || row[2] === okrugSelect.value;

  function bandFor(slug) {
    const result = results.get(slug);
    return result ? bands.find(band => Number(result.value.toFixed(1)) >= band.min) || bands[bands.length - 1] : neutral;
  }

  function colorFor(slug) {
    return bandFor(slug).color;
  }

  function breakdown(row, limit = 2) {
    const active = keys
      .map((k, idx) => ({ k, w: currentWeights[k] || 0, v: row[4][idx] }))
      .filter(x => x.w > 0 && x.v >= 0)
      .sort((a, b) => b.v * (1 + b.w * 0.12) - a.v * (1 + a.w * 0.12))
      .slice(0, limit);
    return active.map(x => `${labels[x.k] || x.k} ${formatScore(x.v)}`);
  }

  function topStrengths(row) {
    const parts = breakdown(row, 2);
    if (row[5]) parts.push(`до центра ${row[5]} мин`);
    return parts.join(" · ");
  }

  function districtLink(row) {
    const link = element("a", "", row[1]);
    link.href = `../rayon/${row[0]}/`;
    return link;
  }

  function tooltipText(slug) {
    const row = bySlug.get(slug);
    if (!row) return "";
    const res = results.get(slug);
    const sc = res ? `${formatScore(res.value)} из 10 (${res.rank}-е место)` : "вне выбранного бюджета";
    return `${row[1]} (${row[2]}) — ${sc}, ${formatPrice(row[3])}`;
  }

  function syncPresetButtons(weights) {
    presetBtns.forEach(btn => {
      const target = presets[btn.dataset.preset];
      const match = target && keys.every(k => (weights[k] || 0) === (target[k] || 0));
      btn.setAttribute("aria-pressed", String(Boolean(match)));
    });
  }

  function paintArea(slug, entry) {
    if (!entry) return;
    const isSel = slug === pinnedSlug;
    const inList = results.has(slug);
    entry.path
      .classed("sel", isSel)
      .style("fill", colorFor(slug))
      .style("fill-opacity", inList ? 0.92 : 0.34);
    if (isSel) entry.path.raise();
    if (entry.title) entry.title.text(tooltipText(slug));
  }

  function paintAll() {
    areas.forEach((entry, slug) => paintArea(slug, entry));
  }

  function renderLegend() {
    if (!legendEl) return;
    legendEl.innerHTML =
      `<span><b>Балл:</b></span>` +
      [...bands, neutral]
        .map(b => `<span><i style="background:${b.color}"></i>${b.label}</span>`)
        .join("");
  }

  function renderPodiumStrip() {
    if (!podiumStrip) return;
    if (!ranked.length) {
      podiumStrip.replaceChildren(element("span", "myr-ps-lbl", "Лидеры: нет районов под фильтр"));
      return;
    }
    const label = element("span", "myr-ps-lbl", "Топ-3 сейчас");
    const btns = ranked.slice(0, 3).map(({ row, value }, idx) => {
      const btn = element("button", "myr-ps-btn" + (pinnedSlug === row[0] ? " is-active" : ""));
      btn.type = "button";
      const rk = element("span", "myr-ps-rk myr-ps-rk-" + (idx + 1), String(idx + 1));
      const nm = element("span", "myr-ps-nm", row[1]);
      const sc = element("span", "myr-ps-sc", formatScore(value));
      btn.append(rk, nm, sc);
      btn.addEventListener("click", () => pinDistrict(row[0], true));
      return btn;
    });
    podiumStrip.replaceChildren(label, ...btns);
  }

  function renderSelection() {
    if (!selection) return;
    const activeSlug = pinnedSlug || hoverSlug || (ranked[0]?.row[0] ?? null);
    const isAutoLeader = !pinnedSlug && !hoverSlug && Boolean(activeSlug);
    const row = activeSlug ? bySlug.get(activeSlug) : null;
    selection.classList.toggle("is-pinned", Boolean(pinnedSlug && row));
    if (!row) {
      selection.textContent = defaultSelectionHint;
      return;
    }

    const result = results.get(activeSlug);
    const band = bandFor(activeSlug);

    const head = element("div", "myr-sel-head");
    if (result) {
      const scoreBadge = element("b", "myr-sel-sc", formatScore(result.value));
      scoreBadge.style.background = band.color;
      scoreBadge.style.color = band.text;
      head.append(scoreBadge);
    } else {
      const scoreBadge = element("b", "myr-sel-sc", "—");
      scoreBadge.style.background = neutral.color;
      scoreBadge.style.color = neutral.text;
      head.append(scoreBadge);
    }

    const titleLink = districtLink(row);
    titleLink.className = "myr-sel-name";
    head.append(titleLink);

    const metaSpan = element(
      "span",
      "myr-sel-okr",
      result ? `${row[2]} · ${result.rank}-е из ${ranked.length}` : `${row[2]} · вне фильтра`
    );
    head.append(metaSpan);

    if (isAutoLeader) {
      head.append(element("span", "myr-auto-tag", "№1 сейчас"));
    } else if (pinnedSlug === activeSlug) {
      const pinTag = element("span", "myr-pin-tag", "Закреплено");
      const unpinBtn = element("button", "myr-unpin", "×");
      unpinBtn.type = "button";
      unpinBtn.title = "Снять фиксацию района";
      unpinBtn.setAttribute("aria-label", "Снять фиксацию района");
      unpinBtn.addEventListener("click", () => {
        pinnedSlug = null;
        hoverSlug = null;
        paintAll();
        renderPodiumStrip();
        renderSelection();
      });
      head.append(pinTag, unpinBtn);
    }

    const facts = element("div", "myr-sel-facts");
    const factParts = [
      formatPrice(row[3]),
      formatFlat(row[3]),
      row[5] ? `${row[5]} мин до центра` : null
    ].filter(Boolean);
    facts.textContent = factParts.join(" · ");

    const details = element("div", "myr-sel-breakdown");
    if (result) {
      const items = keys
        .map((k, idx) => ({ k, label: labels[k] || k, w: currentWeights[k] || 0, v: row[4][idx] }))
        .filter(x => x.w > 0 && x.v >= 0)
        .sort((a, b) => b.w - a.w || b.v - a.v)
        .slice(0, 6);
      if (items.length) {
        const bars = element("div", "myr-bars");
        items.forEach(x => {
          const rEl = element("div", "myr-bar-row");
          const lblEl = element("span", "myr-bar-lbl", x.label);
          const track = element("i", "myr-bar-track");
          const fill = element("b", "myr-bar-fill");
          const pct = Math.max(4, Math.min(100, Math.round(x.v * 10)));
          fill.style.width = `${pct}%`;
          fill.style.background = x.v >= 6.5 ? "#38C493" : x.v >= 4.5 ? "#5BA8E6" : "#D99652";
          track.append(fill);
          const valEl = element("em", "myr-bar-val", formatScore(x.v));
          rEl.append(lblEl, track, valEl);
          bars.append(rEl);
        });
        details.append(bars);
      }
      if (result.lim) {
        details.append(element("div", "myr-cap-note", `Потолок балла ограничен критерием «${capLabels[result.lim] || result.lim}»`));
      }
    } else if (!withinOkrug(row)) {
      details.textContent = `Район относится к округу ${row[2]} (выбран фильтр ${okrugSelect.value}).`;
    } else if (!withinBudget(row)) {
      details.textContent = row[3]
        ? `Медиана ~${row[3]} тыс. ₽/м² выше выбранного бюджета (до ${budget.value} тыс. ₽/м²).`
        : "Нет данных по цене метра при включённом фильтре бюджета.";
    } else {
      details.textContent = "Выберите хотя бы один важный критерий слева.";
    }

    const actions = element("div", "myr-sel-actions");
    const goBtn = element("a", "myr-card-go", "Страница района →");
    goBtn.href = `../rayon/${row[0]}/`;
    const sunBtn = element("a", "myr-card-sun", "☀ Солнце 3D");
    sunBtn.href = `../sun.html`;
    const cmp = element("button", "cmp-toggle", "⇄ Сравнить");
    cmp.type = "button";
    cmp.dataset.compare = row[0];
    cmp.dataset.compareLabel = "short";
    actions.append(goBtn, sunBtn, cmp);

    selection.replaceChildren(head, facts, details, actions);
    window.AtlasCompare?.syncButtons(selection);
  }

  function pinDistrict(slug, zoomTo = false) {
    if (pinnedSlug === slug && !zoomTo) {
      pinnedSlug = null;
    } else {
      pinnedSlug = slug;
      if (zoomTo && focusDistrict) focusDistrict(slug);
    }
    paintAll();
    renderPodiumStrip();
    renderSelection();
  }

  function renderTop5() {
    if (!top5) return;
    if (liveCnt) {
      liveCnt.textContent = ranked.length ? `из ${ranked.length} подходящих районов` : "нет совпадений";
    }
    if (!ranked.length) {
      top5.replaceChildren(element("li", "myr-top5-empty", "Нет районов под выбранный бюджет или критерии."));
      return;
    }
    top5.replaceChildren(
      ...ranked.slice(0, 5).map(({ row, value }, idx) => {
        const li = element("li", "myr-top5-card");
        const topBar = element("div", "myr-top5-bar");
        const rk = element("span", "myr-top5-rk", `#${idx + 1}`);
        const badge = element("b", "myr-badge", formatScore(value));
        const b = bandFor(row[0]);
        badge.style.background = b.color;
        badge.style.color = b.text;
        topBar.append(rk, badge);

        const link = districtLink(row);
        link.className = "myr-top5-name";
        const meta = element(
          "small",
          "myr-top5-meta",
          [row[2], row[3] ? `~${row[3]}к/м²` : null, row[5] ? `${row[5]} мин` : null]
            .filter(Boolean)
            .join(" · ")
        );

        const foot = element("div", "myr-row-actions");
        if (mapReady) {
          const loc = element("button", "myr-locate", "");
          loc.type = "button";
          loc.setAttribute("aria-label", "Показать на карте: " + row[1]);
          loc.title = "Показать и закрепить на карте";
          loc.append(element("span", "myr-pin", ""));
          loc.addEventListener("click", () => {
            pinDistrict(row[0], true);
            panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
          });
          foot.append(loc);
        }
        const cmp = element("button", "cmp-toggle", "⇄");
        cmp.type = "button";
        cmp.dataset.compare = row[0];
        cmp.setAttribute("aria-label", "Сравнить район " + row[1]);
        cmp.title = "Добавить к сравнению";
        foot.append(cmp);

        li.append(topBar, link, meta, foot);
        return li;
      })
    );
    window.AtlasCompare?.syncButtons(top5);
  }

  function renderList() {
    const sortedList = [...ranked];
    if (listSort === "price") {
      sortedList.sort((a, b) => (a.row[3] || 999999) - (b.row[3] || 999999) || b.value - a.value);
    } else if (listSort === "center") {
      sortedList.sort((a, b) => (a.row[5] || 999) - (b.row[5] || 999) || b.value - a.value);
    }
    list.replaceChildren(
      ...sortedList.slice(0, showAll ? sortedList.length : 15).map(({ row, value }) => {
        const item = element("li", "myr-row", "");
        const nameBox = element("span", "myr-name", "");
        const topLine = element("span", "myr-name-top", "");
        const ratingRank = results.get(row[0])?.rank;
        const okrText = listSort !== "score" && ratingRank ? `${row[2]} · #${ratingRank}` : row[2];
        topLine.append(districtLink(row), element("span", "o", okrText));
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
        if (mapReady) {
          const button = element("button", "myr-locate", "");
          button.type = "button";
          button.setAttribute("aria-label", "Показать на карте: " + row[1]);
          button.title = "Показать на карте";
          button.append(element("span", "myr-pin", ""));
          button.addEventListener("click", () => {
            pinDistrict(row[0], true);
            panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
      })
    );
    more.hidden = ranked.length <= 15;
    more.textContent = showAll ? "Свернуть до первых 15" : `Показать все районы (${ranked.length})`;
    window.AtlasCompare?.syncButtons(list);
  }

  function update() {
    currentWeights = Object.fromEntries(
      sliders.map(slider => {
        const level = Number(slider.value);
        controls.querySelector("#v-" + slider.dataset.k).textContent = levels[level];
        slider.setAttribute("aria-valuetext", levels[level]);
        slider.style.setProperty("--pct", `${(level / 5) * 100}%`);
        return [slider.dataset.k, level];
      })
    );
    syncPresetButtons(currentWeights);
    ranked = rows
      .filter(row => withinBudget(row) && withinOkrug(row))
      .map(row => {
        const sc = score(row, currentWeights);
        return sc ? { row, ...sc } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.value - a.value);
    results = new Map(ranked.map((result, index) => [result.row[0], { ...result, rank: index + 1 }]));

    const filterParts = [];
    if (okrugSelect?.value) filterParts.push(okrugSelect.value);
    if (Number(budget.value)) filterParts.push(`вторичка до ${budget.value} тыс. ₽/м²`);
    cntEl.textContent = ranked.length
      ? `Подходит районов: ${ranked.length}${filterParts.length ? ` (${filterParts.join(", ")}).` : " из 125."}`
      : !Object.values(currentWeights).some(Boolean)
        ? "Выберите хотя бы один важный критерий."
        : "Под выбранные фильтры районы не найдены — ослабьте ограничения.";

    renderTop5();
    renderPodiumStrip();
    renderList();
    paintAll();
    renderSelection();
    try {
      localStorage.setItem("myr", JSON.stringify({ w: currentWeights, b: Number(budget.value), o: okrugSelect?.value || "" }));
    } catch {}
  }

  const urlParams = new URLSearchParams(location.search);
  const urlW = urlParams.get("w");
  const urlB = urlParams.get("b");
  const urlO = urlParams.get("o");
  const urlD = urlParams.get("d");

  if (urlW || urlB || urlO || urlD) {
    if (urlW) {
      const mapW = {};
      urlW.split(",").forEach(part => {
        const [k, v] = part.split(":");
        const num = Number(v);
        if (k && Number.isInteger(num) && num >= 0 && num <= 5) mapW[k.trim()] = num;
      });
      sliders.forEach(slider => {
        if (Object.prototype.hasOwnProperty.call(mapW, slider.dataset.k)) {
          slider.value = mapW[slider.dataset.k];
        }
      });
    }
    if (urlB && [...budget.options].some(option => option.value === urlB)) {
      budget.value = urlB;
    }
    if (urlO && okrugSelect && [...okrugSelect.options].some(option => option.value === urlO)) {
      okrugSelect.value = urlO;
    }
  } else {
    try {
      const saved = JSON.parse(localStorage.getItem("myr"));
      if (saved) {
        sliders.forEach(slider => {
          const value = saved.w?.[slider.dataset.k];
          if (Number.isInteger(value) && value >= 0 && value <= 5) slider.value = value;
        });
        if ([...budget.options].some(option => Number(option.value) === saved.b)) budget.value = saved.b;
        if (saved.o && okrugSelect && [...okrugSelect.options].some(option => option.value === saved.o)) okrugSelect.value = saved.o;
      }
    } catch {}
  }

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
  okrugSelect?.addEventListener("change", update);
  sortBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      listSort = btn.dataset.sort || "score";
      sortBtns.forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
      renderList();
    });
  });
  more.addEventListener("click", () => {
    showAll = !showAll;
    renderList();
  });
  resetBtn.addEventListener("click", () => {
    sliders.forEach(slider => {
      slider.value = defaults[slider.dataset.k] || 0;
    });
    budget.value = 0;
    if (okrugSelect) okrugSelect.value = "";
    pinnedSlug = null;
    hoverSlug = null;
    update();
  });

  renderLegend();

  function initMap() {
    const base = window.AtlasCityBase;
    const d3 = window.d3;
    const svgNode = document.getElementById("myr-map");
    const zelNode = document.getElementById("myr-zel");
    if (!base || !d3 || !svgNode) return false;

    const svg = d3.select(svgNode);
    const proj = d3.geoMercator().fitExtent([[10, 18], [590, 612]], base.inner);
    const path = d3.geoPath(proj);
    svg.append("clipPath").attr("id", "myr-clip").append("rect").attr("width", 600).attr("height", 620);
    svg.append("clipPath").attr("id", "myr-city-clip").selectAll("path").data(base.inner.features).join("path").attr("d", path);
    const clipG = svg.append("g").attr("clip-path", "url(#myr-clip)");
    const world = clipG.append("g").attr("class", "myr-world");

    const districtG = world.append("g");
    districtG
      .selectAll("path")
      .data(base.inner.features)
      .join("path")
      .attr("class", "d")
      .attr("d", path)
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", d => d.properties.n)
      .style("vector-effect", "non-scaling-stroke")
      .each(function (d) {
        const el = d3.select(this);
        const title = el.append("title");
        areas.set(d.properties.slug, { path: el, title, feature: d, isInner: true });
      })
      .on("pointerenter", (e, d) => {
        if (!pinnedSlug) {
          hoverSlug = d.properties.slug;
          renderSelection();
        }
      })
      .on("focus", (e, d) => {
        if (!pinnedSlug) {
          hoverSlug = d.properties.slug;
          renderSelection();
        }
      })
      .on("pointerleave", () => {
        if (!pinnedSlug) {
          hoverSlug = null;
          renderSelection();
        }
      })
      .on("click", (e, d) => pinDistrict(d.properties.slug, false))
      .on("keydown", (e, d) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pinDistrict(d.properties.slug, false);
        }
      });

    const ov = world.append("g").style("pointer-events", "none");
    base.drawBase(ov, path, false, "url(#myr-city-clip)");

    const OKR_INNER = ["ЦАО", "САО", "СВАО", "ВАО", "ЮВАО", "ЮАО", "ЮЗАО", "ЗАО", "СЗАО"];
    const okrLabels = [];
    OKR_INNER.forEach(o => {
      const fs = base.inner.features.filter(f => f.properties.o === o);
      if (!fs.length) return;
      const c = proj(d3.geoCentroid({ type: "FeatureCollection", features: fs }));
      if (c && c.every(Number.isFinite)) okrLabels.push({ x: c[0], y: c[1], text: o, kind: "okr", min: 1 });
    });
    const distLabels = [];
    base.inner.features.forEach(f => {
      const c = proj(d3.geoCentroid(f));
      if (c && c.every(Number.isFinite)) {
        distLabels.push({ x: c[0], y: c[1], text: f.properties.n, kind: "district", min: 1.85 });
      }
    });

    const lblLayer = clipG.append("g").attr("class", "hm-labels").style("pointer-events", "none");
    const lblNodes = lblLayer
      .selectAll("text")
      .data([...okrLabels, ...distLabels])
      .join("text")
      .attr("class", d => (d.kind === "okr" ? "lbl okr" : "lbl hm-dlbl"))
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .text(d => d.text);

    let zmT = d3.zoomIdentity;
    function layoutLabels() {
      const rw = svgNode.getBoundingClientRect().width;
      if (!rw) return;
      const sc = Math.max(1, (600 / rw) * 0.88);
      const boxes = [];
      lblNodes.each(function (d) {
        const el = d3.select(this);
        const ok = zmT.k >= d.min && !(d.kind === "okr" && zmT.k >= 2.35);
        if (!ok) {
          el.attr("visibility", "hidden");
          return;
        }
        const x = zmT.applyX(d.x);
        const y = zmT.applyY(d.y);
        el.attr("x", x)
          .attr("y", y)
          .style("font-size", (d.kind === "okr" ? 13 : 11) * sc + "px");
        const b = this.getBBox();
        const hit = boxes.some(
          o => b.x < o.x + o.width + 4 && b.x + b.width + 4 > o.x && b.y < o.y + o.height + 3 && b.y + b.height + 3 > o.y
        );
        const vis = b.x >= 6 && b.x + b.width <= 594 && b.y >= 6 && b.y + b.height <= 614 && !hit;
        el.attr("visibility", vis ? null : "hidden");
        if (vis) boxes.push(b);
      });
    }

    const zm = d3
      .zoom()
      .scaleExtent([1, 8])
      .extent([[0, 0], [600, 620]])
      .translateExtent([[0, 0], [600, 620]])
      .clickDistance(4)
      .wheelDelta(e => Math.max(-0.42, Math.min(0.42, -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022))))
      .filter(ev => {
        if (ev.type === "wheel") {
          if (zmT.k <= 1.001 && ev.deltaY > 0 && !ev.ctrlKey && !ev.metaKey) return false;
          return true;
        }
        if (ev.type === "touchstart") return ev.touches.length > 1 || zmT.k > 1.01;
        return !ev.button;
      })
      .on("start", () => { if (zmT.k > 1.01) svg.style("cursor", "grabbing"); })
      .on("end", () => { svg.style("cursor", zmT.k > 1.01 ? "grab" : ""); })
      .on("zoom", ev => {
        zmT = ev.transform;
        world.attr("transform", zmT);
        svg.style("cursor", zmT.k > 1.01 ? "grab" : "");
        svg.style("touch-action", zmT.k > 1.01 ? "none" : "pan-y");
        layoutLabels();
      });

    svg.call(zm).on("dblclick.zoom", null).style("touch-action", "pan-y");

    const zbox = document.createElement("div");
    zbox.className = "hm-zoom";
    zbox.setAttribute("role", "group");
    zbox.setAttribute("aria-label", "Масштаб карты");
    [
      ["+", "Приблизить карту (+)", 1.55],
      ["−", "Отдалить карту (−)", 1 / 1.55],
      ["↺", "Показать всю карту (0)", 0]
    ].forEach(([sym, lbl, fac]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = sym;
      b.title = lbl;
      b.setAttribute("aria-label", lbl);
      b.onclick = () =>
        fac
          ? svg.transition().duration(180).call(zm.scaleBy, fac)
          : svg.transition().duration(200).call(zm.transform, d3.zoomIdentity);
      zbox.append(b);
    });
    svgNode.before(zbox);
    const zmBox = svgNode.closest(".map") || svgNode.parentElement;
    if (zmBox) {
      const fsBtn = document.createElement("button");
      fsBtn.type = "button"; fsBtn.textContent = "⛶"; fsBtn.title = "На весь экран"; fsBtn.setAttribute("aria-label", "На весь экран"); fsBtn.setAttribute("aria-pressed", "false");
      const setFs = on => { zmBox.classList.toggle("atlas-map-fs", on); document.body.classList.toggle("atlas-fs-open", on); fsBtn.textContent = on ? "⤡" : "⛶"; fsBtn.title = on ? "Свернуть (Esc)" : "На весь экран"; fsBtn.setAttribute("aria-pressed", String(on)); requestAnimationFrame(layoutLabels); setTimeout(layoutLabels, 150); };
      fsBtn.onclick = async () => { const on = zmBox.classList.contains("atlas-map-fs") || document.fullscreenElement === zmBox; if (on) { if (document.fullscreenElement === zmBox) await document.exitFullscreen?.().catch(() => {}); setFs(false); } else { setFs(true); if (zmBox.requestFullscreen) await zmBox.requestFullscreen().catch(() => {}); } };
      document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && zmBox.classList.contains("atlas-map-fs")) setFs(false); else if (document.fullscreenElement === zmBox) setFs(true); });
      document.addEventListener("keydown", e => { if (e.key === "Escape" && zmBox.classList.contains("atlas-map-fs") && !document.fullscreenElement) setFs(false); });
      zbox.append(fsBtn);
    }
    let zmHov = false;
    zmBox?.addEventListener("pointerenter", () => { zmHov = true; });
    zmBox?.addEventListener("pointerleave", () => { zmHov = false; });
    document.addEventListener("keydown", e => {
      if (!zmHov && !zmBox?.contains(document.activeElement)) return;
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
      if (e.key === "+" || e.key === "=") { e.preventDefault(); svg.transition().duration(180).call(zm.scaleBy, 1.55); }
      else if (e.key === "-") { e.preventDefault(); svg.transition().duration(180).call(zm.scaleBy, 1 / 1.55); }
      else if (e.key === "0") { e.preventDefault(); svg.transition().duration(200).call(zm.transform, d3.zoomIdentity); }
    });

    if (zelNode) {
      const zelFeatures = base.F.filter(f => f.properties.o === "ЗелАО");
      if (zelFeatures.length) {
        const zelProj = d3
          .geoMercator()
          .fitExtent([[6, 6], [110, 90]], { type: "FeatureCollection", features: zelFeatures });
        const zelPath = d3.geoPath(zelProj);
        d3.select(zelNode)
          .selectAll("path")
          .data(zelFeatures)
          .join("path")
          .attr("class", "d")
          .attr("d", zelPath)
          .attr("tabindex", 0)
          .attr("role", "button")
          .attr("aria-label", d => d.properties.n)
          .style("vector-effect", "non-scaling-stroke")
          .each(function (d) {
            const el = d3.select(this);
            const title = el.append("title");
            areas.set(d.properties.slug, { path: el, title, feature: d, isInner: false });
          })
          .on("pointerenter", (e, d) => {
            if (!pinnedSlug) {
              hoverSlug = d.properties.slug;
              renderSelection();
            }
          })
          .on("focus", (e, d) => {
            if (!pinnedSlug) {
              hoverSlug = d.properties.slug;
              renderSelection();
            }
          })
          .on("pointerleave", () => {
            if (!pinnedSlug) {
              hoverSlug = null;
              renderSelection();
            }
          })
          .on("click", (e, d) => pinDistrict(d.properties.slug, false))
          .on("keydown", (e, d) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pinDistrict(d.properties.slug, false);
            }
          });
      }
    }

    focusDistrict = slug => {
      const entry = areas.get(slug);
      if (!entry) return;
      if (!entry.isInner) {
        svg.transition().duration(220).call(zm.transform, d3.zoomIdentity);
        return;
      }
      const [[left, top], [right, bottom]] = path.bounds(entry.feature);
      const scale = Math.max(1.8, Math.min(4.5, 0.45 * Math.min(600 / Math.max(20, right - left), 620 / Math.max(20, bottom - top))));
      const view = d3.zoomIdentity
        .translate(300, 310)
        .scale(scale)
        .translate(-(left + right) / 2, -(top + bottom) / 2);
      svg.transition().duration(260).call(zm.transform, zm.constrain()(view, [[0, 0], [600, 620]], zm.translateExtent()));
    };

    new ResizeObserver(layoutLabels).observe(svgNode);
    document.fonts?.ready.then(layoutLabels);
    layoutLabels();
    return true;
  }

  mapReady = initMap();
  update();
  if (urlD && bySlug.has(urlD)) {
    pinDistrict(urlD, true);
  }
})();
