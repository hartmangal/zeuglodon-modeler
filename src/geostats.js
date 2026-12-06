// Stage 3: variograms, kriging, sequential Gaussian simulation (SGS), sequential indicator simulation (SIS), colocated cokriging (Markov model 1).
// Simplifications (stated): anisotropy uses a horizontal azimuth and three ranges (no dip rotation); distances use true x,y,z (no stratigraphic flattening).
import { cellCorners } from './geoproj.js';
import { mulberry32 } from './volumetrics.js';

export function cellCentres(grid) { const [ni, nj, nk] = grid.dims, out = new Float64Array(ni * nj * nk * 3), c = new Float64Array(24);
  for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) { cellCorners(grid, i, j, k, c); const o = ((k * nj + j) * ni + i) * 3; let x = 0, y = 0, z = 0; for (let q = 0; q < 8; q++) { x += c[q * 3]; y += c[q * 3 + 1]; z += c[q * 3 + 2]; } out[o] = x / 8; out[o + 1] = y / 8; out[o + 2] = z / 8; }
  return out; }

// ---- variogram model: {type:'spherical'|'exponential'|'gaussian', nugget, sill (partial sill, total = nugget + sill), ranges:[major,minor,vertical], azimuth} ----
export function checkModel(m) { if (!['spherical', 'exponential', 'gaussian'].includes(m.type)) throw new Error('unknown variogram type'); if (!(m.sill > 0) || m.nugget < 0 || m.ranges?.length !== 3 || m.ranges.some((r) => !(r > 0))) throw new Error('bad variogram parameters'); return m; }
export function reducedDistance(m, dx, dy, dz) { const a = (m.azimuth || 0) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a); const u1 = (dx * s + dy * c) / m.ranges[0], u2 = (dx * c - dy * s) / m.ranges[1], u3 = dz / m.ranges[2]; return Math.sqrt(u1 * u1 + u2 * u2 + u3 * u3); }
// h is the reduced distance (1 = the range in each direction). Exponential and gaussian use the practical range (95% of sill at h=1).
export function structure(type, h) { if (type === 'spherical') return h >= 1 ? 1 : 1.5 * h - 0.5 * h * h * h; if (type === 'exponential') return 1 - Math.exp(-3 * h); return 1 - Math.exp(-3 * h * h); }
export function gamma(m, dx, dy, dz) { const h = reducedDistance(m, dx, dy, dz); return h === 0 ? 0 : m.nugget + m.sill * structure(m.type, h); }
export function cov(m, dx, dy, dz) { const h = reducedDistance(m, dx, dy, dz); return h === 0 ? m.nugget + m.sill : m.sill * (1 - structure(m.type, h)); }

// experimental omnidirectional (or directional, with azimuth tolerance) variogram. pts: Float64Array xyz, vals: Float64Array. Returns [{lag, gamma, pairs}]
export function experimentalVariogram(pts, vals, { lagSize, nLags, azimuth = null, azTol = 22.5 }) {
  const sum = new Float64Array(nLags), cnt = new Float64Array(nLags), lagSum = new Float64Array(nLags), n = vals.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const dx = pts[j * 3] - pts[i * 3], dy = pts[j * 3 + 1] - pts[i * 3 + 1], dz = pts[j * 3 + 2] - pts[i * 3 + 2], d = Math.hypot(dx, dy, dz); if (d === 0) continue;
    const bin = Math.floor(d / lagSize + 0.5) - 1; if (bin < 0 || bin >= nLags) continue;
    if (azimuth !== null) { let a = Math.atan2(dx, dy) * 180 / Math.PI; let diff = Math.abs(((a - azimuth + 540) % 360) - 180); if (diff > 90) diff = 180 - diff; if (diff > azTol) continue; }
    const dv = vals[j] - vals[i]; sum[bin] += dv * dv; cnt[bin]++; lagSum[bin] += d;
  }
  return Array.from(sum, (s, b) => ({ lag: cnt[b] ? lagSum[b] / cnt[b] : (b + 1) * lagSize, gamma: cnt[b] ? s / (2 * cnt[b]) : NaN, pairs: cnt[b] }));
}

