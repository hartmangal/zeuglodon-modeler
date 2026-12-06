// Stage 4: in-place volumetrics with contacts and Monte Carlo uncertainty.
import { cellCorners, cellVolume } from './geoproj.js';
export const BBL_PER_M3 = 6.28981; // 1 m3 = 6.28981 US barrels (oil)

export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function sampleDist(d, rnd) {
  const u = rnd();
  switch (d.type) {
    case 'fixed': return d.value;
    case 'uniform': return d.min + u * (d.max - d.min);
    case 'triangular': { const { min, mode, max } = d, F = (mode - min) / (max - min); return u < F ? min + Math.sqrt(u * (max - min) * (mode - min)) : max - Math.sqrt((1 - u) * (max - min) * (max - mode)); }
    case 'normal': { const u2 = rnd(), z = Math.sqrt(-2 * Math.log(Math.max(u, 1e-12))) * Math.cos(2 * Math.PI * u2); let v = d.mean + d.sd * z; if (d.min !== undefined) v = Math.max(d.min, v); if (d.max !== undefined) v = Math.min(d.max, v); return v; }
    default: throw new Error('unknown distribution ' + d.type);
  }
}

// Precompute per-cell geometry once: bulk volume, top and base mean depth, zone.
export function prepareCells(grid, zones = null) {
  const [ni, nj, nk] = grid.dims, n = ni * nj * nk, vol = new Float64Array(n), top = new Float64Array(n), bot = new Float64Array(n), c = new Float64Array(24);
  for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const idx = (k * nj + j) * ni + i; if (grid.actnum && !grid.actnum[idx]) continue; cellCorners(grid, i, j, k, c);
    vol[idx] = cellVolume(c); top[idx] = (c[2] + c[5] + c[8] + c[11]) / 4; bot[idx] = (c[14] + c[17] + c[20] + c[23]) / 4;
  }
  return { n, vol, top, bot, zones };
}

// fluid contact fill fraction (0..1) of a cell above a contact depth (z positive down): fraction of mean vertical extent above the contact.
// Approximation: exact for horizontal-topped prisms; for dipping cell faces it is an average-depth approximation (stated, not hidden).
export const fillAbove = (top, bot, contact) => (bot <= top ? 0 : Math.min(1, Math.max(0, (contact - top) / (bot - top))));

// Optional swMult/poroMult/ntgMult scale the property inline (clamped: poro 0..0.6, sw and ntg 0..1), with no array copies.
// params: {contact (depth), fluid: 'oil'|'gas', fvf (Bo or Bg), sw: Float32Array|number, poro: Float32Array, ntg?: Float32Array|number}
export function inPlace(cells, p) {
  const { n, vol, top, bot, zones } = cells; const phi = p.poro, sw = p.sw, ntg = p.ntg ?? 1, mS = p.swMult ?? 1, mP = p.poroMult ?? 1, mN = p.ntgMult ?? 1; const cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v); const byZone = new Map(); let grv = 0, pv = 0, hcpv = 0;
  for (let i = 0; i < n; i++) {
    if (!vol[i]) continue; const f = fillAbove(top[i], bot[i], p.contact); if (f === 0) continue;
    const v = vol[i] * f, nt = cl((typeof ntg === 'number' ? ntg : ntg[i]) * mN, 0, 1), ph = cl((typeof phi === 'number' ? phi : phi[i]) * mP, 0, 0.6), s = cl((typeof sw === 'number' ? sw : sw[i]) * mS, 0, 1);
    const g = v, pvi = v * nt * ph, hc = pvi * (1 - s); grv += g; pv += pvi; hcpv += hc;
    const z = zones ? zones[i] : 0; const a = byZone.get(z) || { grv: 0, pv: 0, hcpv: 0 }; a.grv += g; a.pv += pvi; a.hcpv += hc; byZone.set(z, a);
  }
  const fvf = p.fvf; if (!(fvf > 0)) throw new Error('fvf must be > 0');
  const surface = hcpv / fvf; // sm3 (STOIIP for oil, GIIP for gas, in surface m3)
  return { grv, pv, hcpv, inPlaceSm3: surface, inPlaceMMstb: p.fluid === 'oil' ? surface * BBL_PER_M3 / 1e6 : null, byZone: Object.fromEntries([...byZone].map(([z, a]) => [z, { ...a, inPlaceSm3: a.hcpv / fvf }])) };
}

// dists: {contact, fvf, swMult, poroMult, ntgMult} each a distribution spec. Property arrays are scaled (poro capped to 0.6 and sw to [0,1]; ntg to [0,1]).
export function monteCarlo(cells, base, dists, n = 1000, seed = 1) {
  const rnd = mulberry32(seed), res = new Float64Array(n), samples = [];
  for (let r = 0; r < n; r++) {
    const s = {}; for (const k of Object.keys(dists)) s[k] = sampleDist(dists[k], rnd);
    const out = inPlace(cells, { fluid: base.fluid, contact: s.contact ?? base.contact, fvf: s.fvf ?? base.fvf, sw: base.sw, poro: base.poro, ntg: base.ntg, swMult: s.swMult ?? 1, poroMult: s.poroMult ?? 1, ntgMult: s.ntgMult ?? 1 });
    res[r] = out.inPlaceSm3; samples.push(s);
  }
  const sorted = Float64Array.from(res).sort(); const q = (p) => { const x = p * (n - 1), i = Math.floor(x), f = x - i; return sorted[i] + (i + 1 < n ? f * (sorted[i + 1] - sorted[i]) : 0); };
  const mean = res.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(res.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  // exceedance convention: P90 = value exceeded with 90% probability = 10th percentile
  return { n, seed, mean, sd, min: sorted[0], max: sorted[n - 1], P90: q(0.1), P50: q(0.5), P10: q(0.9), realizations: res, samples };
}
