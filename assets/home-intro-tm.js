(() => {
  const frame = document.querySelector(".house-map-frame");
  const mapEl = document.getElementById("house-map");
  if (!frame || !mapEl || !mapEl.hasAttribute("data-atlas")) return;

  const DATA_URL = "assets/timemachine-houses.json?v=20261206a";
  const SPEED = 0.75;
  const ERAS = [
    { max: 1917, color: "#ffd86b", wave: "Купеческая Москва внутри Садового кольца" },
    { max: 1956, color: "#d98e4f", wave: "Сталинская реконструкция и вылетные магистрали" },
    { max: 1968, color: "#dfc46b", wave: "Хрущёвский рывок — город массово шагает к МКАД" },
    { max: 1991, color: "#4ca88b", wave: "Крупнопанельные микрорайоны на окраинах Москвы" },
    { max: 2010, color: "#8ad9b3", wave: "Кирпично-монолитные кварталы и первые высотки" },
    { max: 2026, color: "#7bb8ff", wave: "Современная Москва — 125 районов на карте" }
  ];

  const eraForYear = y => {
    for (let i = 0; i < ERAS.length; i++) if (y <= ERAS[i].max) return i;
    return ERAS.length - 1;
  };

  const toMerc = (lon, lat) => {
    const s = Math.sin((lat * Math.PI) / 180);
    return [
      (lon + 180) / 360,
      0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
    ];
  };

  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const qp = new URLSearchParams(location.search);
  const autoEligible =
    !location.hash &&
    !qp.has("layer") &&
    !qp.has("district") &&
    !qp.has("q") &&
    qp.get("intro") !== "0";

  const dataPromise = fetch(DATA_URL).then(r => {
    if (!r.ok) throw new Error("tm");
    return r.json();
  });

  let map = null;
  let overviewCenter = null;
  let overviewZoom = null;
  let prep = null;

  let overlay = null;
  let canvas = null;
  let ctx = null;
  let els = {};

  let running = false;
  let fading = false;
  let paused = false;
  let elapsed = 0;
  let lastTs = 0;
  let rafId = 0;
  let fadeTimer = 0;
  let safetyTimer = 0;
  let curYear = 1850;
  let finishedOnce = false;

  const HIST_MERC = toMerc(37.618, 55.752);

  function prepareData(data) {
    if (prep) return prep;
    const arr = data.h;
    const [oLon, oLat] = data.o;
    const sc = data.s;
    const total = data.n;
    const mx = new Float64Array(total);
    const my = new Float64Array(total);
    const yrs = new Int16Array(total);
    const eras = new Uint8Array(total);

    for (let i = 0, k = 0; i < arr.length; i += 3, k++) {
      const lon = oLon + arr[i] / sc;
      const lat = oLat + arr[i + 1] / sc;
      const [x, y] = toMerc(lon, lat);
      mx[k] = x;
      my[k] = y;
      const yr = arr[i + 2];
      yrs[k] = yr;
      eras[k] = eraForYear(yr);
    }

    const convertRing = ring => {
      const out = new Float64Array(ring.length * 2);
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = toMerc(ring[i][0], ring[i][1]);
        out[i * 2] = x;
        out[i * 2 + 1] = y;
      }
      return out;
    };

    const distRings = [];
    if (window.CITY_GEOM) {
      Object.values(window.CITY_GEOM).forEach(geom => {
        if (!geom) return;
        if (geom.type === "Polygon") {
          geom.coordinates.forEach(r => distRings.push(convertRing(r)));
        } else if (geom.type === "MultiPolygon") {
          geom.coordinates.forEach(p => p.forEach(r => distRings.push(convertRing(r))));
        }
      });
    }

    const waterPolys = [];
    const waterLines = [];
    if (window.OV_WATER) {
      (window.OV_WATER.p || []).forEach(r => waterPolys.push(convertRing(r)));
      (window.OV_WATER.l || []).forEach(([, coords]) => {
        if (coords && coords.length) waterLines.push(convertRing(coords));
      });
    }

    const roadLines = [];
    if (window.OV_ROADS) {
      window.OV_ROADS.forEach(([lvl, coords]) => {
        if (lvl <= 2 && coords && coords.length) roadLines.push(convertRing(coords));
      });
    }

    prep = { total, mx, my, yrs, eras, distRings, waterPolys, waterLines, roadLines };
    return prep;
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.className = "home-tm-intro";
    overlay.hidden = true;
    overlay.innerHTML =
      '<canvas class="home-tm-canvas" aria-hidden="true"></canvas>' +
      '<div class="home-tm-hud" role="region" aria-label="Машина времени Москвы">' +
      '<div class="home-tm-top">' +
      '<span class="home-tm-badge">МАШИНА ВРЕМЕНИ</span>' +
      '<span class="home-tm-yr" id="htm-yr">1850</span>' +
      '<span class="home-tm-cnt" id="htm-cnt"></span>' +
      '</div>' +
      '<div class="home-tm-wave" id="htm-wave">Загружаем историческую застройку Москвы…</div>' +
      '<div class="home-tm-prog"><span id="htm-bar"></span></div>' +
      '<div class="home-tm-btns">' +
      '<button type="button" class="home-tm-btn" id="htm-pause" aria-label="Пауза">⏸<span class="htm-lbl"> Пауза</span></button>' +
      '<button type="button" class="home-tm-btn home-tm-skip" id="htm-skip">К карте<span class="htm-lbl"> районов</span> →</button>' +
      '</div>' +
      '</div>';
    frame.appendChild(overlay);
    canvas = overlay.querySelector(".home-tm-canvas");
    ctx = canvas.getContext("2d", { alpha: false });
    els = {
      yr: overlay.querySelector("#htm-yr"),
      cnt: overlay.querySelector("#htm-cnt"),
      wave: overlay.querySelector("#htm-wave"),
      bar: overlay.querySelector("#htm-bar"),
      pause: overlay.querySelector("#htm-pause"),
      skip: overlay.querySelector("#htm-skip")
    };

    els.pause.addEventListener("click", () => {
      if (!running || fading) return;
      paused = !paused;
      els.pause.innerHTML = paused ? '▶<span class="htm-lbl"> Продолжить</span>' : '⏸<span class="htm-lbl"> Пауза</span>';
      if (!paused) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    });
    els.skip.addEventListener("click", () => skip(true));
    return overlay;
  }

  function timelineState(tSec) {
    // 0.0 -> 1.8s: zoom into historic center (1850 -> 1917)
    // 1.8 -> 8.8s: pan & zoom out tracking expansion (1917 -> 2026)
    // 8.8 -> 9.2s: hold aligned at overview 2026
    const finalMerc = overviewCenter ? toMerc(overviewCenter.lng, overviewCenter.lat) : HIST_MERC;
    const fz = overviewZoom != null ? overviewZoom : 10.25;
    const zoomInTarget = Math.min(13.2, fz + 2.15);

    let camX, camY, camZ, year;
    if (tSec < 1.8) {
      const p = clamp(tSec / 1.8, 0, 1);
      const ep = easeInOut(p);
      camX = lerp(finalMerc[0], HIST_MERC[0], ep);
      camY = lerp(finalMerc[1], HIST_MERC[1], ep);
      camZ = lerp(fz + 0.55, zoomInTarget, ep);
      year = 1850 + (1917 - 1850) * p;
    } else if (tSec < 8.8) {
      const p = clamp((tSec - 1.8) / 7.0, 0, 1);
      const camEase = easeInOut(p);
      camX = lerp(HIST_MERC[0], finalMerc[0], camEase);
      camY = lerp(HIST_MERC[1], finalMerc[1], camEase);
      camZ = lerp(zoomInTarget, fz, camEase);

      // Gentle piecewise timeline emphasizing Moscow's major urban waves
      if (p < 0.20) year = lerp(1917, 1956, p / 0.20);
      else if (p < 0.43) year = lerp(1956, 1968, (p - 0.20) / 0.23);
      else if (p < 0.72) year = lerp(1968, 1991, (p - 0.43) / 0.29);
      else year = lerp(1991, 2026, (p - 0.72) / 0.28);
    } else {
      camX = finalMerc[0];
      camY = finalMerc[1];
      camZ = fz;
      year = 2026;
    }
    return { camX, camY, camZ, fz, year };
  }

  function traceMercArray(arr, world, ox, oy) {
    ctx.moveTo(arr[0] * world - ox, arr[1] * world - oy);
    for (let i = 2; i < arr.length; i += 2) {
      ctx.lineTo(arr[i] * world - ox, arr[i + 1] * world - oy);
    }
  }

  function drawFrame(state) {
    if (!prep || !canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || mapEl.clientWidth;
    const h = canvas.clientHeight || mapEl.clientHeight;
    if (!w || !h) return;

    const rw = Math.round(w * dpr);
    const rh = Math.round(h * dpr);
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const world = 256 * Math.pow(2, state.camZ);
    const ox = state.camX * world - w / 2;
    const oy = state.camY * world - h / 2;

    // Deep night atlas ground matching home page
    ctx.fillStyle = "#070d22";
    ctx.fillRect(0, 0, w, h);

    const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, 20, w * 0.5, h * 0.48, Math.max(w, h) * 0.65);
    grad.addColorStop(0, "rgba(26, 52, 110, 0.34)");
    grad.addColorStop(1, "rgba(7, 13, 34, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle district landmass backdrop matching Leaflet ground tone
    if (prep.distRings.length) {
      ctx.fillStyle = "#101d3b";
      ctx.strokeStyle = "rgba(127, 162, 228, 0.17)";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (const ring of prep.distRings) {
        traceMercArray(ring, world, ox, oy);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
    }

    // Water bodies and Moskva River
    if (prep.waterPolys.length) {
      ctx.fillStyle = "rgba(44, 108, 178, 0.46)";
      ctx.beginPath();
      for (const ring of prep.waterPolys) {
        traceMercArray(ring, world, ox, oy);
        ctx.closePath();
      }
      ctx.fill();
    }
    if (prep.waterLines.length) {
      ctx.strokeStyle = "rgba(86, 160, 232, 0.55)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const line of prep.waterLines) traceMercArray(line, world, ox, oy);
      ctx.stroke();
    }

    // Major arterial highways
    if (prep.roadLines.length) {
      ctx.strokeStyle = "rgba(220, 230, 255, 0.12)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const line of prep.roadLines) traceMercArray(line, world, ox, oy);
      ctx.stroke();
    }

    // Buildings by age
    const yNow = Math.round(state.year);
    curYear = yNow;
    const { total, mx, my, yrs, eras } = prep;
    const zoomBoost = Math.max(0, state.camZ - state.fz);
    const sz = Math.max(2.0, 2.1 + zoomBoost * 1.15);
    const half = sz * 0.5;

    const buckets = [[], [], [], [], [], []];
    const bursts = [];
    let visibleCount = 0;

    for (let k = 0; k < total; k++) {
      const yr = yrs[k];
      if (yr > yNow) break;
      visibleCount++;
      const px = mx[k] * world - ox;
      const py = my[k] * world - oy;
      if (px < -6 || px > w + 6 || py < -6 || py > h + 6) continue;
      const age = yNow - yr;
      if (age <= 5 && yNow < 2026) {
        bursts.push(px, py, age);
      } else {
        const ei = eras[k];
        buckets[ei].push(px, py);
      }
    }

    ctx.globalAlpha = 0.86;
    for (let ei = 0; ei < ERAS.length; ei++) {
      const pts = buckets[ei];
      if (!pts.length) continue;
      ctx.fillStyle = ERAS[ei].color;
      ctx.beginPath();
      for (let j = 0; j < pts.length; j += 2) {
        ctx.rect(pts[j] - half, pts[j + 1] - half, sz, sz);
      }
      ctx.fill();
    }

    if (bursts.length) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = "#ffd86b";
      ctx.beginPath();
      for (let j = 0; j < bursts.length; j += 3) {
        const bx = bursts[j], by = bursts[j + 1], age = bursts[j + 2];
        const r = Math.max(2.4, 4.6 + zoomBoost * 0.8 - age * 0.45);
        ctx.moveTo(bx + r, by);
        ctx.arc(bx, by, r, 0, 6.283);
      }
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff8d6";
      ctx.beginPath();
      const bSz = sz + 0.8;
      const bHalf = bSz * 0.5;
      for (let j = 0; j < bursts.length; j += 3) {
        ctx.rect(bursts[j] - bHalf, bursts[j + 1] - bHalf, bSz, bSz);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // HUD updates
    els.yr.textContent = String(yNow);
    els.cnt.textContent = visibleCount.toLocaleString("ru-RU") + " домов";
    els.bar.style.width = clamp((elapsed / 9.2) * 100, 0, 100).toFixed(1) + "%";
    if (elapsed >= 8.8) {
      els.wave.textContent = "Город вырос — открываем все 125 районов Атласа Москвы";
    } else {
      els.wave.textContent = ERAS[eraForYear(yNow)].wave;
    }
  }

  function finishReveal() {
    if (!running || fading) return;
    fading = true;
    running = false;
    cancelAnimationFrame(rafId);
    overlay.style.pointerEvents = "none";
    frame.classList.remove("tm-intro-on");
    overlay.classList.add("is-fading");
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => {
      if (overlay) {
        overlay.hidden = true;
        overlay.classList.remove("is-fading");
        overlay.style.pointerEvents = "";
      }
      fading = false;
    }, 1050);
  }

  function skip(immediate = false) {
    clearTimeout(safetyTimer);
    clearTimeout(fadeTimer);
    cancelAnimationFrame(rafId);
    running = false;
    fading = false;
    paused = false;
    frame.classList.remove("tm-intro-on");
    if (!overlay) return;
    if (immediate) {
      overlay.hidden = true;
      overlay.classList.remove("is-fading");
      overlay.style.pointerEvents = "";
    } else {
      overlay.style.pointerEvents = "none";
      overlay.classList.add("is-fading");
      fadeTimer = setTimeout(() => {
        overlay.hidden = true;
        overlay.classList.remove("is-fading");
        overlay.style.pointerEvents = "";
      }, 360);
    }
  }

  function tick(ts) {
    if (!running || paused) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.08, (ts - lastTs) / 1000);
    lastTs = ts;
    elapsed += dt * SPEED;
    const st = timelineState(elapsed);
    drawFrame(st);
    if (elapsed >= 9.2) {
      finishReveal();
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  async function startPlay() {
    clearTimeout(safetyTimer);
    clearTimeout(fadeTimer);
    cancelAnimationFrame(rafId);
    ensureOverlay();
    overlay.classList.remove("is-fading");
    overlay.style.pointerEvents = "";
    overlay.hidden = false;
    frame.classList.add("tm-intro-on");
    paused = false;
    if (els.pause) els.pause.innerHTML = '⏸<span class="htm-lbl"> Пауза</span>';
    fading = false;
    running = true;
    elapsed = 0;
    lastTs = 0;

    if (!prep) {
      els.yr.textContent = "1850";
      els.cnt.textContent = "Загрузка…";
      els.wave.textContent = "Подготавливаем 33 135 домов Москвы…";
    }

    try {
      const data = await dataPromise;
      prepareData(data);
    } catch {
      skip(true);
      return;
    }

    if (!running || fading) return;
    drawFrame(timelineState(0));
    rafId = requestAnimationFrame(tick);
  }

  // Paint initial dark cover immediately if auto-playing so districts don't flash before animation
  if (autoEligible) {
    ensureOverlay();
    overlay.hidden = false;
    frame.classList.add("tm-intro-on");
    safetyTimer = setTimeout(() => {
      if (!prep || !map) skip(true);
    }, 3500);
  }

  mapEl.addEventListener("atlas-map-ready", event => {
    map = event.detail.map;
    overviewCenter = map.getCenter();
    overviewZoom = map.getZoom();
    if (autoEligible && !finishedOnce && !location.hash) {
      finishedOnce = true;
      startPlay();
    } else if (!running) {
      skip(true);
    }
  });

  // Cancel cleanly on any direct user interaction outside the intro
  document.querySelectorAll(".home-layers button").forEach(btn => {
    btn.addEventListener("click", () => {
      if (running || fading) skip(true);
    });
  });
  const addr = document.getElementById("house-address");
  if (addr) addr.addEventListener("focus", () => { if (running || fading) skip(true); });
  window.addEventListener("atlas:swipe-toggle", e => {
    if (e.detail && e.detail.active && (running || fading)) skip(true);
  });

  const replayBtn = document.getElementById("atlas-replay-tm");
  if (replayBtn) {
    replayBtn.addEventListener("click", () => {
      const distBtn = document.querySelector('.home-layers button[data-layer="districts"]');
      if (distBtn && distBtn.getAttribute("aria-pressed") !== "true") distBtn.click();
      const closeHouse = document.getElementById("house-close");
      const hCard = document.getElementById("house-card");
      if (hCard && !hCard.hidden && closeHouse) closeHouse.click();
      if (map && overviewCenter && overviewZoom != null) {
        map.setView(overviewCenter, overviewZoom, { animate: false });
      }
      if (window.matchMedia("(max-width: 999px)").matches) {
        frame.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      startPlay();
    });
  }

  window.addEventListener("resize", () => {
    if (running && prep) drawFrame(timelineState(elapsed));
  });

  window.AtlasHomeIntro = {
    play: startPlay,
    skip: () => skip(true),
    isRunning: () => running || fading
  };
})();
