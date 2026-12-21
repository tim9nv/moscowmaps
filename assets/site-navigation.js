(() => {
  const script = document.currentScript;
  if (script?.src && !document.querySelector('.atlas-feedback-footer')) {
    const destination = new URL('../feedback.html', script.src);
    if (location.pathname !== destination.pathname) {
      destination.searchParams.set('page', location.origin + location.pathname);
      const footer = document.createElement('footer');
      footer.className = 'atlas-feedback-footer';
      const link = document.createElement('a');
      link.href = destination.href;
      link.textContent = 'Сообщить об ошибке';
      link.addEventListener('click', () => {
        destination.searchParams.set('page', location.origin + location.pathname);
        link.href = destination.href;
      });
      footer.append(link);
      document.body.append(footer);
    }
  }
  const header = document.querySelector('.topbar');
  const bar = header?.querySelector('.in');
  const nav = bar?.querySelector('.tabs');
  if (!nav) return;
  const telegram = bar.querySelector('a.tg[href*="t.me/mskatlas_ru"]');
  if (telegram && !bar.querySelector('a[href="https://www.instagram.com/msk_atlas/"]')) {
    const instagram = document.createElement('a');
    instagram.className = 'tg instagram';
    instagram.href = 'https://www.instagram.com/msk_atlas/';
    instagram.target = '_blank';
    instagram.rel = 'noopener';
    instagram.title = 'Атлас Москвы в Instagram';
    instagram.setAttribute('aria-label', instagram.title);
    instagram.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>';
    telegram.after(instagram);
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'atlas-nav-toggle';
  toggle.setAttribute('aria-label', 'Разделы');
  toggle.innerHTML =
    '<svg class="ico-open" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12"/></svg>' +
    '<svg class="ico-close" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>' +
    '<span>Разделы</span>';
  nav.id ||= 'atlas-sections';
  toggle.setAttribute('aria-controls', nav.id);
  toggle.setAttribute('aria-expanded', 'false');
  nav.before(toggle);

  const close = () => toggle.setAttribute('aria-expanded', 'false');
  function adapt() {
    const previous = header.classList.contains('atlas-nav-compact');
    const narrow = bar.clientWidth <= 960;
    if (!narrow) header.classList.remove('atlas-nav-compact');
    const compact = narrow || nav.scrollWidth > nav.clientWidth + 1 || bar.scrollWidth > bar.clientWidth + 1;
    header.classList.toggle('atlas-nav-compact', compact);
    if (previous !== compact) close();
  }
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      close();
      toggle.focus();
    }
  });
  nav.addEventListener('click', close);
  header.addEventListener('focusout', event => { if (!header.contains(event.relatedTarget)) close(); });
  document.addEventListener('pointerdown', event => { if (!header.contains(event.target)) close(); });
  let lastWidth = 0;
  new ResizeObserver(() => {
    if (bar.clientWidth !== lastWidth) { lastWidth = bar.clientWidth; adapt(); }
  }).observe(bar);
  adapt();
  document.fonts?.ready.then(adapt);
})();
