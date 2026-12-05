(() => {
  const KEY = "atlas_compare_v1";
  const MAX = 3;
  const scriptEl = document.currentScript || document.querySelector('script[src*="assets/compare.js"]');
  const rootPrefix = scriptEl ? new URL("..", scriptEl.src).href : new URL("./", location.href).href;

  let cache = null;
  let pending = null;
  let dock = null;
  let dialog = null;

  function readSlugs() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(raw) ? raw.filter(x => typeof x === "string").slice(0, MAX) : [];
    } catch {
      return [];
    }
  }

  function writeSlugs(slugs) {
    try {
      localStorage.setItem(KEY, JSON.stringify(slugs.slice(0, MAX)));
    } catch {}
  }

  function loadData() {
    if (cache) return Promise.resolve(cache);
    if (!pending) {
      pending = fetch(new URL("assets/compare-data.json?v=20261204", rootPrefix))
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          cache = d;
          return d;
        })
        .catch(() => null)
        .finally(() => { pending = null; });
    }
    return pending;
  }

  const fmt1 = v => (v == null ? "—" : Number(v).toFixed(1).replace(".", ","));

  function buttonLabel(btn, active) {
    const mode = btn.dataset.compareLabel;
    if (mode === "full") return active ? "✓ В сравнении" : "⇄ Сравнить район";
    if (mode === "short") return active ? "✓ В сравнении" : "⇄ Сравнить";
    return active ? "✓" : "⇄";
  }

  function syncButtons(scope = document) {
    const slugs = new Set(readSlugs());
    scope.querySelectorAll("[data-compare]").forEach(btn => {
      const active = slugs.has(btn.dataset.compare);
      btn.setAttribute("aria-pressed", String(active));
      btn.textContent = buttonLabel(btn, active);
    });
  }

  function ensureDock() {
    if (dock) return dock;
    dock = document.createElement("aside");
    dock.className = "cmp-dock";
    dock.setAttribute("aria-label", "Сравнение выбранных районов");
    dock.hidden = true;
    document.body.append(dock);
    return dock;
  }

  async function renderDock() {
    const slugs = readSlugs();
    syncButtons(document);
    if (!slugs.length) {
      if (dock) dock.hidden = true;
      return;
    }
    const d = await loadData();
    if (!d) return;
    const valid = slugs.filter(s => d.districts[s]);
    if (!valid.length) {
      if (dock) dock.hidden = true;
      return;
    }
    const bar = ensureDock();
    bar.replaceChildren();

    const items = document.createElement("div");
    items.className = "cmp-dock-items";
    const lbl = document.createElement("span");
    lbl.className = "cmp-dock-lbl";
    lbl.textContent = `Сравнение (${valid.length}/${MAX}):`;
    items.append(lbl);

    valid.forEach(slug => {
      const info = d.districts[slug];
      const pill = document.createElement("span");
      pill.className = "cmp-pill";
      const nm = document.createElement("span");
      nm.textContent = `${info.n} (${fmt1(info.v)})`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.setAttribute("aria-label", "Убрать из сравнения: " + info.n);
      rm.textContent = "×";
      rm.addEventListener("click", () => toggle(slug));
      pill.append(nm, rm);
      items.append(pill);
    });

    const actions = document.createElement("div");
    actions.className = "cmp-dock-actions";
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "cmp-open-btn";
    openBtn.textContent = valid.length >= 2 ? "Сравнить бок о бок" : "Открыть карточку";
    openBtn.addEventListener("click", openModal);

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "cmp-clear-btn";
    clearBtn.textContent = "Очистить";
    clearBtn.addEventListener("click", () => {
      writeSlugs([]);
      renderDock();
    });

    actions.append(openBtn, clearBtn);
    bar.append(items, actions);
    bar.hidden = false;
  }

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.className = "cmp-dialog";
    dialog.setAttribute("aria-labelledby", "cmp-modal-title");
    dialog.addEventListener("click", e => {
      if (e.target === dialog) dialog.close();
    });
    document.body.append(dialog);
    return dialog;
  }

  async function openModal() {
    const d = await loadData();
    if (!d) return;
    const slugs = readSlugs().filter(s => d.districts[s]);
    if (!slugs.length) return;
    const dlg = ensureDialog();
    const cols = slugs.map(s => ({ slug: s, ...d.districts[s] }));

    const rowsSpec = [
      { section: "Главное для выбора квартиры" },
      { label: "Балл для жизни (из 10)", get: c => c.v, fmt: c => `${fmt1(c.v)} (#${c.rk} из 125)`, dir: 1 },
      { label: "Цена м² (вторичка)", get: c => c.hp, fmt: c => (c.hp ? `~${c.hp} тыс. ₽` : "нет данных"), dir: -1 },
      { label: "Двушка 54 м² (расчёт)", get: c => c.hp, fmt: c => (c.hp ? `≈ ${(c.hp * 54 / 1000).toFixed(1).replace(".", ",")} млн ₽` : "—"), dir: -1 },
      { label: "До центра на метро", get: c => c.tc, fmt: c => (c.tc ? `${c.tc} мин` : "—"), dir: -1 },
      { label: "Пешком до станции", get: c => c.wk, fmt: c => (c.wk != null ? (c.wk > 25 ? `${c.wk} мин (далеко)` : `${c.wk} мин`) : "—"), dir: -1 },
      { section: "Из чего складывается балл (0–10, больше — лучше)" },
      { label: "На метро (20 %)", get: c => c.p?.tr, fmt: c => fmt1(c.p?.tr), dir: 1 },
      { label: "Экологическое благополучие (20 %)", get: c => c.p?.eco, fmt: c => fmt1(c.p?.eco), dir: 1 },
      { label: "Школы, сады и поликлиники (15 %)", get: c => c.p?.soc, fmt: c => fmt1(c.p?.soc), dir: 1 },
      { label: "Парки и зелень рядом (15 %)", get: c => c.p?.green, fmt: c => fmt1(c.p?.green), dir: 1 },
      { label: "Тишина у домов (10 %)", get: c => c.p?.quiet, fmt: c => fmt1(c.p?.quiet), dir: 1 },
      { label: "На автомобиле / дороги (5 %)", get: c => c.p?.roads, fmt: c => fmt1(c.p?.roads), dir: 1 },
      { label: "Без высоток 18+ эт. (5 %)", get: c => c.p?.height, fmt: c => fmt1(c.p?.height), dir: 1 },
      { label: "Кафе и магазины (5 %)", get: c => c.p?.live, fmt: c => fmt1(c.p?.live), dir: 1 },
      { label: "Спорт (5 %)", get: c => c.p?.sport, fmt: c => fmt1(c.p?.sport), dir: 1 }
    ];

    const thead = `<thead><tr><th>Показатель</th>${cols
      .map(
        c =>
          `<th><a href="${new URL("rayon/" + c.slug + "/", rootPrefix).href}">${c.n}</a><span class="cmp-th-okr">${c.o}</span></th>`
      )
      .join("")}</tr></thead>`;

    const tbody = rowsSpec
      .map(r => {
        if (r.section) {
          return `<tr class="cmp-row-sec"><td colspan="${cols.length + 1}">${r.section}</td></tr>`;
        }
        const vals = cols.map(c => r.get(c)).filter(v => typeof v === "number" && Number.isFinite(v));
        const best =
          cols.length >= 2 && vals.length >= 2
            ? r.dir > 0
              ? Math.max(...vals)
              : Math.min(...vals)
            : null;
        return `<tr><th>${r.label}</th>${cols
          .map(c => {
            const val = r.get(c);
            const isBest = best !== null && val === best;
            return `<td class="${isBest ? "cmp-best" : ""}">${r.fmt(c)}</td>`;
          })
          .join("")}</tr>`;
      })
      .join("");

    dlg.innerHTML =
      `<div class="cmp-modal-hd"><h2 id="cmp-modal-title">Сравнение районов Москвы</h2>` +
      `<div class="cmp-hd-actions"><button type="button" class="cmp-share-btn">Скопировать ссылку</button>` +
      `<button type="button" class="cmp-close-btn" aria-label="Закрыть окно сравнения">×</button></div></div>` +
      `<div class="cmp-modal-body"><div class="cmp-table-wrap"><table class="cmp-table">${thead}<tbody>${tbody}</tbody></table></div>` +
      `<p class="cmp-note">Зелёным выделен лучший показатель среди выбранных районов. Чтобы добавить ещё район (до ${MAX}), нажмите «⇄» рядом с районом на главной, в рейтингах или на любой карте. Цены — вторичка Циан (ноябрь 2026), карты и дома — OpenStreetMap.</p></div>`;

    const shareBtn = dlg.querySelector(".cmp-share-btn");
    shareBtn.addEventListener("click", async () => {
      const shareUrl = `${location.origin}${location.pathname}?compare=${slugs.join(",")}`;
      let ok = false;
      try {
        await navigator.clipboard.writeText(shareUrl);
        ok = true;
      } catch {
        try {
          const ta = document.createElement("textarea");
          ta.value = shareUrl;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.append(ta);
          ta.select();
          ok = document.execCommand("copy");
          ta.remove();
        } catch {}
      }
      shareBtn.textContent = ok ? "✓ Скопировано" : shareUrl;
      clearTimeout(shareBtn._t);
      shareBtn._t = setTimeout(() => { shareBtn.textContent = "Скопировать ссылку"; }, 2200);
    });

    dlg.querySelector(".cmp-close-btn").addEventListener("click", () => dlg.close());
    if (!dlg.open) dlg.showModal();
  }

  function toggle(slug) {
    if (!slug) return;
    const current = readSlugs();
    const idx = current.indexOf(slug);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      if (current.length >= MAX) current.shift();
      current.push(slug);
    }
    writeSlugs(current);
    renderDock();
  }

  document.addEventListener("click", e => {
    const btn = e.target.closest("[data-compare]");
    if (!btn) return;
    e.preventDefault();
    toggle(btn.dataset.compare);
  });

  window.addEventListener("storage", e => {
    if (e.key === KEY) renderDock();
  });

  window.AtlasCompare = { toggle, syncButtons, openModal };

  async function boot() {
    const rawParam = new URLSearchParams(location.search).get("compare");
    if (rawParam) {
      const d = await loadData();
      if (d) {
        const req = rawParam.split(",").map(s => s.trim()).filter(s => d.districts[s]).slice(0, MAX);
        if (req.length) {
          writeSlugs(req);
          await renderDock();
          openModal();
          return;
        }
      }
    }
    renderDock();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
