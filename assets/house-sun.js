// Load only the selected district. Address points and unmatched outlines have no target.
const districts = new Map();

export async function showSunLink(link, slug, id) {
  if (!id || !slug) return;
  const base = new URL('./district-view/' + encodeURIComponent(slug), import.meta.url);
  if (!districts.has(slug)) {
    districts.set(slug, fetch(base.href + '.json').then(response => {
      if (!response.ok) throw new Error('Missing district index');
      return response.json();
    }).then(({ids, aliases}) => ({ids: new Set(ids), aliases})));
  }
  try {
    const {ids, aliases} = await districts.get(slug);
    id = aliases[id] || id;
    if (!link.isConnected || !ids.has(id)) return;
    link.href = base.href + '.html#sun/' + encodeURIComponent(id);
    link.textContent = 'Солнце и тень →';
    link.hidden = false;
  } catch {
    districts.delete(slug);
  }
}
