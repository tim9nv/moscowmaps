(() => {
  const card = document.getElementById("card");
  const svg = document.querySelector("section.map svg#main, section.map svg#gm, section.map svg#cm");
  if (!card || !svg) return;

  const isClimate = svg.id === "cm";
  let cmpCache = null;
  let cmpPending = null;
  let nameToSlug = new Map();
  let slugToName = new Map();
  let distList = [];
  let mutating = false;

  const norm = s => String(s || "").trim().toLowerCase().replace(/ё/g, "е");

  function loadCompareData() {
    if (cmpCache) return Promise.resolve(cmpCache);
    if (!cmpPending) {
      cmpPending = fetch("assets/compare-data.json?v=20261206a")
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          cmpCache = d;
          if (d && d.districts) {
            nameToSlug = new Map();
            slugToName = new Map();
            distList = Object.entries(d.districts).map(([slug, info]) => {
              nameToSlug.set(info.n, slug);
              slugToName.set(slug, info.n);
              return { slug, n: info.n, o: info.o, v: info.v };
            });
            distList.sort((a, b) => a.n.localeCompare(b.n, "ru"));
          }
          return d;
        })
        .catch(() => null)
        .finally(() => { cmpPending = null; });
    }
    return cmpPending;
  }

  function findDistrictPath(name) {
    for (const s of ["path[tabindex]", "path.d", "path"]) {
      for (const p of svg.querySelectorAll(s)) {
        const dn = p.__data__ && p.__data__.properties && p.__data__.properties.n;
        if (dn === name) return p;
      }
    }
    return null;
  }

  function selectDistrictByName(name) {
    if (!name) return false;
    // If okrug filter currently hides/dims districts, reset to "Все" if present
    const allFilterBtn = document.querySelector('#flt button[data-o="all"], #flt button');
    if (allFilterBtn && allFilterBtn.textContent.trim().startsWith("Все") && allFilterBtn.getAttribute("aria-pressed") === "false") {
      // Only click if current path appears dimmed or filtered out
      const p = findDistrictPath(name);
      if (p && p.classList.contains("dim")) {
        allFilterBtn.click();
      }
    }

    if (isClimate) {
      const selEl = document.getElementById("climate-district");
      if (selEl) {
        selEl.value = name;
        selEl.dispatchEvent(new Event("change", { bubbles: true }));
        if (selEl.value === name) return true;
      }
      for (const p of svg.querySelectorAll("path.d")) {
        if (p.__data__ && p.__data__.properties && p.__data__.properties.n === name) {
          p.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          return true;
        }
      }
      return false;
    }

    const p = findDistrictPath(name);
    if (p) {
      // Important: trigger focus (which invokes show(name)) rather than click (which navigates away)
      try { p.focus({ preventScroll: true }); } catch {}
      p.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
      return true;
    }
    return false;
  }

  function mountSearch() {
    if (document.getElementById("atlas-dist-search")) return;
    const flt = document.getElementById("flt");
    const geoCtrls = document.querySelector(".geo-controls");
    const host = (flt && flt.closest(".filt")) || flt || geoCtrls;
    if (!host) return;

    const wrap = document.createElement("div");
    wrap.className = "atlas-tab-search";
    const inp = document.createElement("input");
    inp.type = "search";
    inp.id = "atlas-dist-search";
    inp.placeholder = "Найти район на карте…";
    inp.setAttribute("aria-label", "Найти район на карте");
    inp.autocomplete = "off";

    const drop = document.createElement("div");
    drop.className = "atlas-tab-drop";
    drop.hidden = true;
    wrap.append(inp, drop);

    if (geoCtrls && host === geoCtrls) {
      geoCtrls.append(wrap);
    } else {
      host.prepend(wrap);
    }

    async function updateDrop(q) {
      const query = norm(q);
      if (!query) {
        drop.hidden = true;
        drop.replaceChildren();
        return;
      }
      await loadCompareData();
      let pool = distList;
      if (!pool.length) {
        const seen = new Set();
        pool = [];
        svg.querySelectorAll("path").forEach(p => {
          const pr = p.__data__ && p.__data__.properties;
          if (pr && pr.n && !seen.has(pr.n)) {
            seen.add(pr.n);
            pool.push({ slug: "", n: pr.n, o: pr.o || "", v: null });
          }
        });
      }
      const matches = pool
        .filter(d => norm(d.n).includes(query))
        .sort((a, b) => {
          const ap = norm(a.n).startsWith(query) ? 0 : 1;
          const bp = norm(b.n).startsWith(query) ? 0 : 1;
          return ap - bp || a.n.localeCompare(b.n, "ru");
        })
        .slice(0, 8);

      drop.replaceChildren();
      if (!matches.length) {
        const emp = document.createElement("div");
        emp.className = "atlas-tab-empty";
        emp.textContent = "Район не найден";
        drop.append(emp);
        drop.hidden = false;
        return;
      }
      for (const item of matches) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "atlas-tab-item";
        const nm = document.createElement("span");
        nm.textContent = item.n;
        const meta = document.createElement("small");
        meta.textContent = item.o + (item.v != null ? " · " + Number(item.v).toFixed(1).replace(".", ",") : "");
        btn.append(nm, meta);
        btn.addEventListener("click", () => {
          inp.value = item.n;
          drop.hidden = true;
          selectDistrictByName(item.n);
        });
        drop.append(btn);
      }
      drop.hidden = false;
    }

    inp.addEventListener("input", () => updateDrop(inp.value));
    inp.addEventListener("focus", () => { if (inp.value.trim()) updateDrop(inp.value); });
    inp.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        const first = drop.querySelector(".atlas-tab-item");
        if (first) {
          e.preventDefault();
          first.click();
        }
      } else if (e.key === "Escape") {
        drop.hidden = true;
      }
    });
    document.addEventListener("click", e => {
      if (!wrap.contains(e.target)) drop.hidden = true;
    });
  }

  function detectCurrentMode() {
    const tabBtn = document.querySelector('#tr-tab-switch [role="tab"][aria-selected="true"]');
    const modeBtn = document.querySelector('.seg button[aria-pressed="true"][data-m], .seg button[aria-pressed="true"][data-family]');
    const mVal = modeBtn ? (modeBtn.dataset.m || modeBtn.dataset.family) : null;
    if (tabBtn && tabBtn.dataset.tab) {
      return { tab: tabBtn.dataset.tab, mode: mVal };
    }
    return { tab: null, mode: mVal };
  }

  function resolveCurrentSlug() {
    const link = card.querySelector('a[href*="rayon/"]');
    if (link) {
      const m = link.getAttribute("href").match(/rayon\/([^/]+)/);
      if (m && m[1]) return m[1];
    }
    const selPath = svg.querySelector("path.sel");
    const dn = selPath && selPath.__data__ && selPath.__data__.properties && selPath.__data__.properties.n;
    if (dn && nameToSlug.has(dn)) return nameToSlug.get(dn);
    if (isClimate) {
      const selEl = document.getElementById("climate-district");
      if (selEl && selEl.value && nameToSlug.has(selEl.value)) return nameToSlug.get(selEl.value);
    }
    return null;
  }

  async function copyText(url, btn, idleText) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.append(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {}
    }
    btn.textContent = ok ? "✓ Скопировано" : "Ссылка обновлена";
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = idleText; }, 2200);
  }

  async function syncCardActions() {
    if (mutating) return;
    if (!card.querySelector(".cname")) return;
    await loadCompareData();
    const slug = resolveCurrentSlug();
    if (!slug) return;
    const existing = card.querySelector(".atlas-card-actions");
    if (existing && existing.dataset.distSlug === slug) {
      window.AtlasCompare?.syncButtons(existing);
      return;
    }

    mutating = true;
    try {
      if (existing) existing.remove();
      const box = document.createElement("div");
      box.className = "atlas-card-actions";
      box.dataset.distSlug = slug;

      const cmpBtn = document.createElement("button");
      cmpBtn.type = "button";
      cmpBtn.className = "cmp-toggle";
      cmpBtn.dataset.compare = slug;
      cmpBtn.dataset.compareLabel = "short";
      cmpBtn.textContent = "⇄ Сравнить";

      const shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "atlas-share-btn";
      shareBtn.textContent = "Поделиться";
      shareBtn.addEventListener("click", () => {
        const p = new URLSearchParams(location.search);
        p.set("rayon", slug);
        const { tab, mode } = detectCurrentMode();
        if (mode) p.set("mode", mode);
        else p.delete("mode");
        const budget = document.getElementById("hs-bud-range");
        if (budget) {
          const room = document.querySelector('#hs-budget-box [data-area][aria-pressed="true"]');
          if (mode === "budget" && room) {
            p.set("budget", budget.value);
            p.set("area", room.dataset.area);
          } else {
            p.delete("budget");
            p.delete("area");
          }
        }
        const hash = tab ? "#" + tab : "";
        const shareUrl = `${location.origin}${location.pathname}?${p.toString()}${hash}`;
        try { history.replaceState(null, "", shareUrl); } catch {}
        copyText(shareUrl, shareBtn, "Поделиться");
      });

      box.append(cmpBtn, shareBtn);
      const goLink = card.querySelector("a.go, a.golink, a.dlink");
      if (goLink && goLink.parentNode === card) {
        goLink.after(box);
      } else {
        card.append(box);
      }
      window.AtlasCompare?.syncButtons(box);
    } finally {
      mutating = false;
    }
  }

  async function restoreFromUrl() {
    const p = new URLSearchParams(location.search);
    const modeParam = p.get("mode");
    const distParam = p.get("rayon") || p.get("d");
    if (!modeParam && !distParam) return;

    await loadCompareData();

    if (modeParam === "budget" && document.getElementById("hs-bud-range")) {
      const slider = document.getElementById("hs-bud-range");
      const budget = Number(p.get("budget"));
      if (Number.isInteger(budget) && budget >= +slider.min && budget <= +slider.max) {
        slider.value = String(budget);
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const room = Array.from(document.querySelectorAll("#hs-budget-box button[data-area]"))
        .find(btn => btn.dataset.area === p.get("area"));
      room?.click();
    }

    if (modeParam) {
      const mBtn = document.querySelector(`.seg button[data-m="${modeParam}"], .seg button[data-family="${modeParam}"]`);
      if (mBtn) mBtn.click();
    }

    if (distParam) {
      const targetName = slugToName.get(distParam) || distParam;
      let tries = 0;
      const attempt = () => {
        if (selectDistrictByName(targetName)) {
          syncCardActions();
          return;
        }
        if (++tries < 25) setTimeout(attempt, 60);
      };
      attempt();
    }
  }

  const obs = new MutationObserver(() => {
    if (!mutating) syncCardActions();
  });
  obs.observe(card, { childList: true, subtree: false });

  function setupFloatingTooltip() {
    if (!window.matchMedia || !window.matchMedia("(hover: hover)").matches) return;
    if (document.querySelector(".atlas-float-tip")) return;
    const tip = document.createElement("div");
    tip.className = "atlas-float-tip";
    tip.hidden = true;
    document.body.append(tip);

    let lastDistName = null;
    const fmt1 = v => (v == null ? "—" : Number(v).toFixed(1).replace(".", ","));
    const bar = (label, val) => {
      const pct = val == null ? 0 : Math.max(0, Math.min(100, Math.round(Number(val) * 10)));
      return `<div class="aft-b"><span>${label}</span><i><b style="width:${pct}%"></b></i><em>${fmt1(val)}</em></div>`;
    };

    function renderTipContent(name, pathNode) {
      const slug = nameToSlug.get(name);
      const info = slug && cmpCache && cmpCache.districts ? cmpCache.districts[slug] : null;
      const rawTitle = (pathNode.querySelector("title")?.textContent || "").trim();
      const mapMetric = rawTitle.startsWith(name + ":") ? rawTitle.slice(name.length + 1).trim()
        : rawTitle.startsWith(name + " —") ? rawTitle.slice(name.length + 2).trim() : "";

      if (!info) {
        tip.innerHTML = `<div class="aft-hd"><strong>${name}</strong></div>` +
          (mapMetric ? `<div class="aft-val">${mapMetric}</div>` : "");
        return;
      }
      const priceStr = info.hp ? `~${info.hp} тыс./м²` : "—";
      const tcStr = info.tc ? `${info.tc} мин` : "—";
      tip.innerHTML =
        `<div class="aft-hd"><strong>${info.n}</strong><span>${info.o} · <b>${fmt1(info.v)}</b></span></div>` +
        (mapMetric ? `<div class="aft-val">${mapMetric}</div>` : "") +
        `<div class="aft-sub">${priceStr} · до центра ${tcStr}</div>` +
        `<div class="aft-bars">${bar("Метро", info.p?.tr)}${bar("Экология", info.p?.eco)}${bar("Школы", info.p?.soc)}${bar("Парки", info.p?.green)}</div>`;
    }

    function positionTip(x, y) {
      const pad = 16;
      const w = tip.offsetWidth || 236;
      const h = tip.offsetHeight || 130;
      const left = x + pad + w > window.innerWidth - 8 ? Math.max(8, x - w - 12) : x + pad;
      const top = y + pad + h > window.innerHeight - 8 ? Math.max(8, y - h - 12) : y + pad;
      tip.style.left = left + "px";
      tip.style.top = top + "px";
    }

    svg.addEventListener("pointermove", e => {
      const p = e.target && e.target.closest ? e.target.closest("path[tabindex], path.d") : null;
      const name = p && p.__data__ && p.__data__.properties && p.__data__.properties.n;
      if (!name) {
        if (!tip.hidden) { tip.hidden = true; lastDistName = null; }
        return;
      }
      if (name !== lastDistName) {
        lastDistName = name;
        renderTipContent(name, p);
      }
      tip.hidden = false;
      positionTip(e.clientX, e.clientY);
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; lastDistName = null; });
    window.addEventListener("scroll", () => { if (!tip.hidden) { tip.hidden = true; lastDistName = null; } }, { passive: true });
  }

  function init() {
    mountSearch();
    setupFloatingTooltip();
    loadCompareData().then(() => {
      syncCardActions();
      restoreFromUrl();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
