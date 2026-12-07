// Modelling workflows with no DOM: each function takes plain values and returns plain results or throws Error(message).
// The viewer (web/app.js) only reads form fields, calls these, and shows the result. Moved out of web/app.js (builder A, engine).
import { buildCornerPointGrid, writeGRDECL } from './gridding.js';
import { loadProperty, gridStats, writeArray } from './geoproj.js';
import { sgs, cellCentres } from './geostats.js';
import { parseLAS, minimumCurvature, blockLog } from './wells.js';
import { prepareCells, inPlace, monteCarlo, BBL_PER_M3 } from './volumetrics.js';
import { blackOilTables, toMetric, swofTable, sgofTable, VISCOSITY_NOTE } from './dynamic.js';
export { VISCOSITY_NOTE }; // re-exported so the viewer imports it from the seam
import { buildDeck, checkDeck, permArrays } from './deck.js';

export const APP = 'resmodel', VER = '0.2.0-ui';
export const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

// ---- project items ----
export function newProject(name) {
  const now = new Date().toISOString();
  return { manifest: { format: 'geoproj', formatVersion: '1.0.0-draft4', project: { name, uuid: crypto.randomUUID(), created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, generator: [{ app: APP, version: VER, time: now }], items: [] }, files: new Map(), validation: { errors: [], warnings: [] } };
}
export function addGridItem(p, name, g) {
  const id = uid('grid');
  writeArray(p.files, `${id}-coord`, 'float32', [g.coord.length], g.coord);
  writeArray(p.files, `${id}-zcorn`, 'float32', [g.zcorn.length], g.zcorn);
  writeArray(p.files, `${id}-actnum`, 'uint8', [g.actnum.length], g.actnum);
  p.manifest.items.push({ id, type: 'grid3d', name, storage: 'embedded', kind: 'cornerpoint', dims: [...g.dims], coord: { array: `data/${id}-coord.json` }, zcorn: { array: `data/${id}-zcorn.json` }, actnum: { array: `data/${id}-actnum.json` } });
  return id;
}
export function addPropItem(p, name, gridId, data, unit, kind = 'continuous') {
  const id = uid('prop');
  writeArray(p.files, id, 'float32', [data.length], data);
  p.manifest.items.push({ id, type: 'property', name, storage: 'embedded', gridId, kind, unit, array: `data/${id}.json` });
  return id;
}

// ---- build grid: {ni,nj,nk,dx,dy,top,base,faults?: array|json text} -> {grid, name} ----
export function buildGridFromParams({ ni, nj, nk, dx, dy, top, base, faults = [] }) {
  if (!(base > top)) throw new Error('base depth must exceed top depth');
  if (typeof faults === 'string') { const t = faults.trim(); faults = t ? JSON.parse(t) : []; }
  if (!Array.isArray(faults)) throw new Error('faults must be a JSON array');
  const flat = (z) => ({ origin: [0, 0], dx: ni * dx, dy: nj * dy, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
  const grid = buildCornerPointGrid({ origin: [0, 0], dx, dy, ni, nj, nk, top: flat(top), base: flat(base), faults });
  const fname = faults.length ? `, ${faults.length} fault${faults.length > 1 ? 's' : ''}` : '';
  return { grid, name: `Grid ${ni}x${nj}x${nk}${fname}` };
}

// ---- wells ----
export function importLas(p, text, fileName) {
  const las = parseLAS(text), id = uid('well');
  const name = las.well.WELL && las.well.WELL !== '~' ? las.well.WELL : fileName.replace(/\.las$/i, '');
  p.files.set(`wells/${id}.las`, new TextEncoder().encode(text));
  const item = { id, type: 'well', name, storage: 'embedded', path: `wells/${id}.las` };
  p.manifest.items.push(item);
  return { id, entry: { item, las, path: null } };
}
export function wellFromProjectItem(p, id) { const it = p.manifest.items.find((x) => x.id === id); return { item: it, las: parseLAS(new TextDecoder().decode(p.files.get(it.path))), path: null }; }
export function parseSurvey(text) {
  const rows = text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[,\s]+/).map(Number));
  if (rows.some((r) => r.length !== 3 || r.some((v) => !Number.isFinite(v)))) throw new Error('survey must be rows of md,inc,azi');
  return rows;
}
export function computeWellPath(w, grid, surveyText, x0, y0, z0) {
  if (!w) throw new Error('import a LAS file first');
  if (!grid) throw new Error('select a grid first');
  return minimumCurvature(parseSurvey(surveyText), x0, y0, z0);
}
// returns {data (Float32Array, NaN where no log), count, name, unit}
export function blockWellCurve(w, grid, curveIdx, method) {
  if (!w || !w.path) throw new Error('compute the well path first');
  if (!grid) throw new Error('select a grid first');
  if (!curveIdx) throw new Error('choose a curve');
  const blocked = blockLog(grid, w.path, { md: w.las.data[0], values: w.las.data[curveIdx] }, method);
  if (!blocked.size) throw new Error('no log samples fell inside the grid');
  const [ni, nj, nk] = grid.dims, data = new Float32Array(ni * nj * nk).fill(NaN);
  for (const [idx, b] of blocked) data[idx] = b.value;
  return { data, count: blocked.size, name: `${w.las.curves[curveIdx].mnemonic} blocked (${w.item.name})`, unit: w.las.curves[curveIdx].unit || '' };
}

// ---- SGS: {conditionId?, refText, model, seed} ----
export function runSgs(project, grid, { conditionId, refText, model, seed }) {
  if (!grid) throw new Error('select a grid first');
  const hard = [];
  if (conditionId) { const cd = loadProperty(project, conditionId).data; for (let i = 0; i < cd.length; i++) if (Number.isFinite(cd[i])) hard.push({ cell: i, value: cd[i] }); }
  const ref = refText.split(/[,\s]+/).map(Number).filter((v) => Number.isFinite(v));
  if (ref.length < 2 && !hard.length) throw new Error('give at least 2 reference values or a conditioning property');
  const t0 = performance.now();
  const data = sgs(cellCentres(grid), hard, { model, reference: ref.length >= 2 ? ref : undefined, seed });
  return { data, hardCount: hard.length, ms: performance.now() - t0 };
}

// ---- volumetrics: base = {contact, fvf, sw, poro, ntg} (sw/poro: number or array) ----
export function runInPlace(grid, base) {
  if (!grid) throw new Error('select a grid first');
  const t0 = performance.now(); const r = inPlace(prepareCells(grid), { fluid: 'oil', ...base });
  return { ...r, ms: performance.now() - t0 };
}
export function runMonteCarlo(grid, base, dists, n, seed) {
  if (!grid) throw new Error('select a grid first');
  const d = typeof dists === 'string' ? JSON.parse(dists) : dists;
  const cells = prepareCells(grid), t0 = performance.now();
  const r = monteCarlo(cells, { fluid: 'oil', ...base }, d, n, seed);
  const mm = (v) => v * BBL_PER_M3 / 1e6; // oil only: surface m3 -> million stock tank barrels
  return { ...r, mmstb: { P90: mm(r.P90), P50: mm(r.P50), P10: mm(r.P10), mean: mm(r.mean), min: mm(r.min), max: mm(r.max) }, ms: performance.now() - t0 };
}

// ---- fluid and relperm: {fluid:{api,gasGravity,tempF,rsi}, pMax, swof:{...}, sgof:{...}} -> {pvt, raw, metric} ----
export function buildFluidTables({ fluid, pMax, swof, sgof }) {
  const raw = blackOilTables(fluid, { pMax }), m = toMetric(raw);
  const sw = swofTable(swof), sg = sgofTable(sgof);
  return { pvt: { swof: sw, sgof: sg, pvdg: m.pvdg, pvto: m.pvto, pvtw: m.pvtw, density: m.density }, raw, metric: m, swofRows: sw.length, sgofRows: sg.length };
}

// ---- deck export ----
export function validateDeckWells(wells, dims) {
  if (!Array.isArray(wells) || !wells.length) throw new Error('wells must be a non-empty JSON array');
  const [ni, nj, nk] = dims;
  for (const w of wells) {
    if (!w.name || !['PROD', 'INJ'].includes(w.type)) throw new Error('each well needs name and type PROD|INJ');
    for (const c of ['i', 'j', 'k1', 'k2']) if (!Number.isInteger(w[c])) throw new Error(`well ${w.name}: ${c} must be an integer`);
    if (w.i < 1 || w.i > ni || w.j < 1 || w.j > nj || w.k1 < 1 || w.k2 > nk || w.k1 > w.k2) throw new Error(`well ${w.name}: completion outside the grid`);
    if (!(w.rate > 0)) throw new Error(`well ${w.name}: rate must be > 0`);
  }
}
// p: {title,start,end,wells(array),permx (array),kvkh,datum,pDatum,owc,goc,pref,cr}; returns {deckText, grdecl, check}
export function buildDeckPackage(grid, pvt, p) {
  if (!grid) throw new Error('select a grid first');
  if (!pvt) throw new Error('compute the fluid and relperm tables first (panel above)');
  validateDeckWells(p.wells, grid.dims);
  const stats = gridStats(grid);
  const sim = {
    title: p.title, units: 'METRIC', start: p.start, end: p.end, phases: ['OIL', 'WATER', 'GAS'], dissolvedGas: true, grid, gridFile: 'GRID.GRDECL', tables: pvt,
    wells: p.wells.map((w) => ({ name: w.name, type: w.type, i: w.i, j: w.j, completions: [{ i: w.i, j: w.j, k1: w.k1, k2: w.k2 }], control: { mode: w.type === 'INJ' ? 'RATE' : 'ORAT', value: w.rate } })),
    events: [], eq: { datum: p.datum, pDatum: p.pDatum, owc: p.owc, goc: p.goc > 0 ? p.goc : null }, rock: { pref: p.pref, cr: p.cr },
  };
  const deckText = buildDeck(sim);
  const check = checkDeck(deckText, { dims: grid.dims, zRange: [stats.zMin, stats.zMax] });
  return { deckText, check, grdecl: writeGRDECL(grid, permArrays(p.permx, p.kvkh)) };
}
