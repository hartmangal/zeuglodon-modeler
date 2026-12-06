// Stage 5: black-oil PVT from public correlations, relative permeability (Corey, LET) with capillary pressure, equilibrium initialisation. Output tables are Eclipse-style keywords (stage 6 assembles the deck).
// All correlations work internally in oilfield units (psia, degF, scf/stb, rb/stb, cp). Public correlations: Standing (Rs, Pb, Bo), Vasquez-Beggs (co, undersaturated mu), Beggs-Robinson (mu), Hall-Yarborough (Z), Lee-Gonzalez-Eakin (mug).
// They are NOT lab data. Users should replace them with lab PVT tables when they have them. Validity ranges are enforced as warnings, not hidden.
export const CONV = { psiaToBar: 0.0689476, scfStbToSm3Sm3: 0.178108, rbPerScfToRm3Sm3: 5.614583, lbft3ToKgm3: 16.01846, ftToM: 0.3048, g: 9.80665 };

export function checkFluid(f) {
  const w = []; if (!(f.api > 5 && f.api < 70)) w.push('API gravity outside 5-70'); if (!(f.gasGravity > 0.5 && f.gasGravity < 1.5)) w.push('gas gravity outside 0.5-1.5'); if (!(f.tempF > 70 && f.tempF < 340)) w.push('temperature outside 70-340 F (Standing range is narrower: 100-258 F)');
  if (!(f.rsi > 0)) throw new Error('rsi must be > 0'); if (f.tempF > 258 || f.tempF < 100) w.push('outside the Standing data range 100-258 F'); if (f.api < 16 || f.api > 63.8) w.push('API outside the Standing data range 16.5-63.8'); return w; }
export const oilSG = (api) => 141.5 / (api + 131.5);
export function rsStanding(p, f) { return f.gasGravity * Math.pow((p / 18.2 + 1.4) * Math.pow(10, 0.0125 * f.api - 0.00091 * f.tempF), 1.2048); }
// published exponent 0.83 replaced by 1/1.2048 (=0.83001) so Pb is the exact inverse of Rs
export function pbStanding(rs, f) { return 18.2 * (Math.pow(rs / f.gasGravity, 1 / 1.2048) * Math.pow(10, 0.00091 * f.tempF - 0.0125 * f.api) - 1.4); }
export function boSat(rs, f) { const F = rs * Math.sqrt(f.gasGravity / oilSG(f.api)) + 1.25 * f.tempF; return 0.9759 + 0.00012 * Math.pow(F, 1.2); }
export function coVB(p, rs, f) { return (-1433 + 5 * rs + 17.2 * f.tempF - 1180 * f.gasGravity + 12.61 * f.api) / (1e5 * p); } // 1/psi, valid above bubble point
export function muDead(f) { const x = Math.pow(10, 3.0324 - 0.02023 * f.api) * Math.pow(f.tempF, -1.163); return Math.pow(10, x) - 1; }
export function muSat(rs, f) { const A = 10.715 * Math.pow(rs + 100, -0.515), B = 5.44 * Math.pow(rs + 150, -0.338); return A * Math.pow(muDead(f), B); }
export function muUnder(mub, p, pb) { return mub + 0.001 * (p - pb) * (0.024 * Math.pow(mub, 1.6) + 0.38 * Math.pow(mub, 0.56)); }
export function zHallYarborough(Ppr, t_inv) { // t_inv = Tpc/T (reciprocal reduced temperature); Hall-Yarborough (1973), Newton on the reduced density y
  const t = t_inv, A = 0.06125 * t * Math.exp(-1.2 * (1 - t) ** 2), B = 14.76 * t - 9.76 * t * t + 4.58 * t ** 3, C = 90.7 * t - 242.2 * t * t + 42.4 * t ** 3, D = 2.18 + 2.82 * t;
  const F = (y) => -A * Ppr + (y + y * y + y ** 3 - y ** 4) / (1 - y) ** 3 - B * y * y + C * Math.pow(y, D);
  let y = 0.001; for (let i = 0; i < 100; i++) { const h = 1e-7, d = (F(y + h) - F(y - h)) / (2 * h), step = F(y) / d; let yn = y - step; if (yn <= 0) yn = y / 2; if (yn >= 0.99) yn = (y + 0.99) / 2; if (Math.abs(yn - y) < 1e-13) { y = yn; break; } y = yn; }
  return A * Ppr / y; }
