(() => {
  const sw = document.getElementById("hm-mode-switch");
  const layout = document.querySelector(".house-layout");
  const stage = document.getElementById("tm-stage");
  if (!sw || !layout || !stage) return;

  const ERAS = [
    { id: 0, max: 1917, color: "#ffd86b", label: "до 1917", wave: "Купеческая и доходная Москва внутри Садового кольца" },
    { id: 1, max: 1956, color: "#d98e4f", label: "1918–1956", wave: "Конструктивизм и сталинская реконструкция магистралей" },
    { id: 2, max: 1968, color: "#dfc46b", label: "1957–1968", wave: "Хрущёвский рывок — город массово шагает к МКАД" },
    { id: 3, max: 1991, color: "#4ca88b", label: "1969–1991", wave: "Крупнопанельные микрорайоны на окраинах Москвы" },
    { id: 4, max: 2010, color: "#8ad9b3", label: "1992–2010", wave: "Точечная кирпично-монолитная застройка и первые высотки" },
    { id: 5, max: 2026, color: "#7bb8ff", label: "2011–2026", wave: "Новые кварталы реновации, промзоны и башни 2020-х" }
  ];
  const eraForYear = y => {
    for (let i = 0; i < ERAS.length; i++) if (y <= ERAS[i].max) return i;
    return ERAS.length - 1;
  };

  let built = false;
  let data = null;
  let curYear = 1975;
  let playing = false;
  let speed = 1;
  let rafId = 0;
  let lastTs = 0;

  let canvas, ctx, proj, els = {};

  function createProj(w, h) {
    // Fit Moscow core [37.31..37.92, 55.54..55.94] neatly into canvas
    const minLon = 37.31, maxLon = 37.94, minLat = 55.54, maxLat = 55.94;
    const pad = 20;
    const cosLat = Math.cos(55.75 * Math.PI / 180);
    const spanX = (maxLon - minLon) * cosLat;
    const spanY = (maxLat - minLat);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const offX = (w - spanX * scale) / 2;
    const offY = (h - spanY * scale) / 2;
    return (lon, lat) => [
      offX + (lon - minLon) * cosLat * scale,
      offY + (maxLat - lat) * scale
    ];
  }

  function traceGeom(rings) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const pt = proj(ring[i][0], ring[i][1]);
        if (i === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.closePath();
    }
  }

  function drawBaseLayer() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    proj = createProj(w, h);
    ctx.clearRect(0, 0, w, h);

    // Subtle radial focus
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, 20, w * 0.5, h * 0.48, Math.max(w, h) * 0.6);
    grad.addColorStop(0, "rgba(24, 46, 98, 0.36)");
    grad.addColorStop(1, "rgba(7, 13, 34, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // District silhouettes
    if (window.CITY_GEOM) {
      ctx.fillStyle = "#0e1a3a";
      ctx.strokeStyle = "rgba(127, 162, 228, 0.16)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      Object.values(window.CITY_GEOM).forEach(geom => {
        if (!geom) return;
        if (geom.type === "Polygon") traceGeom(geom.coordinates);
        else if (geom.type === "MultiPolygon") geom.coordinates.forEach(poly => traceGeom(poly));
      });
      ctx.fill();
      ctx.stroke();
    }

    // Rivers & reservoirs
    if (window.OV_WATER) {
      const wp = window.OV_WATER.p, wl = window.OV_WATER.l;
      if (wp && wp.length) {
        ctx.fillStyle = "rgba(44, 108, 178, 0.45)";
        ctx.beginPath();
        wp.forEach(rings => rings.forEach(ring => {
          for (let i = 0; i < ring.length; i++) {
            const pt = proj(ring[i][0], ring[i][1]);
            if (i === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
          }
          ctx.closePath();
        }));
        ctx.fill();
      }
      if (wl && wl.length) {
        ctx.strokeStyle = "rgba(86, 160, 232, 0.52)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        wl.forEach(([, coords]) => {
          for (let i = 0; i < coords.length; i++) {
            const pt = proj(coords[i][0], coords[i][1]);
            if (i === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
          }
        });
        ctx.stroke();
      }
    }

    // Major roads (clipped softly by view bounds)
    if (window.OV_ROADS) {
      ctx.strokeStyle = "rgba(220, 230, 255, 0.12)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      window.OV_ROADS.forEach(([lvl, coords]) => {
        if (lvl > 2 || !coords.length) return;
        for (let i = 0; i < coords.length; i++) {
          const pt = proj(coords[i][0], coords[i][1]);
          if (i === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
        }
      });
      ctx.stroke();
    }
  }

  function renderFrame() {
    if (!data || !canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBaseLayer();

    const arr = data.h;
    const [oLon, oLat] = data.o;
    const sc = data.s;
    const yNow = Math.round(curYear);
    const counts = new Int32Array(ERAS.length);
    let visibleTotal = 0;

    // Group settled dots by era for batched fillRect, then draw fresh bursts
    const buckets = Array.from({ length: ERAS.length }, () => []);
    const bursts = [];

    for (let i = 0; i < arr.length; i += 3) {
      const yr = arr[i + 2];
      if (yr > yNow) break;
      visibleTotal++;
      const ei = eraForYear(yr);
      counts[ei]++;
      const lon = oLon + arr[i] / sc;
      const lat = oLat + arr[i + 1] / sc;
      const [px, py] = proj(lon, lat);
      if (px < -4 || px > w + 4 || py < -4 || py > h + 4) continue;
      if (yNow - yr <= 4 && playing) {
        bursts.push([px, py, yNow - yr]);
      } else {
        buckets[ei].push(px, py);
      }
    }

    for (let ei = 0; ei < ERAS.length; ei++) {
      const pts = buckets[ei];
      if (!pts.length) continue;
      ctx.fillStyle = ERAS[ei].color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      for (let j = 0; j < pts.length; j += 2) {
        ctx.rect(pts[j] - 1.15, pts[j + 1] - 1.15, 2.3, 2.3);
      }
      ctx.fill();
    }

    if (bursts.length) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = "#ffd86b";
      ctx.beginPath();
      for (const [bx, by, age] of bursts) {
        const r = 4.2 - age * 0.4;
        ctx.moveTo(bx + r, by);
        ctx.arc(bx, by, r, 0, 6.283);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff8d6";
      ctx.beginPath();
      for (const [bx, by] of bursts) {
        ctx.rect(bx - 1.5, by - 1.5, 3, 3);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Update HUD & bars
    els.year.textContent = String(yNow);
    els.count.innerHTML = `<b>${visibleTotal.toLocaleString("ru-RU")}</b> из ${data.n.toLocaleString("ru-RU")} домов`;
    els.slider.value = String(yNow);
    const waveIdx = eraForYear(yNow);
    els.wave.textContent = ERAS[waveIdx].wave;

    const maxCnt = Math.max(1, visibleTotal);
    for (let i = 0; i < ERAS.length; i++) {
      const c = counts[i];
      els.fills[i].style.width = ((100 * c) / maxCnt).toFixed(1) + "%";
      els.vals[i].textContent = c.toLocaleString("ru-RU");
    }
    els.hudYear.textContent = String(yNow);
    els.hudCnt.textContent = visibleTotal.toLocaleString("ru-RU");
    els.epochBtns.forEach(b => b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.y) - yNow) <= 3)));
  }

  function tick(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    curYear += dt * (speed === 2 ? 9 : 4.2);
    if (curYear >= 2026) {
      curYear = 2026;
      playing = false;
      els.play.textContent = "▶ Смотреть заново";
    }
    renderFrame();
    if (playing) rafId = requestAnimationFrame(tick);
  }

  function togglePlay(forcePlay) {
    const next = typeof forcePlay === "boolean" ? forcePlay : !playing;
    if (next && curYear >= 2026) curYear = 1850;
    playing = next;
    els.play.textContent = playing ? "⏸ Пауза" : (curYear >= 2026 ? "▶ Смотреть заново" : "▶ Продолжить");
    lastTs = 0;
    cancelAnimationFrame(rafId);
    if (playing) rafId = requestAnimationFrame(tick);
    else renderFrame();
  }

  async function mountStage() {
    if (built) {
      renderFrame();
      return;
    }
    built = true;
    stage.innerHTML =
      `<aside class="tm-rail">` +
      `<div class="tm-year-row"><div class="tm-year" id="tm-year">1975</div><div class="tm-count" id="tm-cnt">Загрузка…</div></div>` +
      `<div class="tm-wave" id="tm-wave">Загружаем 37 тыс. датированных домов…</div>` +
      `<div class="tm-transport"><button type="button" class="tm-play" id="tm-play">▶ Смотреть рост Москвы</button><button type="button" class="tm-speed" data-sp="1" aria-pressed="true">1×</button><button type="button" class="tm-speed" data-sp="2" aria-pressed="false">2×</button></div>` +
      `<input type="range" class="tm-slider" id="tm-slider" min="1850" max="2026" step="1" value="1975" aria-label="Год на машине времени">` +
      `<div class="tm-epochs" id="tm-epochs">${[["1917", "до 1917"], ["1956", "Сталинки"], ["1968", "Хрущёвки"], ["1991", "Панель"], ["2010", "2000-е"], ["2026", "Сейчас"]].map(([y, lbl]) => `<button type="button" data-y="${y}" aria-pressed="false">${lbl}</button>`).join("")}</div>` +
      `<div class="tm-bars" id="tm-bars">${ERAS.map((er, i) => `<div class="tm-bar-row"><span class="tm-bar-lbl"><i style="background:${er.color}"></i>${er.label}</span><span class="tm-bar-track"><span class="tm-bar-fill" id="tm-f-${i}" style="background:${er.color};width:0%"></span></span><span class="tm-bar-val" id="tm-v-${i}">0</span></div>`).join("")}</div>` +
      `</aside>` +
      `<div class="tm-map-frame"><canvas class="tm-canvas" id="tm-canvas" role="img" aria-label="Анимация застройки Москвы 1850–2026"></canvas><div class="tm-hud">Москва · <b id="tm-hud-y">1975</b> год · <b id="tm-hud-c">0</b> домов</div></div>`;

    canvas = document.getElementById("tm-canvas");
    ctx = canvas.getContext("2d");
    els = {
      year: document.getElementById("tm-year"),
      count: document.getElementById("tm-cnt"),
      wave: document.getElementById("tm-wave"),
      play: document.getElementById("tm-play"),
      slider: document.getElementById("tm-slider"),
      hudYear: document.getElementById("tm-hud-y"),
      hudCnt: document.getElementById("tm-hud-c"),
      epochBtns: [...document.querySelectorAll("#tm-epochs button")],
      fills: ERAS.map((_, i) => document.getElementById(`tm-f-${i}`)),
      vals: ERAS.map((_, i) => document.getElementById(`tm-v-${i}`))
    };

    els.play.addEventListener("click", () => togglePlay());
    els.slider.addEventListener("input", () => {
      if (playing) togglePlay(false);
      curYear = Number(els.slider.value);
      renderFrame();
    });
    document.querySelectorAll(".tm-speed").forEach(b => b.addEventListener("click", () => {
      speed = Number(b.dataset.sp);
      document.querySelectorAll(".tm-speed").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    }));
    els.epochBtns.forEach(b => b.addEventListener("click", () => {
      if (playing) togglePlay(false);
      curYear = Number(b.dataset.y);
      renderFrame();
    }));
    window.addEventListener("resize", () => { if (!stage.hidden) renderFrame(); });

    const res = await fetch("assets/timemachine-houses.json?v=20261215d");
    if (!res.ok) {
      els.wave.textContent = "Не удалось загрузить базу домов.";
      return;
    }
    data = await res.json();
    renderFrame();
    if (new URLSearchParams(location.search).get("autoplay") !== "0") {
      curYear = 1915;
      togglePlay(true);
    }
  }

  function setMode(mode) {
    const isTm = mode === "timemachine";
    sw.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === mode)));
    layout.hidden = isTm;
    stage.hidden = !isTm;
    if (!isTm && playing) togglePlay(false);
    if (isTm) mountStage();
  }

  sw.addEventListener("click", e => {
    const b = e.target.closest("button[data-m]");
    if (!b) return;
    const mode = b.dataset.m;
    const u = new URL(location.href);
    if (mode === "timemachine") u.searchParams.set("mode", "timemachine");
    else u.searchParams.delete("mode");
    try { history.replaceState(null, "", u.pathname + u.search); } catch {}
    setMode(mode);
  });

  if (new URLSearchParams(location.search).get("mode") === "timemachine") {
    setMode("timemachine");
  }

  const navTm = document.querySelector('.topbar .tabs a.nav-tm');
  if (navTm) {
    navTm.addEventListener("click", e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      if (stage.hidden) {
        e.preventDefault();
        const u = new URL(location.href);
        u.searchParams.set("mode", "timemachine");
        try { history.replaceState(null, "", u.pathname + u.search); } catch {}
        setMode("timemachine");
      }
    });
  }

  const backBtn = document.getElementById("hm-back");
  if (backBtn) {
    backBtn.addEventListener("click", e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      if (history.length > 1 && document.referrer) {
        try {
          const ref = new URL(document.referrer);
          if (ref.origin === location.origin && ref.href !== location.href) {
            e.preventDefault();
            history.back();
          }
        } catch {}
      }
    });
  }
})();
