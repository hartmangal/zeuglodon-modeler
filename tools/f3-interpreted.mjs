// Interpreted F3 structural pass: horizons + fault sticks from the PZero F3 dataset (VTP) -> corner-point grid with real fault geometry.
// Usage: node tools/f3-interpreted.mjs VTPDIR WANT.json OUT_PREFIX
// Data licence: CC BY-SA 3.0 (see report). The data stays OUTSIDE the git tree; this script only reads it.
// Axes: local frame rotated to the strike of the chosen fault group. i = across strike (+w), j = along strike (+s). z = ms TWT (positive down; the files store it negated).
import fs from 'node:fs';
import { parseVTP } from './vtp-import.mjs';
import { buildCornerPointGrid, faceConnections, writeGRDECL, readGRDECL } from '../src/gridding.js';
import { writeArray, writeZip, gridStats, readProject } from '../src/geoproj.js';

const [dir, wantP, outP] = process.argv.slice(2); const want = JSON.parse(fs.readFileSync(wantP)); const byName = Object.fromEntries(want.map(([u, n]) => [n, u]));
const load = (name) => { const v = parseVTP(fs.readFileSync(`${dir}/${byName[name]}.vtp`)); return { name, v }; };
const AZ = +(process.env.F3_AZ || 6) * Math.PI / 180, sx = Math.sin(AZ), sy = Math.cos(AZ), E0 = 620000, N0 = 6077000; // frame: s along strike (E,N)=(sx,sy), w across = (sy,-sx)
const toLocal = (e, n) => { const de = e - E0, dn = n - N0; return [de * sy - dn * sx, de * sx + dn * sy]; }; // [w, s]
const FAULTS = (process.env.F3_FAULTS || 'minor fault 2 (0-454),minor fault 3 (0-454),minor fault 5 (0-454)').split(',');
const TOPH = process.env.F3_TOP || 'Horizon 4 (0-646)', BASEH = process.env.F3_BASE || 'Horizon 5 (0-626)';
const W0 = +(process.env.F3_W0 || -11000), W1 = +(process.env.F3_W1 || -7000), S0 = +(process.env.F3_S0 || -3000), S1 = +(process.env.F3_S1 || 6000), CELL = +(process.env.F3_CELL || 50), NK = +(process.env.F3_NK || 10);
const ni = Math.round((W1 - W0) / CELL), nj = Math.round((S1 - S0) / CELL);
const pts = (h) => { const P = h.v.points, N = P.length / 3, w = new Float64Array(N), s = new Float64Array(N), z = new Float64Array(N); for (let i = 0; i < N; i++) { const [a, b] = toLocal(P[3 * i], P[3 * i + 1]); w[i] = a; s[i] = b; z[i] = -P[3 * i + 2]; } return { w, s, z, N, lines: h.v.lines }; };
// ---- faults: planar fit w = c0 + c1*s + c2*(z-1700)
const lsq3 = (rows, ys) => { const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0]; rows.forEach((r, i) => { for (let p = 0; p < 3; p++) { for (let q = 0; q < 3; q++) A[p][q] += r[p] * r[q]; b[p] += r[p] * ys[i]; } }); const M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;[M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; } } return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]]; };
const faults = FAULTS.map((name) => { const h = pts(load(name)); const rows = [], ys = []; let zmin = 1e9, zmax = -1e9; for (let i = 0; i < h.N; i++) { rows.push([1, h.s[i] / 1000, h.z[i] - 1700]); ys.push(h.w[i]); zmin = Math.min(zmin, h.z[i]); zmax = Math.max(zmax, h.z[i]); }
  const c = lsq3(rows, ys); let rms = 0; rows.forEach((r, i) => { rms += (c[0] + c[1] * r[1] + c[2] * r[2] - ys[i]) ** 2; }); return { name, c, rms: Math.sqrt(rms / h.N), zmin, zmax, n: h.N, pts: h }; }).sort((a, b) => a.c[0] - b.c[0]);
