const header = document.querySelector('[data-section-header]');
const nav = header.querySelector('[data-section-nav]');
const menuButton = header.querySelector('[data-section-menu-button]');

function setMenu(open) {
  nav.toggleAttribute('data-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
}

menuButton.addEventListener('click', () => setMenu(!nav.hasAttribute('data-open')));
nav.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.hasAttribute('data-open')) {
    setMenu(false);
    menuButton.focus();
  }
});

const themeButton = header.querySelector('[data-section-theme]');
if (themeButton) {
  const root = document.documentElement;
  const preferenceKey = 'Fluid_Color_Scheme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let saved;
  try { saved = localStorage.getItem(preferenceKey); } catch { /* Optional preference. */ }

  function applyScheme() {
    const startup = root.dataset.defaultColorScheme;
    const fallback = startup === 'dark' || startup === 'light' ? startup : (system.matches ? 'dark' : 'light');
    const scheme = saved === 'dark' || saved === 'light' ? saved : fallback;
    root.dataset.userColorScheme = scheme;
    themeButton.setAttribute('aria-pressed', String(scheme === 'dark'));
  }
  applyScheme();
  system.addEventListener('change', applyScheme);
  themeButton.addEventListener('click', () => {
    saved = root.dataset.userColorScheme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(preferenceKey, saved); } catch { /* Optional preference. */ }
    applyScheme();
  });
}

const search = header.querySelector('[data-section-search-dialog]');
if (search) {
  const input = search.querySelector('[data-section-search-input]');
  const status = search.querySelector('[data-section-search-status]');
  const results = search.querySelector('[data-section-search-results]');
  let index;
  let pending;

  function renderSearch() {
    results.replaceChildren();
    const query = input.value.trim().toLowerCase();
    if (!index) return;
    const words = query.split(/\s+/);
    const matches = query ? index.filter(entry => words.every(word => entry.keywords.includes(word))).slice(0, 15) : [];
    status.textContent = query && !matches.length ? '没有找到匹配的内容。' : '';
    for (const entry of matches) {
      const link = document.createElement('a');
      link.href = entry.url;
      link.textContent = entry.title;
      const item = document.createElement('li');
      item.append(link);
      results.append(item);
    }
  }

  async function loadSearchIndex() {
    const response = await fetch(search.dataset.indexUrl);
    if (!response.ok) throw new Error('Search index unavailable');
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Invalid search index');
    const entries = [];
    for (const node of xml.querySelectorAll('entry')) {
      const title = node.querySelector('title')?.textContent.trim();
      const location = node.querySelector('url')?.textContent.trim();
      if (!title || !location) continue;
      let url;
      try { url = new URL(location, window.location.href); } catch { continue; }
      if (url.origin !== window.location.origin || !['http:', 'https:'].includes(url.protocol)) continue;
      const content = node.querySelector('content')?.textContent.replace(/<[^>]+>/g, ' ') ?? '';
      entries.push({ title, url: url.href, keywords: `${title} ${content}`.toLowerCase() });
    }
    return entries;
  }

  header.querySelector('[data-section-search]').addEventListener('click', async () => {
    search.showModal();
    if (index) return;
    status.textContent = '正在加载搜索索引…';
    try {
      pending ??= loadSearchIndex();
      index = await pending;
      renderSearch();
    } catch {
      pending = null;
      status.textContent = '暂时无法加载搜索索引。';
    }
  });
  search.querySelector('[data-section-search-close]').addEventListener('click', () => search.close());
  input.addEventListener('input', renderSearch);
}
