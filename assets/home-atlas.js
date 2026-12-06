import {normalize, splitAddress, findStreets} from './street-search.js?v=20261205d';
import {displayAddress} from './house-address.js?v=20261205d';

const OKR = [
  ['ЦАО', 'Центральный', 'cao'],
  ['САО', 'Северный', 'sao'],
  ['СВАО', 'Северо-Восточный', 'svao'],
  ['ВАО', 'Восточный', 'vao'],
  ['ЮВАО', 'Юго-Восточный', 'yuvao'],
  ['ЮАО', 'Южный', 'yao'],
  ['ЮЗАО', 'Юго-Западный', 'yuzao'],
  ['ЗАО', 'Западный', 'zao'],
  ['СЗАО', 'Северо-Западный', 'szao'],
  ['ЗелАО', 'Зеленоград', 'zelao']
];

const canvas = document.getElementById('house-map');
const searchForm = document.getElementById('house-search');
const addressInput = document.getElementById('house-address');
const suggestionsBox = document.getElementById('home-suggestions');
const buttons = [...document.querySelectorAll('.home-layers button[data-layer]')];
const modes = new Set(buttons.map(button => button.dataset.layer));
const container = document.getElementById('atlas-panel');
const legend = document.getElementById('house-legend');
const share = document.getElementById('atlas-share');
const notice = document.getElementById('atlas-notice');
const shareInput = document.getElementById('atlas-share-url');
const selectedButton = document.getElementById('atlas-selected');
const card = document.getElementById('house-card');
const scaleLabel = document.getElementById('atlas-scale');

let mode = 'districts';
let map;
let controller;
let group;
let selected = null;
let rendering = 0;
let restoring = 0;
let restoreId = 0;
let userMoved = false;

let districtMeta = {};
let districtList = [];
let streetsIndex = null;
let streetsLoading = null;
let extraIndex = null;
let extraLoading = null;
let activeFilterSlugs = null;
let sortMode = 'okr';

const fmtScore = value => value == null ? '—' : Number(value).toFixed(1).replace('.', ',');
const bandColor = rank => `var(--s${5 - Math.min(4, Math.floor(((rank || 125) - 1) / 25))})`;
const normText = text => String(text || '').toLowerCase().replace(/ё/g, 'е').trim();

function locationPair(text) {
  if (!text || !/^\d{2}\.\d{1,7},\d{2}\.\d{1,7}$/.test(text)) return null;
  const [lat, lon] = text.split(',').map(Number);
  return lat >= 54.8 && lat <= 56.6 && lon >= 36 && lon <= 39 ? [lat, lon] : null;
}

function coordinates(pair) {
  return pair.map(number => number.toFixed(6)).join(',');
}

function writeView(push = false) {
  if (!map || restoring || (!userMoved && !selected && mode === 'districts' && !location.hash)) return;
  const center = map.getCenter();
  const params = new URLSearchParams();
  params.set('layer', mode);
  params.set('z', map.getZoom());
  params.set('at', coordinates([center.lat, center.lng]));
  if (selected) {
    if (!card.hidden) params.set('card', '1');
    params.set('p', coordinates(selected.point));
    if (selected.id && selected.cell) {
      params.set('id', selected.id);
      params.set('cell', selected.cell);
    } else {
      params.set('address', selected.title);
    }
  }
  const hash = '#' + params.toString();
  if (location.hash !== hash) history[push ? 'pushState' : 'replaceState'](null, '', hash);
  shareInput.hidden = true;
}

async function readView() {
  if (!map) return;
  const hash = location.hash.slice(1);
  if (!hash) {
    const qLayer = new URLSearchParams(location.search).get('layer');
    mode = modes.has(qLayer) ? qLayer : 'districts';
    render();
    return;
  }
  const token = ++restoreId;
  restoring = token;
  const params = new URLSearchParams(hash);
  const locationPoint = locationPair(params.get('at'));
  const zoom = Number(params.get('z'));
  mode = modes.has(params.get('layer')) ? params.get('layer') : 'districts';
  if (locationPoint && Number.isInteger(zoom * 4) && zoom >= 8 && zoom <= 20) {
    map.setView(locationPoint, zoom, {animate: false});
  }
  const point = locationPair(params.get('p'));
  const cell = params.get('cell');
  try {
    await controller.restore({
      point,
      id: params.get('id')?.slice(0, 25),
      cell,
      address: params.get('address')?.slice(0, 180)
    });
    if (restoreId === token && params.get('card') !== '1') card.hidden = true;
  } catch {
    notice.textContent = 'Открыли вид карты. Чтобы заново выбрать дом, введите его адрес.';
  } finally {
    if (restoreId === token) {
      restoring = 0;
      await render();
      writeView();
    }
  }
}