const wf = (f, s, z) => f.c[0] + f.c[1] * (s / 1000) + f.c[2] * (z - 1700);
// ---- horizon points -> throw estimate across each fault (jump from linear fits within 500 m either side on each profile), median over profiles
const H = { top: pts(load(TOPH)), base: pts(load(BASEH)) };
const inAOI = (h, i) => h.w[i] > W0 - 600 && h.w[i] < W1 + 600 && h.s[i] > S0 - 600 && h.s[i] < S1 + 600;
const med = (a) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };
function throwAcross(h, f, others) { const jumps = []; const L = h.lines; for (let ln = 0; ln < L.offsets.length; ln++) { const a = ln ? L.offsets[ln - 1] : 0, b = L.offsets[ln]; const idx = []; for (let k = a; k < b; k++) { const q = L.connectivity[k]; if (inAOI(h, q)) idx.push(q); } if (idx.length < 6) continue; idx.sort((p, q) => h.w[p] - h.w[q]);
    // fault position on this profile at horizon depth (iterate once)
    const sP = h.s[idx[0]]; let zg = h.z[idx[Math.floor(idx.length / 2)]]; let wfp = wf(f, sP, zg); const left = idx.filter((q) => h.w[q] < wfp && h.w[q] > wfp - 500), right = idx.filter((q) => h.w[q] > wfp && h.w[q] < wfp + 500);
    if (left.length < 3 || right.length < 3) continue; if (others.some((o) => Math.abs(wf(o, sP, zg) - wfp) < +(process.env.F3_SEP || 700))) continue; // skip profiles where another fault is within 700 m: the jump would mix
    const fit = (q) => { let sw = 0, sz = 0, sww = 0, swz = 0; for (const k of q) { sw += h.w[k]; sz += h.z[k]; sww += h.w[k] * h.w[k]; swz += h.w[k] * h.z[k]; } const n = q.length, d = n * sww - sw * sw; if (Math.abs(d) < 1e-6) return null; const m = (n * swz - sw * sz) / d; return (x) => (sz - m * sw) / n + m * x; };
    const fl = fit(left), fr = fit(right); if (!fl || !fr) continue; zg = 0.5 * (fl(wfp) + fr(wfp)); wfp = wf(f, sP, zg); jumps.push([fr(wfp) - fl(wfp), zg]); } return jumps; }
const info = []; for (let fi = 0; fi < faults.length; fi++) { const f = faults[fi]; const jb = throwAcross(H.base, f, faults.filter((o) => o !== f)); const jt = throwAcross(H.top, f, faults.filter((o) => o !== f));
  const tb = med(jb.map((x) => x[0])), tt = med(jt.map((x) => x[0])); const zb = med(jb.map((x) => x[1])); const q = (a, p) => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
  info.push({ f, throwBase: tb, nBase: jb.length, p25: q(jb.map((x) => x[0]), 0.25), p75: q(jb.map((x) => x[0]), 0.75), zAtFault: zb, throwTop: tt, nTop: jt.length }); console.log(f.name, 'trace w@s=0,z=1700', f.c[0].toFixed(0), 'drift m/km', f.c[1].toFixed(1), 'dw/dz', f.c[2].toFixed(3), 'planarity rms m', f.rms.toFixed(0), 'tip z ms', f.zmin.toFixed(0), '| throw on base: median', tb.toFixed(1), 'ms (IQR', q(jb.map((x) => x[0]), 0.25).toFixed(1), q(jb.map((x) => x[0]), 0.75).toFixed(1), ') n', jb.length, 'z at fault', zb.toFixed(0), '| apparent throw on top horizon', tt.toFixed(1), 'n', jt.length); }
fs.writeFileSync(outP + '.faultinfo.json', JSON.stringify(info.map((x) => ({ name: x.f.name, c: x.f.c, rms: x.f.rms, tip: x.f.zmin, throwBase: x.throwBase, p25: x.p25, p75: x.p75, n: x.nBase, zAtFault: x.zAtFault, throwTop: x.throwTop })), null, 1));

// ---- de-fault, rasterise, build
const throwOf = info.map((x) => (Number.isFinite(x.throwBase) ? x.throwBase : 0));
const zFull = info.map((x) => (Number.isFinite(x.zAtFault) ? x.zAtFault : 1700));
const cum = (h, i, useThrow) => { let t = 0; if (!useThrow) return 0; for (let k = 0; k < faults.length; k++) if (h.w[i] > wf(faults[k], h.s[i], h.z[i])) t += throwOf[k]; return t; };
function rasterise(h, useThrow) { const nx = ni + 1, ny = nj + 1, R0 = 2 * CELL, bins = new Map(); const key = (a, b) => a * 100000 + b; const BS = 200; const sel = [];
  for (let i = 0; i < h.N; i++) if (inAOI(h, i)) { sel.push(i); const k = key(Math.floor((h.w[i] - W0) / BS), Math.floor((h.s[i] - S0) / BS)); let l = bins.get(k); if (!l) bins.set(k, (l = [])); l.push(i); }
  const z = new Float32Array(nx * ny).fill(NaN); let isNaNs = 0;
  const adj = new Float64Array(h.N); for (const i of sel) adj[i] = h.z[i] - cum(h, i, useThrow);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const w = W0 + i * CELL, sv = S0 + j * CELL; let num = 0, den = 0, cnt = 0; const bi = Math.floor((w - W0) / BS), bj = Math.floor((sv - S0) / BS);
    for (let r = R0; r <= 8 * CELL && cnt < 3; r *= 2) { num = den = cnt = 0; const nb = Math.ceil(r / BS); for (let a = bi - nb; a <= bi + nb; a++) for (let b = bj - nb; b <= bj + nb; b++) { const l = bins.get(key(a, b)); if (!l) continue; for (const q of l) { const d2 = (h.w[q] - w) ** 2 + (h.s[q] - sv) ** 2; if (d2 <= r * r) { const wt = 1 / (d2 + 25); num += wt * adj[q]; den += wt; cnt++; } } } }
    if (cnt >= 3) z[j * nx + i] = num / den; else isNaNs++; }
  return { z, nx, ny, isNaNs, sel, adj }; }
