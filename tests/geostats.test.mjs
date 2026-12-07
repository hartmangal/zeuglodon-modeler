import assert from 'node:assert';
import { gamma, cov, reducedDistance, structure, krigeAt, solve, normalScore, qnorm, pnorm, sgs, sis, experimentalVariogram, cellCentres } from '../src/geostats.js';
import { buildCornerPointGrid } from '../src/gridding.js';
const near = (a, b, t, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const iso = (type, range, sill = 1, nugget = 0) => ({ type, nugget, sill, ranges: [range, range, range], azimuth: 0 });
// variogram functions
const sph = iso('spherical', 100, 2, 0.5); near(gamma(sph, 0, 0, 0), 0, 0); near(gamma(sph, 100, 0, 0), 2.5, 1e-12); near(gamma(sph, 500, 0, 0), 2.5, 1e-12); near(gamma(sph, 50, 0, 0), 0.5 + 2 * (0.75 - 0.0625), 1e-12); near(cov(sph, 0, 0, 0), 2.5, 0); near(cov(sph, 100, 0, 0), 0, 1e-12);
near(structure('exponential', 1), 1 - Math.exp(-3), 1e-12); near(structure('gaussian', 1), 1 - Math.exp(-3), 1e-12);
// anisotropy: major axis azimuth 90 (east) range 200, minor 50
const an = { type: 'spherical', nugget: 0, sill: 1, ranges: [200, 50, 10], azimuth: 90 }; near(reducedDistance(an, 200, 0, 0), 1, 1e-12); near(reducedDistance(an, 0, 50, 0), 1, 1e-12); near(reducedDistance(an, 0, 0, 10), 1, 1e-12);
// solver
{ const A = Float64Array.from([2, 1, 1, 3]); const x = solve(A, Float64Array.from([3, 5]), 2); near(x[0], 0.8, 1e-7); near(x[1], 1.4, 1e-7); assert.throws(() => solve(Float64Array.from([1, 2, 2, 4]), Float64Array.from([1, 2]), 2), /singular/); }
// simple kriging, one datum: weight = C(h)/C(0), variance = C(0) - C(h)^2/C(0), analytic
{ const m = iso('exponential', 100); const X = Float64Array.from([0, 0, 0]), V = Float64Array.from([2.0]); const c = cov(m, 30, 0, 0); const k = krigeAt(m, X, V, [0], 30, 0, 0, { mode: 'simple', mean: 0 }); near(k.weights[0], c / 1, 1e-7); near(k.est, 2 * c, 1e-7); near(k.variance, 1 - c * c, 1e-7);
  // exactness at a datum, zero variance
  const k0 = krigeAt(m, X, V, [0], 0, 0, 0, { mode: 'simple', mean: 0 }); near(k0.est, 2, 1e-6); near(k0.variance, 0, 1e-6); }
// two-datum SK by hand
{ const m = iso('spherical', 100); const X = Float64Array.from([0, 0, 0, 60, 0, 0]), V = Float64Array.from([1, 3]); const c12 = cov(m, 60, 0, 0), c10 = cov(m, 20, 0, 0), c20 = cov(m, 40, 0, 0); const det = 1 - c12 * c12; const w1 = (c10 - c12 * c20) / det, w2 = (c20 - c12 * c10) / det;
  const k = krigeAt(m, X, V, [0, 1], 20, 0, 0, { mode: 'simple', mean: 0 }); near(k.weights[0], w1, 1e-7); near(k.weights[1], w2, 1e-7); near(k.est, w1 + 3 * w2, 1e-7); near(k.variance, 1 - w1 * c10 - w2 * c20, 1e-7); }
// ordinary kriging: weights sum to 1 and reproduce a constant field exactly; unbiased on constants
{ const m = iso('spherical', 100); const X = Float64Array.from([0, 0, 0, 60, 0, 0, 0, 70, 0, 50, 50, 0]), V = Float64Array.from([5, 5, 5, 5]); const k = krigeAt(m, X, V, [0, 1, 2, 3], 25, 20, 0, { mode: 'ordinary' }); near(k.weights.slice(0, 4).reduce((a, b) => a + b, 0), 1, 1e-10); near(k.est, 5, 1e-10); assert.ok(k.variance >= 0 && k.variance < 1); }
// normal score
near(qnorm(0.5), 0, 1e-9); near(qnorm(0.975), 1.959964, 1e-5); near(pnorm(1.96), 0.975, 1e-4); near(pnorm(qnorm(0.3)), 0.3, 1e-6);
{ const vals = Float64Array.from({ length: 2000 }, (_, i) => Math.exp((i % 97) / 30) + i * 1e-4); const ns = normalScore(vals); let s = 0, s2 = 0; for (const y of ns.y) { s += y; s2 += y * y; } near(s / 2000, 0, 0.01); near(Math.sqrt(s2 / 2000), 1, 0.03); for (let i = 0; i < 2000; i += 131) near(ns.back(ns.y[i]), vals[i], 1e-6, 'backtransform'); }
// SGS on a 1-D line of 400 cells: honours hard data, reproducible, seed-dependent, histogram and variogram reproduced (average of 12 realisations)
{ const N = 400, cen = new Float64Array(N * 3); for (let i = 0; i < N; i++) cen[i * 3] = i; const ref = Float64Array.from({ length: 600 }, (_, i) => 10 + 4 * qnorm((i + 0.5) / 600)); const m = iso('spherical', 30, 1, 0);
  const hard = [{ cell: 50, value: 12 }, { cell: 200, value: 6 }]; const a = sgs(cen, hard, { model: m, seed: 3, reference: ref, nmax: 16, radius: 1 }); const b = sgs(cen, hard, { model: m, seed: 3, reference: ref, nmax: 16, radius: 1 }), c = sgs(cen, hard, { model: m, seed: 4, reference: ref, nmax: 16, radius: 1 });
  assert.deepStrictEqual(Array.from(a), Array.from(b)); assert.notDeepStrictEqual(Array.from(a), Array.from(c)); near(a[50], 12, 1e-9); near(a[200], 6, 1e-9);
  let mean = 0, sd = 0, G = [0, 0, 0, 0, 0], R = 12; const lags = [5, 10, 20, 40];
  for (let r = 0; r < R; r++) { const s = sgs(cen, [{ cell: 0, value: 10 }], { model: m, seed: 100 + r, reference: ref, nmax: 16, radius: 1 }); const v = Array.from(s); const mu = v.reduce((x, y) => x + y, 0) / N; mean += mu / R; sd += Math.sqrt(v.reduce((x, y) => x + (y - mu) ** 2, 0) / N) / R;
    lags.forEach((h, q) => { let sum = 0, cnt = 0; for (let i = 0; i + h < N; i++) { sum += (v[i + h] - v[i]) ** 2; cnt++; } G[q] += sum / (2 * cnt) / R; }); }
  near(mean, 10, 0.8, 'mean'); near(sd, 4, 0.8, 'sd');
  // model variogram in original units is not exactly sill*16 after back-transform, but for a Gaussian reference it should be close
  lags.forEach((h, q) => near(G[q], 16 * structure('spherical', h / 30), 4.5, 'variogram lag ' + h)); }
// SGS with colocated secondary: realisation correlates with the secondary about as much as rho says
{ const N = 3000, cen = new Float64Array(N * 3); for (let i = 0; i < N; i++) { cen[i * 3] = i % 60; cen[i * 3 + 1] = Math.floor(i / 60); } const m = iso('spherical', 12, 1, 0);
  // secondary: smooth Gaussian field made by one SGS-free route (kriging-free): sum of cosines, then standardised
  const sec = new Float64Array(N); for (let i = 0; i < N; i++) sec[i] = Math.cos(cen[i * 3] / 5) + Math.sin(cen[i * 3 + 1] / 4); const mu = sec.reduce((a, b) => a + b, 0) / N, sd = Math.sqrt(sec.reduce((a, b) => a + (b - mu) ** 2, 0) / N); for (let i = 0; i < N; i++) sec[i] = (sec[i] - mu) / sd;
  const ref = Float64Array.from({ length: 500 }, (_, i) => qnorm((i + 0.5) / 500)); const corr = (a, b) => { const ma = a.reduce((x, y) => x + y, 0) / N, mb = b.reduce((x, y) => x + y, 0) / N; let sab = 0, sa = 0, sb = 0; for (let i = 0; i < N; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return sab / Math.sqrt(sa * sb); };
  const r0 = sgs(cen, [{ cell: 0, value: 0 }], { model: m, seed: 9, reference: ref, nmax: 12, secondary: { values: sec, rho: 0.0 } }), r8 = sgs(cen, [{ cell: 0, value: 0 }], { model: m, seed: 9, reference: ref, nmax: 12, secondary: { values: sec, rho: 0.8 } });
  const c0 = corr(Array.from(r0), Array.from(sec)), c8 = corr(Array.from(r8), Array.from(sec)); console.log('colocated corr rho=0:', c0.toFixed(2), ' rho=0.8:', c8.toFixed(2)); assert.ok(Math.abs(c0) < 0.35 && c8 > 0.6 && c8 < 0.95, `corr ${c0} ${c8}`); }
// SIS: honours data, proportions near prior, reproducible
{ const N = 2500, cen = new Float64Array(N * 3); for (let i = 0; i < N; i++) { cen[i * 3] = i % 50; cen[i * 3 + 1] = Math.floor(i / 50); } const m = iso('spherical', 10, 0.25, 0); const props = { 0: 0.7, 1: 0.3 }; const hard = [{ cell: 10, code: 1 }, { cell: 1200, code: 0 }]; const a = sis(cen, hard, { model: m, proportions: props, seed: 5 }), b = sis(cen, hard, { model: m, proportions: props, seed: 5 });
  assert.deepStrictEqual(Array.from(a), Array.from(b)); assert.strictEqual(a[10], 1); assert.strictEqual(a[1200], 0); assert.ok(a.every((v) => v === 0 || v === 1)); const p1 = a.reduce((x, y) => x + y, 0) / N; near(p1, 0.3, 0.12, 'sis proportion'); assert.throws(() => sis(cen, hard, { model: m, proportions: { 0: 0.5, 1: 0.3 } }), /sum to 1/); }
// experimental variogram on random points with known structure (pure nugget): gamma ~ variance
{ const n = 300, pts = new Float64Array(n * 3), v = new Float64Array(n); let st = 1; const r = () => ((st = (st * 1664525 + 1013904223) >>> 0) / 4294967296); for (let i = 0; i < n; i++) { pts[i * 3] = r() * 100; pts[i * 3 + 1] = r() * 100; v[i] = (r() - 0.5) * Math.sqrt(12); } const ev = experimentalVariogram(pts, v, { lagSize: 10, nLags: 5 }); for (const e of ev) { assert.ok(e.pairs > 50); near(e.gamma, 1, 0.2, 'nugget variogram'); } }
// cell centres of a box grid
{ const flat = (z) => ({ origin: [0, 0], dx: 1000, dy: 1000, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) }); const g = buildCornerPointGrid({ origin: [0, 0], ni: 3, nj: 2, nk: 2, dx: 10, dy: 20, top: flat(100), base: flat(120) }); const c = cellCentres(g); near(c[0], 5, 1e-6); near(c[1], 10, 1e-6); near(c[2], 105, 1e-6); const last = (3 * 2 * 2 - 1) * 3; near(c[last], 25, 1e-6); near(c[last + 1], 30, 1e-6); near(c[last + 2], 115, 1e-6); }
console.log('all geostats tests passed');
