(() => {
  const frame = document.querySelector(".home-map-col .house-map-frame");
  if (!frame) return;

  const LAYERS = [
    {
      id: "hp",
      label: "Цены м² (вторичка)",
      bins: [
        [0, 370, "до 370к", "#F3E7C9"],
        [370, 440, "370–440к", "#E2BC7E"],
        [440, 520, "440–520к", "#CE8F56"],
        [520, 680, "520–680к", "#AD5D45"],
        [680, 99999, "680к+", "#7A3244"]
      ],
      get: d => d.hp,
      fmt: v => (v == null ? "—" : `~${v} тыс. ₽/м²`)
    },
    {
      id: "v",
      label: "Балл для жизни",
      bins: [
        [6.4, 99, "6,4+", "#38C493"],
        [5.8, 6.4, "5,8–6,3", "#228B82"],
        [5.2, 5.8, "5,2–5,7", "#1D5E86"],
        [4.5, 5.2, "4,5–5,1", "#173B6B"],
        [0, 4.5, "до 4,5", "#112347"]
      ],
      get: d => d.v,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    },
    {
      id: "eco",
      label: "Экология (чище = выше)",
      bins: [
        [7.5, 99, "7,5+", "#2EA880"],
        [6.0, 7.5, "6,0–7,4", "#237378"],
        [4.5, 6.0, "4,5–5,9", "#274B7A"],
        [3.0, 4.5, "3,0–4,4", "#9A6E38"],
        [0, 3.0, "до 3,0", "#9E3C42"]
      ],
      get: d => d.p?.eco,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    },
    {
      id: "tr",
      label: "На метро",
      bins: [
        [7.5, 99, "7,5+", "#38C493"],
        [6.0, 7.5, "6,0–7,4", "#228B82"],
        [4.5, 6.0, "4,5–5,9", "#1D5E86"],
        [3.0, 4.5, "3,0–4,4", "#173B6B"],
        [0, 3.0, "до 3,0", "#112347"]
      ],
      get: d => d.p?.tr,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    },
    {
      id: "green",
      label: "Парки и зелень",
      bins: [
        [7.5, 99, "7,5+", "#38C493"],
        [6.0, 7.5, "6,0–7,4", "#228B82"],
        [4.5, 6.0, "4,5–5,9", "#1D5E86"],
        [3.0, 4.5, "3,0–4,4", "#173B6B"],
        [0, 3.0, "до 3,0", "#112347"]
      ],
      get: d => d.p?.green,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    },
    {
      id: "quiet",
      label: "Тишина у домов",
      bins: [
        [7.5, 99, "7,5+", "#38C493"],
        [6.0, 7.5, "6,0–7,4", "#228B82"],
        [4.5, 6.0, "4,5–5,9", "#1D5E86"],
        [3.0, 4.5, "3,0–4,4", "#173B6B"],
        [0, 3.0, "до 3,0", "#112347"]
      ],
      get: d => d.p?.quiet,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    },
    {
      id: "soc",
      label: "Школы и поликлиники",
      bins: [
        [7.5, 99, "7,5+", "#38C493"],
        [6.0, 7.5, "6,0–7,4", "#228B82"],
        [4.5, 6.0, "4,5–5,9", "#1D5E86"],
        [3.0, 4.5, "3,0–4,4", "#173B6B"],
        [0, 3.0, "до 3,0", "#112347"]
      ],
      get: d => d.p?.soc,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    },
    {
      id: "roads",
      label: "Дороги (для авто)",
      bins: [
        [7.5, 99, "7,5+", "#38C493"],
        [6.0, 7.5, "6,0–7,4", "#228B82"],
        [4.5, 6.0, "4,5–5,9", "#1D5E86"],
        [3.0, 4.5, "3,0–4,4", "#173B6B"],
        [0, 3.0, "до 3,0", "#112347"]
      ],
      get: d => d.p?.roads,
      fmt: v => (v == null ? "—" : `${Number(v).toFixed(1).replace(".", ",")} / 10`)
    }
  ];

  const layerById = new Map(LAYERS.map(l => [l.id, l]));
  let stage = null;
  let cmpData = null;
  let leftId = "hp";
  let rightId = "eco";
  let splitPct = 50;
  let leftPaths = null;
  let rightPaths = null;
  let rightWrap = null;
  let divider = null;
  let handle = null;
  let tipEl = null;
  let legendsEl = null;
  let byName = new Map();

  function colorFor(layer, rec) {
    if (!rec) return "#2A3766";
    const v = layer.get(rec);
    if (v == null) return "#2A3766";
    for (const [lo, hi, , col] of layer.bins) {
      if (v >= lo && v < hi) return col;
    }
    return layer.bins[layer.bins.length - 1][3];
  }

  function applySplit(pct) {
    splitPct = Math.max(6, Math.min(94, pct));
    if (rightWrap) rightWrap.style.clipPath = `inset(0 0 0 ${splitPct}%)`;
    if (divider) divider.style.left = splitPct + "%";
    if (handle) handle.setAttribute("aria-valuenow", String(Math.round(splitPct)));
  }

  function paintLayers() {
    const lObj = layerById.get(leftId) || LAYERS[0];
    const rObj = layerById.get(rightId) || LAYERS[2];
    if (leftPaths) leftPaths.style("fill", d => colorFor(lObj, byName.get(d.properties.n)));
    if (rightPaths) rightPaths.style("fill", d => colorFor(rObj, byName.get(d.properties.n)));
    if (legendsEl) {
      const renderLeg = (side, obj) =>
        `<div class="sw-leg"><b>${side}: ${obj.label}</b><span>${obj.bins.map(b => `<i style="background:${b[3]}" title="${b[2]}"></i>`).join("")}</span></div>`;
      legendsEl.innerHTML = renderLeg("Слева", lObj) + renderLeg("Справа", rObj);
    }
  }

  async function ensureBuilt() {
    if (stage) return;
    stage = document.createElement("div");
    stage.id = "home-swipe-stage";
    stage.className = "home-swipe-stage";
    stage.hidden = true;
    stage.innerHTML =
      `<div class="sw-bar">` +
      `<label>Слева <select id="sw-left">${LAYERS.map(l => `<option value="${l.id}"${l.id === leftId ? " selected" : ""}>${l.label}</option>`).join("")}</select></label>` +
      `<label>Справа <select id="sw-right">${LAYERS.map(l => `<option value="${l.id}"${l.id === rightId ? " selected" : ""}>${l.label}</option>`).join("")}</select></label>` +
      `</div>` +
      `<div class="sw-viewport" id="sw-viewport">` +
      `<svg class="sw-svg sw-svg-left" id="sw-svg-l" viewBox="0 0 600 620" aria-label="Левый слой шторки"></svg>` +
      `<div class="sw-layer-r" id="sw-layer-r"><svg class="sw-svg sw-svg-right" id="sw-svg-r" viewBox="0 0 600 620" aria-label="Правый слой шторки"></svg></div>` +
      `<div class="sw-divider" id="sw-divider"><button type="button" class="sw-handle" id="sw-handle" role="slider" aria-label="Положение разделителя слоёв" aria-valuemin="6" aria-valuemax="94" aria-valuenow="50">⇄</button></div>` +
      `<div class="sw-tip" id="sw-tip" hidden></div>` +
      `</div>` +
      `<div class="sw-legends" id="sw-legends"></div>`;

    frame.append(stage);
    rightWrap = document.getElementById("sw-layer-r");
    divider = document.getElementById("sw-divider");
    handle = document.getElementById("sw-handle");
    tipEl = document.getElementById("sw-tip");
    legendsEl = document.getElementById("sw-legends");

    document.getElementById("sw-left").addEventListener("change", e => { leftId = e.target.value; paintLayers(); });
    document.getElementById("sw-right").addEventListener("change", e => { rightId = e.target.value; paintLayers(); });

    const viewport = document.getElementById("sw-viewport");
    let dragging = false;
    const moveSplit = clientX => {
      const r = viewport.getBoundingClientRect();
      if (!r.width) return;
      applySplit(((clientX - r.left) / r.width) * 100);
    };
    handle.addEventListener("pointerdown", e => {
      e.preventDefault();
      dragging = true;
      try { handle.setPointerCapture(e.pointerId); } catch {}
    });
    handle.addEventListener("pointermove", e => { if (dragging) moveSplit(e.clientX); });
    handle.addEventListener("pointerup", () => { dragging = false; });
    handle.addEventListener("pointercancel", () => { dragging = false; });
    handle.addEventListener("keydown", e => {
      if (e.key === "ArrowLeft") { e.preventDefault(); applySplit(splitPct - 4); }
      else if (e.key === "ArrowRight") { e.preventDefault(); applySplit(splitPct + 4); }
    });

    if (!cmpData) {
      const res = await fetch("assets/compare-data.json?v=20261206a");
      cmpData = res.ok ? await res.json() : { districts: {} };
      byName = new Map();
      Object.entries(cmpData.districts || {}).forEach(([slug, info]) => byName.set(info.n, { slug, ...info }));
    }

    const d3 = window.d3;
    const geomMap = window.CITY_GEOM || {};
    const features = Object.entries(geomMap).map(([n, geometry]) => ({
      type: "Feature",
      properties: { n, o: byName.get(n)?.o || "" },
      geometry
    }));
    const inner = {
      type: "FeatureCollection",
      features: features.filter(f => !["НАО", "ТАО", "ЗелАО"].includes(f.properties.o))
    };
    const proj = d3.geoMercator().fitExtent([[12, 12], [588, 608]], inner.features.length ? inner : { type: "FeatureCollection", features });
    const gpath = d3.geoPath(proj);

    const drawSide = (svgSel, clipPrefix) => {
      svgSel.append("clipPath").attr("id", clipPrefix + "-city").selectAll("path").data(features).join("path").attr("d", gpath);
      const world = svgSel.append("g").attr("class", "sw-world");
      const distG = world.append("g").attr("class", "sw-dists");
      const ps = distG.selectAll("path").data(features).join("path")
        .attr("d", gpath)
        .attr("class", "sw-d")
        .style("stroke", "#0b1330")
        .style("stroke-width", "0.7");

      const ov = world.append("g").style("pointer-events", "none");
      if (window.OV_WATER) {
        const wp = window.OV_WATER.p, wl = window.OV_WATER.l;
        const wg = ov.append("g").attr("class", "wtr");
        const ringPath = r => {
          let s = "";
          for (let k = 0; k < r.length; k++) {
            const q = proj(r[k]);
            s += (k ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1);
          }
          return s + "Z";
        };
        if (wp) wg.selectAll("path.wp").data(wp).join("path").attr("class", "wp").attr("fill-rule", "evenodd").attr("d", rs => rs.map(ringPath).join(""));
        if (wl) wg.selectAll("path.wl").data(wl).join("path").attr("class", "wl").attr("d", d => gpath({ type: "LineString", coordinates: d[1] })).style("stroke-width", d => [0.5, 1, 1.4][d[0]]);
      }
      if (window.OV_ROADS) {
        const rg = ov.append("g").attr("clip-path", `url(#${clipPrefix}-city)`);
        rg.append("path").attr("d", gpath({ type: "MultiLineString", coordinates: window.OV_ROADS.filter(r => r[0] === 1).map(r => r[1]) })).style("fill", "none").style("stroke", "#DCE6FF").style("stroke-opacity", ".28").style("stroke-width", "1.1");
      }
      if (window.OV_OKR) {
        ov.append("path").attr("d", gpath({ type: "MultiLineString", coordinates: window.OV_OKR })).style("fill", "none").style("stroke", "#070D22").style("stroke-opacity", ".62").style("stroke-width", "1.2");
      }

      ps.on("pointermove", (e, d) => {
        const rec = byName.get(d.properties.n);
        if (!rec || !tipEl) return;
        const lObj = layerById.get(leftId), rObj = layerById.get(rightId);
        tipEl.hidden = false;
        tipEl.innerHTML =
          `<div class="sw-tip-nm"><b>${rec.n}</b><span>${rec.o}</span></div>` +
          `<div class="sw-tip-vals"><span>Слева · ${lObj.label}: <b>${lObj.fmt(lObj.get(rec))}</b></span>` +
          `<span>Справа · ${rObj.label}: <b>${rObj.fmt(rObj.get(rec))}</b></span></div>`;
        const vr = viewport.getBoundingClientRect();
        tipEl.style.left = Math.max(8, Math.min(vr.width - 250, e.clientX - vr.left + 12)) + "px";
        tipEl.style.top = Math.max(8, Math.min(vr.height - 86, e.clientY - vr.top + 12)) + "px";
      }).on("pointerleave", () => { if (tipEl) tipEl.hidden = true; })
        .on("click", (e, d) => {
          const rec = byName.get(d.properties.n);
          if (rec && rec.slug) location.href = `rayon/${rec.slug}/`;
        });
      return ps;
    };

    leftPaths = drawSide(d3.select("#sw-svg-l"), "swl");
    rightPaths = drawSide(d3.select("#sw-svg-r"), "swr");
    let swT = d3.zoomIdentity;
    const vpSel = d3.select(viewport);
    const swZoom = d3.zoom().scaleExtent([1, 8]).extent([[0, 0], [600, 620]]).translateExtent([[0, 0], [600, 620]])
      .clickDistance(4)
      .wheelDelta(e => Math.max(-0.42, Math.min(0.42, -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022))))
      .filter(ev => {
        if (ev.target && ev.target.closest && ev.target.closest(".sw-handle, .atlas-zoom")) return false;
        if (ev.type === "wheel") {
          if (swT.k <= 1.001 && ev.deltaY > 0 && !ev.ctrlKey && !ev.metaKey) return false;
          return true;
        }
        if (ev.type === "touchstart") return ev.touches.length > 1 || swT.k > 1.01;
        return !ev.button;
      })
      .on("zoom", ev => {
        swT = ev.transform;
        d3.selectAll("#sw-svg-l .sw-world, #sw-svg-r .sw-world").attr("transform", swT);
        viewport.style.touchAction = swT.k > 1.01 ? "none" : "pan-y";
      });
    vpSel.call(swZoom).on("dblclick.zoom", null);
    const swControls = document.createElement("div");
    swControls.className = "atlas-zoom";
    swControls.setAttribute("role", "group");
    swControls.setAttribute("aria-label", "Масштаб карты");
    [["+", "Приблизить карту (+)", 1.55], ["−", "Отдалить карту (−)", 1 / 1.55], ["↺", "Показать всю карту (0)", 0]].forEach(([sym, lbl, fac]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = sym;
      b.title = lbl;
      b.setAttribute("aria-label", lbl);
      b.onclick = () => fac ? vpSel.transition().duration(180).call(swZoom.scaleBy, fac) : vpSel.transition().duration(200).call(swZoom.transform, d3.zoomIdentity);
      swControls.append(b);
    });
    const swFs = document.createElement("button");
    swFs.type = "button"; swFs.textContent = "⛶"; swFs.title = "На весь экран"; swFs.setAttribute("aria-label", "На весь экран"); swFs.setAttribute("aria-pressed", "false");
    const setSwFs = on => { stage.classList.toggle("atlas-map-fs", on); document.body.classList.toggle("atlas-fs-open", on); swFs.textContent = on ? "⤡" : "⛶"; swFs.title = on ? "Свернуть (Esc)" : "На весь экран"; swFs.setAttribute("aria-pressed", String(on)); };
    swFs.onclick = async () => { const on = stage.classList.contains("atlas-map-fs") || document.fullscreenElement === stage; if (on) { if (document.fullscreenElement === stage) await document.exitFullscreen?.().catch(() => {}); setSwFs(false); } else { setSwFs(true); if (stage.requestFullscreen) await stage.requestFullscreen().catch(() => {}); } };
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && stage.classList.contains("atlas-map-fs")) setSwFs(false); else if (document.fullscreenElement === stage) setSwFs(true); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && stage.classList.contains("atlas-map-fs") && !document.fullscreenElement) setSwFs(false); });
    swControls.append(swFs);
    viewport.append(swControls);
    let swHov = false;
    viewport.addEventListener("pointerenter", () => { swHov = true; });
    viewport.addEventListener("pointerleave", () => { swHov = false; });
    document.addEventListener("keydown", e => {
      if (stage.hidden || (!swHov && !viewport.contains(document.activeElement))) return;
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
      if (e.key === "+" || e.key === "=") { e.preventDefault(); vpSel.transition().duration(180).call(swZoom.scaleBy, 1.55); }
      else if (e.key === "-") { e.preventDefault(); vpSel.transition().duration(180).call(swZoom.scaleBy, 1 / 1.55); }
      else if (e.key === "0") { e.preventDefault(); vpSel.transition().duration(200).call(swZoom.transform, d3.zoomIdentity); }
    });
    paintLayers();
    applySplit(splitPct);
  }

  window.addEventListener("atlas:swipe-toggle", async e => {
    const active = Boolean(e.detail && e.detail.active);
    const panel = e.detail && e.detail.panel;
    if (!active) {
      if (stage) stage.hidden = true;
      return;
    }
    if (panel) {
      panel.innerHTML =
        `<p>Тяните латунный разделитель поперёк карты, чтобы сравнить цены, экологию, метро и парки бок о бок.</p>` +
        `<p><a class="golink" href="house-map.html?mode=timemachine">▶ Машина времени 1850–2026</a></p>`;
    }
    await ensureBuilt();
    stage.hidden = false;
  });
})();