async function render() {
  const token = ++rendering;
  const active = () => rendering === token;
  if (group) group.remove();
  group = L.layerGroup().addTo(map);
  const panel = document.createElement('div');
  container.replaceChildren(panel);
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.layer === mode));
  if (mode === 'swipe') {
    legend.hidden = true;
    controller.setAgeColors(false);
    window.dispatchEvent(new CustomEvent('atlas:swipe-toggle', {detail: {active: true, panel}}));
    return;
  }
  window.dispatchEvent(new CustomEvent('atlas:swipe-toggle', {detail: {active: false}}));
  legend.hidden = mode !== 'houses';
  controller.setAgeColors(mode === 'houses');
  if (mode === 'houses') {
    const message = document.createElement('p');
    message.textContent = 'Приблизьте карту до домов или введите адрес. Нажмите на контур, чтобы увидеть год постройки и источник.';
    panel.append(message);
    return;
  }
  const context = {mode, map, group, point: selected?.point || null, outline: selected?.outline, panel, active};
  try {
    await import('./atlas-layers.js?v=20261205d');
    if (active()) await window.AtlasLayers.show(context);
  } catch {
    if (active()) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Загрузить слой ещё раз';
      retry.onclick = render;
      panel.replaceChildren('Данные слоя временно недоступны. ', retry);
    }
  }
}

function setSelected(detail) {
  selected = detail;
  selectedButton.hidden = !selected;
  selectedButton.textContent = selected ? selected.title + ' ↗' : '';
  if (!restoring && map) {
    render();
    writeView();
  }
}

async function focusDistrict(slug) {
  if (!slug) return;
  card.hidden = true;
  selected = null;
  selectedButton.hidden = true;
  if (mode === 'houses') {
    mode = 'districts';
  }
  userMoved = true;
  await render();
  canvas.dispatchEvent(new CustomEvent('atlas-focus-district', {detail: {slug}}));
  hideSuggestions();
  if (window.matchMedia('(max-width: 999px)').matches) {
    canvas.scrollIntoView({block: 'center', behavior: 'smooth'});
  }
}

function renderTop6() {
  const listEl = document.getElementById('home-top6-list');
  if (!listEl || !districtList.length) return;
  const top = districtList.slice().sort((a, b) => (a.rk || 999) - (b.rk || 999)).slice(0, 6);
  listEl.innerHTML = top.map(d => {
    const sub = [
      d.o,
      d.hp ? `~${d.hp} тыс./м²` : null,
      d.tc ? `${d.tc} мин` : null
    ].filter(Boolean).join(' · ');
    return `<li><a href="rayon/${d.slug}/"><span class="tn">${d.rk}</span><span class="tnm"><span class="tnm-title">${d.n}</span><small class="tsub">${sub}</small></span><b style="background:${bandColor(d.rk)}">${fmtScore(d.v)}</b></a></li>`;
  }).join('');
}

function cardHtml(d, showOkr) {
  const meta = [
    showOkr ? d.o : null,
    d.hp ? `~${d.hp} тыс./м²` : null,
    d.tc ? `${d.tc} мин` : null,
    d.rk ? `#${d.rk}` : null
  ].filter(Boolean).join(' · ');
  return `<div class="dcard" data-district="${d.slug}"><a class="dcard-main" href="rayon/${d.slug}/"><span class="dcard-top"><span class="dcard-nm">${d.n}</span>${d.v != null ? `<b style="background:${bandColor(d.rk)}" title="${d.rk}-е место из 125">${fmtScore(d.v)}</b>` : ''}</span><small class="dcard-meta">${meta}</small></a><button type="button" class="cmp-toggle" data-compare="${d.slug}" aria-label="Сравнить район ${d.n}" title="Добавить к сравнению">⇄</button></div>`;
}

