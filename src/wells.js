// Stage 2: LAS 2.0 reader, minimum-curvature deviation survey, cell location, log blocking (upscaling).
export function parseLAS(text) {
  const lines = text.replace(/\r/g, '').split('\n'); let sec = null; const out = { version: null, well: {}, curves: [], data: [], nullValue: -999.25, warnings: [] };
  const rows = [];
  for (const raw of lines) {
    const l = raw.trim(); if (!l || l.startsWith('#')) continue;
    if (l.startsWith('~')) { sec = l[1].toUpperCase(); continue; }
    if (sec === 'A') { rows.push(...l.split(/[\s,]+/).filter(Boolean).map(Number)); continue; }
    const m = /^([^.\s]+)\s*\.([^\s:]*)\s+([^:]*?)\s*:\s*(.*)$/.exec(l); if (!m) continue;
    const [, mn, unit, val, desc] = m;
    if (sec === 'V') { if (mn === 'VERS') out.version = parseFloat(val); }
    else if (sec === 'W') { out.well[mn] = val.trim(); if (mn === 'NULL') out.nullValue = parseFloat(val); }
    else if (sec === 'C') out.curves.push({ mnemonic: mn, unit, description: desc.trim() });
  }
  if (!out.curves.length) throw new Error('LAS: no curve section');
  if (out.version !== null && Math.floor(out.version) !== 2) out.warnings.push(`LAS version ${out.version}: only 2.0 layout is tested`);
  const nc = out.curves.length; if (rows.length % nc) throw new Error(`LAS: data length ${rows.length} is not a multiple of ${nc} curves`);
  const n = rows.length / nc; out.data = out.curves.map(() => new Float64Array(n));
  for (let r = 0; r < n; r++) for (let c = 0; c < nc; c++) { const v = rows[r * nc + c]; out.data[c][r] = v === out.nullValue ? NaN : v; }
  out.depthUnit = out.curves[0].unit; return out;
}

// survey rows: [md, inc(deg), azi(deg)] from the wellhead (x0,y0,z0 = kb depth, z positive down). Returns {md,x,y,z}.
export function minimumCurvature(survey, x0 = 0, y0 = 0, z0 = 0) {
  const n = survey.length, md = new Float64Array(n), X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n); const r = Math.PI / 180;
  md[0] = survey[0][0]; X[0] = x0; Y[0] = y0; Z[0] = z0;
  for (let i = 1; i < n; i++) {
    const [m1, i1, a1] = survey[i - 1], [m2, i2, a2] = survey[i]; const d = m2 - m1; if (d <= 0) throw new Error('survey MD must increase');
    const I1 = i1 * r, I2 = i2 * r, A1 = a1 * r, A2 = a2 * r;
    let cosb = Math.cos(I2 - I1) - Math.sin(I1) * Math.sin(I2) * (1 - Math.cos(A2 - A1)); cosb = Math.max(-1, Math.min(1, cosb));
    const beta = Math.acos(cosb); const rf = beta < 1e-9 ? 1 : (2 / beta) * Math.tan(beta / 2);
    md[i] = m2; X[i] = X[i - 1] + (d / 2) * (Math.sin(I1) * Math.sin(A1) + Math.sin(I2) * Math.sin(A2)) * rf;
    Y[i] = Y[i - 1] + (d / 2) * (Math.sin(I1) * Math.cos(A1) + Math.sin(I2) * Math.cos(A2)) * rf; Z[i] = Z[i - 1] + (d / 2) * (Math.cos(I1) + Math.cos(I2)) * rf;
  }
  return { md, x: X, y: Y, z: Z };
}
export function pathAt(path, md) { // linear interpolation between survey points
  const { md: M } = path; let lo = 0, hi = M.length - 1; if (md <= M[0]) return [path.x[0], path.y[0], path.z[0]]; if (md >= M[hi]) return [path.x[hi], path.y[hi], path.z[hi]];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (M[mid] <= md) lo = mid; else hi = mid; }
  const t = (md - M[lo]) / (M[hi] - M[lo]); return [path.x[lo] + t * (path.x[hi] - path.x[lo]), path.y[lo] + t * (path.y[hi] - path.y[lo]), path.z[lo] + t * (path.z[hi] - path.z[lo])];
}

