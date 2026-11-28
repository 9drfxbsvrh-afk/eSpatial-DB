(function () {
  'use strict';

  const panel = document.getElementById('reg-bubbles');
  const table = document.getElementById('bubble-table');
  const detail = document.getElementById('bubble-detail');
  let current = null;

  function bubbleDiameter(fraction) {
    return fraction > 0 ? 2 + 30 * Math.sqrt(fraction / (fraction + 0.05)) : 0;
  }

  document.querySelectorAll('[data-bubble-fraction]').forEach(dot => {
    dot.style.width = bubbleDiameter(Number(dot.dataset.bubbleFraction)) + 'px';
  });

  function fromSpots(dataset, group, payload, marks, fits = null) {
    const labels = dataset.spots.map(spot => spot.groups[group.id]);
    const domains = [...new Set([...group.domains, ...labels].filter(d => d != null && d !== '').map(String))];
    const indices = new Map(domains.map((d, i) => [d, i]));
    const membership = labels.map(d => indices.get(String(d)));
    const sizes = domains.map(() => 0);
    membership.forEach(i => { if (i != null) sizes[i]++; });

    function summarize(name, counts, totalField) {
      const detected = domains.map(() => 0);
      const means = domains.map(() => 0);
      for (let j = 0; j < counts.length; j += 2) {
        const spot = counts[j], count = counts[j + 1], i = membership[spot];
        if (i == null || count <= 0) continue;
        detected[i]++;
        means[i] += Math.log1p(10000 * count / dataset.spots[spot][totalField]);
      }
      return [name, detected, means.map((sum, i) => sizes[i] ? sum / sizes[i] : null)];
    }
    function denoised(name, values) {
      if (!values) return [name, null, null];
      const positives = domains.map(() => 0), sums = domains.map(() => 0), fitted = domains.map(() => 0);
      values.forEach((value, spot) => {
        const i = membership[spot];
        if (i == null || !Number.isFinite(value)) return;
        fitted[i]++;
        sums[i] += value;
        if (value > 0) positives[i]++;
      });
      return [name, positives.map((k,i) => fitted[i] ? k : null), sums.map((sum,i) => fitted[i] ? sum / fitted[i] : null)];
    }

    const rows = fits
      ? [denoised(payload.gene, fits.rna.get(payload.gene)),
        ...payload.enhancers.map(e => denoised(e.id, fits.cres.get(e.id)?.values))]
      : [summarize(payload.gene, payload.rna, 'rnaTotal'),
        ...payload.enhancers.map(e => summarize(e.id, e.counts, 'atacTotal'))];
    render(dataset, group, payload.gene, domains, sizes, rows, marks, !!fits);
  }

  const pretty = n => Number(n.toPrecision(4)).toString();
  function cell(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }

  function annotations(group, peaks, metadata) {
    const source = metadata?.[group.id];
    return new Map(peaks.map(peak => {
      const saved = peak.activityByGroup?.[group.id];
      const [module, patternClass = 'unavailable', rawPattern] = source?.peaks?.[peak.id]
        ?? [saved?.module, saved?.patternClass, saved?.rawPattern];
      const definition = source?.modules[module];
      const domains = definition?.domains ?? [];
      const name = definition?.units[rawPattern];
      const unit = patternClass === 'active' ? (name?.startsWith('M') ? name : 'Pattern ' + rawPattern) : '';
      const numberedUnit = source?.namedUnits?.[peak.id]
        || (patternClass === 'active' && /^M[1-9]\d*$/.test(name) ? name : '');
      return [peak.id, {module, patternClass, rawPattern, domains, unit, numberedUnit}];
    }));
  }

  const patternOrder = {active: 0, zero: 1, rare: 2, unavailable: 3};
  const byName = (a, b) => a.localeCompare(b, 'en', {numeric: true});

  function groupPeaks(rows, marks, featureId = row => row[0]) {
    const groups = new Map();
    for (const row of rows) {
      const mark = marks.get(featureId(row)) ?? {patternClass: 'unavailable', domains: []};
      const key = JSON.stringify([mark.module, mark.patternClass, mark.unit || '']);
      if (!groups.has(key)) groups.set(key, {mark, rows: []});
      groups.get(key).rows.push(row);
    }
    return [...groups.values()].sort(({mark: a}, {mark: b}) =>
      patternOrder[a.patternClass] - patternOrder[b.patternClass]
      || byName(a.module ?? '', b.module ?? '') || byName(a.unit ?? '', b.unit ?? ''));
  }

  function unitTitle(mark) {
    if (mark.unit) return mark.unit;
    if (mark.patternClass === 'zero') return 'Below threshold';
    if (mark.patternClass === 'rare') return 'Rare patterns';
    return 'Pattern unavailable';
  }

  function sectionIndex(data, image) {
    const genes = new Map();
    const modules = data.modules.map((name, i) => {
      for (const gene of data.genes[i]) genes.set(gene, name);
      return {name, ranks: new Map(data.cres[i].map((peak, row) => [peak, row]))};
    });
    return {genes, modules, image, domains: data.domains};
  }

  function orderedCreRows(rows, section, marks) {
    return rows.map(row => {
      const id = row[0];
      const hits = section.modules.flatMap(({name,ranks}, index) =>
        ranks.has(id) ? [{name, index, rank: ranks.get(id)}] : []);
      const unit = marks.get(id)?.numberedUnit;
      return {row, unitIndex: unit ? Number(unit.slice(1)) : Infinity, label: hits.map(hit => hit.name).join(', '),
        module: hits[0]?.index ?? Infinity, rank: hits[0]?.rank ?? Infinity};
    }).sort((a,b) => a.unitIndex - b.unitIndex || a.module - b.module || a.rank - b.rank || byName(a.row[0], b.row[0]));
  }

  function render(dataset, group, gene, domains, sizes, rows, marks, denoised = false) {
    const signal = dataset.geneSignal === 'gene activity' ? 'ATAC-derived gene activity' : 'RNA';
    const peakSignal = dataset.peakSignal === 'H3K27ac' ? 'H3K27ac' : 'CRE';
    const total = dataset.bubbleOnly ? sizes.reduce((sum, n) => sum + n, 0) : dataset.spots.length;
    const section = dataset.sectionHeatmap;
    const ordered = orderedCreRows(rows.slice(1), section, marks);
    const creRows = ordered.map(item => item.row);
    const labels = new Map(ordered.map(item => [item.row[0], item.label]));
    const geneModule = section.genes.get(gene) || '';
    rows = [rows[0], ...creRows];
    current = {dataset, group, gene, domains, sizes, rows, signal, total, marks, denoised, labels, geneModule};
    document.getElementById('bubble-heading').textContent = gene + ' · domain distribution';
    document.getElementById('bubble-size-label').textContent = denoised ? 'Denoised > 0 · % of all spots' : 'Detected · % of all spots';
    const head = document.createElement('thead'), h = head.insertRow();
    h.append(cell('th', 'Feature'));
    domains.forEach((d,i) => {
      const header = cell('th', d);
      header.scope = 'col';
      header.append(cell('small', 'n=' + sizes[i].toLocaleString('en-US')));
      if (sizes[i] < 10) header.title = 'Fewer than 10 spots';
      h.append(header);
    });
    const maxima = [Math.max(0, ...(rows[0][2] || [])), creRows.reduce((max, row) => row[2] ? Math.max(max, ...row[2]) : max, 0)];
    const geneScale = document.getElementById('bubble-gene-scale');
    geneScale.hidden = !rows[0][2];
    geneScale.textContent = signal + (denoised ? ' mean' : '') + '   0–' + pretty(maxima[0]);
    const creScale = document.getElementById('bubble-cre-scale');
    creScale.hidden = denoised && !creRows.some(row => row[2]);
    creScale.textContent = peakSignal + (denoised ? ' TF-IDF mean' : '') + '   0–' + pretty(maxima[1]);
    function addFeature(body, [id, detected, means], isPeak) {
      const mark = isPeak ? marks.get(id) : null;
      const tr = body.insertRow(), label = cell('th', id);
      tr.className = 'db-feature';
      label.scope = 'row';
      const featureLabels = isPeak
        ? [peakSignal, labels.get(id), mark?.numberedUnit]
        : [signal, geneModule || 'Unassigned'];
      label.append(cell('small', featureLabels.filter(Boolean).join(' · ')));
      tr.append(label);
      domains.forEach((d,i) => {
        const td = tr.insertCell();
        const n = sizes[i], k = detected?.[i], mean = means?.[i];
        if (!n || k == null || mean == null) {
          td.title = id + ' · ' + d + (!n ? ' · no spots' : denoised ? ' · no denoised values' : ' · no values');
          td.setAttribute('aria-label', td.title);
          return;
        }
        const fraction = total ? k / total : 0;
        const inUnit = mark?.unit && mark.rawPattern[mark.domains.indexOf(d)] === '1';
        const description = id + ' · ' + d + ' · ' + k + '/' + total.toLocaleString('en-US') + ' spots (' + pretty(100*fraction) + '% of all spots) · mean ' + pretty(mean)
          + (inUnit ? ' · ' + mark.unit + ' above pattern threshold' : '');
        td.title = description;
        td.setAttribute('aria-label', description);
        if (k > 0) {
          const dot = cell('span', '');
          const max = maxima[isPeak ? 1 : 0];
          const t = max ? mean / max : 0;
          dot.className = 'db-dot';
          dot.style.width = bubbleDiameter(fraction) + 'px';
          dot.style.backgroundColor = isPeak ? 'hsl(' + (43-37*t) + ' 88% ' + (89-52*t) + '%)' : 'hsl(204 58% ' + (90-58*t) + '%)';
          td.append(dot);
        }
      });
    }
    const body = document.createElement('tbody');
    addFeature(body, rows[0], false);
    for (const row of creRows) addFeature(body, row, true);
    table.replaceChildren(head, body);
    detail.textContent = '';
    panel.hidden = false;
  }

  function inspect(event) {
    const td = event.target.closest('.db-feature td');
    if (td) detail.textContent = td.title;
  }
  table.addEventListener('pointerover', inspect);
  table.addEventListener('click', inspect);
  document.getElementById('bubble-download').addEventListener('click', () => {
    if (!current) return;
    const {dataset,group,gene,domains,sizes,rows,signal,total,marks,denoised,labels,geneModule} = current;
    const annotationFields = ['heatmap_module','gene_module','enhancer_unit','pattern_bits','pattern_class','pattern_domain_order','unit_active_in_domain'];
    const records = [denoised
      ? ['dataset','grouping','gene','feature_type','feature','domain','domain_spots','all_spots','denoised_positive_spots','denoised_positive_pct_all_spots','mean_denoised','unit',...annotationFields]
      : ['dataset','source_run','grouping','gene','feature_type','feature','domain','domain_spots','all_spots','detected_spots','detected_pct_all_spots','detected_pct_domain','mean_logCP10k',...annotationFields]];
    rows.forEach(([id,detected,means], r) => domains.forEach((d,i) => {
      const mark = r ? marks.get(id) : null;
      const position = mark?.domains.indexOf(d) ?? -1;
      const unitActive = position >= 0 && ['active','zero'].includes(mark.patternClass) ? mark.rawPattern[position] === '1' : '';
      const annotation = [r ? labels.get(id) || '' : geneModule, mark?.module ?? (r ? '' : geneModule),mark?.numberedUnit ?? '',mark?.rawPattern ?? '',mark?.patternClass ?? (r ? 'unavailable' : ''),mark?.domains.join(';') ?? '',unitActive];
      const feature = [group.id,gene,r ? 'CRE' : signal,id,d,sizes[i],total];
      if (denoised) {
        records.push([dataset.id,...feature,detected?.[i] ?? 'NA',detected?.[i] != null && total ? 100*detected[i]/total : 'NA',
          means?.[i] ?? 'NA',r ? 'ATAC TF-IDF NB mean' : 'RNA NB mean',...annotation]);
      } else {
        records.push([dataset.id,dataset.run,...feature,detected[i],total ? 100*detected[i]/total : 'NA',
          sizes[i] ? 100*detected[i]/sizes[i] : 'NA',means[i] ?? 'NA',...annotation]);
      }
    }));
    const csv = records.map(r => r.map(v => '"' + String(v).replace(/"/g,'""') + '"').join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
    link.download = [dataset.id,gene,group.id,denoised ? 'denoised-domain-bubbles.csv' : 'domain-bubbles.csv'].join('_');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000);
  });
  window.ESDBDomainBubbles = {
    clear() { current = null; panel.hidden = true; table.replaceChildren(); },
    sectionIndex, annotations, groupPeaks, unitTitle, fromSpots,
    fromSummary(dataset, group, gene, rows, payload, metadata) {
      render(dataset, group, gene, group.domains, dataset.sizes, rows, annotations(group, payload?.enhancers ?? [], metadata));
    }
  };
})();
