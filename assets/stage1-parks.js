"use strict";
// This asset is loaded only by the two editorial pilots.
(() => {
  const pilot = window.PARK_STAGE1;
  if (!pilot || !((pilot.id === "134" && pilot.slug === "park-otradnoe")
    || (pilot.id === "85" && pilot.slug === "petrovskiy-park")) || !window.L) return;
  // A long cafe description must fit inside the mobile map before Leaflet pans it.
  L.Popup.addInitHook(function () {
    const map = document.getElementById("map");
    const width = map && map.getBoundingClientRect().width || window.innerWidth - 32;
    this.options.maxWidth = Math.max(120, Math.min(300, width - 124));
    this.options.autoPan = true;
    this.options.autoPanPadding = [16, 16];
    // Reserve the upper-left corner for zoom controls, including their focus ring.
    this.options.autoPanPaddingTopLeft = [56, 100];
    this.options.autoPanPaddingBottomRight = [16, 16];
    this.options.keepInView = true;
  });

  // Restore return link to the chosen house when coming from nearby-home or a district map.
  const params = new URLSearchParams(location.hash.slice(1));
  const coords = params.get("p");
  if (coords && /^\d{2}\.\d{1,7},\d{2}\.\d{1,7}$/.test(coords)) {
    const back = new URLSearchParams({ p: coords });
    for (const key of ["id", "cell", "address"]) {
      const value = params.get(key);
      if (value) back.set(key, value.slice(0, 180));
    }
    const fromRayon = params.get("from") === "rayon";
    const backHref = (fromRayon ? "../../rayon/otradnoe/#" : "../../nearby-home.html#") + back.toString();
    const addr = params.get("address")?.slice(0, 180);
    const label = addr ? `← Вернуться к дому: ${addr}` : "← Вернуться к дому";
    const insert = () => {
      if (document.querySelector(".stage1-return-bar")) return;
      const crumb = document.querySelector("nav.crumb");
      if (!crumb) return;
      const bar = document.createElement("div");
      bar.className = "stage1-return-bar";
      const link = document.createElement("a");
      link.className = "stage1-return-link";
      link.href = backHref;
      link.textContent = label;
      const note = document.createElement("span");
      note.className = "stage1-return-note";
      note.textContent = fromRayon ? "К карте района Отрадное" : "К списку «Что вокруг дома»";
      bar.append(link, note);
      crumb.after(bar);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", insert, { once: true });
    else insert();
  }

  const targetEntId = params.get("ent");
  if (targetEntId && Array.isArray(pilot.entrances)) {
    const entrance = pilot.entrances.find(item => item.id === targetEntId);
    if (entrance) {
      let attempts = 0;
      const tryFocus = () => {
        const list = document.getElementById("place-list");
        const btn = list && Array.from(list.querySelectorAll("button")).find(b => b.textContent.includes(entrance.name));
        if (btn) {
          btn.click();
          return;
        }
        if (++attempts < 40) setTimeout(tryFocus, 150);
      };
      setTimeout(tryFocus, 250);
    }
  }
})();