// Locate cell containing (x,y,z): column by inverse-bilinear on the pillar xy at the point's depth, layer by bilinear corner depths. Returns [i,j,k] or null.
export function locateCell(grid, x, y, z) {
  const [ni, nj, nk] = grid.dims, { coord, zcorn } = grid;
  const pil = (i, j) => { const p = (j * (ni + 1) + i) * 6; const zt = coord[p + 2], zb = coord[p + 5], t = zb === zt ? 0 : (z - zt) / (zb - zt); return [coord[p] + t * (coord[p + 3] - coord[p]), coord[p + 1] + t * (coord[p + 4] - coord[p + 1])]; };
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const p00 = pil(i, j), p10 = pil(i + 1, j), p01 = pil(i, j + 1), p11 = pil(i + 1, j + 1);
    // Newton for (u,v) in [0,1]^2
    let u = 0.5, v = 0.5;
    for (let it = 0; it < 12; it++) {
      const fx = (1 - u) * (1 - v) * p00[0] + u * (1 - v) * p10[0] + (1 - u) * v * p01[0] + u * v * p11[0] - x, fy = (1 - u) * (1 - v) * p00[1] + u * (1 - v) * p10[1] + (1 - u) * v * p01[1] + u * v * p11[1] - y;
      const a = -(1 - v) * p00[0] + (1 - v) * p10[0] - v * p01[0] + v * p11[0], b = -(1 - u) * p00[0] - u * p10[0] + (1 - u) * p01[0] + u * p11[0];
      const c = -(1 - v) * p00[1] + (1 - v) * p10[1] - v * p01[1] + v * p11[1], d = -(1 - u) * p00[1] - u * p10[1] + (1 - u) * p01[1] + u * p11[1];
      const det = a * d - b * c; if (Math.abs(det) < 1e-12) break; u -= (d * fx - b * fy) / det; v -= (-c * fx + a * fy) / det;
    }
    const eps = 1e-9; if (u < -eps || u > 1 + eps || v < -eps || v > 1 + eps) continue;
    for (let k = 0; k < nk; k++) {
      const zc = (kk, ii, jj) => zcorn[((k * 2 + kk) * nj * 2 + (j * 2 + jj)) * ni * 2 + (i * 2 + ii)];
      const bil = (kk) => (1 - u) * (1 - v) * zc(kk, 0, 0) + u * (1 - v) * zc(kk, 1, 0) + (1 - u) * v * zc(kk, 0, 1) + u * v * zc(kk, 1, 1);
      if (z >= bil(0) - 1e-9 && z < bil(1)) { if (grid.actnum && !grid.actnum[(k * nj + j) * ni + i]) return null; return [i, j, k]; }
    }
  }
  return null;
}

// Block a log onto grid cells along a well path. log: {md: Float64Array, values: Float64Array (NaN = missing)}. method: arithmetic|harmonic|geometric|majority.
// Samples are weighted by MD thickness. Returns Map cellIndex -> {value, thickness, n}
export function blockLog(grid, path, log, method = 'arithmetic') {
  const [ni, nj] = grid.dims, acc = new Map(); const n = log.md.length;
  for (let s = 0; s < n; s++) {
    const v = log.values[s]; if (!Number.isFinite(v)) continue;
    const m0 = s === 0 ? log.md[0] : (log.md[s - 1] + log.md[s]) / 2, m1 = s === n - 1 ? log.md[s] : (log.md[s] + log.md[s + 1]) / 2, w = m1 - m0;
    const [x, y, z] = pathAt(path, log.md[s]); const c = locateCell(grid, x, y, z); if (!c) continue;
    const idx = (c[2] * nj + c[1]) * ni + c[0]; let a = acc.get(idx); if (!a) acc.set(idx, a = { w: 0, sum: 0, inv: 0, lg: 0, cls: new Map(), n: 0 });
    const ww = w > 0 ? w : 1e-9; a.w += ww; a.sum += ww * v; a.n++;
    if (method === 'harmonic') { if (v <= 0) throw new Error('harmonic needs values > 0'); a.inv += ww / v; }
    if (method === 'geometric') { if (v <= 0) throw new Error('geometric needs values > 0'); a.lg += ww * Math.log(v); }
    if (method === 'majority') a.cls.set(v, (a.cls.get(v) || 0) + ww);
  }
  const out = new Map();
  for (const [idx, a] of acc) {
    let value; if (method === 'arithmetic') value = a.sum / a.w; else if (method === 'harmonic') value = a.w / a.inv; else if (method === 'geometric') value = Math.exp(a.lg / a.w);
    else if (method === 'majority') { let best = -1; for (const [c, w] of a.cls) if (w > best) { best = w; value = c; } } else throw new Error('unknown method ' + method);
    out.set(idx, { value, thickness: a.w, n: a.n });
  }
  return out;
}
