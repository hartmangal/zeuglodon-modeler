// F3 structural pass on the two small F3 subvolumes (segyio-notebooks fixtures). Usage: node tools/f3-structural.mjs DIP.sgy SIM.sgy out.geoproj.zip
// Horizons are DERIVED (autotracked + median filtered), the fault line is a DATA-DERIVED CANDIDATE from the similarity attribute. Neither is an interpretation.
import fs from 'node:fs';
import { openSegy, scanSurvey, readWindow, trackHorizon, horizonItemIlxl, localSurface, fillNaN } from './f3-import.mjs';
import { buildCornerPointGrid, writeGRDECL, readGRDECL } from '../src/gridding.js';
import { writeArray, writeZip, gridStats } from '../src/geoproj.js';

export function medianFilter(z, ni, nj, r = 2) { const out = new Float32Array(z.length), buf = []; for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { buf.length = 0;
  for (let a = Math.max(0, i - r); a <= Math.min(ni - 1, i + r); a++) for (let b = Math.max(0, j - r); b <= Math.min(nj - 1, j + r); b++) buf.push(z[a * nj + b]); buf.sort((p, q) => p - q); out[i * nj + j] = buf[buf.length >> 1]; } return out; }

// fault column candidate: grid line index f (1..nj-1) with the lowest mean similarity over the given inline range, evaluated on columns (xline direction)
export function faultColumnCandidate(sim, ni, nj, ns, i0, i1, margin = 8, jMax = nj - margin) { const m = new Float64Array(nj); for (let i = i0; i < i1; i++) for (let j = 0; j < nj; j++) { let s = 0; for (let k = 0; k < ns; k++) s += sim[(i * nj + j) * ns + k]; m[j] += s / ns / (i1 - i0); }
  let best = -1, bv = Infinity; for (let j = margin; j < jMax; j++) { const v = (m[j - 1] + m[j] + m[j + 1]) / 3; if (v < bv) { bv = v; best = j; } }
  { const b0 = best; for (const j of [b0 - 1, b0, b0 + 1]) if (m[j] < m[best]) best = j; } // refine to the lowest raw column in the 3-column neighbourhood
  let bg = 0; for (let j = 0; j < nj; j++) bg += m[j] / nj; return { column: best, meanSim: bv, backgroundSim: bg }; }

// step of a surface across column f: median over rows of (mean of 4 columns right) - (mean of 4 columns left), minus the same regional gradient measured at +-12..16 columns away
export function stepAcross(z, ni, nj, f, i0, i1) { const col = (i, a, b) => { let s = 0, n = 0; for (let j = a; j < b; j++) { if (j >= 0 && j < nj) { s += z[i * nj + j]; n++; } } return s / n; };
  const d = [], reg = []; for (let i = i0; i < i1; i++) { d.push(col(i, f, f + 4) - col(i, f - 4, f)); reg.push(0.5 * ((col(i, f + 16, f + 20) - col(i, f + 12, f + 16)) + (col(i, f - 16, f - 12) - col(i, f - 20, f - 16)))); }
  const med = (a) => { const s = Float64Array.from(a).sort(); return s[s.length >> 1]; }; return { raw: med(d), regional: med(reg), step: med(d) - med(reg) }; }

