import { sgs } from '../src/geostats.js'; import { buildCornerPointGrid } from '../src/gridding.js'; import { cellCentres } from '../src/geostats.js'; import { qnorm } from '../src/geostats.js';
const flat = (z) => ({ origin: [0, 0], dx: 1e5, dy: 1e5, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
const ref = Float64Array.from({ length: 500 }, (_, i) => 0.2 + 0.05 * qnorm((i + 0.5) / 500));
const rows = [];
for (const [ni, nj, nk] of [[30, 30, 10], [50, 50, 20], [80, 80, 25]]) {
  const g = buildCornerPointGrid({ origin: [0, 0], ni, nj, nk, dx: 50, dy: 50, top: flat(1000), base: flat(1000 + nk * 4) }); const c = cellCentres(g);
  const m = { type: 'spherical', nugget: 0.05, sill: 0.95, ranges: [400, 250, 12], azimuth: 30 };
  const t = performance.now(); const r = sgs(c, [{ cell: 0, value: 0.2 }, { cell: 100, value: 0.25 }], { model: m, seed: 1, reference: ref, nmax: 12, radius: 1 }); rows.push({ cells: ni * nj * nk, ms: Math.round(performance.now() - t), us_per_cell: +(((performance.now() - t) * 1000) / (ni * nj * nk)).toFixed(1), mean: +(r.reduce((a, b) => a + b, 0) / r.length).toFixed(4) });
}
console.log(JSON.stringify(rows));