// ---- linear solver (LU, partial pivoting), in place on A (n x n) and b ----
export function solve(A, b, n) {
  for (let c = 0; c < n; c++) { let p = c, mx = Math.abs(A[c * n + c]); for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > mx) { mx = Math.abs(A[r * n + c]); p = r; }
    if (mx < 1e-12) throw new Error('singular kriging system'); if (p !== c) { for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    for (let r = c + 1; r < n; r++) { const f = A[r * n + c] / A[c * n + c]; if (!f) continue; for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k]; b[r] -= f * b[c]; } }
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r * n + k] * b[k]; b[r] = s / A[r * n + r]; }
  return b;
}

// kriging at one target from given neighbours. nb: array of indices into data arrays. mode 'simple' (known mean) or 'ordinary'.
// Optional colocated secondary (Markov model 1, simple kriging only, unit-variance normal-score space): sec = {value, rho}
export function krigeAt(m, X, V, nb, tx, ty, tz, { mode = 'simple', mean = 0, sec = null } = {}) {
  const n = nb.length, total = m.nugget + m.sill;
  if (n === 0) return sec ? { est: mean + sec.rho * (sec.value - mean) , variance: total * (1 - sec.rho * sec.rho), weights: [] } : { est: mean, variance: total, weights: [] };
  if (sec && mode !== 'simple') throw new Error('colocated cokriging is implemented for simple kriging only');
  const extra = mode === 'ordinary' ? 1 : sec ? 1 : 0, N = n + extra, A = new Float64Array(N * N), b = new Float64Array(N);
  for (let i = 0; i < n; i++) { const a = nb[i]; for (let j = 0; j <= i; j++) { const c = nb[j]; A[i * N + j] = A[j * N + i] = cov(m, X[a * 3] - X[c * 3], X[a * 3 + 1] - X[c * 3 + 1], X[a * 3 + 2] - X[c * 3 + 2]); } A[i * N + i] += 1e-9 * total; /* tiny jitter keeps near-collinear systems solvable */ b[i] = cov(m, X[a * 3] - tx, X[a * 3 + 1] - ty, X[a * 3 + 2] - tz); }
  if (mode === 'ordinary') { for (let i = 0; i < n; i++) { A[i * N + n] = A[n * N + i] = 1; } b[n] = 1; }
  const rhs = Float64Array.from(b); if (sec) { for (let i = 0; i < n; i++) A[i * N + n] = A[n * N + i] = sec.rho * b[i]; A[n * N + n] = total; rhs[n] = sec.rho * total; }
  const w = solve(A, Float64Array.from(rhs), N); let est = mode === 'simple' ? mean : 0, variance = total;
  if (mode === 'simple') { for (let i = 0; i < n; i++) est += w[i] * (V[nb[i]] - mean); if (sec) est += w[n] * (sec.value - mean); }
  else for (let i = 0; i < n; i++) est += w[i] * V[nb[i]];
  for (let i = 0; i < N; i++) variance -= w[i] * rhs[i];
  return { est, variance: Math.max(0, variance), weights: Array.from(w) };
}

// ---- spatial bucket search in reduced (anisotropy-scaled) space ----
class Buckets { constructor(m, size) { this.m = m; this.s = size; this.map = new Map(); this.pts = []; }
  key(a, b, c) { return ((a + 65536) * 131072 + (b + 65536)) * 131072 + (c + 65536); } // collision-free for |index| < 65536 (the old XOR hash collided and returned duplicate neighbours)
  red(x, y, z) { const a = (this.m.azimuth || 0) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a); return [(x * s + y * c) / this.m.ranges[0], (x * c - y * s) / this.m.ranges[1], z / this.m.ranges[2]]; }
  add(idx, x, y, z) { const [u, v, w] = this.red(x, y, z); const k = this.key(Math.floor(u / this.s), Math.floor(v / this.s), Math.floor(w / this.s)); let l = this.map.get(k); if (!l) this.map.set(k, l = []); l.push(idx); this.pts[idx] = [u, v, w]; }
  // Exact nmax nearest within radius (ties by index), scanning bucket shells outward and stopping as soon as no unscanned point can be closer.
  nearest(x, y, z, nmax, radius) { const [u, v, w] = this.red(x, y, z), R = Math.ceil(radius / this.s), cu = Math.floor(u / this.s), cv = Math.floor(v / this.s), cw = Math.floor(w / this.s), cand = [], s = this.s;
    for (let rho = 0; rho <= R; rho++) {
      for (let a = -rho; a <= rho; a++) for (let b = -rho; b <= rho; b++) { const edge = Math.abs(a) === rho || Math.abs(b) === rho, step = edge ? 1 : 2 * rho || 1;
        for (let c = -rho; c <= rho; c += step) { const l = this.map.get(this.key(cu + a, cv + b, cw + c)); if (!l) continue; for (const idx of l) { const p = this.pts[idx], d = Math.hypot(p[0] - u, p[1] - v, p[2] - w); if (d <= radius) cand.push([d, idx]); } } }
      if (cand.length >= nmax) { cand.sort((p, q) => p[0] - q[0] || p[1] - q[1]); if (cand[nmax - 1][0] <= rho * s) break; cand.length = Math.min(cand.length, nmax); } }
    cand.sort((p, q) => p[0] - q[0] || p[1] - q[1]); return cand.slice(0, nmax).map((c) => c[1]); } }