function renderDirectory() {
  const dl = document.getElementById('dl');
  const cnt = document.getElementById('list-count');
  if (!dl || !districtList.length) return;
  const query = normText(addressInput.value);
  const isHouse = Boolean(splitAddress(addressInput.value));
  const hit = d => {
    if (activeFilterSlugs !== null) return activeFilterSlugs.has(d.slug);
    if (!query || isHouse) return true;
    return normText(d.n).includes(query);
  };
  const found = districtList.filter(hit);
  if (cnt) {
    cnt.textContent = (query && !isHouse)
      ? (found.length ? `Найдено районов: ${found.length}` : 'Такого района в списке нет — попробуйте поиск адреса с домом')
      : '';
  }
  if (sortMode === 'okr') {
    dl.innerHTML = OKR.map(([o, name, id]) => {
      const ds = found.filter(d => d.o === o).sort((x, y) => x.n.localeCompare(y.n, 'ru'));
      return ds.length
        ? `<h3 class="okh" id="okr-${id}">${name}${o === 'ЗелАО' ? '' : ' округ'} <span>${o} · ${ds.length}</span></h3><div class="hl">${ds.map(d => cardHtml(d, false)).join('')}</div>`
        : '';
    }).join('');
  } else {
    const sorted = found.slice().sort((a, b) => {
      if (sortMode === 'score') return (b.v ?? -1) - (a.v ?? -1) || a.n.localeCompare(b.n, 'ru');
      if (sortMode === 'price') return (a.hp || 9e9) - (b.hp || 9e9);
      if (sortMode === 'center') return (a.tc || 999) - (b.tc || 999);
      return 0;
    });
    dl.innerHTML = sorted.length ? `<div class="hl">${sorted.map(d => cardHtml(d, true)).join('')}</div>` : '';
  }
  window.AtlasCompare?.syncButtons(dl);
  return found;
}

async function ensureStreets() {
  if (!extraIndex && !extraLoading) {
    extraLoading = fetch(new URL('./home-search-extra.json?v=20261206f', import.meta.url))
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d && (Array.isArray(d.parks) || Array.isArray(d.stations))) extraIndex = d;
        return extraIndex;
      })
      .catch(() => null)
      .finally(() => { extraLoading = null; });
  }
  if (streetsIndex) return streetsIndex;
  if (!streetsLoading) {
    streetsLoading = fetch(new URL('./streets.json?v=20261122', import.meta.url))
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d && Array.isArray(d.streets) && Array.isArray(d.districts)) streetsIndex = d;
        return streetsIndex;
      })
      .catch(() => null)
      .finally(() => { streetsLoading = null; });
  }
  await Promise.all([streetsLoading, extraLoading]);
  return streetsIndex;
}

function rankByQuery(items, getText, queryNorm, limit = 4) {
  if (!items || !queryNorm) return [];
  const prefix = [], substr = [];
  for (const item of items) {
    const t = normText(getText(item));
    const idx = t.indexOf(queryNorm);
    if (idx === 0) prefix.push(item);
    else if (idx > 0) substr.push(item);
  }
  return prefix.concat(substr).slice(0, limit);
}

function hideSuggestions() {
  if (suggestionsBox) suggestionsBox.hidden = true;
}

