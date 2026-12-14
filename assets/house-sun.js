// Link houses from house-map, atlas-map, nearby-home, and district pages to the full-Moscow Sun 3D map.
const districts = new Map();

export async function showSunLink(link, slug, id, point) {
  if (!id) return;
  const sunUrl = new URL('../sun.html', import.meta.url);
  const coordinates = Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
    ? point.map(value => value.toFixed(6)).join(',') : null;
  function setTarget(targetId) {
    if (!link.isConnected) return;
    const hash = new URLSearchParams(coordinates ? {at: coordinates} : {district: slug});
    hash.set('id', targetId);
    link.href = sunUrl.href + '#' + hash;
    link.textContent = 'Солнце и тень →';
    link.hidden = false;
  }
  if (coordinates && !id.startsWith('district-')) {
    setTarget(id);
    return;
  }
  if (!slug) return;
  const base = new URL('./district-view/' + encodeURIComponent(slug), import.meta.url);
  if (!districts.has(slug)) {
    districts.set(slug, fetch(base.href + '.json').then(response => {
      if (!response.ok) throw new Error('Missing district index');
      return response.json();
    }).then(({ids, aliases}) => ({ids: new Set(ids), aliases: aliases || {}})));
  }
  try {
    const {ids, aliases} = await districts.get(slug);
    id = aliases[id] || id;
    if (ids.has(id)) setTarget(id);
  } catch {
    districts.delete(slug);
  }
}
