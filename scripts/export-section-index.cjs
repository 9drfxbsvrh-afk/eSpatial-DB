const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const release = process.argv[2];
if (!release) throw Error('Pass the directory of the full website release.');
const dataRoot = path.join(__dirname, '..', 'data');
const read = file => fs.readFileSync(path.join(release, file), 'utf8');
const scope = vm.createContext({window: {}});
for (const match of read('index.html').matchAll(/<script[^>]* src="(data\/[^"?]+)[^"]*"/g)) {
  const file = match[1];
  if (/^data\/regulatory\/(?:.*\/)?catalog(?:-extension)?\.js$/.test(file) || /^data\/dataset-(metadata|sections)\.js$/.test(file)) {
    vm.runInContext(read(file), scope);
  }
}
const primary = scope.window.ESDB_REGULATORY.datasets.filter(d => d.sampleId && !d.isAlternative);
const keys = ['id','title','sampleId','sampleLabel','species','genome','run','collectionId','collectionLabel','sectionId','sectionLabel','geneSignal','peakSignal'];
const publicSections = [];
const symbols = new Map();
const heatmapDir = path.join(dataRoot, 'section-heatmaps');
fs.mkdirSync(heatmapDir, {recursive:true});
for (const [index, d] of primary.entries()) {
  let genes = d.genes;
  if (!genes) {
    const packed = {window:{}};
    vm.runInNewContext(read(d.dataPath), packed);
    const buffer = Buffer.from(packed.window.ESDB_PACKED[d.dataPath], 'base64');
    genes = JSON.parse(zlib.gunzipSync(buffer)).genes;
  }
  const names = new Set(genes.map(g => g.symbol));
  for (const name of names) {
    if (!symbols.has(name)) symbols.set(name, []);
    symbols.get(name).push(index);
  }
  const row = Object.fromEntries(keys.filter(k => d[k] != null).map(k => [k,d[k]]));
  row.geneSignal ||= 'RNA';
  row.peakSignal ||= 'ATAC';
  row.spotCount = d.spotCount ?? d.spots.length;
  row.geneCount = names.size;
  row.linkCount = d.linkCount ?? genes.reduce((sum, gene) => sum + gene.enhancerCount, 0);
  publicSections.push(row);
  const image = d.sectionId + '.png';
  fs.copyFileSync(path.join(release,'data','section-heatmaps-20261120-01',image),path.join(heatmapDir,image));
}
fs.writeFileSync(path.join(dataRoot,'sections.js'),'window.ESDB_REGULATORY = '+JSON.stringify({datasets:publicSections,searchGeneCount:new Set([...symbols.keys()].map(s=>s.toLowerCase())).size},null,2)+';\n');
const columns = ['sampleId','collectionLabel','sectionLabel','title','species','genome','spotCount','geneSignal','peakSignal','geneCount','linkCount'];
const csv = value => '"'+String(value).replaceAll('"','""')+'"';
fs.writeFileSync(path.join(dataRoot,'section-catalog.csv'), [columns,...publicSections.map(d=>columns.map(k=>d[k]))].map(row=>row.map(csv).join(',')).join('\r\n')+'\r\n');
const sortedGenes = [...symbols.entries()].sort(([a],[b])=>a.localeCompare(b,'en'));
fs.writeFileSync(path.join(dataRoot,'section-genes.json'),JSON.stringify({sections:primary.map(d=>d.id),genes:Object.fromEntries(sortedGenes)})+'\n');
console.log('Sections:',publicSections.length,'indexed gene symbols:',sortedGenes.length,'spots:',publicSections.reduce((s,d)=>s+d.spotCount,0));
