(() => {
  const header = document.querySelector('.topbar');
  const bar = header?.querySelector('.in');
  const nav = bar?.querySelector('.tabs');
  if (!nav) return;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'atlas-nav-toggle';
  toggle.textContent = 'Меню';
  nav.id ||= 'atlas-sections';
  toggle.setAttribute('aria-controls', nav.id);
  toggle.setAttribute('aria-expanded', 'false');
  nav.before(toggle);

  const close = () => toggle.setAttribute('aria-expanded', 'false');
  function adapt() {
    const previous = header.classList.contains('atlas-nav-compact');
    const narrow = bar.clientWidth <= 900;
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
