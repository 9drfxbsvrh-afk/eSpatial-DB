(function () {
  'use strict';
  const root = 'data/p22-author-20261120-01';

  const nrn1Path = 'data/p22-nrn1-fill-20261120-01';

  function configure(dataset) {
    const group = dataset.groups.find(g => g.id === 'author');
    const label = d => d.replace(/^C/, 'D');
    dataset.groups = [{...group, label: 'Spatial domains', description: 'Published P22 domains D0–D13', domains: group.domains.map(label)}];
    dataset.defaultGroup = 'author';
    for (const spot of dataset.spots) spot.groups.author = label(spot.groups.author);
    dataset.denoisedPath = nrn1Path + '/signals.js';
    dataset.unitPath = 'data/bubble-m-units-20261120-01/p22-units.js';
    dataset.rankingPath = root + '/rankings.js';
    delete dataset.display;
  }

  function section(data, decode) {
    return Object.entries(data.cres).map(([id, item]) =>
      ({id, counts: item.counts, linkedGene: item.linkedGene, values: decode(item.values)}));
  }

  async function geneSignals(dataset, gene, load, decode) {
    const chunk = await load(gene === 'Nrn1' ? nrn1Path + '/nrn1.js' : root + '/nb/' + dataset.signalIndex[gene] + '.js');
    const saved = chunk[gene];
    const rna = new Map();
    if (saved.rna) rna.set(gene, decode(saved.rna));
    const cres = new Map(dataset.sectionSignals.map(peak => [peak.id, peak]));
    for (const [id, encoded] of Object.entries(saved.cres)) cres.set(id, {values: decode(encoded)});
    return {rna, cres};
  }

  function colorRange(values) {
    const sorted = Float64Array.from(values.filter(Number.isFinite)).sort();
    if (!sorted.length) return [0, 0];
    function quantile(q) {
      const p = q * (sorted.length - 1), i = Math.floor(p);
      return sorted[i] + (sorted[Math.ceil(p)] - sorted[i]) * (p - i);
    }
    return [quantile(0.1), quantile(0.99)];
  }

  window.ESDBP22 = {configure, section, geneSignals, colorRange};
})();
