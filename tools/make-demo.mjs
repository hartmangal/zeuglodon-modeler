import fs from 'node:fs'; import { buildCornerPointGrid } from '../src/gridding.js'; import { writeArray, writeZip } from '../src/geoproj.js';
const ni = 20, nj = 16, nk = 6, dx = 50, dy = 50, top0 = 1800, thick = 60;
const files = new Map();
const dome = (x, y) => -80 * Math.exp(-(((x - 500) / 350) ** 2 + ((y - 400) / 300) ** 2));
const surf = (f) => { const nx = ni + 1, ny = nj + 1, z = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = f(i * dx, j * dy); return { origin: [0, 0], dx, dy, nx, ny, z }; };
const G = buildCornerPointGrid({ origin: [0, 0], dx, dy, ni, nj, nk, top: surf((x, y) => top0 + dome(x, y)), base: surf((x, y) => top0 + dome(x, y) + thick), faults: [{ axis: 'i', index: 12, throw: 25 }] });
const coord = G.coord, zcorn = G.zcorn;
const act = new Uint8Array(ni * nj * nk).fill(1);
const poro = new Float32Array(ni * nj * nk); for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) poro[(k * nj + j) * ni + i] = 0.12 + 0.02 * k + 0.05 * Math.exp(-(((i * dx - 500) / 300) ** 2 + ((j * dy - 400) / 250) ** 2));
const a = writeArray(files, 'grid-coord', 'float32', [(ni + 1) * (nj + 1), 6], coord), b = writeArray(files, 'grid-zcorn', 'float32', [zcorn.length], zcorn, { unit: 'm' }), c = writeArray(files, 'grid-actnum', 'uint8', [act.length], act), d = writeArray(files, 'prop-poro', 'float32', [poro.length], poro, { unit: 'fraction' });
const now = new Date().toISOString();
files.set('project.json', new TextEncoder().encode(JSON.stringify({ format: 'geoproj', formatVersion: '1.0.0-draft4', project: { name: 'Demo dome grid (synthetic)', uuid: '00000000-0000-4000-8000-0000000000d1', created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, generator: [{ app: 'resmodel-demo', version: '0.0.1', time: now }],
  items: [{ id: 'grid-1', type: 'grid3d', name: 'Dome grid 20x16x6 with one fault (throw 25 m)', storage: 'embedded', kind: 'cornerpoint', dims: [ni, nj, nk], coord: { array: a }, zcorn: { array: b }, actnum: { array: c } }, { id: 'poro-1', type: 'property', name: 'PORO (synthetic trend)', storage: 'embedded', gridId: 'grid-1', kind: 'continuous', unit: 'fraction', array: d }] }, null, 2)));
fs.writeFileSync('web/demo.geoproj.zip', writeZip(files)); console.log('demo written');