if (process.argv[1].endsWith('f3-structural.mjs') && process.argv[2]) {
  const t0 = Date.now(); const [dipP, simP, outP] = process.argv.slice(2);
  const sgD = openSegy(dipP), svD = scanSurvey(sgD); const wD = readWindow(sgD, svD, 0, svD.nInline, 0, svD.nXline); const startMs = svD.delayMs, stepMs = sgD.dtUs / 1000;
  const sgS = openSegy(simP), svS = scanSurvey(sgS); const wS = readWindow(sgS, svS, 0, svS.nInline, 0, svS.nXline);
  const [ni, nj, ns] = wD.dims; console.log('dip volume', wD.dims, 'sim volume', wS.dims);
  const hz = {}; for (const [name, seed, mode] of [['A', [100, 100, 3], 'trough'], ['B', [100, 100, 28], 'peak']]) { const r = trackHorizon(wD, { startMs, stepMs, seed, mode }); const raw = Float32Array.from(r.z); const nanFrac = raw.filter(Number.isNaN).length / raw.length; fillNaN(r.z, ni, nj); hz[name] = { z: medianFilter(r.z, ni, nj, 3), tracked: r.tracked, nanFrac }; }
  // ensure B below A everywhere with minimum thickness; report violations
  let viol = 0; for (let t = 0; t < ni * nj; t++) if (hz.B.z[t] - hz.A.z[t] < 4) viol++; console.log('thickness<4ms cells before enforcement', viol); for (let t = 0; t < ni * nj; t++) if (hz.B.z[t] - hz.A.z[t] < 4) hz.B.z[t] = hz.A.z[t] + 4;
  const fc = faultColumnCandidate(wS.data, svS.nInline, svS.nXline, wS.dims[2], 0, 100, 45, 70); const stA = stepAcross(hz.A.z, ni, nj, fc.column, 0, 100), stB = stepAcross(hz.B.z, ni, nj, fc.column, 0, 100);
  console.log('fault candidate xline', svD.xlineRange[0] + fc.column, fc, 'step A', stA, 'step B', stB);
  const J = 0.5 * (stA.step + stB.step); // ms TWT; sign: + means larger-xline side is deeper
  const removeStep = (z) => { const o = Float32Array.from(z); for (let i = 0; i < ni; i++) for (let j = fc.column; j < nj; j++) o[i * nj + j] -= J; return o; };
  const top = localSurface(removeStep(hz.A.z), ni, nj, svD), base = localSurface(removeStep(hz.B.z), ni, nj, svD);
  const nk = 12; const spec = { origin: [0, 0], dx: top.dx, dy: top.dy, ni: nj - 1, nj: ni - 1, nk, top, base, faults: [{ axis: 'i', index: fc.column, throw: J }] };
  const tb = Date.now(); const G = buildCornerPointGrid(spec); const tBuild = Date.now() - tb;
  // check: cell-top ZCORN at k=0 vs picked surface A at cell centres (should match to within bilinear/pillar-sample error)
  const [gi, gj] = G.dims; let maxErr = 0, sumErr = 0, n = 0; for (let j = 0; j < gj; j++) for (let i = 0; i < gi; i++) { const zc = G.zcorn; const at = (ii, jj) => zc[(0 * gj * 2 + (j * 2 + jj)) * gi * 2 + (i * 2 + ii)]; const z = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4; const p = hz.A.z[(j + 0.5 | 0) * nj + (i + 0.5 | 0)]; /* nearest node of the cell */ const q = 0.25 * (hz.A.z[j * nj + i] + hz.A.z[j * nj + i + 1] + hz.A.z[(j + 1) * nj + i] + hz.A.z[(j + 1) * nj + i + 1]); const e = Math.abs(z - q); if (i !== fc.column - 1 && i !== fc.column) { maxErr = Math.max(maxErr, e); sumErr += e; n++; } }
  console.log('grid', G.dims, 'build ms', tBuild, 'top-layer vs surface A cell mean: max err', maxErr.toFixed(3), 'ms, mean', (sumErr / n).toFixed(3), '(cells next to the fault excluded)');
  const txt = writeGRDECL(G); const rt = readGRDECL(txt); const same = rt.grid.zcorn.every((v, i) => Math.abs(v - G.zcorn[i]) <= Math.abs(G.zcorn[i]) * 1e-8 + 1e-6) && rt.grid.coord.every((v, i) => Math.abs(v - G.coord[i]) <= Math.abs(G.coord[i]) * 1e-8 + 1e-6);
  console.log('GRDECL bytes', txt.length, 'round trip equal within 1e-8 rel:', same);
  // delivered project uses a grid decimated by DEC (every DEC-th node) so the zip stays small; the full-resolution grid is only exported as GRDECL
  const DEC = +(process.env.F3_DEC || 4); const dsurf = (z) => { const nx = Math.floor((nj - 1) / DEC) + 1, ny = Math.floor((ni - 1) / DEC) + 1, o = new Float32Array(nx * ny); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) o[y * nx + x] = z[y * DEC * nj + x * DEC]; return { z: o, nx, ny }; };
  const dt = dsurf(removeStep(hz.A.z)), db = dsurf(removeStep(hz.B.z)); const mkS = (d) => ({ origin: [0, 0], dx: top.dx * DEC, dy: top.dy * DEC, nx: d.nx, ny: d.ny, z: d.z });
  const fcD = Math.round(fc.column / DEC), JD = J; const GD = buildCornerPointGrid({ origin: [0, 0], dx: top.dx * DEC, dy: top.dy * DEC, ni: dt.nx - 1, nj: dt.ny - 1, nk, top: mkS(dt), base: mkS(db), faults: [{ axis: 'i', index: fcD, throw: JD }] });
  const files = new Map(); const [gi2, gj2] = GD.dims; const a = writeArray(files, 'f3-grid-coord', 'float32', [(gi2 + 1) * (gj2 + 1), 6], GD.coord), b = writeArray(files, 'f3-grid-zcorn', 'float32', [GD.zcorn.length], GD.zcorn, { unit: 'ms TWT' }), c = writeArray(files, 'f3-grid-actnum', 'uint8', [gi2 * gj2 * nk], GD.actnum);
  const hzItems = []; for (const [id, name, key] of [['f3-hz-a', 'Derived trough near 1.64 s (autotracked, median filtered)', 'A'], ['f3-hz-b', 'Derived peak near 1.71 s (autotracked, median filtered)', 'B']]) { const zp = writeArray(files, id + '-z', 'float32', [ni, nj], hz[key].z, { nodata: -999.25 });
    const it = horizonItemIlxl(id, name, svD, [0, 0], [ni, nj], { source: { notes: 'Derived from F3 dip-steered median subvolume by tools/f3-import.mjs trackHorizon + 7x7 median filter; NOT an interpretation. Time in ms TWT.' } }); it.surface.ilxl.z = zp; hzItems.push(it); }
  const now = new Date().toISOString(); const item = { id: 'f3-grid-1', type: 'grid3d', name: `F3 subvolume grid ${GD.dims.join('x')} (decimated x${DEC}), 1 candidate fault (TWT axis)`, storage: 'embedded', kind: 'cornerpoint', dims: GD.dims, coord: { array: a }, zcorn: { array: b }, actnum: { array: c }, units: { xy: 'm (survey-local)', z: 'ms TWT' },
    source: { baseIds: ['f3-hz-a', 'f3-hz-b'], notes: `local xy = (xline-475)*25 m, (inline-230)*25 m; affine to UTM31/ED50 origin ${svD.origin} inlineVector ${svD.inlineVector} xlineVector ${svD.xlineVector}. Grid decimated x${DEC} from 201x201 nodes. Fault grid-aligned at xline ${svD.xlineRange[0] + fcD * DEC}, throw ${J.toFixed(2)} ms TWT: data-derived candidate, not interpretation. z is TWT, volumes are meaningless until depth converted.` } };
  console.log(JSON.stringify(item.source.notes)); console.log('elapsed s', (Date.now() - t0) / 1000);
  files.set('project.json', new TextEncoder().encode(JSON.stringify({ format: 'geoproj', formatVersion: '1.0.0-draft4', project: { name: 'F3 structural pass (derived horizons, candidate fault)', uuid: '00000000-0000-4000-8000-0000000000f3', created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, generator: [{ app: 'resmodel-f3-structural', version: '0.0.1', time: now }], items: [...hzItems, item] }, null, 2)));
  const { readProject } = await import('../src/geoproj.js'); const rp = readProject(files); console.log('project validation', JSON.stringify(rp.validation).slice(0, 300)); const zip = writeZip(files); if (outP) fs.writeFileSync(outP + '.geoproj.zip', zip); console.log('zip bytes', zip.length, 'decimated grid', GD.dims, 'stats', JSON.stringify(gridStats(GD)).slice(0, 200));
  if (outP) { fs.writeFileSync(outP + '.grdecl', txt); console.log('wrote', outP + '.grdecl'); }
}
