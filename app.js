(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sections = window.ESDB_REGULATORY.datasets;
  const byId = new Map(sections.map(s => [s.id, s]));
  const collections = new Map(sections.map(s => [s.collectionId, s.collectionLabel]));
  const count = number => number.toLocaleString('en-US');
  const sumSpots = sections.reduce((sum, s) => sum + s.spotCount, 0);
  const normalize = value => value.trim().toLowerCase();
  const summary = count(collections.size) + ' datasets · ' + count(sections.length) + ' sections · ' + count(sumSpots) + ' spots';
  const words = new Map(sections.map(s => [s, normalize([s.sampleId, s.sectionLabel, s.collectionLabel, s.title, s.sampleLabel, s.genome, s.species].join(' '))]));
  const select = (id, pairs) => $(id).replaceChildren(...pairs.map(([value,label]) => new Option(label,value)));
  const sectionUrl = (s,gene='') => '#spatial/' + encodeURIComponent(s.id) + (gene ? '?' + new URLSearchParams({gene}) : '');
  function current() {
    const [route, params=''] = location.hash.slice(1).split('?');
    const [page, id=''] = route.split('/');
    return {page:page || 'home', id:decodeURIComponent(id), params:new URLSearchParams(params)};
  }
  function showRows(id, records, gene='') {
    const rows = records.map(s => {
      const tr = document.createElement('tr');
      const link = document.createElement('a');
      link.href = sectionUrl(s,gene);
      link.textContent = s.sectionLabel;
      for (const value of [s.collectionLabel, link, s.species, count(s.spotCount), s.geneSignal + ' / ' + s.peakSignal]) {
        const cell = tr.insertCell();
        cell.append(value);
      }
      const genome = document.createElement('small');
      genome.textContent = s.genome;
      tr.cells[2].append(genome);
      return tr;
    });
    $(id).replaceChildren(...rows);
  }
  function renderBrowse() {
    const query = normalize($('completed-dataset-search').value);
    const technology = $('completed-technology').value;
    const species = $('completed-species').value;
    const found = sections.filter(s => words.get(s).includes(query) && (!species || species === s.species) && (!technology || technology === s.title));
    showRows('completed-dataset-rows',found);
    $('browse-message').textContent = found.length ? count(found.length) + ' of ' + count(sections.length) + ' sections' : 'No matching sections.';
  }

  let indexPromise;
  function geneIndex() {
    if (!indexPromise) {
      indexPromise = fetch('data/section-genes.json').then(async response => {
        if (!response.ok) throw Error('Gene index unavailable');
        const {sections:ids, genes} = await response.json();
        const result = new Map();
        for (const [name, positions] of Object.entries(genes)) {
          const key = normalize(name);
          const entry = result.get(key) || {name, ids:new Set()};
          for (const i of positions) entry.ids.add(ids[i]);
          result.set(key, entry);
        }
        return result;
      }).catch(err => { indexPromise = undefined; throw err; });
    }
    return indexPromise;
  }
  async function suggestions(input, list, section) {
    const query = normalize(input.value);
    list.replaceChildren();
    if (query.length < 2) return;
    let genes;
    try { genes = await geneIndex(); } catch { return; }
    if (normalize(input.value) !== query || (section && section !== activeSection)) return;
    const options = [];
    for (const [key, gene] of genes) {
      if (key.startsWith(query) && (!section || gene.ids.has(section.id))) options.push(new Option(gene.name));
      if (options.length === 12) break;
    }
    list.replaceChildren(...options);
  }

  let searchRequest = 0;
  async function renderSearch(query) {
    const request = ++searchRequest;
    $('catalog-query').value = query;
    const key = normalize(query);
    const byName = sections.filter(s => words.get(s).includes(key));
    showRows('search-rows',byName);
    if (!key) {
      $('search-message').textContent = 'All ' + sections.length + ' sections';
      return;
    }
    $('search-message').textContent = 'Looking up sections and genes…';
    let gene;
    try { gene = (await geneIndex()).get(key); }
    catch {
      if (request === searchRequest) $('search-message').textContent = byName.length + ' section metadata matches. The gene index could not be loaded. Search again to retry.';
      return;
    }
    if (request !== searchRequest) return;
    const found = gene ? sections.filter(s => gene.ids.has(s.id) || byName.includes(s)) : byName;
    showRows('search-rows',found, gene ? query : '');
    $('search-message').textContent = gene
      ? query + ' is indexed in ' + gene.ids.size + ' of ' + sections.length + ' sections.'
      : found.length ? found.length + ' matching sections.' : 'No matching section or indexed gene symbol.';
  }

  let activeSection;
  let geneRequest = 0;
  async function checkGene(query, s) {
    const request = ++geneRequest;
    $('reg-gene').value = query;
    if (!query) {
      $('reg-status').textContent = count(s.geneCount) + ' searchable genes · ' + count(s.linkCount) + ' enhancer–gene links.';
      return;
    }
    $('reg-status').textContent = 'Looking up ' + query + '…';
    try {
      const entry = (await geneIndex()).get(normalize(query));
      if (request !== geneRequest) return;
      $('reg-status').textContent = entry?.ids.has(s.id)
        ? query + ' is in the gene index for ' + s.sectionLabel + '. The heatmap below summarizes the full section.'
        : query + ' is absent from the gene index for ' + s.sectionLabel + '.';
    } catch {
      if (request === geneRequest) $('reg-status').textContent = 'The gene index could not be loaded. Search again to retry.';
    }
  }
  function openSection(s, gene) {
    activeSection = s;
    $('reg-dataset').value = s.collectionId;
    select('reg-section', sections.filter(row => row.collectionId === s.collectionId).map(row => [row.id,row.sectionLabel]));
    $('reg-section').value = s.id;
    $('reg-dataset-summary').textContent = [s.sectionLabel,s.sampleId,s.species,s.genome,count(s.spotCount) + ' spots',s.geneSignal + ' / ' + s.peakSignal].join(' · ');
    $('heatmap-heading').textContent = s.sectionLabel + ' · module heatmap';
    const img = $('section-heatmap');
    img.alt = s.sectionLabel + ' · gene and CRE specificity across domains';
    img.src = 'data/section-heatmaps/' + encodeURIComponent(s.sectionId) + '.png';
    $('section-gene-options').replaceChildren();
    checkGene(gene,s);
  }
  const titles = {home:'Spatial epigenomics database', browse:'Browse datasets', search:'Search genes and tissue sections', spatial:'Spatial gene and enhancer activity', download:'Download', help:'Help'};
  function route() {
    const {page,id,params} = current();
    const aliases = {explorer:'spatial','published-results':'search'};
    const name = aliases[page] || (Object.prototype.hasOwnProperty.call(titles,page) ? page : 'home');
    document.querySelectorAll('[data-page]').forEach(el => { el.hidden = el.dataset.page !== name; });
    document.querySelectorAll('[data-route]').forEach(el => {
      const active = el.dataset.route === name;
      el.classList.toggle('active',active);
      if (active) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
    });
    document.title = 'eSpatial DB · ' + titles[name];
    if (name === 'search') renderSearch(params.get('q') || '');
    if (name === 'spatial') openSection(byId.get(id) || activeSection || sections[0],params.get('gene') || '');
    window.scrollTo(0,0);
  }
  select('reg-dataset',[...collections]);
  select('completed-technology',[['','All technologies'], ...[...new Set(sections.map(s=>s.title))].sort().map(t=>[t,t])]);
  $('completed-download-summary').textContent = summary;
  $('search-scope').textContent = summary + ' · ' + count(window.ESDB_REGULATORY.searchGeneCount) + ' distinct gene symbols (case-insensitive). Search by accession, dataset, section label, or gene.';
  for (const id of ['completed-dataset-search','completed-technology','completed-species']) $(id).addEventListener('input',renderBrowse);
  $('reg-dataset').addEventListener('change',e => { location.hash = sectionUrl(sections.find(s => s.collectionId === e.target.value)); });
  $('reg-section').addEventListener('change',e => { location.hash = sectionUrl(byId.get(e.target.value)); });
  $('catalog-query').addEventListener('input',e => suggestions(e.target,$('catalog-options')));
  $('reg-gene').addEventListener('input',e => suggestions(e.target,$('section-gene-options'),activeSection));
  $('catalog-search').addEventListener('submit',e => {
    e.preventDefault();
    const q = $('catalog-query').value.trim();
    const hash = q ? '#search?' + new URLSearchParams({q}) : '#search';
    if (location.hash === hash) renderSearch(q); else location.hash = hash;
  });
  $('reg-query-form').addEventListener('submit',e => {
    e.preventDefault();
    const gene = $('reg-gene').value.trim();
    const hash = sectionUrl(activeSection,gene);
    if (location.hash === hash) checkGene(gene,activeSection); else location.hash = hash;
  });
  const dialog = $('sources-dialog');
  for (const id of ['sources-open','footer-sources']) $(id).addEventListener('click',()=>dialog.showModal());
  $('sources-close').addEventListener('click',()=>dialog.close());
  window.addEventListener('hashchange',route);
  renderBrowse();
  route();
})();
