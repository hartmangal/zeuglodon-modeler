import { writeGRDECL, buildCornerPointGrid } from '../src/gridding.js';
import { readProject, loadGrid, loadProperty, cellCorners, gridStats, writeZip, readZip, touch, writeArray } from '../src/geoproj.js';
import { validateManifest } from '../spec-geoproj/tools/validate-core.mjs';
import { sgs, cellCentres } from '../src/geostats.js';
import { parseLAS, minimumCurvature, blockLog } from '../src/wells.js';
import { prepareCells, inPlace, monteCarlo } from '../src/volumetrics.js';
import { blackOilTables, toMetric, swofTable, sgofTable, VISCOSITY_NOTE } from '../src/dynamic.js';
import { buildDeck, checkDeck, permArrays } from '../src/deck.js';
const $ = (id) => document.getElementById(id);
let project = null, grid = null, prop = null, view = { rx: -1.0, rz: 0.6, zoom: 1 };
const state = { pvt: null, wells: new Map() }; // pvt: metric tables from the fluid panel; wells: id -> {item, las, path}
const APP = 'resmodel', VER = '0.2.0-ui';
// viridis (perceptually uniform, colorblind-safe) sampled at 8 points
const VIR = [[68,1,84],[70,50,127],[54,92,141],[39,127,142],[31,161,135],[74,194,109],[159,218,58],[253,231,37]].map((c) => c);
const col = (t) => { t = Math.min(1, Math.max(0, t)) * (VIR.length - 1); const i = Math.min(VIR.length - 2, Math.floor(t)), f = t - i; return VIR[i].map((v, q) => Math.round(v + (VIR[i + 1][q] - v) * f)); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (id) => { const v = parseFloat($(id).value); if (!Number.isFinite(v)) throw new Error(`${id}: number required`); return v; };
const int = (id) => { const v = parseInt($(id).value, 10); if (!Number.isInteger(v)) throw new Error(`${id}: integer required`); return v; };
const dl = (name, content, type = 'text/plain') => { const blob = content instanceof Blob ? content : new Blob([content], { type }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); };
const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 8)}`;
const KNOWN_UI = new Set(['grid3d', 'property', 'well']);

function newProject(name) {
  const now = new Date().toISOString();
  return { manifest: { format: 'geoproj', formatVersion: '1.0.0-draft4', project: { name, uuid: crypto.randomUUID(), created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, generator: [{ app: APP, version: VER, time: now }], items: [] }, files: new Map(), validation: { errors: [], warnings: [] } };
}
const ensureProject = () => { if (!project) { project = newProject('Zeuglodon Modeler project'); } return project; };

function renderProject(keepGrid = true) {
  const m = project.manifest;
  $('info').textContent = `${m.project.name} (GeoProj ${m.formatVersion}), ${m.items.length} items, CRS ${m.crs.kind}${m.crs.epsg ? ' EPSG:' + m.crs.epsg : ''}`;
  $('items').innerHTML = m.items.map((i) => `<li>${esc(i.name)} <small>(${esc(i.type)}${['seismic3d', 'seismic2d'].includes(i.type) || KNOWN_UI.has(i.type) ? '' : ', not supported by this app, kept'})</small></li>`).join('');
  const rfs = (p, sizeOnly) => { const f = project.files.get(p); if (!f) return null; return sizeOnly ? f.byteLength : JSON.parse(new TextDecoder().decode(f)); };
  const v = validateManifest(m, rfs); project.validation = v;
  $('valid').innerHTML = [...v.errors.map((e) => `<span class="err">ERROR ${esc(e)}</span>`), ...v.warnings.map((w) => `<span class="warn">WARN ${esc(w)}</span>`)].join('\n') || 'Valid.';
  const grids = m.items.filter((i) => i.type === 'grid3d'); const prev = keepGrid ? $('grid').value : '';
  $('grid').innerHTML = grids.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
  if (prev && grids.some((g) => g.id === prev)) $('grid').value = prev;
  const wells = m.items.filter((i) => i.type === 'well'); const prevW = $('w-sel').value;
  $('w-sel').innerHTML = wells.map((w) => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
  if (prevW && wells.some((w) => w.id === prevW)) $('w-sel').value = prevW;
  $('export').disabled = false; $('grdecl').disabled = false;
}

async function setFiles(files) {
  try { project = readProject(files); } catch (e) { $('info').innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  state.wells.clear(); state.pvt = null;
  renderProject(false);
  selectGrid();
}

function selectGrid() {
  const id = $('grid').value; grid = null; prop = null;
  if (!id) { $('stats').textContent = 'No grid in project.'; draw(); return; }
  try { grid = loadGrid(project, id); } catch (e) { $('stats').innerHTML = `<span class="err">${esc(e.message)}</span>`; draw(); return; }
  const props = project.manifest.items.filter((i) => i.type === 'property' && i.gridId === id);
  const opts = props.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('prop').innerHTML = `<option value="">(none: layer index)</option>` + opts;
  $('v-poro').innerHTML = `<option value="">(constant)</option>` + opts;
  $('g-cond').innerHTML = `<option value="">(unconditional)</option>` + opts;
  $('v-sw').innerHTML = `<option value="">(constant)</option>` + opts;
  $('d-perm').innerHTML = `<option value="">(constant)</option>` + opts;
  $('layer').max = grid.dims[2]; $('layer').value = 0; $('layerv').textContent = 'all';
  const s = gridStats(grid);
  $('stats').textContent = `dims ${grid.dims.join(' x ')}\ncells ${s.cells}, active ${s.active}\nbulk volume ${s.volume.toExponential(4)} (${project.manifest.crs.xyUnit}^3, approx.)\ncells with negative thickness: ${s.cellsWithNegativeThickness}\nz range ${s.zMin.toFixed(1)} to ${s.zMax.toFixed(1)}`;
  selectProp();
}
function selectProp() { prop = null; const id = $('prop').value; if (id) prop = loadProperty(project, id); draw(); }

function addGridItem(name, g) {
  const p = ensureProject(), id = uid('grid');
  writeArray(p.files, `${id}-coord`, 'float32', [g.coord.length], g.coord);
  writeArray(p.files, `${id}-zcorn`, 'float32', [g.zcorn.length], g.zcorn);
  writeArray(p.files, `${id}-actnum`, 'uint8', [g.actnum.length], g.actnum);
  p.manifest.items.push({ id, type: 'grid3d', name, storage: 'embedded', kind: 'cornerpoint', dims: [...g.dims], coord: { array: `data/${id}-coord.json` }, zcorn: { array: `data/${id}-zcorn.json` }, actnum: { array: `data/${id}-actnum.json` } });
  renderProject(); $('grid').value = id; selectGrid();
  return id;
}
function addPropItem(name, gridId, data, unit, kind = 'continuous') {
  const p = ensureProject(), id = uid('prop');
  writeArray(p.files, id, 'float32', [data.length], data);
  p.manifest.items.push({ id, type: 'property', name, storage: 'embedded', gridId, kind, unit, array: `data/${id}.json` });
  renderProject();
  if (gridId === grid?.id) { selectGrid(); $('prop').value = id; selectProp(); } // refresh property dropdowns and show the new property
  return id;
}

function draw() {
  const cv = $('cv'), dpr = devicePixelRatio || 1; cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
  $('legend').innerHTML = '';
  if (!grid) { g.fillStyle = '#555'; g.fillText('Load or build a project containing a corner-point grid.', 20, 30); return; }
  const [ni, nj, nk] = grid.dims, ve = $('vert').checked ? 5 : 1, layer = +$('layer').value;
  const c = new Float64Array(24);
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) { cellCorners(grid, i, j, k, c); for (let q = 0; q < 8; q++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], c[q * 3 + a]); mx[a] = Math.max(mx[a], c[q * 3 + a]); } }
  const ctr = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2], span = Math.max(mx[0] - mn[0], mx[1] - mn[1], (mx[2] - mn[2]) * ve, 1e-9);
  const cx = Math.cos(view.rx), sx = Math.sin(view.rx), cz = Math.cos(view.rz), sz = Math.sin(view.rz);
  const W = cv.clientWidth, H = cv.clientHeight, sc = 0.6 * Math.min(W, H) / span * view.zoom;
  const proj = (x, y, z) => { x -= ctr[0]; y -= ctr[1]; z = (z - ctr[2]) * ve; const x1 = x * cz - y * sz, y1 = x * sz + y * cz; const y2 = y1 * cx - (-z) * sx, d = y1 * sx + (-z) * cx; return [W / 2 + x1 * sc, H / 2 - y2 * sc, d]; };
  let vmin = 0, vmax = Math.max(1, nk - 1);
  if (prop) { vmin = Infinity; vmax = -Infinity; for (const v of prop.data) { if (!Number.isFinite(v)) continue; if (v < vmin) vmin = v; if (v > vmax) vmax = v; } if (!Number.isFinite(vmin) || vmin === vmax) { vmin = 0; vmax = 1; } }
  const faces = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]; // corner indices
  const polys = [];
  for (let k = 0; k < nk; k++) { if (layer && k !== layer - 1) continue; for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const idx = (k * nj + j) * ni + i; if (grid.actnum && !grid.actnum[idx]) continue; cellCorners(grid, i, j, k, c);
    const pts = []; for (let q = 0; q < 8; q++) pts.push(proj(c[q * 3], c[q * 3 + 1], c[q * 3 + 2]));
    const v = prop ? prop.data[idx] : k; const rgb = Number.isFinite(v) ? col((v - vmin) / (vmax - vmin)) : [180, 180, 180];
    for (const f of faces) { const p = f.map((q) => pts[q]); polys.push({ p, d: (p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4, rgb }); }
  } }
  polys.sort((a, b) => a.d - b.d);
  g.lineJoin = 'round';
  for (const { p, rgb } of polys) { g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (let q = 1; q < 4; q++) g.lineTo(p[q][0], p[q][1]); g.closePath(); g.fillStyle = `rgb(${rgb})`; g.fill(); if ($('edges').checked) { g.strokeStyle = '#000a'; g.lineWidth = 0.7; g.stroke(); } }
  const o = proj(mn[0], mn[1], mx[2]); for (const [lab, x, y, z] of [['X (east)', mx[0], mn[1], mx[2]], ['Y (north)', mn[0], mx[1], mx[2]], ['Z (depth)', mn[0], mn[1], mn[2]]]) { const e = proj(x, y, z); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(o[0], o[1]); g.lineTo(e[0], e[1]); g.stroke(); g.fillStyle = '#000'; g.font = '12px system-ui'; g.fillText(lab, e[0] + 4, e[1] - 4); }
  const lg = []; for (let q = 0; q <= 4; q++) { const t = q / 4, v = vmin + t * (vmax - vmin); lg.push(`<div><span style="display:inline-block;width:24px;height:12px;background:rgb(${col(t)});border:1px solid #000"></span> ${v.toPrecision(4)}</div>`); }
  $('legend').innerHTML = `<b>${prop ? esc(prop.name) + (prop.unit ? ' [' + esc(prop.unit) + ']' : '') : 'Layer index (0 = top)'}</b>` + lg.reverse().join('');
}

// ---- load/save project ----
$('demo').onclick = async () => { const r = await fetch('1-demo.geoproj.zip'); await setFiles(await readZip(new Uint8Array(await r.arrayBuffer()))); };
$('newproj').onclick = () => { project = newProject('Zeuglodon Modeler project'); state.wells.clear(); state.pvt = null; renderProject(false); selectGrid(); };
$('folder').onchange = async (e) => { const m = new Map(); const fl = [...e.target.files]; const root = fl[0]?.webkitRelativePath.split('/')[0] + '/'; for (const f of fl) m.set(f.webkitRelativePath.slice(root.length), new Uint8Array(await f.arrayBuffer())); await setFiles(m); };
$('zip').onchange = async (e) => setFiles(await readZip(new Uint8Array(await e.target.files[0].arrayBuffer())));
$('export').onclick = () => { touch(project.manifest, APP, VER); const files = new Map(project.files); files.set('project.json', new TextEncoder().encode(JSON.stringify(project.manifest, null, 2))); dl(project.manifest.project.name.replace(/[^\w-]+/g, '_') + '.geoproj.zip', new Blob([writeZip(files)], { type: 'application/zip' })); };
$('grdecl').onclick = () => { if (!grid) return; const props = prop && prop.data.length === grid.dims[0] * grid.dims[1] * grid.dims[2] ? { [prop.name.split(' ')[0].toUpperCase().replace(/[^A-Z0-9_]/g, '')]: prop.data } : {}; dl(grid.name.replace(/[^\w-]+/g, '_') + '.GRDECL', writeGRDECL(grid, props)); };
$('grid').onchange = selectGrid; $('prop').onchange = selectProp;
for (const id of ['edges', 'vert']) $(id).onchange = draw;
$('layer').oninput = () => { $('layerv').textContent = +$('layer').value ? 'layer ' + $('layer').value : 'all'; draw(); };
const cv = $('cv'); let drag = null;
cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
cv.onpointermove = (e) => { if (!drag) return; view.rz += (e.clientX - drag[0]) * 0.01; view.rx = Math.max(-1.55, Math.min(0, view.rx + (e.clientY - drag[1]) * 0.01)); drag = [e.clientX, e.clientY]; draw(); };
cv.onpointerup = () => { drag = null; };
cv.onwheel = (e) => { e.preventDefault(); view.zoom *= e.deltaY < 0 ? 1.1 : 1 / 1.1; draw(); };
cv.onkeydown = (e) => { const k = e.key; if (k === 'ArrowLeft') view.rz -= 0.1; else if (k === 'ArrowRight') view.rz += 0.1; else if (k === 'ArrowUp') view.rx = Math.max(-1.55, view.rx - 0.1); else if (k === 'ArrowDown') view.rx = Math.min(0, view.rx + 0.1); else if (k === '+' || k === '=') view.zoom *= 1.1; else if (k === '-') view.zoom /= 1.1; else return; e.preventDefault(); draw(); };
addEventListener('resize', draw); draw();
if (location.search.includes('demo=1')) $('demo').click();

// ---- build grid ----
$('b-go').onclick = () => {
  $('b-msg').textContent = ''; $('b-msg').className = '';
  try {
    const ni = int('b-ni'), nj = int('b-nj'), nk = int('b-nk'), dx = num('b-dx'), dy = num('b-dy'), zt = num('b-top'), zb = num('b-base');
    if (!(zb > zt)) throw new Error('base depth must exceed top depth');
    let faults = []; const ft = $('b-faults').value.trim();
    if (ft) { faults = JSON.parse(ft); if (!Array.isArray(faults)) throw new Error('faults must be a JSON array'); }
    const flat = (z) => ({ origin: [0, 0], dx: ni * dx, dy: nj * dy, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
    const t0 = performance.now();
    const g = buildCornerPointGrid({ origin: [0, 0], dx, dy, ni, nj, nk, top: flat(zt), base: flat(zb), faults });
    const fname = faults.length ? `, ${faults.length} fault${faults.length > 1 ? 's' : ''}` : '';
    addGridItem(`Grid ${ni}x${nj}x${nk}${fname}`, g);
    $('b-msg').textContent = ` built in ${(performance.now() - t0).toFixed(0)} ms`; $('b-msg').className = 'ok';
  } catch (e) { $('b-msg').textContent = ' ' + e.message; $('b-msg').className = 'err'; }
};

// ---- wells ----
function wellCurveOptions(w) { $('w-curve').innerHTML = w.las.curves.map((c, i) => i ? `<option value="${i}">${esc(c.mnemonic)}${c.unit ? ' (' + esc(c.unit) + ')' : ''}</option>` : '').join(''); }
function refreshWellInfo() {
  const w = state.wells.get($('w-sel').value);
  $('w-info').textContent = w ? `${w.las.data[0].length} samples, ${w.las.curves.length} curves${w.path ? ', path computed' : ''}` : 'no well';
  if (w) wellCurveOptions(w);
}
$('w-las').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const text = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
  try {
    const las = parseLAS(text);
    const p = ensureProject(); const id = uid('well');
    const name = las.well.WELL && las.well.WELL !== '~' ? las.well.WELL : f.name.replace(/\.las$/i, '');
    p.files.set(`wells/${id}.las`, new TextEncoder().encode(text));
    const item = { id, type: 'well', name, storage: 'embedded', path: `wells/${id}.las` };
    p.manifest.items.push(item);
    state.wells.set(id, { item, las, path: null });
    renderProject(); $('w-sel').value = id; refreshWellInfo();
  } catch (err) { $('w-info').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
};
$('w-sel').onchange = () => {
  const id = $('w-sel').value;
  if (id && !state.wells.has(id)) { // well from a loaded project: parse its stored LAS
    const it = project.manifest.items.find((x) => x.id === id);
    try { const las = parseLAS(new TextDecoder().decode(project.files.get(it.path))); state.wells.set(id, { item: it, las, path: null }); } catch (e) { $('w-info').innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  }
  refreshWellInfo();
};
$('w-path').onclick = () => {
  $('w-pathmsg').textContent = ''; $('w-pathmsg').className = '';
  const w = state.wells.get($('w-sel').value);
  try {
    if (!w) throw new Error('import a LAS file first');
    if (!grid) throw new Error('select a grid first');
    const rows = $('w-survey').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[,\s]+/).map(Number));
    if (rows.some((r) => r.length !== 3 || r.some((v) => !Number.isFinite(v)))) throw new Error('survey must be rows of md,inc,azi');
    w.path = minimumCurvature(rows, num('w-x'), num('w-y'), num('w-z'));
    const last = w.path.md.length - 1;
    $('w-pathmsg').textContent = ` path: ${w.path.md.length} stations, TD ${w.path.md[last].toFixed(1)} MD / ${w.path.z[last].toFixed(1)} TVD at (${w.path.x[last].toFixed(1)}, ${w.path.y[last].toFixed(1)})`; $('w-pathmsg').className = 'ok';
  } catch (e) { $('w-pathmsg').textContent = ' ' + e.message; $('w-pathmsg').className = 'err'; }
};
$('w-block').onclick = () => {
  $('w-blockmsg').textContent = ''; $('w-blockmsg').className = '';
  const w = state.wells.get($('w-sel').value);
  try {
    if (!w || !w.path) throw new Error('compute the well path first');
    if (!grid) throw new Error('select a grid first');
    const ci = +$('w-curve').value; if (!ci) throw new Error('choose a curve');
    const log = { md: w.las.data[0], values: w.las.data[ci] };
    const blocked = blockLog(grid, w.path, log, $('w-method').value);
    if (!blocked.size) throw new Error('no log samples fell inside the grid');
    const [ni, nj, nk] = grid.dims, data = new Float32Array(ni * nj * nk).fill(NaN);
    for (const [idx, b] of blocked) data[idx] = b.value;
    const name = `${w.las.curves[ci].mnemonic} blocked (${w.item.name})`;
    addPropItem(name, grid.id, data, w.las.curves[ci].unit || '');
    $('w-blockmsg').textContent = ` ${blocked.size} cells blocked -> "${name}"`; $('w-blockmsg').className = 'ok';
  } catch (e) { $('w-blockmsg').textContent = ' ' + e.message; $('w-blockmsg').className = 'err'; }
};

// ---- SGS property ----
$('g-go').onclick = () => {
  $('g-msg').textContent = ''; $('g-msg').className = '';
  try {
    if (!grid) throw new Error('select a grid first');
    const condId = $('g-cond').value;
    let hard = [];
    if (condId) { const cd = loadProperty(project, condId).data; for (let i = 0; i < cd.length; i++) if (Number.isFinite(cd[i])) hard.push({ cell: i, value: cd[i] }); }
    const ref = $('g-ref').value.split(/[,\s]+/).map(Number).filter((v) => Number.isFinite(v));
    if (ref.length < 2 && !hard.length) throw new Error('give at least 2 reference values or a conditioning property');
    const model = { type: $('g-type').value, sill: num('g-sill'), nugget: num('g-nug'), ranges: [num('g-rx'), num('g-ry'), num('g-rz')], azimuth: num('g-az') };
    const centres = cellCentres(grid);
    const t0 = performance.now();
    const data = sgs(centres, hard, { model, reference: ref.length >= 2 ? ref : undefined, seed: int('g-seed') });
    const ms = performance.now() - t0;
    const name = $('g-name').value.trim() || 'SGS property';
    addPropItem(name, grid.id, data, 'fraction');
    $('g-msg').textContent = ` ${grid.dims[0] * grid.dims[1] * grid.dims[2]} cells${hard.length ? `, conditioned on ${hard.length} cells` : ''} in ${(ms / 1000).toFixed(2)} s -> "${name}"`; $('g-msg').className = 'ok';
  } catch (e) { $('g-msg').textContent = ' ' + e.message; $('g-msg').className = 'err'; }
};

// ---- volumetrics ----
const propOrConst = (selId, constId) => { const id = $(selId).value; return id ? loadProperty(project, id).data : num(constId); };
$('v-go').onclick = () => {
  try {
    if (!grid) throw new Error('select a grid first');
    const cells = prepareCells(grid);
    const t0 = performance.now();
    const r = inPlace(cells, { contact: num('v-owc'), fluid: 'oil', fvf: num('v-bo'), sw: propOrConst('v-sw', 'v-swc'), poro: propOrConst('v-poro', 'v-poroc'), ntg: num('v-ntg') });
    $('v-out').textContent = `GRV above contact ${r.grv.toExponential(4)} m3\npore volume ${r.pv.toExponential(4)} m3\nHCPV ${r.hcpv.toExponential(4)} m3\nSTOIIP ${r.inPlaceSm3.toExponential(4)} Sm3 = ${r.inPlaceMMstb.toFixed(3)} MMstb\n(${(performance.now() - t0).toFixed(0)} ms)`;
  } catch (e) { $('v-out').innerHTML = `<span class="err">${esc(e.message)}</span>`; }
};
$('v-mc').onclick = () => {
  try {
    if (!grid) throw new Error('select a grid first');
    const dists = JSON.parse($('v-dists').value);
    const cells = prepareCells(grid);
    const base = { contact: num('v-owc'), fluid: 'oil', fvf: num('v-bo'), sw: propOrConst('v-sw', 'v-swc'), poro: propOrConst('v-poro', 'v-poroc'), ntg: num('v-ntg') };
    const t0 = performance.now();
    const r = monteCarlo(cells, base, dists, int('v-n'), int('v-seed'));
    $('v-out').textContent = `Monte Carlo STOIIP, ${r.n} realizations, seed ${r.seed} (${((performance.now() - t0) / 1000).toFixed(1)} s)\nP90 ${r.P90.toExponential(4)} | P50 ${r.P50.toExponential(4)} | P10 ${r.P10.toExponential(4)} Sm3\nmean ${r.mean.toExponential(4)}  sd ${r.sd.toExponential(4)}\nmin ${r.min.toExponential(4)}  max ${r.max.toExponential(4)}\nP90/P50/P10 in MMstb: ${(r.P90 * 6.28981 / 1e6).toFixed(3)} / ${(r.P50 * 6.28981 / 1e6).toFixed(3)} / ${(r.P10 * 6.28981 / 1e6).toFixed(3)}\n(exceedance convention: P90 is the value exceeded with 90% probability)`;
  } catch (e) { $('v-out').innerHTML = `<span class="err">${esc(e.message)}</span>`; }
};

// ---- fluid and relperm tables ----
$('f-go').onclick = () => {
  $('f-msg').textContent = ''; $('f-msg').className = '';
  try {
    const f = { api: num('f-api'), gasGravity: num('f-gg'), tempF: num('f-t'), rsi: num('f-rs') };
    const raw = blackOilTables(f, { pMax: num('f-pmax') });
    const m = toMetric(raw);
    const swof = swofTable({ swc: num('f-swc'), sorw: num('f-sorw'), krwe: num('f-krwe'), kroe: num('f-kroe'), nw: num('f-nw'), no: num('f-no'), pe: num('f-pe'), lambda: num('f-lam') });
    const sgof = sgofTable({ swc: num('f-swc'), sorg: num('f-sorg'), sgc: num('f-sgc'), krge: num('f-krge'), kroge: num('f-kroge'), ng: num('f-ng'), nog: num('f-nog') });
    state.pvt = { swof, sgof, pvdg: m.pvdg, pvto: m.pvto, pvtw: m.pvtw, density: m.density };
    const pb = raw.pbInitial;
    $('f-out').textContent = `bubble point ${pb.toFixed(0)} psia = ${(pb * 0.0689476).toFixed(1)} bar\nPVTO: ${m.pvto.length} Rs nodes, PVDG: ${m.pvdg.length} rows, SWOF/SGOF: ${swof.length} rows each\ndensities (kg/m3): oil ${m.density.oil.toFixed(1)}, water ${m.density.water.toFixed(1)}, gas ${m.density.gas.toFixed(2)}\nBo at bubble point ${m.pvto[m.pvto.length - 1].bo.toFixed(3)}`;
    $('f-msg').textContent = ' tables ready for deck export'; $('f-msg').className = 'ok';
    if (raw.warnings.length) $('f-out').textContent += '\nwarnings: ' + raw.warnings.join('; ');
    $('f-out').textContent += '\nNOTE: ' + VISCOSITY_NOTE;
  } catch (e) { state.pvt = null; $('f-msg').textContent = ' ' + e.message; $('f-msg').className = 'err'; $('f-out').textContent = ''; }
};

// ---- deck export ----
let deckText = null, deckGrdecl = null;
$('d-go').onclick = () => {
  $('d-msg').textContent = ''; $('d-msg').className = ''; deckText = deckGrdecl = null; $('d-dldata').disabled = $('d-dlgrid').disabled = true;
  try {
    if (!grid) throw new Error('select a grid first');
    if (!state.pvt) throw new Error('compute the fluid and relperm tables first (panel above)');
    const wells = JSON.parse($('d-wells').value);
    if (!Array.isArray(wells) || !wells.length) throw new Error('wells must be a non-empty JSON array');
    const [ni, nj, nk] = grid.dims;
    for (const w of wells) {
      if (!w.name || !['PROD', 'INJ'].includes(w.type)) throw new Error('each well needs name and type PROD|INJ');
      for (const c of ['i', 'j', 'k1', 'k2']) if (!Number.isInteger(w[c])) throw new Error(`well ${w.name}: ${c} must be an integer`);
      if (w.i < 1 || w.i > ni || w.j < 1 || w.j > nj || w.k1 < 1 || w.k2 > nk || w.k1 > w.k2) throw new Error(`well ${w.name}: completion outside the grid`);
      if (!(w.rate > 0)) throw new Error(`well ${w.name}: rate must be > 0`);
    }
    const n = ni * nj * nk;
    const permSel = $('d-perm').value;
    const permx = permSel ? loadProperty(project, permSel).data : new Float32Array(n).fill(num('d-permc'));
    const stats = gridStats(grid);
    const gocIn = num('d-goc');
    const sim = {
      title: $('d-title').value, units: 'METRIC', start: $('d-start').value.trim(), end: $('d-end').value.trim(),
      phases: ['OIL', 'WATER', 'GAS'], dissolvedGas: true, grid, gridFile: 'GRID.GRDECL',
      tables: state.pvt,
      wells: wells.map((w) => ({ name: w.name, type: w.type, i: w.i, j: w.j, completions: [{ i: w.i, j: w.j, k1: w.k1, k2: w.k2 }], control: { mode: w.type === 'INJ' ? 'RATE' : 'ORAT', value: w.rate } })),
      events: [], eq: { datum: num('d-datum'), pDatum: num('d-p'), owc: num('d-owc'), goc: gocIn > 0 ? gocIn : null }, rock: { pref: num('d-pref'), cr: num('d-cr') },
    };
    deckText = buildDeck(sim);
    const check = checkDeck(deckText, { dims: grid.dims, zRange: [stats.zMin, stats.zMax] });
    deckGrdecl = writeGRDECL(grid, permArrays(permx, num('d-kvkh')));
    $('d-out').innerHTML = (check.errors.length ? check.errors.map((e) => `<span class="err">ERROR ${esc(e)}</span>`).join('\n') : '<span class="ok">structural check: no errors (our own checker, not an Eclipse parser)</span>')
      + (check.warnings.length ? '\n' + check.warnings.map((w) => `<span class="warn">WARN ${esc(w)}</span>`).join('\n') : '');
    if (!check.errors.length) { $('d-dldata').disabled = $('d-dlgrid').disabled = false; $('d-msg').textContent = ` deck built (${deckText.split('\n').length} lines)`; $('d-msg').className = 'ok'; }
  } catch (e) { $('d-msg').textContent = ' ' + e.message; $('d-msg').className = 'err'; $('d-out').textContent = ''; }
};
$('d-dldata').onclick = () => deckText && dl(($('d-title').value.trim().replace(/[^\w-]+/g, '_') || 'CASE') + '.DATA', deckText);
$('d-dlgrid').onclick = () => deckGrdecl && dl('GRID.GRDECL', deckGrdecl);
