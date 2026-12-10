(() => {
  const form = document.getElementById('feedback-form');
  const direct = document.getElementById('feedback-direct');
  const requested = new URLSearchParams(location.search).get('page');
  if (!requested) return;
  let page;
  try {
    const url = new URL(requested, location.origin);
    if (!['mskatlas.ru', 'www.mskatlas.ru', location.hostname].includes(url.hostname) || !['https:', 'http:'].includes(url.protocol)) return;
    // Keep the page address; do not forward house coordinates or other URL state.
    page = url.origin + url.pathname;
  } catch { return; }
  const url = new URL(direct.href);
  url.searchParams.set('usp', 'pp_url');
  url.searchParams.set('entry.855767881', page);
  direct.href = url.href;
  url.searchParams.set('embedded', 'true');
  form.src = url.href;
  const context = document.getElementById('feedback-page');
  context.textContent = 'Сообщение о странице: ' + page;
  context.hidden = false;
})();
