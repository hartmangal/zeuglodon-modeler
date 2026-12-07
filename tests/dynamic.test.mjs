import assert from 'node:assert';
import { rsStanding, pbStanding, boSat, muSat, muDead, muUnder, zPapay, bgRbScf, muGas, coVB, blackOilTables, toMetric, CONV, corey, LET, swofTable, sgofTable, pressureAt, swFromHeight, initialSw, checkFluid } from '../src/dynamic.js';
const near = (a, b, t, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const f = { api: 35, gasGravity: 0.75, tempF: 180, rsi: 500 };
// internal consistency: Pb inverts Rs; Rs and Bo increase with pressure to the bubble point; Bo > 1
for (const rs of [50, 200, 500, 900]) near(rsStanding(pbStanding(rs, f), f), rs, 1e-6, 'Rs/Pb inverse');
let prev = 0; for (const p of [500, 1000, 2000, 3000]) { const r = rsStanding(p, f); assert.ok(r > prev); prev = r; } assert.ok(boSat(500, f) > boSat(100, f) && boSat(100, f) > 1);
// dead-oil viscosity falls with API and temperature; live oil viscosity falls with Rs
assert.ok(muDead({ ...f, api: 25 }) > muDead({ ...f, api: 40 })); assert.ok(muDead({ ...f, tempF: 120 }) > muDead({ ...f, tempF: 220 })); assert.ok(muSat(100, f) > muSat(800, f)); assert.ok(muUnder(0.5, 4000, 2500) > 0.5);
// gas properties: Z in sane range, Bg falls with pressure, mu_g in 0.01 to 0.05 cp at reservoir conditions
for (const p of [500, 2000, 4000]) { const z = zPapay(p, f); assert.ok(z > 0.6 && z < 1.4, 'Z ' + z); } assert.ok(bgRbScf(500, f) > bgRbScf(4000, f)); const mg = muGas(3000, f); assert.ok(mg > 0.01 && mg < 0.05, 'mug ' + mg); near(zPapay(14.7, f), 1, 0.01);
assert.ok(coVB(4000, 500, f) > 0 && coVB(4000, 500, f) < 5e-5, 'co ' + coVB(4000, 500, f));
// tables
const t = blackOilTables(f, { pMax: 6000 }); assert.ok(t.pvto.every((r, i, a) => i === 0 || (r.rs > a[i - 1].rs && r.pb > a[i - 1].pb && r.bo > a[i - 1].bo))); assert.ok(t.pvto.every((r) => r.under.every((u) => u.bo < r.bo && u.mu > r.mu && u.p > r.pb))); assert.ok(t.pvdg.every((r, i, a) => i === 0 || r.bg < a[i - 1].bg));
near(t.pbInitial, pbStanding(500, f), 1e-9); assert.throws(() => blackOilTables(f, { pMax: 500 }), /bubble point/); assert.ok(t.warnings.length === 0, 'fluid within Standing range: ' + t.warnings); assert.ok(checkFluid({ ...f, tempF: 300 }).length > 0);
const mt = toMetric(t); near(mt.pvto[3].rs, t.pvto[3].rs * 0.178108, 1e-9); near(mt.pvto[3].pb, t.pvto[3].pb * 0.0689476, 1e-9); near(mt.density.oil, 62.4279 * (141.5 / 166.5) * 16.01846, 1e-6); near(CONV.rbPerScfToRm3Sm3, 0.158987294928 / 0.028316846592, 1e-5); // exact unit factor
// relative permeability endpoints, monotonicity and exact Corey/LET values
near(corey(0.5, { n: 2, krmax: 0.8 }), 0.2, 1e-12); near(LET(0.5, { L: 2, E: 1, T: 2, krmax: 1 }), 0.5, 1e-12); near(LET(1, { L: 2, E: 1, T: 2, krmax: 0.6 }), 0.6, 1e-12); near(LET(0, { L: 2, E: 1, T: 2, krmax: 0.6 }), 0, 1e-12);
const rel = { swc: 0.2, sorw: 0.25, krwe: 0.4, kroe: 0.9, nw: 2.5, no: 2, pe: 0.1, lambda: 2, pcMax: 2 }; let sw = swofTable(rel, 31);
near(sw[0].sw, 0.2, 1e-12); near(sw[0].krw, 0, 0); near(sw[0].krow, 0.9, 1e-12); near(sw.at(-1).sw, 1, 1e-12); near(sw.at(-1).krow, 0, 0); near(sw.at(-1).krw, 0.4, 1e-12);
assert.ok(sw.every((r, i, a) => i === 0 || (r.krw >= a[i - 1].krw && r.krow <= a[i - 1].krow && r.pcow <= a[i - 1].pcow + 1e-12))); const mid = sw.find((r) => Math.abs(r.sw - (0.2 + 0.8 * 0.5)) < 1e-9); const sn = (mid.sw - 0.2) / 0.55; near(mid.krw, 0.4 * sn ** 2.5, 1e-9); near(mid.krow, 0.9 * ((1 - mid.sw - 0.25) / 0.55) ** 2, 1e-9);
sw = swofTable({ ...rel, let: { w: { L: 2, E: 1, T: 2 }, o: { L: 2, E: 1, T: 2 } } }, 21); assert.ok(sw.every((r, i, a) => i === 0 || r.krw >= a[i - 1].krw)); assert.throws(() => swofTable({ ...rel, swc: 0.8, sorw: 0.3 }), /swc \+ sorw/);
const sg = sgofTable({ swc: 0.2, sorg: 0.15, sgc: 0.05, krge: 0.7, kroge: 0.9, ng: 2, nog: 2.5 }, 21); near(sg[0].krg, 0, 0); near(sg[0].krog, 0.9, 1e-12); assert.ok(sg.every((r, i, a) => i === 0 || (r.krg >= a[i - 1].krg && r.krog <= a[i - 1].krog))); near(sg.at(-1).sg, 0.8, 1e-12); near(sg.at(-1).krog, 0, 0);
// equilibrium: constant-density hydrostatics are exact, piecewise across OWC and GOC
const eq = { datum: 2000, pDatum: 200, owc: 2100, goc: 1950, rhoOil: 800, rhoWater: 1050, rhoGas: 200, pcowAtOWC: 0 }; const gr = (r) => r * 9.80665 / 1e5;
near(pressureAt(eq, 2000), 200, 1e-12); near(pressureAt(eq, 2050), 200 + 50 * gr(800), 1e-9); near(pressureAt(eq, 2200), 200 + 100 * gr(800) + 100 * gr(1050), 1e-9); near(pressureAt(eq, 1900), 200 - 50 * gr(800) - 50 * gr(200), 1e-9);
// capillary equilibrium: Sw = 1 at/below OWC and above entry height, Swc far above; matches the closed-form Brooks-Corey at one height
near(swFromHeight(eq, rel, 2100), 1, 0); near(swFromHeight(eq, rel, 2150), 1, 0); near(swFromHeight(eq, rel, 2099.99), 1, 0); const h = 40, pc = h * 250 * 9.80665 / 1e5; near(swFromHeight(eq, rel, 2100 - h), 0.2 + 0.8 * Math.pow(pc / 0.1, -2), 1e-12); near(swFromHeight(eq, rel, 1000), 0.2, 0.01);
const swz = initialSw([2000, 2050, 2099, 2101], eq, rel); assert.ok(swz[0] <= swz[1] && swz[1] <= swz[2] && swz[3] === 1);
// ---- published reference points (see docs/pvt-validation.md for sources) ----
import { zHallYarborough, boSat as _bo } from '../src/dynamic.js';
{ // PetroWiki "Calculating PVT properties" Example 6.1, https://onepetro.org/spe/general-information/1296/Calculating-PVT-properties : 37.9 API, gg 0.804, Rs 769, 120 F. Standing there: Pb 2316 psia, Bob 1.410 rb/STB; measured Pb 2479, Bob 1.398, dead mu 1.67, mu at Pb 0.401 cp
  const e = { api: 37.9, gasGravity: 0.804, tempF: 120, rsi: 769 };
  near(pbStanding(769, e), 2316, 2316 * 0.001, 'Standing Pb vs published 2316 psia (tolerance 0.1%)');
  near(boSat(769, e), 1.410, 1.410 * 0.01, 'Standing Bob vs published 1.410 (tolerance 1%; actual -0.8%)');
  assert.ok(Math.abs(pbStanding(769, e) / 2479 - 1) < 0.08, 'Pb within 8% of the measured value (actual -6.6%)');
  assert.ok(Math.abs(boSat(769, e) / 1.398 - 1) < 0.01, 'Bob within 1% of measured (actual +0.1%)');
  // Beggs-Robinson as published (Restec coefficients 7.816432 etc. are the same equation): dead oil is OVER-predicted here: 4.06 cp vs 1.67 measured. Pinned so a silent change is noticed
  near(muDead(e), 4.06, 0.02, 'muDead B-R pinned'); assert.ok(muDead(e) / 1.67 > 2, 'known B-R over-prediction at 120 F for this oil: +143% vs measured');
  // saturated live-oil formula fed the measured dead-oil viscosity: 0.434 cp vs 0.401 measured (+8%)
  const A = 10.715 * Math.pow(769 + 100, -0.515), B = 5.44 * Math.pow(769 + 150, -0.338); near(A * Math.pow(1.67, B), 0.401, 0.401 * 0.1, 'live-oil mu from measured dead mu within 10%'); }
{ // Lyons, Working Guide to Reservoir Engineering, Fig 1.2 worked example (chart reading): 350 scf/STB, gg 0.75, 30 API, 200 F -> 1930 psia
  near(pbStanding(350, { api: 30, gasGravity: 0.75, tempF: 200 }), 1930, 1930 * 0.03, 'Standing Pb vs Lyons chart example (tolerance 3%; actual -2.0%)'); }
{ // Hall-Yarborough vs digitised Standing-Katz chart, values from https://f0nzie.github.io/zFactor/articles/Hall-Yarborough.html (chart digitisation, not primary data)
  const pp = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5], chart = { 1.05: [.829, .253, .343, .471, .598, .727, .846], 1.1: [.854, .426, .393, .5, .615, .729, .841], 1.7: [.968, .914, .876, .857, .864, .897, .942], 2: [.982, .956, .941, .937, .945, .969, 1.003] };
  for (const [T, tol] of [[2, 0.01], [1.7, 0.01], [1.1, 0.12], [1.05, 0.23]]) pp.forEach((p, i) => near(zHallYarborough(p, 1 / T) / chart[T][i] - 1, 0, tol, `Z Tpr ${T} Ppr ${p}`)); // Tpr>=1.7 within 1%; Tpr<=1.1 off by up to 22.5% (near critical), reported not hidden
  assert.ok(blackOilTables({ api: 35, gasGravity: 0.75, tempF: 100, rsi: 200 }, { pMax: 5000 }).warnings.some((w) => /pseudo-reduced temperature/.test(w)) === (((100 + 459.67) / (169.2 + 349.5 * 0.75 - 74 * 0.5625)) < 1.2)); }
