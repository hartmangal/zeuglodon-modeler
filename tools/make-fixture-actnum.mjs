// Small faulted corner-point grid with inactive cells, for external NNC cross-checks (e.g. OPM). Usage: node tools/make-fixture-actnum.mjs OUTDIR
import fs from 'node:fs'; import { buildCornerPointGrid, faceConnections, writeGRDECL } from '../src/gridding.js';
const out = process.argv[2] || '.'; fs.mkdirSync(out, { recursive: true });
const surf = (f) => { const nx = 3, ny = 3, z = new Float32Array(9); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = f(i * 600, j * 500); return { origin: [0, 0], dx: 600, dy: 500, nx, ny, z }; };
const ni = 10, nj = 8, nk = 5;
const G = buildCornerPointGrid({ origin: [0, 0], dx: 100, dy: 100, ni, nj, nk, top: surf((x, y) => 1500 + 0.02 * x + 0.01 * y), base: surf((x, y) => 1560 + 0.02 * x + 0.01 * y),
  faults: [{ axis: 'i', index: 4, throw: 22 }, { axis: 'j', index: 5, throw: 12, dip: 20, dipDir: -1 }] });
// inactive cells: a 2x2x5 column, one single cell, and the whole top layer of a corner
const dead = [[7, 1, 0], [7, 1, 1], [7, 1, 2], [7, 1, 3], [7, 1, 4], [8, 1, 0], [8, 1, 1], [8, 1, 2], [8, 1, 3], [8, 1, 4], [7, 2, 0], [7, 2, 1], [7, 2, 2], [7, 2, 3], [7, 2, 4], [8, 2, 0], [8, 2, 1], [8, 2, 2], [8, 2, 3], [8, 2, 4], [2, 6, 2], [0, 7, 0], [1, 7, 0], [0, 6, 0]];
for (const [i, j, k] of dead) G.actnum[(k * nj + j) * ni + i] = 0;
const poro = Float32Array.from({ length: ni * nj * nk }, (_, n) => 0.1 + 0.002 * (n % 13));
fs.writeFileSync(out + '/fault_actnum.grdecl', writeGRDECL(G, { PORO: poro }));
const c = faceConnections(G);
fs.writeFileSync(out + '/expected_nnc.json', JSON.stringify({ note: 'Produced by src/gridding.js faceConnections (vertical-overlap > 1e-4 on shared faces, inactive cells skipped). Indices are 0-based [i,j,k]. overlap is mean vertical overlap, not a transmissibility. Not an OPM result.', dims: [ni, nj, nk], inactiveCells: dead.length, activeCells: G.actnum.reduce((a, b) => a + b, 0), standardConnections: c.standard, nncCount: c.nnc.length, nnc: c.nnc.map((n) => ({ a: n.a, b: n.b, overlap: +n.overlap.toFixed(4) })) }, null, 1));
fs.writeFileSync(out + '/README.txt', `fault_actnum.grdecl: ${ni}x${nj}x${nk} corner-point grid, 100 m cells, depth about 1500-1560 m (z positive down), ACTNUM with ${dead.length} inactive cells, PORO property.\nFaults: i-fault at pillar line i=4, throw 22 m (vertical); j-fault at pillar line j=5, throw 12 m, dip 20 deg from vertical, dips toward smaller j. The dipping fault is a depth-varying staircase cut in ZCORN (documented approximation), not an inclined plane.\nexpected_nnc.json: ${c.nnc.length} non-standard connections and ${c.standard} standard ones from faceConnections of this repo (not OPM output).\nSynthetic data, no licence restrictions beyond the project's own.\n`);
console.log('active', G.actnum.reduce((a, b) => a + b, 0), 'standard', c.standard, 'nnc', c.nnc.length);
