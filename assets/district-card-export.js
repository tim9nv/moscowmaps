(() => {
  const CACHE_V = "20261206a";
  let cmpPromise = null;
  let geomPromise = null;

  function loadCompare() {
    if (!cmpPromise) {
      cmpPromise = fetch(`../../assets/compare-data.json?v=${CACHE_V}`)
        .then(r => (r.ok ? r.json() : null));
    }
    return cmpPromise;
  }

  function loadCityGeom() {
    if (window.CITY_GEOM) return Promise.resolve(window.CITY_GEOM);
    if (!geomPromise) {
      geomPromise = new Promise(resolve => {
        const s = document.createElement("script");
        s.src = `../../assets/city-geom.js?v=${CACHE_V}`;
        s.onload = () => resolve(window.CITY_GEOM || null);
        s.onerror = () => resolve(null);
        document.head.append(s);
      });
    }
    return geomPromise;
  }

  const fmt1 = v => (v == null ? "—" : Number(v).toFixed(1).replace(".", ","));

  function drawGeomBox(ctx, geom, bx, by, bw, bh) {
    if (!geom) return;
    const polys = geom.type === "Polygon" ? [geom.coordinates]
      : geom.type === "MultiPolygon" ? geom.coordinates : [];
    if (!polys.length) return;
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    polys.forEach(poly => poly.forEach(ring => ring.forEach(([lon, lat]) => {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    })));
    const cosL = Math.cos(55.75 * Math.PI / 180);
    const sx = (maxLon - minLon) * cosL || 0.01;
    const sy = (maxLat - minLat) || 0.01;
    const sc = Math.min(bw / sx, bh / sy);
    const ox = bx + (bw - sx * sc) / 2;
    const oy = by + (bh - sy * sc) / 2;
    ctx.save();
    ctx.beginPath();
    polys.forEach(poly => poly.forEach(ring => ring.forEach(([lon, lat], i) => {
      const x = ox + (lon - minLon) * cosL * sc;
      const y = oy + (maxLat - lat) * sc;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }) && ctx.closePath()));
    ctx.fillStyle = "rgba(255, 216, 107, 0.14)";
    ctx.strokeStyle = "#FFD86B";
    ctx.lineWidth = 2.2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  async function renderPostcardCanvas(slug) {
    const [cmp, geomMap] = await Promise.all([loadCompare(), loadCityGeom()]);
    if (!cmp || !cmp.districts || !cmp.districts[slug]) {
      throw new Error("District data unavailable");
    }
    const d = cmp.districts[slug];
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");

    // Dark blueprint ground + fine topographic grid
    ctx.fillStyle = "#070D22";
    ctx.fillRect(0, 0, 1200, 630);
    const grad = ctx.createRadialGradient(880, 300, 30, 880, 300, 420);
    grad.addColorStop(0, "rgba(32, 60, 126, 0.36)");
    grad.addColorStop(1, "rgba(7, 13, 34, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 630);

    ctx.strokeStyle = "rgba(127, 162, 228, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 48; x < 1200; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 630); ctx.stroke();
    }
    for (let y = 48; y < 630; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1200, y); ctx.stroke();
    }

    // Double brass border
    ctx.strokeStyle = "#3A4A80";
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, 1160, 590);
    ctx.strokeStyle = "rgba(255, 216, 107, 0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(28, 28, 1144, 574);

    // Header & Title
    ctx.fillStyle = "#FFD86B";
    ctx.font = '600 18px "Fira Sans Extra Condensed", sans-serif';
    ctx.fillText(`АТЛАС МОСКВЫ · ${d.o} · #${d.rk} ИЗ 125`, 58, 76);

    ctx.fillStyle = "#F2F5FF";
    ctx.font = '400 54px "Literata", Georgia, serif';
    ctx.fillText(d.n, 58, 138, 660);

    // Score stamp
    const scColor = d.v >= 6.4 ? "#8AD9B3" : d.v >= 5.8 ? "#4CA88B" : d.v >= 5.2 ? "#DFC46B" : d.v >= 4.5 ? "#D98E4F" : "#C85A53";
    ctx.fillStyle = scColor;
    ctx.fillRect(58, 170, 118, 78);
    ctx.fillStyle = "#0B1330";
    ctx.font = '700 42px "Literata", Georgia, serif';
    ctx.fillText(fmt1(d.v), 76, 224);

    ctx.fillStyle = "#B4C1E4";
    ctx.font = '500 16px "Fira Sans Extra Condensed", sans-serif';
    ctx.fillText("БАЛЛ ДЛЯ ЖИЗНИ ИЗ 10", 196, 194);
    ctx.fillStyle = "#F2F5FF";
    ctx.font = '400 22px "IBM Plex Sans", sans-serif';
    const flat54 = d.hp ? `≈ ${(d.hp * 54 / 1000).toFixed(1).replace(".", ",")} млн ₽ (54 м²)` : "цена: нет данных";
    ctx.fillText(d.hp ? `~${d.hp} тыс. ₽/м² · ${flat54}` : flat54, 196, 224, 520);
    ctx.fillStyle = "#B4C1E4";
    ctx.font = '400 17px "IBM Plex Sans", sans-serif';
    const metroTxt = [
      d.tc ? `${d.tc} мин до центра` : null,
      d.wk != null ? `${d.wk} мин пешком до станции` : null
    ].filter(Boolean).join(" · ");
    ctx.fillText(metroTxt || "Метро и электрички по графу Москвы", 196, 250, 520);

    // 6 Key factor bars on left
    const axes = [
      ["На метро", d.p?.tr],
      ["Экология", d.p?.eco],
      ["Школы и сады", d.p?.soc],
      ["Парки и зелень", d.p?.green],
      ["Тишина у домов", d.p?.quiet],
      ["Кафе и спорт", (d.p?.live != null && d.p?.sport != null) ? (d.p.live + d.p.sport) / 2 : null]
    ];
    let by = 304;
    for (const [label, val] of axes) {
      ctx.fillStyle = "#B4C1E4";
      ctx.font = '400 18px "IBM Plex Sans", sans-serif';
      ctx.fillText(label, 58, by);
      ctx.fillStyle = "#0F1A3C";
      ctx.fillRect(236, by - 14, 380, 14);
      const pct = val == null ? 0 : Math.max(0, Math.min(1, val / 10));
      ctx.fillStyle = val >= 6 ? "#8AD9B3" : val >= 4.5 ? "#DFC46B" : "#D98E4F";
      ctx.fillRect(236, by - 14, Math.round(380 * pct), 14);
      ctx.fillStyle = "#F2F5FF";
      ctx.font = '600 18px "IBM Plex Sans", sans-serif';
      ctx.fillText(fmt1(val), 634, by);
      by += 44;
    }

    // Silhouette + subtle radar on right side
    if (geomMap && geomMap[d.n]) {
      drawGeomBox(ctx, geomMap[d.n], 760, 72, 360, 300);
    }

    // Mini radar below silhouette
    const rcx = 940, rcy = 468, rr = 82;
    ctx.strokeStyle = "rgba(127, 162, 228, 0.25)";
    ctx.lineWidth = 1;
    [0.4, 0.7, 1].forEach(f => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + i * (Math.PI / 3);
        const x = rcx + rr * f * Math.cos(a), y = rcy + rr * f * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    });
    ctx.beginPath();
    axes.forEach(([, v], i) => {
      const a = -Math.PI / 2 + i * (Math.PI / 3);
      const f = v == null ? 0 : Math.max(0.05, Math.min(1, v / 10));
      const x = rcx + rr * f * Math.cos(a), y = rcy + rr * f * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = "rgba(255, 216, 107, 0.24)";
    ctx.strokeStyle = "#FFD86B";
    ctx.lineWidth = 2.2;
    ctx.fill();
    ctx.stroke();

    // Footer colophon
    ctx.fillStyle = "#9EB0DE";
    ctx.font = '500 15px "Fira Sans Extra Condensed", sans-serif';
    ctx.fillText("MSKATLAS.RU · ДАННЫЕ OPENSTREETMAP, РОССТАТ, ЦИАН · 2026", 58, 578);

    return canvas;
  }

  async function renderDataUrl(slug) {
    const c = await renderPostcardCanvas(slug);
    return c.toDataURL("image/png");
  }

  document.addEventListener("click", async e => {
    const btn = e.target.closest("[data-postcard-slug]");
    if (!btn) return;
    const slug = btn.dataset.postcardSlug;
    const idle = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Рисуем открытку…";
    try {
      const canvas = await renderPostcardCanvas(slug);
      await new Promise(resolve => {
        canvas.toBlob(blob => {
          if (blob) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `mskatlas-${slug}.png`;
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
          }
          resolve();
        }, "image/png");
      });
      btn.textContent = "✓ Открытка скачана";
    } catch {
      btn.textContent = "Ошибка генерации";
    } finally {
      btn.disabled = false;
      setTimeout(() => { btn.textContent = idle; }, 2200);
    }
  });

  window.AtlasPostcard = { renderDataUrl };
})();