// ---- normal score transform ----
export function normalScore(values) { const n = values.length, idx = Array.from(values.keys()).sort((a, b) => values[a] - values[b] || a - b), y = new Float64Array(n), sorted = new Float64Array(n);
  for (let r = 0; r < n; r++) { y[idx[r]] = qnorm((r + 0.5) / n); sorted[r] = values[idx[r]]; }
  const ys = Float64Array.from({ length: n }, (_, r) => qnorm((r + 0.5) / n)); return { y, back: (g) => { const p = pnorm(g) * n - 0.5; if (p <= 0) return sorted[0]; if (p >= n - 1) return sorted[n - 1]; const i = Math.floor(p), f = p - i; return sorted[i] + f * (sorted[i + 1] - sorted[i]); }, sorted, ys }; }
export function pnorm(x) { // standard normal CDF, accurate to about 1e-12: erf series for |z|<3, continued fraction for the tails
  const z = Math.abs(x) / Math.SQRT2; let erfc;
  if (z < 3) { let term = z, sum = z; for (let n = 1; n < 80; n++) { term *= -z * z / n; sum += term / (2 * n + 1); } erfc = 1 - 2 / Math.sqrt(Math.PI) * sum; }
  else { let f = 0; for (let k = 60; k >= 1; k--) f = k / 2 / (z + f); erfc = Math.exp(-z * z) / Math.sqrt(Math.PI) / (z + f); }
  const p = 0.5 * erfc; return x > 0 ? 1 - p : p; }
export function qnorm(p) { if (p <= 0 || p >= 1) throw new Error('p out of (0,1)'); const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572], c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425; let q, r; if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
function gauss(rnd) { return qnorm(Math.min(1 - 1e-12, Math.max(1e-12, rnd()))); }

function randomPath(n, rnd) { const p = Uint32Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; } return p; }