function updateSuggestions() {
  const raw = addressInput.value.trim();
  const q = normalize(raw);
  const addr = displayAddress(raw);
  if (!raw || q.length < 2 || addr) {
    activeFilterSlugs = null;
    hideSuggestions();
    renderDirectory();
    return;
  }
  const qNorm = normText(raw);
  const distHits = districtList.filter(d => normText(d.n).includes(qNorm));
  const stationHits = rankByQuery(extraIndex?.stations, st => st[1], qNorm, 4);
  const parkHits = rankByQuery(extraIndex?.parks, pk => pk[1], qNorm, 4);
  const streetHits = streetsIndex ? findStreets(streetsIndex.streets, raw, 4) : [];
  const slugs = new Set(distHits.map(d => d.slug));
  for (const row of streetHits) {
    for (const id of row[1]) {
      const slug = streetsIndex.districts[id]?.[0];
      if (slug) slugs.add(slug);
    }
  }
  activeFilterSlugs = slugs;
  renderDirectory();

  suggestionsBox.replaceChildren();
  if (!distHits.length && !stationHits.length && !parkHits.length && !streetHits.length) {
    if (!streetsIndex || !extraIndex) {
      const p = document.createElement('p');
      p.className = 'hs-hint';
      p.textContent = 'Ищем районы, метро, парки и улицы…';
      suggestionsBox.append(p);
      suggestionsBox.hidden = false;
    } else {
      hideSuggestions();
    }
    return;
  }

  if (distHits.length) {
    const h = document.createElement('p');
    h.className = 'hs-group';
    h.textContent = 'Районы на карте';
    const ul = document.createElement('ul');
    ul.className = 'hs-list';
    for (const d of distHits.slice(0, 4)) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hs-btn';
      const title = document.createElement('span');
      title.textContent = d.n;
      const right = document.createElement('span');
      right.className = 'hs-meta';
      right.textContent = [d.o, d.hp ? `~${d.hp}к/м²` : ''].filter(Boolean).join(' · ') + ' ';
      const sc = document.createElement('span');
      sc.className = 'hs-sc';
      sc.style.background = bandColor(d.rk);
      sc.textContent = fmtScore(d.v);
      right.append(sc);
      btn.append(title, right);
      btn.onclick = () => {
        addressInput.value = d.n;
        focusDistrict(d.slug);
      };
      li.append(btn);
      ul.append(li);
    }
    suggestionsBox.append(h, ul);
  }

  if (stationHits.length) {
    const h = document.createElement('p');
    h.className = 'hs-group';
    h.textContent = 'Метро и МЦД · время до станции';
    const ul = document.createElement('ul');
    ul.className = 'hs-list';
    for (const [idx, name, line, color] of stationHits) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'hs-link';
      a.href = `transport.html?mode=my_station&station=${idx}`;
      const left = document.createElement('span');
      const dot = document.createElement('span');
      dot.className = 'hs-st-dot';
      dot.style.background = color || '#FFD86B';
      left.append(dot, name);
      const right = document.createElement('span');
      right.className = 'hs-meta';
      right.textContent = line || 'Станция';
      a.append(left, right);
      li.append(a);
      ul.append(li);
    }
    suggestionsBox.append(h, ul);
  }

  if (parkHits.length) {
    const h = document.createElement('p');
    h.className = 'hs-group';
    h.textContent = 'Парки Москвы';
    const ul = document.createElement('ul');
    ul.className = 'hs-list';
    for (const [slug, name] of parkHits) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'hs-link';
      a.href = `parks/${slug}/`;
      const left = document.createElement('span');
      left.textContent = name;
      const right = document.createElement('span');
      right.className = 'hs-meta';
      right.textContent = 'Карта парка →';
      a.append(left, right);
      li.append(a);
      ul.append(li);
    }
    suggestionsBox.append(h, ul);
  }

  if (streetHits.length && streetsIndex) {
    const h = document.createElement('p');
    h.className = 'hs-group';
    h.textContent = 'Улицы (добавьте номер дома для поиска здания)';
    const ul = document.createElement('ul');
    ul.className = 'hs-list';
    for (const [name, ids] of streetHits) {
      const li = document.createElement('li');
      li.className = 'hs-street';
      const strong = document.createElement('strong');
      strong.textContent = name;
      const dists = document.createElement('div');
      dists.className = 'hs-street-dists';
      for (const id of ids.slice(0, 4)) {
        const [slug, dname] = streetsIndex.districts[id];
        const a = document.createElement('a');
        a.href = `rayon/${slug}/`;
        a.textContent = dname;
        a.onclick = e => {
          e.preventDefault();
          focusDistrict(slug);
        };
        dists.append(a);
      }
      li.append(strong, dists);
      ul.append(li);
    }
    suggestionsBox.append(h, ul);
  }
  suggestionsBox.hidden = false;
}

// Инициализация рейтинга и указателя районов сразу из compare-data.json (27 KB)
fetch(new URL('./compare-data.json?v=20261204', import.meta.url))
  .then(r => (r.ok ? r.json() : null))
  .then(data => {
    if (!data?.districts) return;
    districtMeta = data.districts;
    window.__homeDistrictMeta = districtMeta;
    districtList = Object.entries(districtMeta).map(([slug, item]) => ({slug, ...item}));

    // Обратная совместимость старых ссылок вида /#hamovniki
    const rawHash = decodeURIComponent(location.hash.slice(1));
    if (rawHash && districtMeta[rawHash]) {
      location.replace('rayon/' + rawHash + '/');
      return;
    }

    renderTop6();
    renderDirectory();
    if (map && mode !== 'houses') render();
  })
  .catch(() => {});