// ---- round 2: DAK Z, viscosity note, Jansen worked example, LGE coefficient sets ----
import { zDAK, zFactor, VISCOSITY_NOTE } from '../src/dynamic.js';
{ const pp = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5], chart = { 1.05: [.829, .253, .343, .471, .598, .727, .846], 1.1: [.854, .426, .393, .5, .615, .729, .841], 1.7: [.968, .914, .876, .857, .864, .897, .942], 2: [.982, .956, .941, .937, .945, .969, 1.003] };
  // DAK vs the same digitised Standing-Katz chart: Tpr 1.7 and 2: within 1% (actual max 0.94%); Tpr 1.1: within 5.5% (actual 4.97%); Tpr 1.05: within 13% (actual 12.8%)
  for (const [T, tol] of [[2, 0.01], [1.7, 0.01], [1.1, 0.055], [1.05, 0.13]]) pp.forEach((p, i) => near(zDAK(p, T) / chart[T][i] - 1, 0, tol, `DAK Tpr ${T} Ppr ${p}`));
  assert.ok(zFactor(2000, f) === zDAK(2000 / (756.8 - 131 * 0.75 - 3.6 * 0.75 ** 2), (180 + 459.67) / (169.2 + 349.5 * 0.75 - 74 * 0.75 ** 2)), 'zFactor is DAK'); assert.ok(blackOilTables(f, { pMax: 6000 }).notes.includes(VISCOSITY_NOTE) && /order-of-magnitude/.test(VISCOSITY_NOTE)); }
{ // Jansen, Nodal Analysis of Oil and Gas Production Systems, answers to questions 2.9-2.11 (https://onepetro.org/books/book/45/chapter/12283514/Answers-to-Questions): oil 910 kg/m3, 76 C, Pb 19.5 MPa, p 22 MPa, gas 1.11 kg/m3 (gamma = rho/1.2255 assumed, air at 15 C); printed results: mu_od 0.0070 Pa s, Rsb 106.65 sm3/sm3, mu_ob 0.0011, mu_o 0.0012, co 1.71e-9 1/Pa
  const api = 141.5 / 0.910 - 131.5, T = 76 * 1.8 + 32, o = { api, gasGravity: 1.11 / 1.2255, tempF: T }, psi = 6894.757, rsb = rsStanding(19.5e6 / psi, o);
  near(muDead(o), 7.0, 0.1, 'B-R dead oil 7.03 cp vs printed 7.0 (0.5%)'); near(rsb * 0.178108, 106.65, 0.5, 'Standing Rs 106.89 vs printed 106.65 sm3/sm3 (0.2%)');
  near(muSat(106.6472 / 0.178108, o), 1.1, 0.06, 'B-R live oil 1.14 vs printed 1.1 (2 digits only)');
  near(coVB(22e6 / psi, 106.6472 / 0.178108, { ...o, gasGravity: 1.03 / 1.2255 }) / psi, 1.71e-9, 1.71e-9 * 0.01, 'Vasquez-Beggs co 1.716e-9 vs printed 1.71e-9 (0.4%); reproduces only with Rs 106.6, not the 90.5 shown in the printed substitution'); }
{ // Vasquez-Beggs SI coefficients (-2541, 27.8, 31.0, -959, 1784e3/rho_o) are the field coefficients converted: numerator must agree
  const api = 30, rs = 500, gg = 0.8, Tf = 200, SG = 141.5 / (api + 131.5), rhoO = SG * 999.0, Tc = (Tf - 32) / 1.8, rhoG = gg * 1.2255, Rsm = rs * 0.178108, p = 4000;
  const NSI = -2541 + 27.8 * Rsm + 31.0 * Tc - 959 * rhoG + 1784e3 / rhoO, NF = coVB(p, rs, { api, gasGravity: gg, tempF: Tf }) * 1e5 * p; near(NSI / NF - 1, 0, 0.01, 'VB SI vs field numerator within 1% (rounding of SI constants)'); }
{ // Lee-Gonzalez-Eakin: original coefficients (SPE 75721 eqs 5-7) vs the rounded textbook set; no published numeric example reproducible found, so only the two published coefficient sets are compared
  const M = 28.97 * 0.75, Tr = 180 + 459.67, rho = 0.226, K = (9.4 + 0.02 * M) * Tr ** 1.5 / (209 + 19 * M + Tr), X = 3.5 + 986 / Tr + 0.01 * M, rounded = 1e-4 * K * Math.exp(X * rho ** (2.4 - 0.2 * X));
  const zz = zFactor(4000, { api: 35, gasGravity: 0.75, tempF: 180 }); const rhoA = 1.4935e-3 * 4000 * M / (zz * Tr); const mu = muGas(4000, { api: 35, gasGravity: 0.75, tempF: 180 }); assert.ok(mu > rounded * 0.99 && mu < rounded * 1.08 && Math.abs(rhoA - rho) < 0.1, `LGE original ${mu} vs rounded ${rounded}`); }
console.log('all dynamic tests passed');