// SGS in normal-score space. centres: Float64Array xyz per target cell. hard: {cell: index into targets, value} list (values in original units).
// opts: {model (variogram of the normal scores, total sill = 1 advised), seed, nmax, radius (reduced units), dataValues (for the transform; defaults to hard values), secondary:{values: Float64Array per cell in normal-score units (mean 0, sd 1), rho}, mask}
// Returns Float32Array of simulated values in original units.
export function sgs(centres, hard, opts) {
  const { model, seed = 1, nmax = 12, radius = 1.0 } = opts; checkModel(model); const n = centres.length / 3, rnd = mulberry32(seed);
  if (!hard.length && !opts.reference) throw new Error('SGS needs conditioning data to define the histogram (pass opts.reference values or hard data)');
  const ref = opts.reference ? Float64Array.from(opts.reference) : Float64Array.from(hard, (h) => h.value); const ns = normalScore(ref);
  const B = new Buckets(model, 0.25); const X = [], V = [], sim = new Float64Array(n).fill(NaN), done = new Uint8Array(n); let nd = 0;
  const Xa = new Float64Array((hard.length + n) * 3), Va = new Float64Array(hard.length + n);
  const addPoint = (cell, y) => { Xa[nd * 3] = centres[cell * 3]; Xa[nd * 3 + 1] = centres[cell * 3 + 1]; Xa[nd * 3 + 2] = centres[cell * 3 + 2]; Va[nd] = y; B.add(nd, centres[cell * 3], centres[cell * 3 + 1], centres[cell * 3 + 2]); nd++; };
  const hardY = new Map(); for (const h of hard) hardY.set(h.cell, h.value);
  // hard data in normal space: transform each hard value through the reference distribution (rank interpolation)
  const toY = (v) => { const s = ns.sorted; let lo = 0, hi = s.length - 1; if (v <= s[0]) return ns.ys[0]; if (v >= s[hi]) return ns.ys[hi]; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid] <= v) lo = mid; else hi = mid; } const t = s[hi] === s[lo] ? 0 : (v - s[lo]) / (s[hi] - s[lo]); return ns.ys[lo] + t * (ns.ys[hi] - ns.ys[lo]); };
  for (const h of hard) { sim[h.cell] = toY(h.value); done[h.cell] = 1; addPoint(h.cell, sim[h.cell]); }
  const path = randomPath(n, rnd); const sec = opts.secondary;
  for (const cell of path) { if (done[cell]) continue; if (opts.mask && !opts.mask[cell]) { continue; }
    const nb = B.nearest(centres[cell * 3], centres[cell * 3 + 1], centres[cell * 3 + 2], nmax, radius);
    const k = krigeAt(model, Xa, Va, nb, centres[cell * 3], centres[cell * 3 + 1], centres[cell * 3 + 2], { mode: 'simple', mean: 0, sec: sec ? { value: sec.values[cell], rho: sec.rho } : null });
    const y = k.est + Math.sqrt(k.variance) * gauss(rnd); sim[cell] = y; addPoint(cell, y); }
  const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = Number.isNaN(sim[i]) ? NaN : done[i] ? hardY.get(i) : ns.back(sim[i]); return out;
}

// SIS for categorical facies. hard: [{cell, code}], proportions: {code: p}, model: indicator variogram (same for all codes in this version). Returns Uint8Array/Int16Array of codes.
export function sis(centres, hard, { model, proportions, seed = 1, nmax = 12, radius = 1.0 }) {
  checkModel(model); const codes = Object.keys(proportions).map(Number), psum = codes.reduce((a, c) => a + proportions[c], 0); if (Math.abs(psum - 1) > 1e-9) throw new Error('proportions must sum to 1');
  const n = centres.length / 3, rnd = mulberry32(seed), out = new Int16Array(n).fill(-1), B = new Buckets(model, 0.25), Xa = new Float64Array(n * 3), Cd = new Int16Array(n); let nd = 0;
  const add = (cell, code) => { out[cell] = code; Xa[nd * 3] = centres[cell * 3]; Xa[nd * 3 + 1] = centres[cell * 3 + 1]; Xa[nd * 3 + 2] = centres[cell * 3 + 2]; Cd[nd] = code; B.add(nd, centres[cell * 3], centres[cell * 3 + 1], centres[cell * 3 + 2]); nd++; };
  for (const h of hard) { if (!(h.code in proportions)) throw new Error('hard code not in proportions'); add(h.cell, h.code); }
  const path = randomPath(n, rnd);
  for (const cell of path) { if (out[cell] !== -1) continue; const nb = B.nearest(centres[cell * 3], centres[cell * 3 + 1], centres[cell * 3 + 2], nmax, radius); const p = [];
    for (const c of codes) { const I = new Float64Array(nd); for (let q = 0; q < nb.length; q++) I[nb[q]] = Cd[nb[q]] === c ? 1 : 0; const k = krigeAt(model, Xa, I, nb, centres[cell * 3], centres[cell * 3 + 1], centres[cell * 3 + 2], { mode: 'simple', mean: proportions[c] }); p.push(Math.min(1, Math.max(0, k.est))); }
    let s = p.reduce((a, b) => a + b, 0); const pr = s > 0 ? p.map((v) => v / s) : codes.map((c) => proportions[c]); // order-relation correction by clipping and renormalising
    let u = rnd(), acc = 0, pick = codes[codes.length - 1]; for (let q = 0; q < codes.length; q++) { acc += pr[q]; if (u < acc) { pick = codes[q]; break; } } add(cell, pick); }
  return out;
}
