(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const data = window.ESDB_DATA;
  const results = window.ESDB_RESULTS;
  const regulatory = window.ESDB_REGULATORY;
  const number = (value) => Number(value).toLocaleString('en-US');
  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const palette = ['#388d87', '#b77f59', '#8e9bc5', '#c3aa51', '#a17ba7', '#77a6ce', '#74a273', '#ce8596', '#739598', '#b8a48c', '#627daf', '#c28d43', '#8d9b5b', '#bf7375'];
  let toastTimer;

  function toast(message, error) {
    clearTimeout(toastTimer);
    const el = $('toast');
    el.textContent = message;
    el.classList.toggle('error', !!error);
    el.hidden = false;
    toastTimer = setTimeout(() => { el.hidden = true; }, error ? 9000 : 3500);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function csvCell(value) {
    const text = value == null ? '' : String(value);
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function downloadCsv(rows, filename) {
    downloadBlob(new Blob([rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }), filename);
  }

  function selectTab(name) {
    document.querySelectorAll('[data-tab]').forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      $('panel-' + tab.dataset.tab).hidden = !active;
    });
  }

  document.querySelectorAll('[data-tab]').forEach((tab, index, tabs) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      selectTab(next.dataset.tab);
      next.focus();
    });
  });
  selectTab('markers');

  const sourcesDialog = $('sources-dialog');
  function openSources() {
    if (typeof sourcesDialog.showModal === 'function') sourcesDialog.showModal();
    else sourcesDialog.setAttribute('open', '');
  }
  $('sources-open').addEventListener('click', openSources);
  $('footer-sources').addEventListener('click', openSources);
  $('sources-close').addEventListener('click', () => {
    if (typeof sourcesDialog.close === 'function') sourcesDialog.close();
    else sourcesDialog.removeAttribute('open');
  });
  sourcesDialog.addEventListener('click', (event) => {
    if (event.target !== sourcesDialog) return;
    const box = sourcesDialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) sourcesDialog.close();
  });

  function prepareSources() {
    const dataset = data && data.dataset ? data.dataset : {};
    $('sources-summary').textContent = regulatory && regulatory.datasets ? regulatory.datasets.map((item) => item.title).join(' · ') + '. The dual viewer uses aligned count profiles and grouping layers; published Search tables remain P22 author Source Data.' : (dataset.title || 'P22 mouse brain') + ' · original tissue image and in-tissue coordinates. Published tables come from the author Source Data.';
    const list = $('source-list');
    ((data && data.sources) || []).forEach((source) => {
      const li = document.createElement('li');
      if (source.url) {
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = source.label || source.url;
        li.appendChild(link);
      } else li.textContent = source.label || '';
      list.appendChild(li);
    });
    const notes = $('source-notes');
    const addNote = (text) => { const p = document.createElement('p'); p.textContent = text; notes.appendChild(p); };
    if (regulatory && regulatory.datasets) {
      regulatory.datasets.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item.title + ' · ' + item.sampleLabel + ' · run ' + item.run + ' · ' + number(item.spotCount || item.spots.length) + (item.image ? ' aligned spots; original microscopy image.' : ' aligned spots; supplied coordinates.');
        list.appendChild(li);
      });
      addNote('Original-count colors use full-library normalization. P22 Denoised shows RNA and CRE means. The tutorial provides DCA input and DCA layers. RNA is log1p(raw count / spot RNA total × 10,000). ATAC normalizes each peak by the spot ATAC total to counts per 10,000, averages selected peaks, then applies log1p. Peak outlines indicate raw counts greater than zero.');
      addNote('Melanoma tutorial active peaks follow the recorded pattern classes for the selected grouping layer; they do not carry per-peak significance P values. Repeated coordinates retain every cell. Group labels and their sources remain independent of the P22 publication domain labels.');
    }
    ((data && data.notes) || []).forEach((note) => {
      const text = typeof note === 'string' ? note : (note.text || note.label || '');
      addNote(text);
      const p = document.createElement('p');
      p.textContent = text;
      $('help-source-notes').appendChild(p);
    });
  }
  prepareSources();
  initPaperAnnotations();

  function initPaperAnnotations() {
    const dialog = $('paper-annotations-dialog');
    const annotations = window.ESDB_ANNOTATIONS;
    const content = $('paper-annotations-content');
    if (annotations) {
      $('paper-annotations-title').textContent = annotations.title || 'Paper domain annotations';
      const groups = annotations.domainGroups || [];
      const anatomy = annotations.anatomy || [];
      content.innerHTML = '<div class="table-scroll"><table class="results-table annotation-table"><thead><tr><th>Paper domains</th><th>Annotation</th><th>Markers</th><th>Evidence</th></tr></thead><tbody>' + groups.map((group) => '<tr><td>' + escapeHtml((group.domains || []).join(', ')) + '</td><td>' + escapeHtml(group.annotation) + '</td><td>' + escapeHtml((group.markers || []).join(', ') || '—') + '</td><td>' + escapeHtml(group.evidence) + '</td></tr>').join('') + '</tbody></table></div>' + (anatomy.length ? '<section class="anatomy-section"><h3>Anatomical terms in the publication</h3><ul class="anatomy-list">' + anatomy.map((item) => '<li>' + (item.abbreviation ? '<strong>' + escapeHtml(item.abbreviation) + '</strong> · ' : '') + escapeHtml(item.name) + '</li>').join('') + '</ul></section>' : '') + '<div class="annotation-notes">' + (annotations.notes || []).map((note) => '<p>' + escapeHtml(note) + '</p>').join('') + '</div>';
      if (annotations.sourceUrl) $('paper-annotations-source').href = annotations.sourceUrl;
      if (annotations.supplementUrl) {
        $('paper-annotations-supplement').href = annotations.supplementUrl;
        $('paper-annotations-supplement').hidden = false;
      }
    } else {
      content.innerHTML = '<p>The paper annotation reference is unavailable. Open the complete eSpatial DB folder to include its reference data.</p>';
    }
    document.querySelectorAll('[data-open-paper-annotations]').forEach((button) => {
      button.addEventListener('click', () => {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      });
    });
    $('paper-annotations-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
  }

  initSpatialExplorer(data);
  initPublishedResults();
  initCollectionEntries();
  initNavigation();

  function initCollectionEntries() {
    const allDatasets = regulatory && Array.isArray(regulatory.datasets) ? regulatory.datasets : [];
    const datasets = allDatasets.filter((dataset) => !dataset.isAlternative);
    if (datasets.length) {
      const p22 = datasets.find((dataset) => dataset.id === 'p22');
      const melanoma = datasets.find((dataset) => dataset.id === 'melanoma');
      if (p22) $('download-reg-p22-spots').textContent = number(p22.spots.length);
      if (melanoma) {
        ['download-reg-melanoma-spots', 'help-melanoma-spots'].forEach((id) => { $(id).textContent = number(melanoma.spots.length); });
        $('download-melanoma-links').textContent = number(melanoma.genes.reduce((sum, gene) => sum + gene.enhancerCount, 0));
      }
    }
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
        const base = 'data/regulatory/20261117-79-01/' + item.sampleId + '/';
        const links = item.id === 'p22' ? 'data/P22_historical-full-20261023-02_links.csv.gz' : item.id === 'melanoma' ? 'data/regulatory/melanoma_links.csv.gz' : item.id === 'p21' ? 'data/regulatory/20261024-0015/p21_links.csv.gz' : base + 'links.csv.gz';
        const spots = item.id === 'p22' ? 'data/p22-author-20261120-01/p22_spots.csv.gz' : item.id === 'melanoma' ? 'data/regulatory/' + item.id + '_spots.csv.gz' : item.id === 'p21' ? 'data/regulatory/20261024-0015/p21_spots.csv.gz' : base + 'spots.csv.gz';
        return '<tr><th scope="row"><a href="#spatial" data-reg-dataset="' + escapeHtml(item.id) + '">' + escapeHtml(item.collectionLabel) + '</a></th><td>' + escapeHtml(item.sectionLabel) + '</td><td>' + escapeHtml(item.species) + '<small>' + escapeHtml(item.genome) + '</small></td><td>' + number(item.spotCount || item.spots.length) + '</td><td>' + escapeHtml(item.geneSignal || 'RNA') + ' / ' + escapeHtml(item.peakSignal || 'ATAC') + '</td><td><a href="' + links + '" download>Links</a> · <a href="' + spots + '" download>Spots</a></td></tr>';
      }).join('');
    }
    [search,technology,species].forEach((input) => input.addEventListener('input', renderCompleted));
    rows.addEventListener('click', (event) => {
      const link = event.target.closest('[data-reg-dataset]');
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      window.dispatchEvent(new CustomEvent('esdb:regulatory-gene', { detail: { dataset: link.dataset.regDataset } }));
    });
    renderCompleted();
    document.querySelectorAll('[data-reg-dataset]').forEach((link) => {
      if (rows.contains(link)) return;
      link.addEventListener('click', (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        window.dispatchEvent(new CustomEvent('esdb:regulatory-gene', { detail: { dataset: link.dataset.regDataset } }));
      });
    });
  }

  function initNavigation() {
    const routes = ['home', 'search', 'browse', 'spatial', 'download', 'help'];
    const aliases = { explorer: 'spatial', 'published-results': 'search' };
    const titles = { home: 'Spatial epigenomics database', search: 'Search published P22 results', browse: 'Browse datasets', spatial: 'Spatial gene and enhancer activity', download: 'Download', help: 'Help' };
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

  function initSpatialExplorer(original) {
    const canvas = $('spatial-canvas');
    const wrap = $('canvas-wrap');
    const context = canvas.getContext('2d');
    const p22Spots = new Map((original?.spots || []).map((spot) => [spot.id, spot]));
    const p22Only = document.querySelectorAll('[data-p22-tissue]');
    const grid = new Map();
    const state = {
      width: 1, height: 1, ratio: 1, scale: 1, fitScale: 1, offsetX: 0, offsetY: 0,
      mode: 'pan', colorBy: 'single', shape: 'circle', color: '#079b94',
      size: 1, opacity: 0.7, imageOpacity: 0.25, imageBrightness: 105, imageContrast: 90, showImage: false, showSpots: true,
      imageLoaded: false, hover: -1, active: -1,
      selected: new Set(), drag: null, lasso: [], frame: null, fitted: false
    };
    let selection;
    let spots = [];
    let p22 = false;
    let image = null;
    let imageSpec = null;
    let spotDiameter = 1;
    let cellSize = 3;
    let bounds = { x: 0, y: 0, width: 1, height: 1 };
    let domains = [];
    let counts = new Map();
    let colors = new Map();
    let domainValue = () => null;
    let domainLabel = '';

    function updateDomains() {
      const group = selection?.group;
      domainLabel = group?.label || '';
      domainValue = spot => spot.groups?.[group?.id];
      counts = new Map();
      for (const spot of spots) {
        const value = domainValue(spot);
        if (value != null && value !== '') counts.set(String(value), (counts.get(String(value)) || 0) + 1);
      }
      domains = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      colors = new Map(domains.map((domain, index) => [domain, palette[index] || `hsl(${index * 137.5 % 360} 44% ${index % 2 ? 40 : 58}%)`]));
    }

    function setSection(next) {
      const { dataset, group, loading } = next;
      if (selection?.dataset === dataset && selection.group === group && selection.loading === loading) return;
      selection = next;
      spots = dataset.spots || [];
      p22 = dataset.id === 'p22';
      imageSpec = dataset.image || null;
      spotDiameter = dataset.spotDiameter || 1;
      cellSize = spotDiameter * 3;
      grid.clear();
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      spots.forEach((spot, index) => {
        minX = Math.min(minX, spot.x); minY = Math.min(minY, spot.y);
        maxX = Math.max(maxX, spot.x); maxY = Math.max(maxY, spot.y);
        const key = Math.floor(spot.x / cellSize) + ',' + Math.floor(spot.y / cellSize);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(index);
      });
      if (imageSpec) bounds = { x: 0, y: 0, width: imageSpec.width, height: imageSpec.height };
      else if (spots.length) bounds = {
        x: minX - spotDiameter, y: minY - spotDiameter,
        width: maxX - minX + 2 * spotDiameter, height: maxY - minY + 2 * spotDiameter
      };

      const title = dataset.sectionLabel || dataset.sampleLabel || dataset.title;
      $('dataset-title').textContent = title;
      $('dataset-meta').textContent = [dataset.collectionLabel || dataset.technology, dataset.species, dataset.genome].filter(Boolean).join(' · ');
      p22Only.forEach((element) => { element.hidden = !p22 || !spots.length; });
      $('domain-option').textContent = group?.label || 'Spatial domains';
      state.colorBy = 'domain';
      updateDomains();
      $('domain-option').disabled = !domains.length;
      if (!domains.length) state.colorBy = 'single';
      $('color-by').value = state.colorBy;

      image = null;
      state.imageLoaded = false;
      $('tissue-image-controls').hidden = !imageSpec;
      $('image-visible').disabled = !imageSpec;
      $('image-visible').checked = false;
      $('spots-visible').checked = true;
      $('coordinate-status').textContent = imageSpec ? 'Image coordinates · x → / y ↓' : 'Spatial coordinates · x → / y ↓';
      $('canvas-empty').hidden = !!spots.length;
      $('tissue-loader').hidden = !loading;
      $('tissue-status').textContent = loading ? 'Loading section' : 'Spatial coordinates unavailable';
      $('canvas-hint').hidden = !spots.length;
      ['tool-pan', 'tool-lasso', 'zoom-in', 'zoom-out', 'fit-view', 'export-png', 'start-lasso'].forEach((id) => { $(id).disabled = !spots.length; });

      state.drag = null;
      canvas.classList.remove('panning');
      state.selected.clear();
      state.fitted = false;
      setMode('pan');
      inspectSpot(-1);
      updateLayers();
      updateSelection();
      resize();
    }

    function fittedScale(margin = 45) {
      return Math.min(Math.max(1, state.width - 2 * margin) / bounds.width, Math.max(1, state.height - 2 * margin - 22) / bounds.height);
    }

    function filename(suffix) {
      return (p22 ? 'P22' : selection.dataset.id) + '_' + suffix;
    }

    function scheduleDraw() {
      if (state.frame) return;
      state.frame = requestAnimationFrame(() => { state.frame = null; draw(); });
    }

    function fitView() {
      state.fitScale = fittedScale();
      state.scale = state.fitScale;
      state.offsetX = (state.width - bounds.width * state.scale) / 2 - bounds.x * state.scale;
      state.offsetY = (state.height - 22 - bounds.height * state.scale) / 2 - bounds.y * state.scale;
      state.fitted = true;
      updateZoom();
      scheduleDraw();
    }

    function resize() {
      const rect = wrap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const oldWidth = state.width;
      const oldHeight = state.height;
      state.width = rect.width;
      state.height = rect.height;
      state.ratio = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(rect.width * state.ratio);
      canvas.height = Math.round(rect.height * state.ratio);
      if (!state.fitted) fitView();
      else {
        const centerX = (oldWidth / 2 - state.offsetX) / state.scale;
        const centerY = ((oldHeight - 22) / 2 - state.offsetY) / state.scale;
        const zoom = state.scale / state.fitScale;
        state.fitScale = fittedScale();
        state.scale = state.fitScale * zoom;
        state.offsetX = state.width / 2 - centerX * state.scale;
        state.offsetY = (state.height - 22) / 2 - centerY * state.scale;
        updateZoom();
        scheduleDraw();
      }
    }

    function updateZoom() { $('zoom-label').textContent = Math.round(state.scale / state.fitScale * 100) + '%'; }

    function zoomAt(factor, x, y) {
      const scale = Math.max(state.fitScale * 0.3, Math.min(state.fitScale * 25, state.scale * factor));
      const ratio = scale / state.scale;
      state.offsetX = x - (x - state.offsetX) * ratio;
      state.offsetY = y - (y - state.offsetY) * ratio;
      state.scale = scale;
      state.hover = -1;
      $('spot-tooltip').hidden = true;
      updateZoom();
      scheduleDraw();
    }

    function drawSymbol(x, y, radius) {
      if (state.shape === 'square') context.rect(x - radius, y - radius, radius * 2, radius * 2);
      else { context.moveTo(x + radius, y); context.arc(x, y, radius, 0, Math.PI * 2); }
    }

    function screenSpot(spot) { return { x: spot.x * state.scale + state.offsetX, y: spot.y * state.scale + state.offsetY }; }
    function onScreen(x, y, radius) { return x > -radius && y > -radius && x < state.width + radius && y < state.height + radius; }

    function draw() {
      if (!context || $('tissue-workspace').hidden || $('page-spatial').hidden) return;
      context.setTransform(state.ratio, 0, 0, state.ratio, 0, 0);
      context.globalAlpha = 1;
      context.clearRect(0, 0, state.width, state.height);
      context.fillStyle = '#e8edef';
      context.fillRect(0, 0, state.width, state.height);
      context.strokeStyle = '#dde5e8';
      context.lineWidth = 0.5;
      context.beginPath();
      for (let x = 0.5; x < state.width; x += 28) { context.moveTo(x, 0); context.lineTo(x, state.height); }
      for (let y = 0.5; y < state.height; y += 28) { context.moveTo(0, y); context.lineTo(state.width, y); }
      context.stroke();

      if (state.showImage && state.imageLoaded) {
        context.save();
        context.globalAlpha = state.imageOpacity;
        context.filter = 'brightness(' + state.imageBrightness + '%) contrast(' + state.imageContrast + '%)';
        context.drawImage(image, state.offsetX, state.offsetY, bounds.width * state.scale, bounds.height * state.scale);
        context.restore();
      }

      const radius = Math.max(0.55, spotDiameter * state.size * state.scale / 2);
      if (state.showSpots && state.opacity > 0) {
        const groups = new Map();
        spots.forEach((spot, index) => {
          const p = screenSpot(spot);
          if (!onScreen(p.x, p.y, radius)) return;
          let color = state.color;
          if (state.colorBy === 'domain') color = colors.get(String(domainValue(spot))) || '#aebdc2';
          else if (state.colorBy === 'selection') color = state.selected.has(index) ? '#db9c27' : '#829ca6';
          if (!groups.has(color)) groups.set(color, []);
          groups.get(color).push(p);
        });
        groups.forEach((points, color) => {
          context.beginPath();
          context.fillStyle = color;
          context.globalAlpha = state.opacity;
          if (state.colorBy === 'selection' && color === '#829ca6' && state.selected.size) context.globalAlpha *= 0.35;
          points.forEach((p) => drawSymbol(p.x, p.y, radius));
          context.fill();
        });
        context.globalAlpha = 1;
        if (state.selected.size && state.colorBy !== 'selection') {
          context.beginPath();
          context.strokeStyle = '#d49b29';
          context.lineWidth = 1.1;
          state.selected.forEach((index) => { const p = screenSpot(spots[index]); if (onScreen(p.x, p.y, radius)) drawSymbol(p.x, p.y, radius + 0.7); });
          context.stroke();
        }
        [state.active, state.hover].forEach((index, i) => {
          if (index < 0) return;
          const p = screenSpot(spots[index]);
          context.beginPath();
          drawSymbol(p.x, p.y, radius + (i ? 2.1 : 3.2));
          context.strokeStyle = i ? '#173f4b' : '#ffffff';
          context.lineWidth = i ? 1.5 : 3;
          context.stroke();
          if (!i) { context.strokeStyle = '#173f4b'; context.lineWidth = 1; context.stroke(); }
        });
      }

      if (state.lasso.length > 1) {
        context.beginPath();
        state.lasso.forEach((p, index) => { if (index) context.lineTo(p.x, p.y); else context.moveTo(p.x, p.y); });
        context.closePath();
        context.fillStyle = '#e6af3520';
        context.fill();
        context.strokeStyle = '#aa7c1c';
        context.lineWidth = 1.5;
        context.setLineDash([4, 3]);
        context.stroke();
        context.setLineDash([]);
      }
      context.globalAlpha = 1;
    }

    function eventPoint(event) {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function hitSpot(p) {
      if (!state.showSpots || state.opacity === 0) return -1;
      const x = (p.x - state.offsetX) / state.scale;
      const y = (p.y - state.offsetY) / state.scale;
      const threshold = spotDiameter * state.size / 2 + 4 / state.scale;
      const threshold2 = threshold * threshold;
      let best = -1;
      let distance = Infinity;
      for (let gx = Math.floor((x - threshold) / cellSize); gx <= Math.floor((x + threshold) / cellSize); gx++) {
        for (let gy = Math.floor((y - threshold) / cellSize); gy <= Math.floor((y + threshold) / cellSize); gy++) {
          const entries = grid.get(gx + ',' + gy);
          if (!entries) continue;
          entries.forEach((index) => {
            const dx = spots[index].x - x;
            const dy = spots[index].y - y;
            const d2 = dx * dx + dy * dy;
            const inside = state.shape === 'square' ? Math.abs(dx) < threshold && Math.abs(dy) < threshold : d2 < threshold2;
            if (inside && d2 < distance) { distance = d2; best = index; }
          });
        }
      }
      return best;
    }

    function setMode(mode) {
      state.mode = mode;
      state.lasso = [];
      $('tool-pan').classList.toggle('active', mode === 'pan');
      $('tool-lasso').classList.toggle('active', mode === 'lasso');
      $('tool-pan').setAttribute('aria-pressed', String(mode === 'pan'));
      $('tool-lasso').setAttribute('aria-pressed', String(mode === 'lasso'));
      canvas.classList.toggle('lasso-mode', mode === 'lasso');
      $('canvas-hint').textContent = mode === 'lasso' ? 'Draw a closed region · Shift adds to selection · Esc cancels' : 'Scroll to zoom · Drag to pan · Click a spot to inspect';
      state.hover = -1;
      $('spot-tooltip').hidden = true;
      scheduleDraw();
    }

    function showTooltip(index, point) {
      const tooltip = $('spot-tooltip');
      if (index < 0) { tooltip.hidden = true; return; }
      const spot = spots[index];
      const domain = domainValue(spot);
      tooltip.innerHTML = '<strong>' + escapeHtml(spot.id) + '</strong><span>x ' + Number(spot.x).toFixed(1) + ' · y ' + Number(spot.y).toFixed(1) + (domain != null ? ' · ' + escapeHtml(domain) : '') + '</span>';
      tooltip.hidden = false;
      tooltip.style.left = Math.max(6, Math.min(state.width - tooltip.offsetWidth - 8, point.x + 15)) + 'px';
      tooltip.style.top = Math.max(8, Math.min(state.height - tooltip.offsetHeight - 32, point.y - tooltip.offsetHeight - 10)) + 'px';
    }

    function inspectSpot(index) {
      state.active = index;
      const target = $('spot-details');
      $('clear-spot').hidden = index < 0;
      if (index < 0) {
        target.className = 'inspector-empty';
        target.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg><p>Click a spot to inspect its coordinates.</p>';
      } else {
        const spot = spots[index];
        target.className = 'spot-inspector';
        const legacy = p22 ? p22Spots.get(spot.id) : null;
        const attributes = [[imageSpec ? 'Image x' : 'X', Number(spot.x).toFixed(2)], [imageSpec ? 'Image y' : 'Y', Number(spot.y).toFixed(2)]];
        if (legacy) attributes.push(['Array x', legacy.arrayX], ['Array y', legacy.arrayY], ['In tissue', legacy.inTissue ? 'Yes' : 'No']);
        const domain = domainValue(spot);
        if (domain != null) attributes.push([domainLabel, domain]);
        target.innerHTML = '<div class="spot-id">' + escapeHtml(spot.id) + '</div><dl class="spot-attributes">' + attributes.map((row) => '<dt>' + escapeHtml(row[0]) + '</dt><dd>' + escapeHtml(row[1]) + '</dd>').join('') + '</dl>';
        selectTab('markers');
      }
      scheduleDraw();
    }

    function insidePolygon(x, y, polygon) {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i]; const b = polygon[j];
        if (((a.y > y) !== (b.y > y)) && (x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x)) inside = !inside;
      }
      return inside;
    }

    function finishLasso(append) {
      if (state.lasso.length < 3) { state.lasso = []; scheduleDraw(); return; }
      const polygon = state.lasso.map((p) => ({ x: (p.x - state.offsetX) / state.scale, y: (p.y - state.offsetY) / state.scale }));
      const minX = Math.min.apply(null, polygon.map((p) => p.x));
      const minY = Math.min.apply(null, polygon.map((p) => p.y));
      const maxX = Math.max.apply(null, polygon.map((p) => p.x));
      const maxY = Math.max.apply(null, polygon.map((p) => p.y));
      if (!append) state.selected.clear();
      if (state.showSpots) spots.forEach((spot, index) => {
        if (spot.x >= minX && spot.x <= maxX && spot.y >= minY && spot.y <= maxY && insidePolygon(spot.x, spot.y, polygon)) state.selected.add(index);
      });
      state.lasso = [];
      updateSelection();
      selectTab('regions');
      scheduleDraw();
    }

    function updateSelection() {
      const count = state.selected.size;
      const percentage = spots.length ? count / spots.length * 100 : 0;
      $('selected-count').textContent = number(count);
      $('selected-percent').textContent = percentage.toFixed(1) + '% of tissue spots';
      $('selection-indicator').hidden = !count;
      $('selection-indicator').textContent = number(count) + ' selected';
      $('region-count').hidden = !count;
      $('export-selection').disabled = !count;
      $('clear-selection').disabled = !count;
      const breakdown = new Map();
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      state.selected.forEach((index) => {
        const spot = spots[index];
        minX = Math.min(minX, spot.x); minY = Math.min(minY, spot.y); maxX = Math.max(maxX, spot.x); maxY = Math.max(maxY, spot.y);
        const domain = domainValue(spot);
        if (domain != null && domain !== '') breakdown.set(String(domain), (breakdown.get(String(domain)) || 0) + 1);
      });
      $('selection-bounds').textContent = count ? (imageSpec ? 'Image coordinates: x ' : 'Coordinates: x ') + minX.toFixed(2) + '–' + maxX.toFixed(2) + ', y ' + minY.toFixed(2) + '–' + maxY.toFixed(2) : '';
      $('selection-breakdown').innerHTML = count && domains.length ? '<div class="section-label">' + escapeHtml(domainLabel) + '</div>' + domains.filter((domain) => breakdown.has(domain)).map((domain) => '<div class="breakdown-row"><span>' + escapeHtml(domain) + '</span><div class="breakdown-track"><i style="width:' + (breakdown.get(domain) / count * 100) + '%;background:' + colors.get(domain) + '"></i></div><span>' + number(breakdown.get(domain)) + '</span></div>').join('') : '';
      updateLegend();
    }

    function updateLegend() {
      const legend = $('marker-legend');
      const item = (color, label, count) => '<div class="legend-item"><span class="legend-swatch" style="background:' + color + '"></span><span>' + escapeHtml(label) + '</span><span class="legend-count">' + number(count) + '</span></div>';
      if (state.colorBy === 'domain') {
        legend.className = 'marker-legend';
        legend.innerHTML = domains.map((domain) => item(colors.get(domain), domain, counts.get(domain))).join('');
        $('legend-caption').textContent = domainLabel;
      } else if (state.colorBy === 'selection') {
        legend.className = 'marker-legend single';
        legend.innerHTML = item('#db9c27', 'Selected', state.selected.size) + item('#829ca6', 'Other spots', spots.length - state.selected.size);
        $('legend-caption').textContent = 'Spatial selection';
      } else {
        legend.className = 'marker-legend single';
        legend.innerHTML = item(state.color, 'Spatial spots', spots.length);
        $('legend-caption').textContent = 'Spatial spots';
      }
    }

    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !spots.length) return;
      const p = eventPoint(event);
      state.drag = { id: event.pointerId, x: p.x, y: p.y, offsetX: state.offsetX, offsetY: state.offsetY, moved: false, append: event.shiftKey };
      canvas.setPointerCapture(event.pointerId);
      state.hover = -1;
      $('spot-tooltip').hidden = true;
      if (state.mode === 'lasso') state.lasso = [p];
      else canvas.classList.add('panning');
      scheduleDraw();
    });
    canvas.addEventListener('pointermove', (event) => {
      const p = eventPoint(event);
      if (state.drag && state.drag.id === event.pointerId) {
        if (Math.hypot(p.x - state.drag.x, p.y - state.drag.y) > 3) state.drag.moved = true;
        if (state.mode === 'lasso') {
          const previous = state.lasso[state.lasso.length - 1];
          if (!previous || Math.hypot(p.x - previous.x, p.y - previous.y) > 3) state.lasso.push(p);
        } else {
          state.offsetX = state.drag.offsetX + p.x - state.drag.x;
          state.offsetY = state.drag.offsetY + p.y - state.drag.y;
        }
        scheduleDraw();
      } else if (state.mode === 'pan') {
        const index = hitSpot(p);
        if (index !== state.hover) { state.hover = index; scheduleDraw(); }
        showTooltip(index, p);
      }
    });
    canvas.addEventListener('pointerup', (event) => {
      if (!state.drag || state.drag.id !== event.pointerId) return;
      const drag = state.drag;
      state.drag = null;
      canvas.classList.remove('panning');
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (state.mode === 'lasso') finishLasso(drag.append || event.shiftKey);
      else if (!drag.moved) inspectSpot(hitSpot(eventPoint(event)));
      scheduleDraw();
    });
    canvas.addEventListener('pointercancel', () => { state.drag = null; state.lasso = []; canvas.classList.remove('panning'); scheduleDraw(); });
    canvas.addEventListener('pointerleave', () => { if (!state.drag) { state.hover = -1; $('spot-tooltip').hidden = true; scheduleDraw(); } });
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (state.drag || !spots.length) return;
      const p = eventPoint(event);
      zoomAt(Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.007), p.x, p.y);
    }, { passive: false });
    canvas.addEventListener('dblclick', (event) => { if (spots.length && state.mode === 'pan') { const p = eventPoint(event); zoomAt(1.6, p.x, p.y); } });

    $('tool-pan').addEventListener('click', () => setMode('pan'));
    $('tool-lasso').addEventListener('click', () => { setMode('lasso'); selectTab('regions'); });
    $('start-lasso').addEventListener('click', () => { setMode('lasso'); canvas.focus({ preventScroll: true }); });
    $('zoom-in').addEventListener('click', () => zoomAt(1.3, state.width / 2, state.height / 2));
    $('zoom-out').addEventListener('click', () => zoomAt(1 / 1.3, state.width / 2, state.height / 2));
    $('fit-view').addEventListener('click', fitView);
    $('clear-spot').addEventListener('click', () => inspectSpot(-1));
    $('clear-selection').addEventListener('click', () => { state.selected.clear(); updateSelection(); scheduleDraw(); });
    $('export-selection').addEventListener('click', () => {
      if (!state.selected.size) return;
      const columns = imageSpec ? ['barcode', 'image_x', 'image_y'] : ['barcode', 'x', 'y'];
      const legacyColumns = p22 && p22Spots.size;
      if (legacyColumns) columns.push('array_x', 'array_y', 'in_tissue');
      if (domains.length) columns.push('domain', 'domain_layer');
      const rows = [columns];
      Array.from(state.selected).sort((a, b) => a - b).forEach((index) => {
        const spot = spots[index];
        const row = [spot.id, spot.x, spot.y];
        if (legacyColumns) {
          const legacy = p22Spots.get(spot.id);
          row.push(legacy?.arrayX, legacy?.arrayY, legacy?.inTissue);
        }
        if (domains.length) row.push(domainValue(spot), domainLabel);
        rows.push(row);
      });
      downloadCsv(rows, filename('selected_spots.csv'));
      toast(number(state.selected.size) + ' selected spots exported.');
    });
    $('export-png').addEventListener('click', () => {
      try {
        draw();
        const name = filename('spatial_view.png');
        canvas.toBlob((blob) => {
          if (blob) { downloadBlob(blob, name); toast('Current spatial view exported.'); }
          else toast('PNG export needs HTTP in this browser. Open the app using the included launch script.', true);
        }, 'image/png');
      } catch (error) {
        toast('PNG export needs HTTP in this browser. Open the app using the included launch script.', true);
      }
    });
    $('color-by').addEventListener('change', (event) => { state.colorBy = event.target.value; updateDomains(); updateSelection(); scheduleDraw(); });
    $('marker-shape').addEventListener('change', (event) => { state.shape = event.target.value; scheduleDraw(); });
    $('marker-color').addEventListener('input', (event) => { state.color = event.target.value; updateLegend(); scheduleDraw(); });
    $('marker-size').addEventListener('input', (event) => { state.size = Number(event.target.value); $('marker-size-value').textContent = state.size.toFixed(1) + '×'; scheduleDraw(); });
    $('marker-opacity').addEventListener('input', (event) => { state.opacity = Number(event.target.value) / 100; $('marker-opacity-value').textContent = event.target.value + '%'; scheduleDraw(); });
    const imagePresets = {
      soft: { opacity: 25, brightness: 105, contrast: 90 },
      original: { opacity: 100, brightness: 100, contrast: 100 }
    };
    function updateImageDisplay(preset) {
      if (preset) {
        $('image-opacity').value = preset.opacity;
        $('image-brightness').value = preset.brightness;
        $('image-contrast').value = preset.contrast;
      }
      state.imageOpacity = Number($('image-opacity').value) / 100;
      state.imageBrightness = Number($('image-brightness').value);
      state.imageContrast = Number($('image-contrast').value);
      ['opacity', 'brightness', 'contrast'].forEach((name) => { $('image-' + name + '-value').textContent = $('image-' + name).value + '%'; });
      scheduleDraw();
    }
    $('image-preset').addEventListener('change', (event) => updateImageDisplay(imagePresets[event.target.value]));
    ['image-opacity', 'image-brightness', 'image-contrast'].forEach((id) => {
      $(id).addEventListener('input', () => {
        $('image-preset').value = 'custom';
        updateImageDisplay();
      });
    });
    function updateLayers() {
      state.showImage = $('image-visible').checked;
      if (state.showImage && !image) loadImage();
      state.showSpots = $('spots-visible').checked;
      $('canvas-layer-label').textContent = state.showImage && state.showSpots ? 'Tissue + spatial spots' : state.showImage ? 'Tissue image' : state.showSpots ? 'Spatial spots' : 'Layers hidden';
      $('visible-spots').textContent = state.showSpots ? (spots.length ? number(spots.length) + ' spatial spots' : '— spots') : 'Spot layer hidden';
      state.hover = -1;
      $('spot-tooltip').hidden = true;
      scheduleDraw();
    }
    $('image-visible').addEventListener('change', updateLayers);
    $('spots-visible').addEventListener('change', updateLayers);
    window.addEventListener('keydown', (event) => {
      if (!spots.length || $('tissue-workspace').hidden || $('page-spatial').hidden || event.defaultPrevented || event.target.closest?.('input, select, textarea, [role="combobox"]') || sourcesDialog.open || $('paper-annotations-dialog').open || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'v') setMode('pan');
      else if (key === 'l') { setMode('lasso'); selectTab('regions'); }
      else if (key === 'f') fitView();
      else if (key === '+' || key === '=') zoomAt(1.3, state.width / 2, state.height / 2);
      else if (key === '-') zoomAt(1 / 1.3, state.width / 2, state.height / 2);
      else if (key === 'escape') { state.drag = null; state.lasso = []; canvas.classList.remove('panning'); setMode('pan'); }
    });

    function loadImage() {
      const requested = new Image();
      image = requested;
      requested.onload = () => {
        if (image !== requested) return;
        state.imageLoaded = true;
        scheduleDraw();
      };
      requested.onerror = () => {
        if (image !== requested) return;
        $('image-visible').checked = false;
        $('image-visible').disabled = true;
        updateLayers();
        toast('The tissue image could not be loaded.', true);
      };
      requested.src = imageSpec.src;
    }

    window.addEventListener('esdb:tissue-selection', (event) => setSection(event.detail));
    if (original && !regulatory?.datasets?.length) {
      setSection({ dataset: { ...original.dataset, id: 'p22', spots: original.spots, image: original.image, spotDiameter: original.image.spotDiameter } });
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(wrap);
    else window.addEventListener('resize', resize);
    window.addEventListener('esdb:routechange', (event) => {
      if (event.detail.page === 'spatial') requestAnimationFrame(resize);
    });
    resize();
  }

  function initPublishedResults() {
    if (!results || !Array.isArray(results.links) || !Array.isArray(results.scre)) {
      $('results-unavailable').hidden = false;
      $('results-content').hidden = true;
      return;
    }
    const geneIndex = new Map();
    const screIndex = new Map();
    const peakGeneSets = new Map();
    results.links.forEach((row) => {
      const gene = String(row[0]);
      if (!geneIndex.has(gene)) geneIndex.set(gene, []);
      geneIndex.get(gene).push(row);
      const peak = String(row[1]);
      if (!peakGeneSets.has(peak)) peakGeneSets.set(peak, new Set());
      peakGeneSets.get(peak).add(gene);
    });
    const peakGenes = new Map(Array.from(peakGeneSets, ([peak, matches]) => [peak, Array.from(matches).sort((a, b) => a.localeCompare(b))]));
    results.scre.forEach((row) => {
      const peak = String(row[0]);
      if (!screIndex.has(peak)) screIndex.set(peak, []);
      screIndex.get(peak).push(row);
    });
    const genes = Array.from(geneIndex.keys()).sort((a, b) => a.localeCompare(b));
    const canonicalGenes = new Map(genes.map((gene) => [gene.toLowerCase(), gene]));
    const pageSize = 25;
    let activeGene = null;
    let currentLinks = [];
    let page = 0;
    let selectedPeak = null;
    const sortedScres = results.scre.slice().sort((a, b) => b[2] - a[2]);
    let filteredScres = sortedScres;
    let screPage = 0;
    window.ESDBChoiceControls.geneInput($('gene-search'))(genes);
    $('gene-count').textContent = number(genes.length) + ' genes available for search';
    $('download-links').textContent = number(results.links.length);
    $('download-scres').textContent = number(results.scre.length);

    function isFiniteValue(value) { return typeof value === 'number' && Number.isFinite(value); }
    function sourceScore(value) { return isFiniteValue(value) ? value.toFixed(3) : escapeHtml(value); }
    function pvalue(value) {
      if (!isFiniteValue(value)) return escapeHtml(value);
      if (value === 0) return '0';
      return value < 0.001 ? value.toExponential(2) : value.toPrecision(3);
    }

    function selectPublishedTab(name) {
      document.querySelectorAll('[data-published-tab]').forEach((tab) => {
        const active = tab.dataset.publishedTab === name;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        $(tab.dataset.publishedTab + '-panel').hidden = !active;
      });
    }
    document.querySelectorAll('[data-published-tab]').forEach((tab, index, tabs) => {
      tab.addEventListener('click', () => selectPublishedTab(tab.dataset.publishedTab));
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        selectPublishedTab(next.dataset.publishedTab);
        next.focus();
      });
    });
    document.addEventListener('click', (event) => {
      const anchor = event.target.closest('[data-results-tab]');
      if (!anchor || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      selectPublishedTab(anchor.dataset.resultsTab);
    });

    function renderScres() {
      const start = screPage * pageSize;
      const visible = filteredScres.slice(start, start + pageSize);
      $('scre-table').innerHTML = visible.length ? visible.map((row) => {
        const matches = peakGenes.get(String(row[0])) || [];
        const genesHtml = matches.length ? matches.map((gene) => '<button class="linked-gene-button" type="button" data-scre-gene="' + escapeHtml(gene) + '" title="Explore ' + escapeHtml(gene) + ' associations">' + escapeHtml(gene) + '</button>').join(' ') : '<span class="muted">—</span>';
        return '<tr><td class="scre-peak">' + escapeHtml(row[0]) + '</td><td>' + escapeHtml(row[1]) + '</td><td class="numeric" title="' + escapeHtml(row[2]) + '">' + row[2].toFixed(4) + '</td><td class="numeric" title="' + escapeHtml(row[3]) + '">' + pvalue(row[3]) + '</td><td class="linked-genes">' + genesHtml + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="empty-cell">No published sCREs match these filters. Adjust the filters or choose Reset.</td></tr>';
      $('scre-filter-summary').textContent = number(filteredScres.length) + ' of ' + number(results.scre.length) + ' author records · sorted by spatial specificity';
      $('scre-page-info').textContent = filteredScres.length ? (start + 1) + '–' + Math.min(start + pageSize, filteredScres.length) + ' of ' + number(filteredScres.length) + ' records · Page ' + (screPage + 1) + ' of ' + number(Math.ceil(filteredScres.length / pageSize)) : '0 records';
      $('scre-prev').disabled = screPage === 0;
      $('scre-next').disabled = start + pageSize >= filteredScres.length;
      $('export-scres').disabled = filteredScres.length === 0;
      document.querySelector('.scre-table-scroll').scrollTop = 0;
    }

    function filterScres() {
      const domain = $('scre-domain').value;
      const peak = $('scre-peak').value.trim().toLowerCase();
      const minimum = $('scre-min-specificity').value === '' ? 0 : Number($('scre-min-specificity').value);
      const maximum = $('scre-max-pvalue').value === '' ? 1 : Number($('scre-max-pvalue').value);
      filteredScres = sortedScres.filter((row) => (!domain || String(row[1]) === domain) && (!peak || String(row[0]).toLowerCase().includes(peak)) && row[2] >= minimum && row[3] <= maximum);
      screPage = 0;
      renderScres();
    }

    const paperDomains = Array.from(new Set(results.scre.map((row) => String(row[1])))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    $('scre-domain').innerHTML = '<option value="">All paper domains</option>' + paperDomains.map((domain) => '<option value="' + escapeHtml(domain) + '">' + escapeHtml(domain) + '</option>').join('');
    $('scre-filter-form').addEventListener('submit', (event) => { event.preventDefault(); filterScres(); });
    $('scre-reset').addEventListener('click', () => { $('scre-filter-form').reset(); filterScres(); });
    $('scre-prev').addEventListener('click', () => { if (screPage > 0) { screPage--; renderScres(); } });
    $('scre-next').addEventListener('click', () => { if ((screPage + 1) * pageSize < filteredScres.length) { screPage++; renderScres(); } });
    $('scre-table').addEventListener('click', (event) => {
      const button = event.target.closest('[data-scre-gene]');
      if (!button) return;
      chooseGene(button.dataset.screGene);
      selectPublishedTab('links');
      $('results-tab-links').focus({ preventScroll: true });
    });
    $('export-scres').addEventListener('click', () => {
      if (!filteredScres.length) return;
      const header = (results.screColumns || ['peak', 'domain', 'foldChange', 'pvalue']).concat(['matchedGenes']);
      const rows = filteredScres.map((row) => row.concat([(peakGenes.get(String(row[0])) || []).join(';')]));
      downloadCsv([header].concat(rows), 'P22_filtered_published_sCREs.csv');
      toast(number(filteredScres.length) + ' filtered sCRE records exported.');
    });
    selectPublishedTab('scre');
    renderScres();

    function renderLinks() {
      const start = page * pageSize;
      const visible = currentLinks.slice(start, start + pageSize);
      $('links-table').innerHTML = visible.length ? visible.map((row, i) => '<tr data-link-index="' + (start + i) + '"' + (String(row[1]) === selectedPeak ? ' class="selected"' : '') + '><td><button class="peak-button" type="button">' + escapeHtml(row[1]) + '</button></td><td class="numeric"' + (!isFiniteValue(row[2]) ? ' title="non-finite source value"' : '') + '>' + sourceScore(row[2]) + '</td><td class="numeric">' + pvalue(row[3]) + '</td><td class="row-arrow">↗</td></tr>').join('') : '<tr><td colspan="4" class="empty-cell">No published links found for this gene.</td></tr>';
      $('links-page-info').textContent = currentLinks.length ? (start + 1) + '–' + Math.min(start + pageSize, currentLinks.length) + ' of ' + number(currentLinks.length) + ' links' : '0 links';
      $('links-prev').disabled = page === 0;
      $('links-next').disabled = start + pageSize >= currentLinks.length;
    }

    function clearSpecificity() {
      selectedPeak = null;
      const el = $('specificity-content');
      el.className = 'specificity-empty';
      el.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 32h26M10 26V14m10 12V7m10 19V18"/><circle cx="10" cy="14" r="2"/><circle cx="20" cy="7" r="2"/><circle cx="30" cy="18" r="2"/></svg><p>Select an enhancer to inspect its<br>published sCRE domain entries.</p>';
    }

    function showSpecificity(peak) {
      selectedPeak = String(peak);
      const rows = (screIndex.get(selectedPeak) || []).slice().sort((a, b) => Number(b[2]) - Number(a[2]));
      const el = $('specificity-content');
      el.className = '';
      el.innerHTML = '<div class="specificity-peak">' + escapeHtml(selectedPeak) + '</div>' + (rows.length ? '<div class="table-scroll"><table class="results-table specificity-table"><thead><tr><th>Paper domain</th><th class="numeric">Fold change</th><th class="numeric">P value</th></tr></thead><tbody>' + rows.map((row) => '<tr><td>' + escapeHtml(row[1]) + '</td><td class="numeric">' + (isFiniteValue(row[2]) ? row[2].toFixed(3) : escapeHtml(row[2])) + '</td><td class="numeric">' + pvalue(row[3]) + '</td></tr>').join('') + '</tbody></table></div><p class="specificity-count">' + rows.length + ' published domain ' + (rows.length === 1 ? 'entry' : 'entries') + '</p>' : '<div class="specificity-empty"><p>This peak has no matching entry<br>in the published sCRE table.</p></div>');
      renderLinks();
    }

    function chooseGene(query) {
      const trimmed = String(query || '').trim();
      activeGene = geneIndex.has(trimmed) ? trimmed : (canonicalGenes.get(trimmed.toLowerCase()) || trimmed);
      currentLinks = (geneIndex.get(activeGene) || []).slice().sort((a, b) => {
        const aFinite = isFiniteValue(a[2]); const bFinite = isFiniteValue(b[2]);
        if (aFinite && bFinite) return b[2] - a[2];
        if (aFinite) return -1;
        if (bFinite) return 1;
        return 0;
      });
      page = 0;
      $('gene-search').value = activeGene;
      $('active-gene').textContent = activeGene || '—';
      $('links-description').textContent = currentLinks.length ? number(currentLinks.length) + ' associations' : (trimmed ? 'No exact gene match in the published table' : 'Enter a gene name to explore associations');
      $('download-gene').disabled = !currentLinks.length;
      clearSpecificity();
      renderLinks();
    }

    $('gene-search-form').addEventListener('submit', (event) => { event.preventDefault(); chooseGene($('gene-search').value); });
    $('open-regulatory-gene').addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('esdb:regulatory-gene', { detail: { dataset: 'p22', gene: activeGene || $('gene-search').value } }));
      window.location.hash = 'spatial';
    });
    $('gene-search').addEventListener('change', () => {
      const query = $('gene-search').value.trim();
      if (geneIndex.has(query) || canonicalGenes.has(query.toLowerCase())) chooseGene(query);
    });
    $('links-table').addEventListener('click', (event) => {
      const row = event.target.closest('[data-link-index]');
      if (!row) return;
      const link = currentLinks[Number(row.dataset.linkIndex)];
      if (link) showSpecificity(link[1]);
    });
    $('links-prev').addEventListener('click', () => { if (page > 0) { page--; renderLinks(); } });
    $('links-next').addEventListener('click', () => { if ((page + 1) * pageSize < currentLinks.length) { page++; renderLinks(); } });
    $('download-gene').addEventListener('click', () => {
      if (!currentLinks.length) return;
      downloadCsv([results.linkColumns || ['gene', 'peak', 'sourceCorrelation', 'pvalue']].concat(currentLinks), 'P22_' + activeGene.replace(/[^A-Za-z0-9_.-]/g, '_') + '_published_links.csv');
      toast(activeGene + ' published links exported.');
    });
    chooseGene(canonicalGenes.get('nrn1') || genes[0] || '');
  }
})();
