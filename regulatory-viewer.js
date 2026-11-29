(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const root = $('reg-workspace');
  const tissue = $('tissue-workspace');
  if (!root) return;
  const setGeneSuggestions = window.ESDBChoiceControls.geneInput($('reg-gene'));
  const catalog = window.ESDB_REGULATORY;
  const datasets = [...(catalog?.datasets || []), ...(window.ESDB_BUBBLE_DATASETS || []).map((dataset) => ({ ...dataset, id: dataset.id + '_domain_summary', payloadId: dataset.id }))];
  const p22 = datasets.find(d => d.id === 'p22');
  if (p22) p22.unavailableCres = new Set(p22.defaultPeakExclusions);
  const bubbles = window.ESDBDomainBubbles;
  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const countText = (value) => Number(value).toLocaleString('en-US');
  const valueText = (value) => typeof value === 'number' && Number.isFinite(value) ? (value === 0 ? '0' : Math.abs(value) < 0.001 ? value.toExponential(2) : Number(value.toPrecision(4)).toString()) : String(value == null ? '—' : typeof value === 'number' && !Number.isFinite(value) ? 'Missing' : value);
  const scriptLoads = new Map();
  const views = ['rna', 'atac'].map((kind) => ({ kind, canvas: $('reg-' + kind + '-canvas'), wrap: $('reg-' + kind + '-wrap'), context: $('reg-' + kind + '-canvas').getContext('2d'), width: 1, height: 1, ratio: 1 }));
  const state = {
    layer: 'counts', display: null, displayRequest: 0, loadingDisplay: false, dataset: null, geneRankings: null, geneMap: new Map(), canonicalGenes: new Map(), group: null, payload: null,
    enhancers: [], peakGroups: [], peakMarks: new Map(), sectionCres: [], previewPeaks: null, selectedPeaks: new Set(), selectedGroups: new Set(), hoverPeak: -1, hoverGroup: null, hoverSpot: -1,
    selectionEdited: false, rnaRaw: null, rna: null, atac: null, rnaMin: 0, rnaMax: 0, atacMin: 0, atacMax: 0,
    peakMask: null, groupMask: null, hoverPeakMask: null, hoverGroupMask: null,
    spotGrid: new Map(), coordinateSpots: new Map(), gridSize: 1, image: null, imageReady: false,
    camera: { x: 0, y: 0, baseScale: 1, zoom: 1, fitted: false }, bounds: null, drag: null, frame: null, request: 0
  };

  function setSpatialView(name) {
    document.querySelectorAll('[data-spatial-view]').forEach((button) => {
      const selected = button.dataset.spatialView === name;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    root.hidden = name !== 'regulatory';
    tissue.hidden = name !== 'tissue';
    if (name === 'regulatory') requestAnimationFrame(resize);
    else {
      renderTissue();
      window.dispatchEvent(new CustomEvent('esdb:routechange', { detail: { page: 'spatial' } }));
    }
  }

  let tissueSelection;

  function publishTissue(selection) {
    window.dispatchEvent(new CustomEvent('esdb:tissue-selection', { detail: selection }));
  }

  async function renderTissue() {
    if (tissue.hidden || !tissueSelection) return;
    const selection = tissueSelection;
    const { dataset, group, loading } = selection;
    if (!dataset.bubbleOnly || loading || selection.error) {
      publishTissue(selection);
      return;
    }
    const reference = preferredResult(selectionResults(dataset.collectionId, dataset.sectionId).filter((item) => !item.bubbleOnly));
    if (!reference) {
      publishTissue(selection);
      return;
    }
    if (!selection.geometry) {
      publishTissue({ dataset, loading: true });
      try {
        selection.geometry = reference.spots ? reference : { ...reference, ...await loadPacked(reference.dataPath) };
      } catch {
        if (tissueSelection === selection && !tissue.hidden) publishTissue({ dataset });
        return;
      }
    }
    if (tissueSelection !== selection || tissue.hidden) return;
    const geometry = selection.geometry;
    const geometryGroup = geometry.groups.find((item) => item.id === group?.id)
      || geometry.groups.find((item) => item.id === geometry.defaultGroup) || geometry.groups[0];
    publishTissue({ dataset: geometry, group: geometryGroup });
  }

  function selectTissue(dataset, group, loading = false, error = false) {
    tissueSelection = { dataset, group, loading, error };
    renderTissue();
  }

  $('tissue-open-activity').addEventListener('click', () => setSpatialView('regulatory'));
  document.querySelectorAll('[data-spatial-view]').forEach((button, index, buttons) => {
    button.addEventListener('click', () => setSpatialView(button.dataset.spatialView));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = buttons[(index + 1) % buttons.length];
      setSpatialView(next.dataset.spatialView);
      next.focus();
    });
  });
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href="#explorer"]');
    if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) setSpatialView('tissue');
  });
  window.addEventListener('hashchange', () => { if (window.location.hash === '#explorer') setSpatialView('tissue'); });
  if (window.location.hash === '#explorer') setSpatialView('tissue');

  function status(text, error) {
    $('reg-status').textContent = text;
    $('reg-status').classList.toggle('is-error', !!error);
    $('reg-status').hidden = !error && !text.startsWith('Loading');
  }

  function empty(kind, title, detail, subtle) {
    const element = $('reg-' + kind + '-empty');
    element.hidden = !title;
    element.classList.toggle('is-unselected', !!subtle || !!(title && state.dataset));
    if (title) element.innerHTML = '<strong>' + escapeHtml(title) + '</strong><span>' + escapeHtml(detail || '') + '</span>';
  }

  function compactPath(path) {
    return 'data/compact-20261119/' + path.slice('data/'.length);
  }

  function loadPacked(path, version) {
    if (scriptLoads.has(path)) return scriptLoads.get(path);
    const pending = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = version ? path + '?v=' + version : path;
      script.async = true;
      script.onload = async () => {
        script.remove();
        const encoded = window.ESDB_PACKED?.[path];
        if (!encoded) {
          reject(new Error('The local data chunk is unavailable.'));
          return;
        }
        delete window.ESDB_PACKED[path];
        try {
          const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
          const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
          resolve(JSON.parse(await new Response(stream).text()));
        } catch (error) {
          reject(error);
        }
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('The local data chunk could not be loaded.'));
      };
      document.head.appendChild(script);
    }).finally(() => scriptLoads.delete(path));
    scriptLoads.set(path, pending);
    return pending;
  }

  function dense(sparse, length) {
    const values = new Float64Array(length);
    for (let i = 0; i < sparse.length; i += 2) values[sparse[i]] = sparse[i + 1];
    return values;
  }

  function normalize(raw, totalField, logarithm) {
    const values = new Float64Array(raw.length);
    state.dataset.spots.forEach((spot, index) => {
      const total = Number(spot[totalField]);
      const value = total > 0 ? raw[index] / total * 10000 : 0;
      values[index] = logarithm ? Math.log1p(value) : value;
    });
    return values;
  }

  function maximum(values) {
    let max = 0;
    values.forEach((value) => { if (value > max) max = value; });
    return max;
  }

  const layerLabels = {counts: 'Original counts', input: 'DCA input · RNA / TF-IDF', dca: 'DCA', denoised: 'Denoised'};

  function activePeaks() {
    return state.sectionPeak ? [state.sectionPeak] : Array.from(state.selectedPeaks, index => state.enhancers[index]);
  }

  function peakSignal(entry) {
    if (state.layer === 'denoised') return entry.values;
    if (state.layer === 'counts') return entry.normalized;
    return state.layer === 'dca' ? entry.displayDca : entry.displayInput;
  }

  function chooseSectionPeak(entry) {
    state.selectedPeaks.clear();
    state.sectionPeak = null;
    if (entry?.index != null) state.selectedPeaks.add(entry.index);
    else if (entry) state.sectionPeak = entry;
  }

  function creById(id) {
    return state.enhancers.find(e => e.source.id === id) || state.sectionCres.find(e => e.source.id === id);
  }

  function syncCreMenu() {
    if (!state.sectionCres.length) return;
    const selected = activePeaks(), select = $('reg-section-cre');
    select.value = selected.length === 1 ? selected[0].source.id : '';
    window.ESDBChoiceControls.refresh(select);
  }

  function updateCreGroups() {
    const {dataset, group, enhancers, sectionCres} = state;
    state.peakMarks = bubbles.annotations(group, [...sectionCres, ...enhancers].map(e => e.source), dataset.unitMetadata);
    const entries = enhancers.slice().sort((a, b) => entryScore(b) - entryScore(a)
      || a.source.id.localeCompare(b.source.id, 'en', {numeric: true}));
    state.peakGroups = bubbles.groupPeaks(entries, state.peakMarks, e => e.source.id);
    $('reg-section-cre-field').hidden = !sectionCres.length;
    if (!sectionCres.length) return;
    const options = document.createDocumentFragment();
    options.append(new Option('Linked CREs', ''));
    const ids = new Set([...entries, ...sectionCres].map(entry => entry.source.id));
    for (const id of ids) options.append(new Option(id, id));
    $('reg-section-cre').replaceChildren(options);
  }

  function updateSignalOptions() {
    const layers = state.dataset.denoisedPath ? ['counts', 'denoised'] :
      state.dataset.display ? ['counts', 'input', 'dca'] : ['counts'];
    if (!layers.includes(state.layer)) state.layer = 'counts';
    const select = $('reg-value-layer');
    select.replaceChildren(...layers.map(key => new Option(layerLabels[key], key)));
    select.value = state.layer;
    select.disabled = layers.length === 1;
    window.ESDBChoiceControls.refresh(select);
  }

  function clearPeakPreview() {
    state.previewPeaks = null;
    state.hoverPeak = -1;
    state.hoverPeakMask = null;
    $('reg-enhancer-list').querySelectorAll('.is-preview').forEach(row => row.classList.remove('is-preview'));
    hideTooltips();
  }

  function renderBubbles() {
    if (!state.payload) return;
    if (state.layer === 'denoised' && !state.authorSignals) { bubbles.clear(); return; }
    const {dataset, group, payload, peakMarks, peakGroups} = state;
    const enhancers = peakGroups.flatMap(g => g.rows.map(e => e.source));
    const fits = state.layer === 'denoised' ? state.authorSignals : null;
    bubbles.fromSpots(dataset, group, {...payload, enhancers}, peakMarks, fits);
  }

  function entryScore(entry) {
    const scores = (entry.source.domainScores || {})[state.group.id] || {};
    const values = Object.values(scores).filter((value) => typeof value === 'number' && Number.isFinite(value));
    return values.length ? Math.max(...values) : -Infinity;
  }

  function selectDefaultPeak() {
    const rows = state.peakGroups[0]?.rows || [];
    const available = rows.find(e => !state.dataset.unavailableCres?.has(e.source.id));
    chooseSectionPeak(available || rows[0]);
  }

  function peakChoice(entry) {
    const {source, index} = entry;
    const groupScores = Object.entries(source.domainScores?.[state.group.id] || {})
      .filter(([,v]) => Number.isFinite(v)).sort((a, b) => b[1] - a[1]);
    const domain = groupScores[0]?.[0];
    const number = domain?.match(/^[DC]?(\d+)$/)?.[1];
    const tags = [number != null ? 'D' + number : '', state.peakMarks.get(source.id)?.numberedUnit].filter(Boolean);
    const meta = tags.length ? '<span class="rv-choice-meta">' + escapeHtml(tags.join(' · ')) + '</span>' : '';
    return '<label class="rv-choice" data-reg-peak="' + index + '"><input type="checkbox" value="' + index
      + '"><span class="rv-choice-body"><span class="rv-choice-title">' + escapeHtml(source.id)
      + '</span>' + meta + '</span></label>';
  }

  function renderEnhancers() {
    const entries = state.peakGroups.flatMap(group => group.rows);
    $('reg-enhancer-count').textContent = countText(entries.length);
    $('reg-enhancer-list').innerHTML = entries.length ? entries.map(peakChoice).join('')
      : '<p class="rv-list-empty">No linked enhancers are available for this gene.</p>';
    $('reg-select-enhancers').disabled = !entries.length;
    updatePeakControls();
  }

  function updatePeakControls() {
    $('reg-clear-enhancers').disabled = !activePeaks().length;
    for (const row of $('reg-enhancer-list').querySelectorAll('[data-reg-peak]')) {
      const checked = state.selectedPeaks.has(Number(row.dataset.regPeak));
      row.classList.toggle('is-selected', checked);
      row.querySelector('input').checked = checked;
    }
    syncCreMenu();
  }

  function renderGroups() {
    const counts = new Map();
    state.dataset.spots.forEach((spot) => {
      const label = spot.groups && spot.groups[state.group.id];
      if (label != null && label !== '') counts.set(String(label), (counts.get(String(label)) || 0) + 1);
    });
    const labels = Array.from(new Set((state.group.domains || []).map(String).concat(Array.from(counts.keys()))));
    $('reg-group-heading').textContent = state.group.label;
    $('reg-group-count').textContent = countText(labels.length);
    $('reg-domain-list').innerHTML = labels.map((label) => '<label class="rv-choice rv-domain-choice' + (state.selectedGroups.has(label) ? ' is-selected' : '') + '" data-reg-domain="' + escapeHtml(label) + '"><input type="checkbox" value="' + escapeHtml(label) + '"' + (state.selectedGroups.has(label) ? ' checked' : '') + '><span class="rv-choice-body"><span class="rv-choice-title">' + escapeHtml(label) + '</span><span class="rv-choice-meta">' + countText(counts.get(label) || 0) + ' spots</span></span></label>').join('');
    updateGroupControls();
  }

  function updateGroupControls() {
    document.querySelectorAll('[data-reg-domain]').forEach((row) => {
      const selected = state.selectedGroups.has(row.dataset.regDomain);
      row.classList.toggle('is-selected', selected);
      row.querySelector('input').checked = selected;
    });
    $('reg-filter-groups').disabled = !state.selectedGroups.size;
    if (!state.selectedGroups.size) $('reg-filter-groups').checked = false;
    $('reg-clear-highlights').disabled = !state.selectedGroups.size;
  }

  function updateGroupMasks() {
    const length = state.dataset.spots.length;
    state.groupMask = new Uint8Array(length);
    state.hoverGroupMask = new Uint8Array(length);
    state.dataset.spots.forEach((spot, index) => {
      const label = spot.groups && spot.groups[state.group.id];
      if (state.selectedGroups.has(String(label))) state.groupMask[index] = 1;
      if (state.hoverGroup != null && String(label) === state.hoverGroup) state.hoverGroupMask[index] = 1;
    });
    scheduleDraw();
  }

  let pointedPeakRow = null;
  function updatePeakPreview(event, leave = false) {
    const row = event.target.closest('[data-reg-peak]');
    if (!row || row.contains(event.relatedTarget)) return;
    if (event.type === 'pointermove') {
      if (row === pointedPeakRow) return;
      pointedPeakRow = row;
    } else if (event.type === 'pointerout') {
      pointedPeakRow = null;
    }
    const index = leave ? -1 : Number(row.dataset.regPeak);
    state.hoverPeak = index;
    state.previewPeaks = leave ? null : [state.enhancers[index]];
    state.hoverPeakMask = state.layer === 'denoised' || index < 0 ? null : state.enhancers[index].mask;
    row.classList.toggle('is-preview', !leave);
    if (state.layer === 'denoised' && state.payload) updateActivity();
    else scheduleDraw();
  }

  function decodeDisplay(encoded) {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    return new Float32Array(bytes.buffer);
  }

  async function applyDisplayLayer() {
    const payload = state.payload;
    if (!payload) return;
    const request = ++state.displayRequest;
    const group = state.group.id;
    const layer = state.layer;
    state.loadingDisplay = true;
    $('reg-export-values').disabled = true;
    state.display = null;
    try {
      if (layer === 'denoised' && !state.authorSignals) {
        status('Loading ' + payload.gene + ' · Denoised');
        state.rna = null;
        state.atac = null;
        empty('rna', 'Loading denoised RNA');
        empty('atac', 'Loading denoised CREs');
        scheduleDraw();
        const signals = await window.ESDBP22.geneSignals(state.dataset, payload.gene, loadPacked, decodeDisplay);
        if (request !== state.displayRequest || payload !== state.payload) return;
        state.authorSignals = signals;
        for (const peak of state.enhancers) peak.values = signals.cres.get(peak.source.id)?.values;
      }
      if (layer === 'input' || layer === 'dca') {
        const key = state.dataset.id + ':' + group + ':' + payload.gene;
        status('Loading ' + payload.gene + ' · ' + (layer === 'dca' ? 'DCA' : 'DCA input'));
        const path = compactPath(state.dataset.display.paths[group][payload.gene]);
        const inputPath = path.replace(/\/[^/]+\/([^/]+)$/, '/input/$1');
        const [display, inputs] = await Promise.all([loadPacked(path), loadPacked(inputPath)]);
        if (request !== state.displayRequest || payload !== state.payload) return;
        const source = display[key];
        if (!source || !inputs[payload.gene]) throw new Error('Display values are unavailable for this gene and grouping.');
        state.display = {groupNames: source.groupNames, rnaFittedGroups: source.rnaFittedGroups};
        state.rnaDca = decodeDisplay(source.rna);
        state.enhancers.forEach((entry) => {
          const peak = entry.source.id;
          entry.displayInput = decodeDisplay(inputs[payload.gene][peak]);
          entry.displayDca = decodeDisplay(source.enhancers[peak].dca);
          entry.fittedGroups = source.enhancers[peak].fittedGroups;
        });
      }
      if (request !== state.displayRequest || payload !== state.payload) return;
      const nb = layer === 'denoised';
      const original = nb ? null : normalize(state.rnaRaw, 'rnaTotal', true);
      state.rna = nb ? state.authorSignals.rna.get(payload.gene) || null : layer === 'dca' ? state.rnaDca : original;
      state.rnaMin = 0;
      state.rnaMax = state.rna ? maximum(state.rna) : 0;
      if (nb && state.rna) [state.rnaMin, state.rnaMax] = window.ESDBP22.colorRange(state.rna);
      if (state.display) state.rnaMax = Math.max(state.rnaMax, maximum(original), maximum(state.rnaDca));
      const signal = state.dataset.geneSignal || 'RNA';
      $('reg-rna-subtitle').textContent = nb ? 'Denoised RNA' : signal === 'gene activity' ? 'ATAC-derived gene activity' : layer === 'dca' ? 'DCA RNA · log1p per 10k DCA library' : 'Measured RNA · log1p counts per 10k';
      $('reg-rna-scale-label').textContent = nb ? 'RNA mean (P10–P99)' : layer === 'dca' ? 'log1p DCA RNA per 10k' : 'log1p counts per 10k';
      $('reg-rna-scale-min').textContent = state.rna ? valueText(state.rnaMin) : '—';
      $('reg-rna-scale-max').textContent = state.rna ? valueText(state.rnaMax) : '—';
      $('reg-rna-detected').textContent = nb ? '' : countText(state.rnaRaw.reduce((sum,v) => sum + Number(v > 0), 0)) + ' detected overall';
      empty('rna', state.rna ? '' : 'No archived denoised RNA');
      if (nb) renderBubbles();
      state.loadingDisplay = false;
      $('reg-export-values').disabled = false;
      updateActivity();
      const missing = layer === 'dca' ? Array.from(state.rna).filter((value) => !Number.isFinite(value)).length : 0;
      status(payload.gene + ' · ' + countText(state.dataset.spots.length) + ' aligned spots · ' + countText(state.enhancers.length) + ' associated enhancers · ' + layerLabels[layer] + (missing ? ' · ' + missing + ' spot missing DCA (gray ×)' : ''));
    } catch (error) {
      if (request !== state.displayRequest) return;
      state.rna = null; state.atac = null; state.loadingDisplay = false;
      status(error.message, true); scheduleDraw();
    }
  }

  function denoisedAt(peaks, index) {
    let sum = 0, count = 0;
    for (const peak of peaks) {
      const value = peak.values?.[index];
      if (Number.isFinite(value)) { sum += value; count++; }
    }
    return {mean: count ? sum / count : NaN, count};
  }

  function exportValues() {
    if (!state.payload || state.loadingDisplay) return;
    const selected = activePeaks();
    const nb = state.layer === 'denoised';
    const common = ['barcode','x','y','grouping','domain','gene','gene_signal','peak_signal','layer'];
    const fields = nb
      ? [...common,'gene_display','gene_display_unit','selected_peak_display','peak_display_unit','selected_cre_count','denoised_cre_count','section_cre','section_cre_linked_gene', ...selected.flatMap(e => [e.source.id + ':display', e.source.id + ':denoised_available'])]
      : [...common,'gene_raw_count','gene_display','gene_DCA_fitted','selected_peak_display', ...selected.flatMap(e => [e.source.id + ':display',e.source.id + ':DCA_fitted'])];
    const records = state.dataset.spots.map((spot, i) => {
      const row = [spot.id, spot.x, spot.y, state.group.id, spot.groups[state.group.id], state.payload.gene,
        state.dataset.geneSignal || 'RNA', state.dataset.peakSignal || 'ATAC', state.layer];
      if (nb) {
        const {mean, count} = denoisedAt(selected, i);
        return row.concat(state.rna?.[i], state.rna ? 'RNA NB mean' : '', count ? mean : null, count ? 'ATAC TF-IDF NB mean' : '',
          selected.length, count, state.sectionPeak?.source.id, state.sectionPeak?.source.linkedGene,
          selected.flatMap(e => [e.values?.[i], Number(Number.isFinite(e.values?.[i]))]));
      }
      const gi = state.display ? state.display.groupNames.indexOf(spot.groups[state.group.id]) : -1;
      row.push(state.rnaRaw[i],state.rna?.[i],gi < 0 ? '' : state.display.rnaFittedGroups[gi],state.atac?.[i]);
      for (const entry of selected) {
        const value = peakSignal(entry)[i];
        row.push(state.layer === 'counts' ? Math.log1p(value) : value, gi < 0 ? '' : entry.fittedGroups[gi]);
      }
      return row;
    });
    const quote = v => '"' + String(v == null ? '' : typeof v === 'number' && !Number.isFinite(v) ? 'NA' : v).replace(/"/g, '""') + '"';
    const blob = new Blob(['\ufeff' + [fields,...records].map(row => row.map(quote).join(',')).join('\n')], {type:'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = [state.dataset.id,state.payload.gene,state.group.id,state.layer].join('_') + '.csv';
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function updateActivity() {
    if (state.loadingDisplay) return;
    const nb = state.layer === 'denoised';
    const selection = (nb && state.previewPeaks) || activePeaks();
    const selected = nb ? selection.filter(e => e.values) : selection;
    const count = selected.length;
    const length = state.dataset.spots.length;
    state.peakMask = nb ? null : new Uint8Array(length);
    state.atacMin = 0;
    if (count) {
      const values = new Float64Array(length);
      if (nb) {
        for (let i = 0; i < length; i++) values[i] = denoisedAt(selected, i).mean;
      } else {
        selected.forEach(entry => {
          const signal = peakSignal(entry);
          for (let i = 0; i < length; i++) {
            values[i] += signal[i];
            if (entry.raw[i] > 0) state.peakMask[i] = 1;
          }
        });
        for (let i = 0; i < length; i++) {
          values[i] = state.layer === 'counts' ? Math.log1p(values[i] / count) : values[i] / count;
        }
      }
      state.atac = values;
      state.atacMax = maximum(values);
      if (nb) [state.atacMin, state.atacMax] = window.ESDBP22.colorRange(values);
      if (state.display) {
        const other = new Float64Array(length);
        selected.forEach(entry => {
          const v = state.layer === 'dca' ? entry.displayInput : entry.displayDca;
          other.forEach((_, j) => { other[j] += v[j] / count; });
        });
        state.atacMax = Math.max(state.atacMax, maximum(other));
      }
      const coverage = count < selection.length ? ' · ' + count + ' of ' + selection.length + ' CREs with signal' : '';
      $('reg-atac-subtitle').textContent = nb ? 'Denoised CRE accessibility' + coverage
        : state.layer !== 'counts' ? (state.layer === 'dca' ? 'DCA TF-IDF mean' : 'Input TF-IDF') + (count > 1 ? ' · mean of selected peaks' : '')
        : count === 1 ? 'Normalized ' + (state.dataset.peakSignal === 'H3K27ac' ? 'H3K27ac signal' : 'accessibility') : 'Mean counts per 10k, then log1p';
      $('reg-atac-detected').textContent = nb ? '' : countText(state.peakMask.reduce((sum, item) => sum + item, 0)) + ' detected overall';
    } else {
      state.atac = null;
      state.atacMax = 0;
      $('reg-atac-subtitle').textContent = nb ? '' : 'No enhancer selected · spot layout';
      $('reg-atac-detected').textContent = '';
    }
    const cre = state.dataset.id === 'p22';
    $('reg-atac-title').textContent = selection.length === 1 ? (cre ? 'CRE · ' : '') + selection[0].source.id
      : selection.length ? 'Mean activity · ' + selection.length + (cre ? ' CREs' : ' enhancers') : cre ? 'CRE activity' : 'Enhancer activity';
    empty('atac', nb && !count ? (selection.length ? 'No archived denoised CRE signal' : 'No CRE selected') : '');
    document.querySelector('.rv-scale-atac').style.background = count ? '' : '#c6d2de';
    $('reg-atac-scale-min').textContent = nb && !count ? '—' : valueText(state.atacMin);
    $('reg-atac-scale-max').textContent = state.atac ? valueText(state.atacMax) : nb ? '—' : '0';
    $('reg-atac-scale-label').textContent = nb ? 'TF-IDF mean (P10–P99)' : state.layer !== 'counts' ? (state.layer === 'dca' ? 'DCA mean · TF-IDF units' : 'Input TF-IDF') : count > 1 ? 'log1p mean counts per 10k' : 'log1p counts per 10k';
    if (nb) $('reg-export-values').disabled = !state.rna && !activePeaks().some(e => e.values);
    scheduleDraw();
  }

  function clearGene() {
    bubbles.clear();
    ++state.displayRequest; state.display = null; state.loadingDisplay = false;
    $('reg-export-values').disabled = true;
    state.payload = null;
    state.authorSignals = null;
    state.sectionCres = [];
    state.peakGroups = [];
    state.peakMarks.clear();
    state.previewPeaks = null;
    state.sectionPeak = null;
    $('reg-section-cre-field').hidden = true;
    hideTooltips();
    state.rnaRaw = null;
    state.rnaDca = null;
    state.rna = null;
    state.atac = null;
    state.enhancers = [];
    state.selectedPeaks.clear();
    state.hoverPeak = -1;
    state.hoverPeakMask = null;
    state.peakMask = null;
    $('reg-rna-detected').textContent = '';
    $('reg-atac-detected').textContent = '';
    $('reg-rna-scale-max').textContent = '—';
    $('reg-atac-scale-max').textContent = '—';
    $('reg-rna-title').textContent = 'Gene expression';
    $('reg-atac-title').textContent = 'Enhancer activity';
    $('reg-rna-subtitle').textContent = 'Select a gene';
    $('reg-atac-subtitle').textContent = 'Select an enhancer';
    renderEnhancers();
    scheduleDraw();
  }

  async function summaryPatternPayload(dataset, symbol) {
    const main = datasets.find(item => item.id === dataset.payloadId);
    if (!main) return null;
    const source = main.genes ? main : await loadPacked(main.dataPath);
    const gene = source.genes.find(item => item.symbol === symbol);
    if (!gene) return null;
    const values = await loadPacked(gene.packed ? gene.path : compactPath(gene.path));
    return values[main.id + ':' + symbol];
  }

  async function chooseGene(query) {
    const requested = String(query || '').trim();
    const symbol = state.geneMap.has(requested) ? requested : state.canonicalGenes.get(requested.toLowerCase());
    const request = ++state.request;
    clearGene();
    if (!symbol) {
      status('No aligned activity data for “' + requested + '” in ' + state.dataset.title + '. Choose a gene from the suggestions.', true);
      empty('rna', 'Gene unavailable', 'Choose a gene included in this dataset.');
      empty('atac', 'Gene unavailable', 'Associated peaks are loaded with an available gene.');
      return;
    }
    const dataset = state.dataset;
    const gene = state.geneMap.get(symbol);
    $('reg-gene').value = symbol;
    status('Loading ' + symbol + ' · ' + dataset.title);
    empty('rna', 'Loading ' + symbol, 'Reading the local gene signal data.');
    empty('atac', 'Loading associated peaks', 'Reading the local ATAC activity data.');
    try {
      const key = (dataset.payloadId || dataset.id) + ':' + symbol;
      const values = await loadPacked(gene.packed ? gene.path : compactPath(gene.path));
      if (request !== state.request) return;
      if (dataset.bubbleOnly) {
        const rows = values[key];
        if (!rows) throw new Error('Domain summaries are unavailable for this gene.');
        const patternPayload = await summaryPatternPayload(dataset, symbol).catch(() => null);
        if (request !== state.request) return;
        bubbles.fromSummary(dataset, state.group, symbol, rows, patternPayload, dataset.unitMetadata);
        status(symbol + ' · ' + (rows.length - 1) + ' linked CREs');
        return;
      }
      const saved = values[key];
      if (!saved) throw new Error('This gene was not found in its local activity file.');
      const payload = saved;
      if (dataset.unitPath) {
        for (const peak of payload.enhancers) {
          const scores = peak.domainScores?.author;
          if (scores) peak.domainScores.author = Object.fromEntries(Object.entries(scores).map(([d,v]) => [d.replace(/^C/, 'D'), v]));
        }
      }
      state.payload = payload;
      const length = dataset.spots.length;
      state.rnaRaw = dense(payload.rna, length);
      function peakEntry(source, index) {
        const raw = dense(source.counts, length);
        return {source, index, raw, normalized: normalize(raw, 'atacTotal', false),
          mask: Uint8Array.from(raw, value => value > 0 ? 1 : 0), values: source.values};
      }
      state.enhancers = payload.enhancers.map(peakEntry);
      state.sectionCres = (dataset.sectionSignals || []).map(region => peakEntry(region));
      state.selectionEdited = false;
      updateSignalOptions();
      updateCreGroups();
      selectDefaultPeak();
      $('reg-rna-title').textContent = payload.gene;
      renderEnhancers();
      renderBubbles();
      await applyDisplayLayer();
    } catch (error) {
      if (request !== state.request) return;
      status(error.message + ' Open the complete data folder and try again.', true);
      empty('rna', 'Activity data unavailable', 'The local gene file could not be loaded.');
      empty('atac', 'Activity data unavailable', 'The local gene file could not be loaded.');
    }
  }

  function prepareGeometry() {
    const dataset = state.dataset;
    const spots = dataset.spots;
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    spots.forEach((spot) => { minX = Math.min(minX, spot.x); minY = Math.min(minY, spot.y); maxX = Math.max(maxX, spot.x); maxY = Math.max(maxY, spot.y); });
    const diameter = dataset.spotDiameter;
    state.bounds = dataset.image ? { minX: 0, minY: 0, maxX: dataset.image.width, maxY: dataset.image.height } : { minX: minX - diameter, minY: minY - diameter, maxX: maxX + diameter, maxY: maxY + diameter };
    state.gridSize = diameter * 3;
    state.spotGrid = new Map();
    state.coordinateSpots = new Map();
    spots.forEach((spot, index) => {
      const key = Math.floor(spot.x / state.gridSize) + ',' + Math.floor(spot.y / state.gridSize);
      if (!state.spotGrid.has(key)) state.spotGrid.set(key, []);
      state.spotGrid.get(key).push(index);
      const location = spot.x + ',' + spot.y;
      if (!state.coordinateSpots.has(location)) state.coordinateSpots.set(location, []);
      state.coordinateSpots.get(location).push(index);
    });
    state.camera.fitted = false;
  }

  function geneNotation(symbol) {
    if (/Rik$/i.test(symbol)) return 'RIKEN symbol';
    if (/^Gm\d+$/i.test(symbol)) return 'Gm symbol';
    if (/^(?:[A-Z]{2}\d{5,}(?:\.\d+)?|RP\d+-)/.test(symbol)) return 'Clone-style symbol';
    return '';
  }

  function geneExamples(dataset) {
    const examples = {
      p22: ['Nrn1', 'Sox10', 'Gad1', 'Slc17a7', 'Mbp', 'Aqp4'],
      melanoma: ['MITF', 'SOX10', 'DNMT3A', 'CD3D', 'MLANA', 'PMEL'],
      misar: ['Sox2', 'Pax6', 'Eomes', 'Neurod1', 'Tbr1', 'Gad1'],
      p21: ['Khdrbs3', 'Pde10a', 'Dgkg', 'Mobp', 'Fgfr3', 'Gad1'],
      p21_nonoverlap: ['Khdrbs3', 'Pde10a', 'Dgkg', 'Mobp', 'Fgfr3', 'Gad1']
    };
    return [...new Set([dataset.defaultGene, ...(dataset.examples || examples[dataset.id] || [])])].filter((symbol) => state.geneMap.has(symbol)).slice(0, 6);
  }

  function updateGeneOrder() {
    const dataset = state.dataset;
    const ranking = state.geneRankings[state.group.id];
    const ranked = ranking?.genes || [];
    const examples = ranking ? ranked.slice(0, 6) : geneExamples(dataset);
    const order = ranked.length ? ranked : examples;
    const priority = new Map(order.map((symbol, index) => [symbol, index]));
    const rank = (symbol) => priority.get(symbol) ?? (order.length + (geneNotation(symbol) ? 1 : 0));
    const genes = dataset.genes.map(item => item.symbol);
    genes.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'en'));
    setGeneSuggestions(genes, geneNotation);
    const label = ranked.length
      ? (ranking.mode === 'specificity' ? 'Top spatial specificity' : 'Top spatial patterns')
      : 'Example genes';
    $('reg-gene-examples').innerHTML = examples.length ? '<span>' + label + '</span>' + examples.map((symbol) =>
      '<button type="button" data-gene-example="' + escapeHtml(symbol) + '">' + escapeHtml(symbol) + '</button>'
    ).join('') : '';
    return examples[0];
  }

  function preferredResult(items) {
    return items.find((item) => !item.isAlternative && !item.bubbleOnly) || items[0];
  }

  function selectionResults(collectionId, sectionId) {
    return datasets.filter((item) => item.collectionId === collectionId && (!sectionId || item.sectionId === sectionId));
  }

  function setSelectionControls(dataset) {
    $('reg-dataset').value = dataset.collectionId;
    window.ESDBChoiceControls.refresh($('reg-dataset'));
    const sections = Array.from(new Map(selectionResults(dataset.collectionId).map((item) => [item.sectionId, item.sectionLabel])));
    $('reg-section').innerHTML = sections.map(([id, label]) => '<option value="' + escapeHtml(id) + '">' + escapeHtml(label) + '</option>').join('');
    $('reg-section').value = dataset.sectionId;
    const results = selectionResults(dataset.collectionId, dataset.sectionId);
    $('reg-result').innerHTML = results.map((item) => '<option value="' + escapeHtml(item.id) + '">' + escapeHtml(item.resultLabel) + '</option>').join('');
    $('reg-result').value = dataset.id;
    $('reg-result-field').hidden = results.length === 1;
  }

  async function chooseDataset(id, gene) {
    let dataset = datasets.find((item) => item.id === id);
    if (!dataset) return;
    const request = ++state.request;
    if (dataset.sectionId !== state.dataset?.sectionId) $('reg-heatmap').hidden = true;
    clearGene();
    $('reg-gene-examples').textContent = '';
    setSelectionControls(dataset);
    let geneRankings;
    if (state.dataset?.id === id) {
      dataset = state.dataset;
      geneRankings = state.geneRankings;
    } else {
      const needsData = dataset.dataPath && !dataset.genes;
      if (needsData) selectTissue(dataset, null, true);
      status('Loading ' + dataset.sampleLabel);
      $('reg-gene').disabled = true;
      $('reg-gene-submit').disabled = true;
      $('reg-group-layer').disabled = true;
      try {
        const heatmapPath = 'section-heatmap';
        const [details, rankings, unitMetadata, signals, sectionHeatmap] = await Promise.all([
          needsData ? loadPacked(dataset.dataPath) : null,
          dataset.unitPath ? loadPacked(dataset.rankingPath) : loadPacked('data/gene-rankings/' + encodeURIComponent(id) + '.js', '20261119-detection').catch(() => ({})),
          dataset.unitPath ? loadPacked(dataset.unitPath) : loadPacked('data/enhancer-units/' + encodeURIComponent(dataset.payloadId || id) + '.js').catch(() => null),
          dataset.denoisedPath ? loadPacked(dataset.denoisedPath) : null,
          state.dataset?.sectionId === dataset.sectionId ? state.dataset.sectionHeatmap :
            loadPacked(heatmapPath + '.js').then(data => bubbles.sectionIndex(data, heatmapPath + '.png'))
        ]);
        dataset = { ...dataset, ...details, unitMetadata, sectionHeatmap };
        if (signals) {
          dataset.signalIndex = signals.parts;
          dataset.unavailableCres = new Set(signals.unavailable);
          dataset.sectionSignals = window.ESDBP22.section(signals, decodeDisplay);
        }
        geneRankings = rankings;
      } catch (error) {
        if (request === state.request) {
          status(error.message, true);
          selectTissue(dataset, null, false, true);
          $('reg-gene').disabled = false;
          $('reg-gene-submit').disabled = false;
          $('reg-group-layer').disabled = !state.dataset || state.dataset.groups.length === 1;
        }
        return;
      }
      if (request !== state.request) return;
    }
    $('reg-gene').disabled = false;
    $('reg-gene-submit').disabled = false;
    state.dataset = dataset;
    const figure = $('section-heatmap');
    if (figure.getAttribute('src') !== dataset.sectionHeatmap.image) {
      figure.alt = (dataset.sectionLabel || dataset.title) + ' · gene and CRE specificity across ' + dataset.sectionHeatmap.domains.length + ' domains';
      figure.src = dataset.sectionHeatmap.image;
    }
    $('heatmap-heading').textContent = (dataset.sectionLabel || dataset.title) + ' · module heatmap';
    $('reg-heatmap').hidden = false;
    state.geneRankings = geneRankings;
    state.layer = 'counts';
    updateSignalOptions();
    $('reg-linked-heading').textContent = dataset.id === 'p22' ? 'Linked CREs' : 'Linked enhancers';
    $('reg-rna-modality').textContent = dataset.geneSignal || 'RNA';
    $('reg-atac-modality').textContent = dataset.peakSignal || 'ATAC';
    $('reg-atac-canvas').setAttribute('aria-label', (dataset.peakSignal || 'ATAC') + ' spatial activity. Drag to pan and scroll to zoom both views.');
    $('reg-rna-canvas').setAttribute('aria-label', (dataset.geneSignal || 'RNA') + ' spatial activity. Drag to pan and scroll to zoom both views.');
    state.geneMap = new Map(dataset.genes.map((item) => [item.symbol, item]));
    state.canonicalGenes = new Map(dataset.genes.map((item) => [item.symbol.toLowerCase(), item.symbol]));
    $('reg-group-layer').innerHTML = dataset.groups.map((group) => '<option value="' + escapeHtml(group.id) + '">' + escapeHtml(group.label) + '</option>').join('');
    state.group = dataset.groups.find((group) => group.id === dataset.defaultGroup) || dataset.groups[0];
    const recommended = updateGeneOrder();
    selectTissue(dataset, state.group);
    $('reg-group-layer').value = state.group.id;
    root.classList.toggle('db-summary-only', !!dataset.bubbleOnly);
    const hasGroupChoice = dataset.groups.length > 1;
    $('reg-group-layer').disabled = !hasGroupChoice;
    $('reg-group-field').hidden = !hasGroupChoice;
    $('reg-group-heading').hidden = hasGroupChoice;
    if (dataset.bubbleOnly) {
      state.bounds = null;
      $('reg-title').textContent = 'Gene & CRE domain distribution';
      $('reg-dataset-summary').textContent = 'Mus musculus · mm10 · ' + countText(dataset.sizes.reduce((a,b) => a+b,0)) + ' spots';
      $('reg-data-badge').textContent = 'Domain summaries';
      chooseGene(gene || recommended || dataset.defaultGene);
      return;
    }
    $('reg-title').textContent = 'Gene & enhancer activity';
    state.selectedGroups.clear();
    state.hoverGroup = null;
    state.hoverSpot = -1;
    state.image = null;
    state.imageReady = false;
    state.drag = null;
    $('reg-image-visible').disabled = !dataset.image;
    $('reg-image-visible').checked = false;
    $('reg-image-opacity-control').hidden = !dataset.image;
    $('reg-image-opacity').value = 25;
    $('reg-image-opacity').disabled = true;
    $('reg-image-opacity-value').textContent = '25%';
    $('reg-dataset-summary').textContent = dataset.species + ' · ' + dataset.genome + ' · ' + countText(dataset.spots.length) + ' aligned spots';
    $('reg-data-badge').textContent = dataset.badge || (dataset.id === 'p22' ? 'P22 spatial multiomics' : 'Tutorial dataset');
    prepareGeometry();
    renderGroups();
    updateGroupMasks();
    if (dataset.image) {
      const image = new Image();
      image.onload = () => { if (state.dataset !== dataset) return; state.image = image; state.imageReady = true; scheduleDraw(); };
      image.onerror = () => { if (state.dataset === dataset) status('Tissue image unavailable', true); };
      image.src = dataset.image.src;
    }
    resize();
    chooseGene(gene || dataset.defaultGene || recommended || dataset.defaultGene || dataset.genes[0].symbol);
  }

  function scale() { return state.camera.baseScale * state.camera.zoom; }
  function screenPoint(view, spot) { const s = scale(); return { x: (spot.x - state.camera.x) * s + view.width / 2, y: (spot.y - state.camera.y) * s + view.height / 2 }; }
  function worldPoint(view, point) { const s = scale(); return { x: (point.x - view.width / 2) / s + state.camera.x, y: (point.y - view.height / 2) / s + state.camera.y }; }
  function eventPoint(view, event) { const rect = view.canvas.getBoundingClientRect(); return { x: event.clientX - rect.left, y: event.clientY - rect.top }; }
  function updateZoom() { $('reg-zoom-label').textContent = Math.round(state.camera.zoom * 100) + '%'; }

  function fit() {
    if (!state.bounds || root.hidden || $('page-spatial').hidden) return;
    const bounds = state.bounds;
    state.camera.baseScale = Math.max(0.0001, Math.min(...views.map((view) => Math.min((view.width - 36) / (bounds.maxX - bounds.minX), (view.height - 36) / (bounds.maxY - bounds.minY)))));
    state.camera.x = (bounds.minX + bounds.maxX) / 2;
    state.camera.y = (bounds.minY + bounds.maxY) / 2;
    state.camera.zoom = 1;
    state.camera.fitted = true;
    updateZoom();
    scheduleDraw();
  }

  function resize() {
    if (root.hidden || $('page-spatial').hidden) return;
    views.forEach((view) => {
      const rect = view.wrap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      view.width = rect.width;
      view.height = rect.height;
      view.ratio = Math.min(window.devicePixelRatio || 1, 3);
      view.canvas.width = Math.round(rect.width * view.ratio);
      view.canvas.height = Math.round(rect.height * view.ratio);
    });
    if (!state.camera.fitted) fit();
    else if (state.bounds) {
      const bounds = state.bounds;
      state.camera.baseScale = Math.max(0.0001, Math.min(...views.map((view) => Math.min((view.width - 36) / (bounds.maxX - bounds.minX), (view.height - 36) / (bounds.maxY - bounds.minY)))));
    }
    scheduleDraw();
  }

  function zoomAt(view, factor, point) {
    if (!state.dataset) return;
    const before = worldPoint(view, point);
    state.camera.zoom = Math.max(0.4, Math.min(30, state.camera.zoom * factor));
    const after = worldPoint(view, point);
    state.camera.x += before.x - after.x;
    state.camera.y += before.y - after.y;
    state.hoverSpot = -1;
    hideTooltips();
    updateZoom();
    scheduleDraw();
  }

  function visible(index, view) {
    return !$('reg-filter-groups').checked || !state.selectedGroups.size || !!state.groupMask[index]
      || !!(state.hoverGroupMask && state.hoverGroupMask[index]) || !!(view.kind === 'atac' && state.hoverPeakMask && state.hoverPeakMask[index]);
  }
  const palettes = { rna: [[198, 210, 222], [131, 182, 217], [28, 96, 148]], atac: [[198, 210, 222], [242, 183, 102], [174, 90, 32]] };
  const colorTables = Object.fromEntries(Object.entries(palettes).map(([kind, colors]) => [kind, Array.from({ length: 256 }, (_, index) => {
    const fraction = index / 255 * 2;
    const a = colors[fraction <= 1 ? 0 : 1]; const b = colors[fraction <= 1 ? 1 : 2]; const weight = fraction <= 1 ? fraction : fraction - 1;
    return 'rgb(' + a.map((value, channel) => Math.round(value + (b[channel] - value) * weight)).join(',') + ')';
  })]));

  function spotRadius() { return Math.max(1, state.dataset.spotDiameter * scale() * 0.34) * Number($('reg-spot-size').value) / 100; }

  function drawMask(view, mask, color, preview) {
    if (!mask) return;
    const ctx = view.context;
    const radius = spotRadius() + 0.45;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = preview ? 0.6 : 0.75;
    ctx.globalAlpha = preview ? 0.45 : 0.6;
    ctx.beginPath();
    state.dataset.spots.forEach((spot, index) => {
      if (!mask[index] || !visible(index, view)) return;
      const p = screenPoint(view, spot);
      if (p.x < -radius || p.y < -radius || p.x > view.width + radius || p.y > view.height + radius) return;
      ctx.moveTo(p.x + radius, p.y); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    });
    ctx.stroke();
    ctx.restore();
  }

  function draw(view) {
    const ctx = view.context;
    ctx.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.fillStyle = '#f1f4f7';
    ctx.fillRect(0, 0, view.width, view.height);
    if (!state.dataset || state.dataset.bubbleOnly) return;
    if (state.imageReady && $('reg-image-visible').checked) {
      const origin = screenPoint(view, { x: 0, y: 0 });
      ctx.save();
      ctx.globalAlpha = Number($('reg-image-opacity').value) / 100;
      ctx.filter = 'brightness(105%) contrast(90%)';
      ctx.drawImage(state.image, origin.x, origin.y, state.dataset.image.width * scale(), state.dataset.image.height * scale());
      ctx.restore();
    }
    const values = view.kind === 'rna' ? state.rna : state.atac;
    const min = view.kind === 'rna' ? state.rnaMin : state.atacMin;
    const max = view.kind === 'rna' ? state.rnaMax : state.atacMax;
    if (!values && state.layer === 'denoised') return;
    const radius = spotRadius();
    const bins = Array.from({ length: 256 }, () => []);
    const missing = [];
    state.dataset.spots.forEach((spot, index) => {
      if (!visible(index, view)) return;
      const p = screenPoint(view, spot);
      if (p.x < -radius || p.y < -radius || p.x > view.width + radius || p.y > view.height + radius) return;
      if (values && !Number.isFinite(values[index])) { missing.push(p); return; }
      const signal = values ? values[index] : 0;
      const bin = values && max > min ? Math.min(255, Math.max(0, Math.round((signal - min) / (max - min) * 255))) : 0;
      bins[bin].push(p);
    });
    bins.forEach((points, index) => {
      if (!points.length) return;
      ctx.fillStyle = colorTables[view.kind][index];
      ctx.beginPath();
      points.forEach((p) => { ctx.moveTo(p.x + radius, p.y); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); });
      ctx.fill();
    });
    ctx.strokeStyle = '#7d8791';
    ctx.lineWidth = 1;
    ctx.beginPath();
    missing.forEach((p) => {
      const size = Math.max(2, radius);
      ctx.moveTo(p.x - size, p.y - size); ctx.lineTo(p.x + size, p.y + size);
      ctx.moveTo(p.x - size, p.y + size); ctx.lineTo(p.x + size, p.y - size);
    });
    ctx.stroke();
    if (view.kind === 'atac') drawMask(view, state.hoverPeakMask, '#e0c29b', true);
    drawMask(view, state.hoverGroupMask, '#a6c5db', true);
    if (view.kind === 'atac') drawMask(view, state.peakMask, '#c39a69', false);
    drawMask(view, state.groupMask, '#7fa6c2', false);
    if (state.hoverSpot >= 0 && visible(state.hoverSpot, view)) {
      const p = screenPoint(view, state.dataset.spots[state.hoverSpot]);
      ctx.beginPath(); ctx.arc(p.x, p.y, radius + 1, 0, Math.PI * 2);
      ctx.strokeStyle = '#a6bbc9'; ctx.lineWidth = 0.8; ctx.stroke();
    }
  }

  function scheduleDraw() {
    if (state.frame) return;
    state.frame = requestAnimationFrame(() => { state.frame = null; if (!root.hidden && !$('page-spatial').hidden) views.forEach(draw); });
  }

  function hitSpot(view, point) {
    if (!state.dataset || (state.layer === 'denoised' && !(view.kind === 'atac' ? state.atac : state.rna))) return -1;
    const world = worldPoint(view, point);
    const threshold = (spotRadius() + 3) / scale();
    let nearest = -1; let best = threshold * threshold;
    for (let x = Math.floor((world.x - threshold) / state.gridSize); x <= Math.floor((world.x + threshold) / state.gridSize); x++) {
      for (let y = Math.floor((world.y - threshold) / state.gridSize); y <= Math.floor((world.y + threshold) / state.gridSize); y++) {
        (state.spotGrid.get(x + ',' + y) || []).forEach((index) => {
          if (!visible(index, view)) return;
          const spot = state.dataset.spots[index];
          const distance = (spot.x - world.x) ** 2 + (spot.y - world.y) ** 2;
          if (distance < best) { best = distance; nearest = index; }
        });
      }
    }
    return nearest;
  }

  function hideTooltips() { views.forEach((view) => { $('reg-' + view.kind + '-tooltip').hidden = true; }); }

  function tooltip(view, index, point) {
    hideTooltips();
    if (index < 0) return;
    const spot = state.dataset.spots[index];
    const group = spot.groups && spot.groups[state.group.id];
    const lines = ['<strong>' + escapeHtml(spot.id) + '</strong>', '<span>' + escapeHtml(state.group.label) + ': ' + escapeHtml(group == null ? 'Unassigned' : group) + '</span>'];
    const coincident = state.coordinateSpots.get(spot.x + ',' + spot.y) || [];
    if (coincident.length > 1) {
      lines.push('<span>' + coincident.length + ' cells share these coordinates</span><span>' + coincident.slice(0, 3).map((item) => escapeHtml(state.dataset.spots[item].id)).join(', ') + (coincident.length > 3 ? ', …' : '') + '</span>');
    }
    if (state.layer === 'denoised' && state.rna) lines.push('<span>Denoised RNA: ' + valueText(state.rna[index]) + '</span>');
    if (state.layer !== 'denoised' && state.rnaRaw && state.rna) lines.push('<span>' + escapeHtml(state.dataset.geneSignal || 'RNA') + ' raw count: ' + countText(state.rnaRaw[index]) + '</span><span>Gene display (' + state.layer + '): ' + valueText(state.rna[index]) + '</span>');
    if (view.kind === 'atac' && state.atac) lines.push('<span>ATAC ' + (state.layer === 'counts' && activePeaks().length > 1 ? 'mean, then ' : '') + (state.layer === 'counts' ? 'log1p CP10K: ' : state.layer === 'denoised' ? 'denoised mean (TF-IDF): ' : 'TF-IDF units: ') + valueText(state.atac[index]) + '</span>');
    if (state.layer !== 'denoised' && view.kind === 'atac' && state.hoverPeak >= 0) lines.push('<span>Preview peak raw count: ' + countText(state.enhancers[state.hoverPeak].raw[index]) + '</span>');
    if (state.display) {
      const gi = state.display.groupNames.indexOf(spot.groups[state.group.id]);
      lines.push('<span>RNA DCA fitted: ' + (!Number.isFinite(state.rnaDca[index]) ? 'no · missing' : state.display.rnaFittedGroups[gi] ? 'yes' : 'no · filtered feature, zero-filled') + '</span>');
      if (view.kind === 'atac') state.selectedPeaks.forEach((i) => { const e = state.enhancers[i]; lines.push('<span>' + escapeHtml(e.source.id) + ' DCA fitted: ' + (!Number.isFinite(e.displayDca[index]) ? 'no · missing' : e.fittedGroups[gi] ? 'yes' : 'no · filtered feature, zero-filled') + '</span>'); });
    }
    const element = $('reg-' + view.kind + '-tooltip');
    element.innerHTML = lines.join('');
    element.hidden = false;
    element.style.left = Math.max(6, Math.min(view.width - element.offsetWidth - 6, point.x + 14)) + 'px';
    element.style.top = Math.max(6, Math.min(view.height - element.offsetHeight - 6, point.y + 14)) + 'px';
  }

  views.forEach((view) => {
    view.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !state.dataset) return;
      const point = eventPoint(view, event);
      state.drag = { id: event.pointerId, view, x: point.x, y: point.y, centerX: state.camera.x, centerY: state.camera.y };
      view.canvas.setPointerCapture(event.pointerId);
      view.canvas.classList.add('is-panning');
      hideTooltips();
    });
    view.canvas.addEventListener('pointermove', (event) => {
      const point = eventPoint(view, event);
      if (state.drag && state.drag.id === event.pointerId && state.drag.view === view) {
        state.camera.x = state.drag.centerX - (point.x - state.drag.x) / scale();
        state.camera.y = state.drag.centerY - (point.y - state.drag.y) / scale();
        state.hoverSpot = -1;
        scheduleDraw();
      } else {
        state.hoverSpot = hitSpot(view, point);
        tooltip(view, state.hoverSpot, point);
        scheduleDraw();
      }
    });
    const stopDrag = () => { state.drag = null; view.canvas.classList.remove('is-panning'); };
    view.canvas.addEventListener('pointerup', (event) => { if (view.canvas.hasPointerCapture(event.pointerId)) view.canvas.releasePointerCapture(event.pointerId); stopDrag(); });
    view.canvas.addEventListener('pointercancel', stopDrag);
    view.canvas.addEventListener('pointerleave', () => { if (!state.drag) { state.hoverSpot = -1; hideTooltips(); scheduleDraw(); } });
    view.canvas.addEventListener('wheel', (event) => { event.preventDefault(); if (!state.drag) zoomAt(view, Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.007), eventPoint(view, event)); }, { passive: false });
    view.canvas.addEventListener('dblclick', (event) => zoomAt(view, 1.6, eventPoint(view, event)));
    if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(view.wrap);
  });

  $('reg-spot-size').addEventListener('input', () => { $('reg-spot-size-value').textContent = $('reg-spot-size').value + '%'; state.hoverSpot = -1; hideTooltips(); scheduleDraw(); });
  $('reg-fit').addEventListener('click', fit);
  $('reg-zoom-in').addEventListener('click', () => zoomAt(views[0], 1.3, { x: views[0].width / 2, y: views[0].height / 2 }));
  $('reg-zoom-out').addEventListener('click', () => zoomAt(views[0], 1 / 1.3, { x: views[0].width / 2, y: views[0].height / 2 }));
  $('reg-image-visible').addEventListener('change', () => { $('reg-image-opacity').disabled = !$('reg-image-visible').checked; scheduleDraw(); });
  $('reg-image-opacity').addEventListener('input', () => { $('reg-image-opacity-value').textContent = $('reg-image-opacity').value + '%'; scheduleDraw(); });
  $('reg-filter-groups').addEventListener('change', () => { state.hoverSpot = -1; hideTooltips(); scheduleDraw(); });
  $('reg-clear-highlights').addEventListener('click', () => { state.selectedGroups.clear(); updateGroupControls(); updateGroupMasks(); });
  $('reg-query-form').addEventListener('submit', (event) => { event.preventDefault(); if (state.dataset) chooseGene($('reg-gene').value); });
  $('reg-gene-examples').addEventListener('click', (event) => {
    const button = event.target.closest('[data-gene-example]');
    if (button) chooseGene(button.dataset.geneExample);
  });
  $('reg-dataset').addEventListener('change', () => chooseDataset(preferredResult(selectionResults($('reg-dataset').value)).id));
  $('reg-section').addEventListener('change', () => chooseDataset(preferredResult(selectionResults($('reg-dataset').value, $('reg-section').value)).id));
  $('reg-result').addEventListener('change', () => chooseDataset($('reg-result').value));
  $('reg-value-layer').addEventListener('change', () => {
    state.layer = $('reg-value-layer').value;
    clearPeakPreview();
    if (state.dataset.denoisedPath) renderBubbles();
    applyDisplayLayer();
  });
  $('reg-section-cre').addEventListener('esdb:option-preview', event => {
    if (state.layer !== 'denoised' || !state.payload) return;
    const entry = creById(event.detail);
    state.previewPeaks = entry ? [entry] : null;
    updateActivity();
  });
  $('reg-section-cre').addEventListener('change', () => {
    state.selectionEdited = true;
    clearPeakPreview();
    const entry = creById($('reg-section-cre').value);
    if (entry) chooseSectionPeak(entry); else selectDefaultPeak();
    updatePeakControls();
    updateActivity();
  });
  $('reg-export-values').addEventListener('click', exportValues);
  $('reg-group-layer').addEventListener('change', () => {
    state.group = state.dataset.groups.find((group) => group.id === $('reg-group-layer').value);
    updateGeneOrder();
    selectTissue(state.dataset, state.group);
    state.selectedGroups.clear(); state.hoverGroup = null;
    clearPeakPreview();
    if (state.payload) {
      updateCreGroups();
      if (!state.selectionEdited) selectDefaultPeak();
      renderEnhancers();
    }
    renderGroups(); updateGroupMasks();
    renderBubbles();
    applyDisplayLayer();
  });
  function selectLinked(entries, checked) {
    state.selectionEdited = true;
    clearPeakPreview();
    state.sectionPeak = null;
    for (const entry of entries) {
      if (checked) state.selectedPeaks.add(entry.index); else state.selectedPeaks.delete(entry.index);
    }
    updatePeakControls();
    updateActivity();
  }
  $('reg-select-enhancers').addEventListener('click', () => selectLinked(state.enhancers, true));
  $('reg-clear-enhancers').addEventListener('click', () => selectLinked(state.enhancers, false));
  $('reg-enhancer-list').addEventListener('change', event => {
    if (event.target.type !== 'checkbox') return;
    const row = event.target.closest('[data-reg-peak]');
    selectLinked([state.enhancers[Number(row.dataset.regPeak)]], event.target.checked);
  });
  const peakList = $('reg-enhancer-list');
  peakList.addEventListener('pointermove', event => updatePeakPreview(event));
  peakList.addEventListener('pointerout', event => updatePeakPreview(event, true));
  peakList.addEventListener('focusin', event => updatePeakPreview(event));
  peakList.addEventListener('focusout', event => updatePeakPreview(event, true));
  $('reg-domain-list').addEventListener('change', (event) => {
    if (event.target.type !== 'checkbox') return;
    if (event.target.checked) state.selectedGroups.add(event.target.value); else state.selectedGroups.delete(event.target.value);
    updateGroupControls(); updateGroupMasks();
  });
  function previewGroup(event, clear) {
    const row = event.target.closest('[data-reg-domain]');
    if (!row) return;
    if (clear && event.relatedTarget && row.contains(event.relatedTarget)) return;
    state.hoverGroup = clear ? null : row.dataset.regDomain;
    document.querySelectorAll('[data-reg-domain]').forEach((element) => element.classList.toggle('is-preview', element.dataset.regDomain === state.hoverGroup));
    updateGroupMasks();
  }
  $('reg-domain-list').addEventListener('pointerover', (event) => previewGroup(event, false));
  $('reg-domain-list').addEventListener('pointerout', (event) => previewGroup(event, true));
  $('reg-domain-list').addEventListener('focusin', (event) => previewGroup(event, false));
  $('reg-domain-list').addEventListener('focusout', (event) => previewGroup(event, true));
  window.addEventListener('resize', resize);
  window.addEventListener('esdb:routechange', (event) => { if (event.detail.page === 'spatial') requestAnimationFrame(resize); else hideTooltips(); });
  window.addEventListener('keydown', (event) => {
    if (state.dataset?.bubbleOnly || root.hidden || $('page-spatial').hidden || document.querySelector('dialog[open]') || event.target.closest?.('input, select, textarea, [role="combobox"]') || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (!['f', '+', '=', '-', 'v', 'l', 'escape'].includes(key)) return;
    event.stopImmediatePropagation();
    if (key === 'f') fit();
    else if (key === '+' || key === '=') $('reg-zoom-in').click();
    else if (key === '-') $('reg-zoom-out').click();
    else if (key === 'escape') { state.drag = null; views.forEach((view) => view.canvas.classList.remove('is-panning')); }
  }, true);
  window.addEventListener('esdb:regulatory-gene', (event) => {
    setSpatialView('regulatory');
    if (catalog && catalog.datasets.length) chooseDataset(event.detail.dataset || 'p22', event.detail.gene);
  });

  if (!catalog || !Array.isArray(catalog.datasets) || !catalog.datasets.length) {
    status('The spatial activity catalog is unavailable. Open the complete data folder to load RNA and ATAC measurements.', true);
    root.querySelectorAll('input, select, button').forEach((element) => { element.disabled = true; });
    empty('rna', 'Activity data unavailable', 'The local regulatory catalog is missing.');
    empty('atac', 'Activity data unavailable', 'The original Tissue explorer remains available.');
    return;
  }
  const collections = Array.from(new Map(datasets.map((dataset) => [dataset.collectionId, dataset.collectionLabel])));
  $('reg-dataset').innerHTML = collections.map(([id, label]) => '<option value="' + escapeHtml(id) + '">' + escapeHtml(label) + '</option>').join('');
  function linkedGene() {
    const [route, query] = location.hash.slice(1).split('?');
    return route === 'spatial/p22' ? new URLSearchParams(query).get('gene') : null;
  }
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#spatial/p22')) chooseDataset('p22', linkedGene());
  });
  chooseDataset(catalog.datasets[0].id, linkedGene());
})();
