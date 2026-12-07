import assert from 'node:assert';
import { prepareCells, inPlace, monteCarlo, fillAbove, mulberry32, sampleDist, BBL_PER_M3 } from '../src/volumetrics.js';
import { buildCornerPointGrid } from '../src/gridding.js';
const near = (a, b, t, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const flat = (z) => ({ origin: [0, 0], dx: 1000, dy: 1000, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
const g = buildCornerPointGrid({ origin: [0, 0], ni: 10, nj: 10, nk: 10, dx: 100, dy: 100, top: flat(1000), base: flat(1100) }); // 1000x1000x100 m box
const cells = prepareCells(g);
// contact at 1050: half the box: GRV 5e7 m3
let r = inPlace(cells, { fluid: 'oil', contact: 1050, fvf: 1.2, sw: 0.3, poro: 0.2, ntg: 0.8 });
near(r.grv, 1000 * 1000 * 50, 1, 'grv'); near(r.inPlaceSm3, 1000 * 1000 * 50 * 0.8 * 0.2 * 0.7 / 1.2, 1, 'stoiip');
near(r.inPlaceMMstb, r.inPlaceSm3 * BBL_PER_M3 / 1e6, 1e-9);
// partial cell: contact at 1055 (mid-layer): GRV 5.5e7
near(inPlace(cells, { fluid: 'oil', contact: 1055, fvf: 1, sw: 0, poro: 1 }).grv, 1000 * 1000 * 55, 1, 'partial cell');
// contact above top: zero; below base: full
assert.strictEqual(inPlace(cells, { fluid: 'oil', contact: 900, fvf: 1, sw: 0, poro: 1 }).grv, 0); near(inPlace(cells, { fluid: 'oil', contact: 5000, fvf: 1, sw: 0, poro: 1 }).grv, 1e8, 1);
assert.strictEqual(fillAbove(10, 10, 20), 0);
// zones: layers 0-4 zone 1, 5-9 zone 2: contact 1050 gives all in zone 1 (and none in zone 2)
const zones = new Int32Array(1000); for (let i = 0; i < 1000; i++) zones[i] = i >= 500 ? 2 : 1; const cz = prepareCells(g, zones);
r = inPlace(cz, { fluid: 'oil', contact: 1075, fvf: 1, sw: 0, poro: 1 }); near(r.byZone[1].grv, 5e7, 1); near(r.byZone[2].grv, 2.5e7, 1);
// per-cell property arrays work
const phi = new Float32Array(1000).fill(0.1); phi.fill(0.3, 0, 100); near(inPlace(cells, { fluid: 'oil', contact: 1100, fvf: 1, sw: 0, poro: phi }).pv, 1e6 * 10 * 0.3 + 1e6 * 90 * 0.1, 1, 'array phi');
// errors
assert.throws(() => inPlace(cells, { fluid: 'oil', contact: 1050, fvf: 0, sw: 0, poro: 0.2 }), /fvf/);
// RNG and distributions: deterministic, correct moments
const a = mulberry32(7), b = mulberry32(7); assert.strictEqual(a(), b()); const rnd = mulberry32(42); let su = 0, st = 0, sn = 0, N = 200000;
for (let i = 0; i < N; i++) { su += sampleDist({ type: 'uniform', min: 2, max: 6 }, rnd); st += sampleDist({ type: 'triangular', min: 0, mode: 1, max: 5 }, rnd); sn += sampleDist({ type: 'normal', mean: 10, sd: 2 }, rnd); }
near(su / N, 4, 0.02, 'uniform mean'); near(st / N, 2, 0.02, 'triangular mean (0+1+5)/3'); near(sn / N, 10, 0.03, 'normal mean');
// Monte Carlo: porosity multiplier uniform 0.9..1.1 (mean 1) -> mean in-place close to base; P90<P50<P10; reproducible with seed
const base = { fluid: 'oil', contact: 1050, fvf: 1.2, sw: 0.3, poro: 0.2, ntg: 0.8 }; const d = { poroMult: { type: 'uniform', min: 0.9, max: 1.1 } };
const m1 = monteCarlo(cells, base, d, 400, 5), m2 = monteCarlo(cells, base, d, 400, 5), det = inPlace(cells, base).inPlaceSm3;
assert.deepStrictEqual(Array.from(m1.realizations), Array.from(m2.realizations)); near(m1.mean / det, 1, 0.01, 'MC mean'); assert.ok(m1.P90 < m1.P50 && m1.P50 < m1.P10);
near(m1.min / det, 0.9, 0.01, 'min ~0.9'); near(m1.max / det, 1.1, 0.01, 'max ~1.1');
// contact uncertainty: shifting the contact down must raise the result monotonically
const lo = monteCarlo(cells, base, { contact: { type: 'fixed', value: 1030 } }, 2).mean, hi = monteCarlo(cells, base, { contact: { type: 'fixed', value: 1070 } }, 2).mean; assert.ok(lo < hi);
console.log('all volumetrics tests passed');

// inline multipliers must match the old scaled-copy path (Float32 rounding aside)
{
  const n = g.dims[0] * g.dims[1] * g.dims[2], poro = new Float32Array(n).fill(0.3), sw = new Float32Array(n).fill(0.9), ntg = new Float32Array(n).fill(0.9);
  const c = prepareCells(g), base = { fluid: 'oil', contact: 1050, fvf: 1.2, sw, poro, ntg };
  const a = inPlace(c, { ...base, swMult: 1.2, poroMult: 3, ntgMult: 1.5 });
  const cp = (arr, m, lo, hi) => Float32Array.from(arr, (v) => Math.min(hi, Math.max(lo, v * m)));
  const b = inPlace(c, { ...base, sw: cp(sw, 1.2, 0, 1), poro: cp(poro, 3, 0, 0.6), ntg: cp(ntg, 1.5, 0, 1) });
  assert.ok(Math.abs(a.inPlaceSm3 - b.inPlaceSm3) <= 1e-6 * b.inPlaceSm3, 'inline multipliers match copy path');
  console.log('inline multiplier equivalence ok');
}
