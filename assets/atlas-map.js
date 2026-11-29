import {mountBase} from './atlas-base.js?v=1';

const canvas = document.getElementById('house-map');
const buttons = [...document.querySelectorAll('button[data-layer]')];
const modes = new Set(buttons.map(button => button.dataset.layer));
const container = document.getElementById('atlas-panel');
const legend = document.getElementById('house-legend');
const share = document.getElementById('atlas-share');
const notice = document.getElementById('atlas-notice');
const shareInput = document.getElementById('atlas-share-url');
const selectedButton = document.getElementById('atlas-selected');
const card = document.getElementById('house-card');
const example = document.getElementById('atlas-example');
let mode = 'districts';
let map, controller, group, selected;
let rendering = 0;
let restoring = 0;
let restoreId = 0;

function locationPair(text) {
  if (!text || !/^\d{2}\.\d{1,7},\d{2}\.\d{1,7}$/.test(text)) return null;
  const [lat, lon] = text.split(',').map(Number);
  return lat >= 54.8 && lat <= 56.6 && lon >= 36 && lon <= 39 ? [lat, lon] : null;
}

function coordinates(pair) {
  return pair.map(number => number.toFixed(6)).join(',');
}

function writeView(push = false) {
  if (!map || restoring) return;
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
    } else params.set('address', selected.title);
  }
  const hash = '#' + params.toString();
  if (location.hash !== hash) history[push ? 'pushState' : 'replaceState'](null, '', hash);
  shareInput.hidden = true;
}

async function readView() {
  if (!map) return;
  const token = ++restoreId;
  restoring = token;
  const params = new URLSearchParams(location.hash.slice(1));
  const locationPoint = locationPair(params.get('at'));
  const zoom = Number(params.get('z'));
  mode = modes.has(params.get('layer')) ? params.get('layer') : 'districts';
  if (locationPoint && Number.isInteger(zoom * 4) && zoom >= 8 && zoom <= 20) {
    map.setView(locationPoint, zoom, {animate:false});
  }
  const point = locationPair(params.get('p'));
  const cell = params.get('cell');
  try {
    await controller.restore({point, id: params.get('id')?.slice(0,25), cell, address: params.get('address')?.slice(0,180)});
    if (restoreId === token && params.get('card') !== '1') card.hidden = true;
  } catch {
    notice.textContent = 'Открыли вид карты. Чтобы заново выбрать дом, введите его адрес.';
  } finally {
    if (restoreId === token) {
      restoring = 0;
      render();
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
  legend.hidden = mode !== 'houses';
  example.hidden = mode !== 'walk';
  controller.setAgeColors(mode === 'houses');
  if (mode === 'houses') {
    const message = document.createElement('p');
    message.textContent = 'Приблизьте карту до домов или введите адрес. Нажмите на контур, чтобы увидеть год постройки и источник.';
    panel.append(message);
    return;
  }
  const context = {mode, map, group, point: selected?.point || null, outline: selected?.outline, panel, active};
  try {
    let api;
    if (mode === 'walk') {
      await import('./atlas-walk.js?v=3');
      api = window.AtlasWalk;
    } else if (mode === 'profile') {
      await import('./atlas-profile.js?v=1');
      api = window.AtlasProfile;
    } else {
      await import('./atlas-layers.js?v=20261129-environment');
      api = window.AtlasLayers;
    }
    if (active()) await api.show(context);
  } catch {
    if (active()) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Загрузить тему ещё раз';
      retry.onclick = render;
      panel.replaceChildren('Данные темы временно недоступны. ', retry);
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
    if (selected && window.matchMedia('(max-width:760px)').matches) {
      const box = card.getBoundingClientRect();
      if (box.bottom > window.innerHeight || box.top < 0) {
        canvas.scrollIntoView({block:'center', behavior:'instant'});
      }
    }
  }
}
canvas.addEventListener('atlas-house-selected', event => setSelected(event.detail));
canvas.addEventListener('atlas-house-cleared', () => setSelected(null));
canvas.addEventListener('atlas-map-show-area', () => {
  card.hidden = true;
  writeView();
});
selectedButton.onclick = () => {
  if (!selected) return;
  map.setView(selected.point, Math.max(16, map.getZoom()), {animate:false});
  card.hidden = false;
  if (matchMedia('(max-width:760px)').matches) canvas.scrollIntoView({block:'center'});
  writeView();
};

example.onclick = () => {
  document.getElementById('house-address').value = 'Бестужевых, 12';
  document.getElementById('house-search').requestSubmit();
};
for (const button of buttons) {
  button.onclick = () => {
    if (!map || mode === button.dataset.layer) return;
    mode = button.dataset.layer;
    card.hidden = true;
    notice.textContent = '';
    render();
    writeView(true);
  };
}
share.onclick = async () => {
  if (!map) return;
  writeView();
  const url = location.href;
  try {
    if (navigator.share) {
      await navigator.share({title: 'Москва крупным планом', url});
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
    document.getElementById('atlas-scale').textContent = map.getZoom() >= 16 ? 'Масштаб дома' :
      map.getZoom() >= 13 ? 'Масштаб квартала' : 'Обзор Москвы';
  };
  updateScale();
  mountBase(map).catch(() => {notice.textContent = 'Не удалось загрузить подложку. Обновите страницу.';});
  map.on('moveend', () => {updateScale(); writeView();});
  document.getElementById('house-close').addEventListener('click', () => writeView());
  card.addEventListener('keydown', event => { if (event.key === 'Escape') writeView(); });
  window.addEventListener('popstate', readView);
  readView();
});