// Dranchuk and Abou-Kassem (1975), 11-coefficient EOS in reduced density; valid 0.2 <= Ppr < 30 and 1.0 <= Tpr <= 3.0. Solved for the lowest (gas-like) root by scan plus bisection.
export function zDAK(Ppr, Tpr) {
  const A = [0.3265, -1.0700, -0.5339, 0.01569, -0.05165, 0.5475, -0.7361, 0.1844, 0.1056, 0.6134, 0.7210], T = Tpr;
  const c1 = A[0] + A[1] / T + A[2] / T ** 3 + A[3] / T ** 4 + A[4] / T ** 5, c2 = A[5] + A[6] / T + A[7] / T ** 2, c3 = A[8] * (A[6] / T + A[7] / T ** 2), c4 = A[9] / T ** 3;
  const R = (r) => 1 + c1 * r + c2 * r * r - c3 * r ** 5 + c4 * r * r * (1 + A[10] * r * r) * Math.exp(-A[10] * r * r), G = (r) => r - 0.27 * Ppr / (T * R(r));
  let lo = 1e-9, hi = 3, a0 = lo, ga = G(lo), found = false; for (let i = 1; i <= 3000; i++) { const b = 3 * i / 3000, gb = G(b); if (ga * gb <= 0) { lo = a0; hi = b; found = true; break; } a0 = b; ga = gb; }
  if (!found) throw new Error(`Z factor: no density root at Ppr ${Ppr}, Tpr ${Tpr}`);
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (G(lo) * G(m) <= 0) hi = m; else lo = m; } const r = (lo + hi) / 2; return 0.27 * Ppr / (r * T); }
export function zFactor(p, f) { // Dranchuk-Abou-Kassem with Sutton pseudo-criticals from gas gravity (replaced Hall-Yarborough, which is 11 to 22% off near Tpr 1.05 to 1.1)
  const Tpc = 169.2 + 349.5 * f.gasGravity - 74 * f.gasGravity ** 2, Ppc = 756.8 - 131 * f.gasGravity - 3.6 * f.gasGravity ** 2;
  return zDAK(p / Ppc, (f.tempF + 459.67) / Tpc); }
export const zPapay = zFactor; // kept name for older callers
export function bgRbScf(p, f) { return 0.00504 * zPapay(p, f) * (f.tempF + 459.67) / p; } // rb/scf
// Lee-Gonzalez-Eakin (1966) with the coefficients of the original fit as printed in SPE 75721 (Londono) eqs 5-7. The rounded textbook set (9.4, 0.02, 209, 19, 3.5, 986, 0.01, Y = 2.4 - 0.2X) is 3 to 4% lower at gas densities above 0.2 g/cc.
export function muGas(p, f) { const T = f.tempF + 459.67, M = 28.97 * f.gasGravity, rho = 1.4935e-3 * p * M / (zPapay(p, f) * T); const K = (9.379 + 0.01607 * M) * Math.pow(T, 1.5) / (209.2 + 19.26 * M + T), X = 3.448 + 986.4 / T + 0.01009 * M, Y = 2.447 - 0.2224 * X; return 1e-4 * K * Math.exp(X * Math.pow(rho, Y)); }
export const VISCOSITY_NOTE = 'Oil viscosity (Beggs-Robinson) is an order-of-magnitude estimate only. In a published example it over-predicted dead-oil viscosity by 143% (4.06 cp vs 1.67 cp measured). Replace it with lab data.';