document.querySelectorAll('.dl-sort button').forEach(btn => {
  btn.addEventListener('click', () => {
    sortMode = btn.dataset.sort;
    document.querySelectorAll('.dl-sort button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    renderDirectory();
  });
});

addressInput.addEventListener('focus', () => {
  ensureStreets().then(() => { if (document.activeElement === addressInput) updateSuggestions(); });
});

addressInput.addEventListener('input', () => {
  if (!streetsIndex) ensureStreets().then(updateSuggestions);
  updateSuggestions();
});

addressInput.addEventListener('keydown', e => {
  if (e.key === 'Escape') hideSuggestions();
});

document.addEventListener('pointerdown', e => {
  if (!searchForm.contains(e.target)) hideSuggestions();
});

// Capture-фаза перехватывает отправку, если введено название района без номера дома
searchForm.addEventListener('submit', e => {
  const raw = addressInput.value.trim();
  if (!raw || displayAddress(raw)) {
    hideSuggestions();
    return;
  }
  const q = normText(raw);
  const exact = districtList.find(d => normText(d.n) === q);
  const matches = exact ? [exact] : districtList.filter(d => normText(d.n).includes(q));
  if (matches.length >= 1) {
    e.preventDefault();
    e.stopImmediatePropagation();
    const target = matches[0];
    addressInput.value = target.n;
    focusDistrict(target.slug);
    return;
  }
  const exactPk = extraIndex?.parks?.find(pk => normText(pk[1]) === q);
  const exactSt = extraIndex?.stations?.find(st => normText(st[1]) === q);
  if (exactPk || exactSt) {
    e.preventDefault();
    e.stopImmediatePropagation();
    location.href = exactPk ? `parks/${exactPk[0]}/` : `transport.html?mode=my_station&station=${exactSt[0]}`;
  }
}, {capture: true});

canvas.addEventListener('atlas-house-selected', event => setSelected(event.detail));
canvas.addEventListener('atlas-house-cleared', () => setSelected(null));
canvas.addEventListener('atlas-map-show-area', () => {
  card.hidden = true;
  writeView();
});

selectedButton.onclick = () => {
  if (!selected) return;
  const targetZ = Math.max(16, map.getZoom());
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    map.flyTo(selected.point, targetZ, {duration: .55, easeLinearity: .35});
  } else {
    map.setView(selected.point, targetZ, {animate: false});
  }
  card.hidden = false;
  if (matchMedia('(max-width:760px)').matches) canvas.scrollIntoView({block: 'center'});
  writeView();
};

for (const button of buttons) {
  button.onclick = () => {
    if (!map || mode === button.dataset.layer) return;
    mode = button.dataset.layer;
    card.hidden = true;
    notice.textContent = '';
    userMoved = true;
    render();
    writeView(true);
  };
}

share.onclick = async () => {
  if (!map) return;
  userMoved = true;
  writeView();
  const url = location.href;
  try {
    if (navigator.share) {
      await navigator.share({title: 'Атлас Москвы', url});
    } else {
      await navigator.clipboard.writeText(url);
      notice.textContent = 'Ссылка на этот вид карты скопирована.';
    }
  } catch (error) {
    if (error.name === 'AbortError') return;
    shareInput.hidden = false;
    shareInput.value = url;
    shareInput.focus();
    shareInput.select();
    notice.textContent = 'Скопируйте ссылку на этот вид карты.';
  }
};

canvas.addEventListener('atlas-map-ready', event => {
  controller = event.detail;
  map = controller.map;
  map.setMaxBounds([[54.8, 36.05], [56.55, 38.85]]);
  const updateScale = () => {
    if (!scaleLabel) return;
    scaleLabel.textContent = map.getZoom() >= 16 ? 'Масштаб дома'
      : map.getZoom() >= 13 ? 'Масштаб квартала' : 'Обзор Москвы';
  };
  updateScale();
  map.on('zoomend dragend', () => { userMoved = true; });
  map.on('moveend', () => { updateScale(); writeView(); });
  document.getElementById('house-close').addEventListener('click', () => writeView());
  card.addEventListener('keydown', event => { if (event.key === 'Escape') writeView(); });
  window.addEventListener('popstate', readView);
  readView();
});
