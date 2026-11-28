(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const regulatory = window.ESDB_REGULATORY;
  const number = (value) => Number(value).toLocaleString('en-US');
  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function initCollectionEntries() {
    const allDatasets = regulatory && Array.isArray(regulatory.datasets) ? regulatory.datasets : [];
    const datasets = allDatasets.filter((dataset) => !dataset.isAlternative);
    const rows = $('completed-dataset-rows');
    const search = $('completed-dataset-search');
    const technology = $('completed-technology');
    const species = $('completed-species');
    const primary = datasets.filter((item) => item.sampleId);
    const observations = primary.reduce((sum, item) => sum + (item.spotCount || item.spots.length), 0);
    const summary = number(new Set(primary.map((item) => item.collectionId)).size) + ' datasets · ' + number(primary.length) + ' sections · ' + number(observations) + ' spots';
    $('completed-download-summary').textContent = summary;
    technology.innerHTML = '<option value="">All technologies</option>' + Array.from(new Set(primary.map((item) => item.title))).sort().map((title) => '<option>' + escapeHtml(title) + '</option>').join('');
    function renderCompleted() {
      const query = search.value.trim().toLowerCase();
      const visible = primary.filter((item) => (!technology.value || item.title === technology.value) && (!species.value || item.species === species.value) && [item.sampleId, item.collectionLabel, item.sectionLabel].join(' ').toLowerCase().includes(query));
      rows.innerHTML = visible.map((item) => {
        return '<tr><th scope="row">' + escapeHtml(item.collectionLabel) + '</th><td>' + escapeHtml(item.sectionLabel) + '</td><td>' + escapeHtml(item.species) + '<small>' + escapeHtml(item.genome) + '</small></td><td>' + number(item.spotCount || item.spots.length) + '</td><td>' + escapeHtml(item.geneSignal || 'RNA') + ' / ' + escapeHtml(item.peakSignal || 'ATAC') + '</td></tr>';
      }).join('');
    }
    [search,technology,species].forEach((input) => input.addEventListener('input', renderCompleted));
    renderCompleted();
  }

  function initNavigation() {
    const routes = ['home', 'search', 'browse', 'spatial', 'download', 'help'];
    const aliases = { explorer: 'spatial', 'published-results': 'search' };
    const titles = { home: 'Spatial epigenomics database', search: 'Search the section catalog', browse: 'Browse datasets', spatial: 'Spatial gene and enhancer activity', download: 'Download', help: 'Help' };
    function resolve(hash) {
      const name = hash.replace(/^#/, '').toLowerCase();
      return aliases[name] || (routes.includes(name) ? name : 'home');
    }
    function showPage(page) {
      document.querySelectorAll('[data-page]').forEach((section) => { section.hidden = section.dataset.page !== page; });
      document.querySelectorAll('[data-route]').forEach((link) => {
        const active = link.dataset.route === page;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
      document.title = 'eSpatial DB · ' + titles[page];
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      window.dispatchEvent(new CustomEvent('esdb:routechange', { detail: { page: page } }));
    }
    window.addEventListener('hashchange', () => showPage(resolve(window.location.hash)));
    document.addEventListener('click', (event) => {
      const anchor = event.target.closest('a[href^="#"]');
      if (!anchor || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const hash = anchor.getAttribute('href');
      const name = hash.slice(1).toLowerCase();
      if (!routes.includes(name) && !aliases[name]) return;
      event.preventDefault();
      const page = resolve(hash);
      if (window.location.hash === '#' + page) showPage(page);
      else window.location.hash = page;
    });
    showPage(resolve(window.location.hash));
  }


  initCollectionEntries();
  initNavigation();
  $('public-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const search = $('completed-dataset-search');
    $('completed-technology').value = '';
    $('completed-species').value = '';
    search.value = $('section-query').value.trim();
    search.dispatchEvent(new Event('input'));
    window.location.hash = 'browse';
  });
  const dialog = $('sources-dialog');
  for (const id of ['sources-open', 'footer-sources']) {
    $(id).addEventListener('click', () => dialog.showModal());
  }
  $('sources-close').addEventListener('click', () => dialog.close());
})();