// Black-oil tables. f: {api, gasGravity, tempF, rsi (scf/stb, initial solution GOR), pMax (psia), nRs, nP}. Returns raw oilfield-unit tables.
export function blackOilTables(f, { nRs = 8, pMax = 6000, nUnder = 2, pMinGas = 14.7, nGas = 12, water = { bw: 1.02, cw: 3e-6, muw: 0.5, pref: 4000 } } = {}) {
  const warnings = checkFluid(f); { const Tpc = 169.2 + 349.5 * f.gasGravity - 74 * f.gasGravity ** 2, Tpr = (f.tempF + 459.67) / Tpc; if (Tpr < 1.2) warnings.push(`gas pseudo-reduced temperature ${Tpr.toFixed(2)} < 1.2: Dranchuk-Abou-Kassem Z deviates from the Standing-Katz chart by up to 13% near Tpr 1.05-1.1`); }
  const pbi = pbStanding(f.rsi, f); if (pMax <= pbi) throw new Error(`pMax ${pMax} psia must exceed the bubble point ${pbi.toFixed(0)} psia`);
  const rsList = Array.from({ length: nRs }, (_, i) => f.rsi * (i + 1) / nRs).map((v, i) => (i === 0 ? v / 2 : v)); rsList.unshift(Math.max(f.rsi / 100, 1)); rsList.sort((a, b) => a - b);
  const pvto = rsList.map((rs) => { const pb = pbStanding(rs, f), bob = boSat(rs, f), mub = muSat(rs, f); const under = []; for (let u = 1; u <= nUnder; u++) { const p = pb + (pMax - pb) * u / nUnder; const co = coVB(Math.max(p, pb + 1), rs, f); under.push({ p, bo: bob * Math.exp(-co * (p - pb)), mu: muUnder(mub, p, pb) }); } return { rs, pb, bo: bob, mu: mub, under }; });
  const pvdg = Array.from({ length: nGas }, (_, i) => { const p = pMinGas + (pMax - pMinGas) * i / (nGas - 1) || pMinGas; return { p: Math.max(p, 50), bg: bgRbScf(Math.max(p, 50), f), mu: muGas(Math.max(p, 50), f) }; });
  return { warnings, notes: [VISCOSITY_NOTE], pbInitial: pbi, pvto, pvdg, pvtw: water, densityLbFt3: { oil: 62.4279 * oilSG(f.api), water: 62.4 * 1.0, gas: 0.0764 * f.gasGravity } };
}
export function toMetric(t) {
  const P = CONV.psiaToBar, R = CONV.scfStbToSm3Sm3, G = CONV.rbPerScfToRm3Sm3, D = CONV.lbft3ToKgm3;
  return { pvto: t.pvto.map((r) => ({ rs: r.rs * R, pb: r.pb * P, bo: r.bo, mu: r.mu, under: r.under.map((u) => ({ p: u.p * P, bo: u.bo, mu: u.mu })) })), pvdg: t.pvdg.map((r) => ({ p: r.p * P, bg: r.bg * G, mu: r.mu })), pvtw: { pref: t.pvtw.pref * P, bw: t.pvtw.bw, cw: t.pvtw.cw / P, muw: t.pvtw.muw, visc: 0 }, density: { oil: t.densityLbFt3.oil * D, water: t.densityLbFt3.water * D, gas: t.densityLbFt3.gas * D } };
}

