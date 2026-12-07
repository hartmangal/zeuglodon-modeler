// Project panel: load/save GeoProj, item list, validation, grid and property selectors.
import { writeGRDECL } from '../src/gridding.js';
import { readProject, loadGrid, loadProperty, gridStats, writeZip, readZip, touch } from '../src/geoproj.js';
import { validateManifest } from '../spec-geoproj/tools/validate-core.mjs';
import * as WF from '../src/workflows.js'; // all modelling logic lives in src/workflows.js; the web files are display and form glue only
import { $, esc, dl } from './util.js';
import { S, ensureProject } from './state.js';
import { draw } from './viewer.js';

const KNOWN_UI = new Set(['grid3d', 'property', 'well']);
const optionList = (items) => items.map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');

// Rebuild the info line, item list, validation report and the grid/well dropdowns from the manifest.
export function renderProject(keepGrid = true) {
  const m = S.project.manifest;
  $('info').textContent = `${m.project.name} (GeoProj ${m.formatVersion}), ${m.items.length} items, CRS ${m.crs.kind}${m.crs.epsg ? ' EPSG:' + m.crs.epsg : ''}`;
  $('items').innerHTML = m.items.map((i) => `<li>${esc(i.name)} <small>(${esc(i.type)}${['seismic3d', 'seismic2d'].includes(i.type) || KNOWN_UI.has(i.type) ? '' : ', not supported by this app, kept'})</small></li>`).join('');

  const readFile = (p, sizeOnly) => {
    const f = S.project.files.get(p); if (!f) return null;
    return sizeOnly ? f.byteLength : JSON.parse(new TextDecoder().decode(f));
  };
  const v = validateManifest(m, readFile); S.project.validation = v;
  $('valid').innerHTML = [...v.errors.map((e) => `<span class="err">ERROR ${esc(e)}</span>`), ...v.warnings.map((w) => `<span class="warn">WARN ${esc(w)}</span>`)].join('\n') || 'Valid.';

  const grids = m.items.filter((i) => i.type === 'grid3d'); const prev = keepGrid ? $('grid').value : '';
  $('grid').innerHTML = optionList(grids);
  if (prev && grids.some((g) => g.id === prev)) $('grid').value = prev;
  const wells = m.items.filter((i) => i.type === 'well'); const prevW = $('w-sel').value;
  $('w-sel').innerHTML = optionList(wells);
  if (prevW && wells.some((w) => w.id === prevW)) $('w-sel').value = prevW;
  $('export').disabled = false; $('grdecl').disabled = false;
}

async function setFiles(files) {
  try { S.project = readProject(files); } catch (e) { $('info').innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  S.wells.clear(); S.pvt = null;
  renderProject(false);
  selectGrid();
}

// Load the grid chosen in the dropdown, refill all property dropdowns, show grid statistics.
export function selectGrid() {
  const id = $('grid').value; S.grid = null; S.prop = null;
  if (!id) { $('stats').textContent = 'No grid in project.'; draw(); return; }
  try { S.grid = loadGrid(S.project, id); } catch (e) { $('stats').innerHTML = `<span class="err">${esc(e.message)}</span>`; draw(); return; }
  const grid = S.grid;
  const props = S.project.manifest.items.filter((i) => i.type === 'property' && i.gridId === id);
  const opts = optionList(props);
  $('prop').innerHTML = `<option value="">(none: layer index)</option>` + opts;
  for (const [sel, first] of [['v-poro', '(constant)'], ['g-cond', '(unconditional)'], ['v-sw', '(constant)'], ['d-perm', '(constant)']]) $(sel).innerHTML = `<option value="">${first}</option>` + opts;
  $('layer').max = grid.dims[2]; $('layer').value = 0; $('layerv').textContent = 'all';
  const s = gridStats(grid);
  $('stats').textContent = `dims ${grid.dims.join(' x ')}\ncells ${s.cells}, active ${s.active}\nbulk volume ${s.volume.toExponential(4)} (${S.project.manifest.crs.xyUnit}^3, approx.)\ncells with negative thickness: ${s.cellsWithNegativeThickness}\nz range ${s.zMin.toFixed(1)} to ${s.zMax.toFixed(1)}`;
  selectProp();
}
function selectProp() { S.prop = null; const id = $('prop').value; if (id) S.prop = loadProperty(S.project, id); draw(); }

// Add a grid built by a panel to the project and show it.
export function addGridItem(name, g) {
  const id = WF.addGridItem(ensureProject(), name, g);
  renderProject(); $('grid').value = id; selectGrid();
  return id;
}
// Add a property built by a panel to the project and show it.
export function addPropItem(name, gridId, data, unit, kind = 'continuous') {
  const id = WF.addPropItem(ensureProject(), name, gridId, data, unit, kind);
  renderProject();
  if (gridId === S.grid?.id) { selectGrid(); $('prop').value = id; selectProp(); } // refresh property dropdowns and show the new property
  return id;
}

export function initProjectPanel() {
  $('demo').onclick = async () => { const r = await fetch('demo.geoproj.zip'); await setFiles(await readZip(new Uint8Array(await r.arrayBuffer()))); };
  $('newproj').onclick = () => { S.project = WF.newProject('Zeuglodon Modeler project'); S.wells.clear(); S.pvt = null; renderProject(false); selectGrid(); };
  $('folder').onchange = async (e) => {
    const m = new Map(); const fl = [...e.target.files]; const root = fl[0]?.webkitRelativePath.split('/')[0] + '/';
    for (const f of fl) m.set(f.webkitRelativePath.slice(root.length), new Uint8Array(await f.arrayBuffer()));
    await setFiles(m);
  };
  $('zip').onchange = async (e) => setFiles(await readZip(new Uint8Array(await e.target.files[0].arrayBuffer())));
  $('export').onclick = () => {
    const { project } = S;
    touch(project.manifest, WF.APP, WF.VER);
    const files = new Map(project.files);
    files.set('project.json', new TextEncoder().encode(JSON.stringify(project.manifest, null, 2)));
    dl(project.manifest.project.name.replace(/[^\w-]+/g, '_') + '.geoproj.zip', new Blob([writeZip(files)], { type: 'application/zip' }));
  };
  $('grdecl').onclick = () => {
    const { grid, prop } = S; if (!grid) return;
    const props = prop && prop.data.length === grid.dims[0] * grid.dims[1] * grid.dims[2] ? { [prop.name.split(' ')[0].toUpperCase().replace(/[^A-Z0-9_]/g, '')]: prop.data } : {};
    dl(grid.name.replace(/[^\w-]+/g, '_') + '.GRDECL', writeGRDECL(grid, props));
  };
  $('grid').onchange = selectGrid; $('prop').onchange = selectProp;
}
