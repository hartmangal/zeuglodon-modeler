import assert from 'node:assert';
import { parseLAS, minimumCurvature, pathAt, locateCell, blockLog } from '../src/wells.js';
import { buildCornerPointGrid } from '../src/gridding.js';
const near = (a, b, t = 1e-6, m = '') => assert.ok(Math.abs(a - b) < t, `${m} ${a} vs ${b}`);
const las = `~VERSION INFORMATION\n VERS. 2.0 : CWLS\n WRAP. NO : one line\n~WELL INFORMATION\n STRT.M 1000.0 : START\n NULL. -999.25 : NULL\n WELL. TEST-1 : WELL\n~CURVE INFORMATION\n DEPT.M : Depth\n GR.GAPI : Gamma\n PHIE.V/V : Porosity\n~A\n1000 50 0.10\n1001 60 0.20\n1002 -999.25 0.30\n`;
const l = parseLAS(las); assert.deepStrictEqual(l.curves.map((c) => c.mnemonic), ['DEPT', 'GR', 'PHIE']); assert.ok(Number.isNaN(l.data[1][2])); assert.strictEqual(l.well.WELL, 'TEST-1'); near(l.data[2][2], 0.3);
assert.throws(() => parseLAS('~C\n DEPT.M : d\n GR.X : g\n~A\n1 2 3'), /multiple/);
// min curvature: vertical, horizontal, and a 90-degree arc with exact analytic result
let p = minimumCurvature([[0, 0, 0], [100, 0, 0]]); near(p.z[1], 100); near(p.x[1], 0);
p = minimumCurvature([[0, 90, 90], [100, 90, 90]]); near(p.x[1], 100); near(p.z[1], 0, 1e-9);
p = minimumCurvature([[0, 0, 0], [100, 90, 90]]); const R = 100 / (Math.PI / 2); near(p.x[1], R, 1e-6, 'arc x'); near(p.z[1], R, 1e-6, 'arc z');
near(pathAt(minimumCurvature([[0, 0, 0], [100, 0, 0]], 5, 6, 10), 50)[2], 60);
// locate and block on a box grid, and on a sheared grid
const flat = (z) => ({ origin: [0, 0], dx: 1000, dy: 1000, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
const g = buildCornerPointGrid({ origin: [0, 0], ni: 4, nj: 3, nk: 4, dx: 10, dy: 10, top: flat(1000), base: flat(1040) });
assert.deepStrictEqual(locateCell(g, 15, 25, 1025), [1, 2, 2]); assert.strictEqual(locateCell(g, 45, 5, 1005), null); assert.strictEqual(locateCell(g, 5, 5, 1040), null);
const sh = { ...g, coord: g.coord.slice() }; for (let q = 0; q < sh.coord.length; q += 6) sh.coord[q + 3] += 20; // bottom of each pillar shifted 20 m in x over 40 m depth
// at z=1030 (t=0.75) pillar x shifted by 15; cell (1,*) spans x 25..35, point x=30 -> column 1; z in layer 3
assert.deepStrictEqual(locateCell(sh, 30, 15, 1030).slice(0, 2), [1, 1]);
// well vertical at (15,15) from 1000 to 1040 with GR 0..: values constant per layer 10 m
const path = minimumCurvature([[1000, 0, 0], [1040, 0, 0]], 15, 15, 1000); path.md.set([0, 40]);
const md = Float64Array.from({ length: 41 }, (_, i) => i), vals = Float64Array.from(md, (m) => (m < 10 ? 2 : m < 20 ? 4 : m < 30 ? 8 : 16));
const bl = blockLog(g, { md: Float64Array.from([0, 40]), x: path.x, y: path.y, z: Float64Array.from([1000, 1040]) }, { md, values: vals });
const ni = 4, nj = 3, idx = (k) => (k * nj + 1) * ni + 1;
near(bl.get(idx(0)).value, 2, 0.35, 'layer0'); near(bl.get(idx(3)).value, 16, 1.5, 'layer3'); assert.strictEqual(bl.size, 4);
// methods on a uniform 2/8 split inside one layer: arithmetic 5, harmonic 3.2, geometric 4
const md2 = Float64Array.from([0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5]); const v2 = Float64Array.from([2, 2, 8, 8, 8, 8, 8, 8, 8, 8].map((v, i) => i < 5 ? (i < 2.5 ? 2 : 8) : (i < 7.5 ? 2 : 8)));
const half = Float64Array.from([2, 2, 2, 2, 2, 8, 8, 8, 8, 8]); const pth = { md: Float64Array.from([0, 10]), x: Float64Array.from([15, 15]), y: Float64Array.from([15, 15]), z: Float64Array.from([1000, 1010]) };
near(blockLog(g, pth, { md: md2, values: half }, 'arithmetic').get(idx(0)).value, 5, 1e-9); near(blockLog(g, pth, { md: md2, values: half }, 'harmonic').get(idx(0)).value, 3.2, 1e-9); near(blockLog(g, pth, { md: md2, values: half }, 'geometric').get(idx(0)).value, 4, 1e-9);
near(blockLog(g, pth, { md: md2, values: Float64Array.from([1, 1, 1, 0, 0, 0, 0, 0, 0, 0]) }, 'majority').get(idx(0)).value, 0);
assert.throws(() => blockLog(g, pth, { md: md2, values: Float64Array.from([0, 1, 1, 1, 1, 1, 1, 1, 1, 1]) }, 'harmonic'), /> 0/);
// NaN samples are skipped
const nanv = Float64Array.from(half); nanv[0] = NaN; near(blockLog(g, pth, { md: md2, values: nanv }).get(idx(0)).value, (2 * 4 + 8 * 4.5) / 8.5, 1e-9);
console.log('all wells tests passed');