// ---- relative permeability ----
export function corey(S, { n, krmax }) { return krmax * Math.pow(Math.min(1, Math.max(0, S)), n); }
export function LET(S, { L, E, T, krmax }) { const s = Math.min(1, Math.max(0, S)); return krmax * Math.pow(s, L) / (Math.pow(s, L) + E * Math.pow(1 - s, T)); }
// params: {swc, sorw, krwe, kroe, nw, no, [let: {w:{L,E,T}, o:{L,E,T}}], pe (bar, entry pressure), lambda (Brooks-Corey), pcMax (bar)}
export function swofTable(p, n = 21) {
  if (p.swc < 0 || p.sorw < 0 || p.swc + p.sorw >= 1) throw new Error('need swc >= 0, sorw >= 0, swc + sorw < 1'); const rows = [], span = 1 - p.swc - p.sorw;
  for (let i = 0; i < n; i++) { const sw = p.swc + (1 - p.swc) * i / (n - 1); const sn = Math.min(1, Math.max(0, (sw - p.swc) / span)), so = Math.min(1, Math.max(0, (1 - sw - p.sorw) / span));
    const krw = sw >= 1 - p.sorw ? p.krwe : p.let ? LET(sn, { ...p.let.w, krmax: p.krwe }) : corey(sn, { n: p.nw, krmax: p.krwe }), kro = sw <= p.swc ? p.kroe : p.let ? LET(so, { ...p.let.o, krmax: p.kroe }) : corey(so, { n: p.no, krmax: p.kroe });
    const swn = Math.max((sw - p.swc) / (1 - p.swc), 1e-6), pc = p.pe ? Math.min(p.pcMax ?? 10 * p.pe, p.pe * Math.pow(swn, -1 / p.lambda)) : 0; rows.push({ sw, krw: i === 0 ? 0 : krw, krow: i === n - 1 ? 0 : kro, pcow: i === n - 1 ? (p.pe ? 0 : 0) : pc }); }
  return rows; }
export function sgofTable(p, n = 21) { // p: {swc, sorg, sgc, krge, kroge, ng, nog}
  const smax = 1 - p.swc, rows = [], span = smax - p.sgc - p.sorg; if (span <= 0) throw new Error('sgc + sorg must be < 1 - swc');
  for (let i = 0; i < n; i++) { const sg = smax * i / (n - 1); const sgn = Math.min(1, Math.max(0, (sg - p.sgc) / span)), so = 1 - sg - p.swc; const son = Math.min(1, Math.max(0, (so - p.sorg) / span));
    rows.push({ sg, krg: sg <= p.sgc ? 0 : corey(sgn, { n: p.ng, krmax: p.krge }), krog: sg === 0 ? p.kroge : so <= p.sorg ? 0 : corey(son, { n: p.nog, krmax: p.kroge }), pcog: 0 }); }
  return rows; }

// ---- equilibrium: hydrostatic pressure and initial saturation from capillary pressure ----
// eq: {datum (m), pDatum (bar), owc (m), goc (m|null), rhoOil, rhoWater, rhoGas (kg/m3, reservoir conditions), pcowAtOWC (bar, default 0)}
export function pressureAt(eq, z) { const grad = (rho) => rho * CONV.g / 1e5; // bar per m
  let p = eq.pDatum, zc = eq.datum; const seg = (rho, a, b) => (b - a) * grad(rho);
  const zones = []; // piece-wise from datum to z across goc/owc boundaries
  const bounds = [eq.goc ?? -Infinity, eq.owc].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const rhoAt = (zz) => (eq.goc !== null && eq.goc !== undefined && zz < eq.goc ? eq.rhoGas : zz < eq.owc ? eq.rhoOil : eq.rhoWater);
  const dir = z >= zc ? 1 : -1; const pts = [zc, ...bounds.filter((b) => (dir > 0 ? b > zc && b < z : b < zc && b > z)).sort((a, b) => dir * (a - b)), z];
  for (let i = 0; i + 1 < pts.length; i++) { const mid = (pts[i] + pts[i + 1]) / 2; p += seg(rhoAt(mid), pts[i], pts[i + 1]); }
  return p; }
// water saturation from the Brooks-Corey Pc curve at height above the FWL (owc - pcow/(drho g) accounts for entry pressure shift)
export function swFromHeight(eq, rel, z) { const dRho = eq.rhoWater - eq.rhoOil; if (z >= eq.owc) return 1; const h = (eq.owc - z); const pc = h * dRho * CONV.g / 1e5 + (eq.pcowAtOWC || 0); if (!rel.pe) return rel.swc; if (pc <= rel.pe) return 1; const swn = Math.pow(pc / rel.pe, -rel.lambda); return Math.min(1, rel.swc + (1 - rel.swc) * swn); }
export function initialSw(centresZ, eq, rel) { return Float32Array.from(centresZ, (z) => swFromHeight(eq, rel, z)); }