import { fillNaN } from './f3-import.mjs';
const top = rasterise(H.top, false), base = rasterise(H.base, true); console.log('raster nodes', top.nx * top.ny, 'unfilled top', top.isNaNs, 'base', base.isNaNs);
fillNaN(top.z, top.ny, top.nx); fillNaN(base.z, base.ny, base.nx);
// thickness
let thMin = 1e9, thNeg = 0; for (let t = 0; t < top.z.length; t++) { const d = base.z[t] - top.z[t]; thMin = Math.min(thMin, d); if (d < 4) thNeg++; } console.log('thickness min ms', thMin.toFixed(1), 'nodes <4 ms', thNeg, 'of', top.z.length);
for (let t = 0; t < top.z.length; t++) if (base.z[t] - top.z[t] < 4) base.z[t] = top.z[t] + 4;
const surf = (r) => ({ origin: [0, 0], dx: CELL, dy: CELL, nx: r.nx, ny: r.ny, z: r.z }); // local x = w - W0 (i), y = s - S0 (j)
const SM = 0; // reference strike position for fault index: the AOI centre
const sMid = 0.5 * (S0 + S1); const gfaults = faults.map((f, k) => { const z0 = 1700; const wAt = wf(f, sMid, z0) - W0; const dwdz = f.c[2]; const ang = Math.atan(Math.abs(dwdz)) * 180 / Math.PI; const idx = Math.round(wAt / CELL);
  return { axis: 'i', index: idx, throw: throwOf[k], dip: Math.min(80, ang), dipDir: dwdz >= 0 ? 1 : -1, z0, tip: { z: f.zmin, full: Math.max(f.zmin + 10, zFull[k]) }, _meta: { name: f.name, traceAtMidW: wAt + W0, gridTraceW: idx * CELL + W0, drift_m_per_km: f.c[1], pseudoDipDeg_TWT: ang } }; });
for (const g of gfaults) { if (g.index < 1 || g.index > ni - 1) throw new Error('fault outside AOI: ' + g._meta.name); console.log('grid fault', g._meta.name, 'index', g.index, 'throw', g.throw.toFixed(2), 'dip(model units)', g.dip.toFixed(1), 'dipDir', g.dipDir, 'tip', g.tip.z.toFixed(0), 'full', g.tip.full.toFixed(0), 'trace offset from fit at AOI ends (m)', (Math.abs(g._meta.drift_m_per_km) * (S1 - S0) / 2000).toFixed(0)); }
const spec = { origin: [0, 0], dx: CELL, dy: CELL, ni, nj, nk: NK, top: surf(top), base: surf(base), faults: gfaults.map(({ _meta, ...f }) => f) };
const t0 = Date.now(); const G = buildCornerPointGrid(spec); console.log('grid', G.dims, 'build ms', Date.now() - t0);
// ---- verification against the original (un-defaulted) polyline points
const zAt = (kk, k, sel, h) => { const [gi, gj] = G.dims, zc = G.zcorn, q = []; const at = (i, j, ii, jj) => zc[((k * 2 + kk) * gj * 2 + (j * 2 + jj)) * gi * 2 + (i * 2 + ii)]; const res = [];
  for (const p of sel) { const x = (h.w[p] - W0) / CELL, y = (h.s[p] - S0) / CELL; const i = Math.min(gi - 1, Math.max(0, Math.floor(x))), j = Math.min(gj - 1, Math.max(0, Math.floor(y))); if (x < 0 || y < 0 || x > gi || y > gj) continue; const a = x - i, b = y - j;
    const z = (1 - a) * (1 - b) * at(i, j, 0, 0) + a * (1 - b) * at(i, j, 1, 0) + (1 - a) * b * at(i, j, 0, 1) + a * b * at(i, j, 1, 1);
    let dmin = 1e9; for (const f of faults) dmin = Math.min(dmin, Math.abs(h.w[p] - wf(f, h.s[p], h.z[p]))); res.push([z - h.z[p], dmin]); } return res; };
