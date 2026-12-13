// Link houses from house-map, atlas-map, nearby-home, and district pages to the full-Moscow Sun 3D map.
const districts = new Map();

export async function showSunLink(link, slug, id, point) {
  if (!id) return;
  const sunUrl = new URL('../sun.html', import.meta.url);
  if (Array.isArray(point) && point.length === 2) {
    link.href = sunUrl.href + '#at=' + point[0].toFixed(6) + ',' + point[1].toFixed(6) + '&id=' + encodeURIComponent(id);
    link.textContent = 'Солнце и тень →';
    link.hidden = false;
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
    if (!link.isConnected || !ids.has(id)) return;
    link.href = sunUrl.href + '#district=' + encodeURIComponent(slug) + '&id=' + encodeURIComponent(id);
    link.textContent = 'Солнце и тень →';
    link.hidden = false;
  } catch {
    districts.delete(slug);
  }
}