const pct = (a, p) => { const s = Float64Array.from(a).sort(); return s[Math.floor(p * (s.length - 1))]; };
const rep = (name, res) => { const all = res.map((x) => Math.abs(x[0])), near = res.filter((x) => x[1] < 150).map((x) => Math.abs(x[0])), far = res.filter((x) => x[1] >= 150).map((x) => Math.abs(x[0])); const f = (a) => (a.length ? `n ${a.length} median ${pct(a, 0.5).toFixed(2)} p90 ${pct(a, 0.9).toFixed(2)} p99 ${pct(a, 0.99).toFixed(2)} max ${Math.max(...a).toFixed(1)}` : 'n 0'); console.log(name, '|z_grid - z_pick| ms: all', f(all), '| within 150 m of a fault', f(near), '| farther', f(far)); return { all: f(all), near: f(near), far: f(far) }; };
const vTop = rep('top (Horizon, no fault throw)', zAt(0, 0, top.sel, H.top)), vBase = rep('base (Horizon, throws re-applied)', zAt(1, NK - 1, base.sel, H.base));
const c = faceConnections(G); console.log('connections standard', c.standard, 'nnc', c.nnc.length, 'stats', JSON.stringify(gridStats(G)).slice(0, 200));
const txt = writeGRDECL(G); const rt = readGRDECL(txt); const ok = rt.grid.zcorn.length === G.zcorn.length && rt.grid.zcorn.every((v, i) => Math.abs(v - G.zcorn[i]) <= Math.abs(G.zcorn[i]) * 1e-8 + 1e-6); console.log('GRDECL', (txt.length / 1e6).toFixed(1), 'MB round trip equal (1e-8 rel):', ok);
// project zip (kept out of the git tree)
const files = new Map(); const [gi, gj] = G.dims; const A1 = writeArray(files, 'grid-coord', 'float32', [(gi + 1) * (gj + 1), 6], G.coord), A2 = writeArray(files, 'grid-zcorn', 'float32', [G.zcorn.length], G.zcorn, { unit: 'ms TWT' }), A3 = writeArray(files, 'grid-actnum', 'uint8', [gi * gj * NK], G.actnum);
const items = []; for (const [id, name, r] of [['hz-top', TOPH + ' (top, interpreted)', top], ['hz-base', BASEH + ' (base, interpreted, fault steps removed)', base]]) { const zp = writeArray(files, id + '-z', 'float32', [r.ny, r.nx], r.z, { nodata: -999.25, unit: 'ms TWT' }); items.push({ id, type: 'horizon', name, domain: 'time', storage: 'embedded', pick: { method: 'import' }, surface: { grid: { origin: [0, 0], dx: CELL, dy: CELL, nx: r.nx, ny: r.ny }, z: zp, nodata: -999.25 }, source: { notes: 'PZero F3 interpretation (gecos-lab/PZero_Seismicdata, CC BY-SA 3.0; data NAM/NLOG, dGB/TerraNubis). Resampled by IDW onto the model grid: a modification.' } }); }
const now = new Date().toISOString(); const notes = `local x = (w - ${W0}) m across strike, y = (s - ${S0}) m along strike; s axis azimuth ${(AZ * 180 / Math.PI).toFixed(1)} deg from grid north, origin E${E0} N${N0} (EPSG:23031, ED50 UTM 31N). z in ms TWT, no velocity applied, volumes meaningless. Faults: ${gfaults.map((g) => `${g._meta.name} index ${g.index} throw ${g.throw.toFixed(2)} ms (dip ${g.dip.toFixed(0)} in m per ms TWT)`).join('; ')}. Throws are medians of profile jumps in the interpreted horizon and are mostly within their scatter.`;
items.push({ id: 'grid-1', type: 'grid3d', name: `F3 interpreted structural grid ${G.dims.join('x')}`, storage: 'embedded', kind: 'cornerpoint', dims: G.dims, coord: { array: A1 }, zcorn: { array: A2 }, actnum: { array: A3 }, units: { xy: 'm (local)', z: 'ms TWT' }, source: { baseIds: ['hz-top', 'hz-base'], notes } });
files.set('project.json', new TextEncoder().encode(JSON.stringify({ format: 'geoproj', formatVersion: '1.0.0-draft4', project: { name: 'F3 interpreted structural pass (CC BY-SA 3.0 data)', uuid: '00000000-0000-4000-8000-0000000000f4', created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, generator: [{ app: 'zeuglodon-f3-interpreted', version: '0.0.1', time: now }], items }, null, 2)));
const rp = readProject(files); console.log('project validation', JSON.stringify(rp.validation).slice(0, 300)); const zip = writeZip(files); fs.writeFileSync(outP + '.geoproj.zip', zip); fs.writeFileSync(outP + '.grdecl', txt); console.log('zip bytes', zip.length); fs.writeFileSync(outP + '.verify.json', JSON.stringify({ vTop, vBase, faults: gfaults.map((g) => ({ ...g._meta, index: g.index, throw: g.throw })), nnc: c.nnc.length, standard: c.standard, dims: G.dims, thickMin: thMin }, null, 1));
