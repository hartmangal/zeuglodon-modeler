// Stage 1: corner-point gridding from horizon surfaces with faults, connections, GRDECL I/O.
// Faults follow grid lines in map view (axis 'i' or 'j'); arbitrary-azimuth faults are not supported.
// Each fault: {axis, index, throw, dip?, dipDir?, listric?}.
//   dip: degrees from vertical, 0 (default) = vertical. dipDir: +1 (default) dips toward larger index, -1 toward smaller.
//        The fault cut position shifts with depth: fpos(z) = index + dipDir*(z - z0)*tan(dip)/cellsize. A cell corner is
//        downthrown when the cell CENTER lies on the downthrown side of the cut at that corner's unshifted depth, so a
//        dipping fault appears as a depth-varying staircase cut in ZCORN, not a true inclined surface. Documented approximation.
//   listric: {detach, p?}: throw decays with depth from full throw at the top trace to 0 at detachment depth:
//        throwEff(z) = throw * clamp((detach - z)/(detach - z0), 0, 1)^p, p default 1 (linear), 0.5 = concave profile.
//   tip: {z, full, p?}: throw GROWS with depth: 0 at depth tip.z (fault tip), full throw at tip.full and below (clamped), throwEff(z) = throw * clamp((z - tip.z)/(tip.full - tip.z), 0, 1)^p. Not combinable with listric.
//   z0 (depth where the plane meets the index line) defaults to the top surface sampled at the fault trace; override with fault.z0.

// regular surface {origin:[x,y], dx, dy, nx, ny, z:Float32Array [ny*nx]}; bilinear sampling, clamped to the surface extent
export function sampleSurface(s, x, y) {
  let fx = (x - s.origin[0]) / s.dx, fy = (y - s.origin[1]) / s.dy;
  fx = Math.min(s.nx - 1, Math.max(0, fx)); fy = Math.min(s.ny - 1, Math.max(0, fy));
  const i = Math.min(s.nx - 2, Math.floor(fx)), j = Math.min(s.ny - 2, Math.floor(fy)), a = fx - i, b = fy - j;
  const z = s.z, g = (ii, jj) => z[jj * s.nx + ii];
  return g(i, j) * (1 - a) * (1 - b) + g(i + 1, j) * a * (1 - b) + g(i, j + 1) * (1 - a) * b + g(i + 1, j + 1) * a * b;
}

// spec: {origin:[x0,y0], dx, dy, ni, nj, nk, top: surface, base: surface, faults:[{axis:'i'|'j', index, throw, dip?, dipDir?, listric?}], layering: 'proportional'|number[] (fractions, nk+1, 0..1)}
// fault index f on axis 'i' lies on pillar line i=f (between cell columns f-1 and f); throw >0 moves the block at larger i/j down.
export function buildCornerPointGrid(spec) {
  const { origin, dx, dy, ni, nj, nk, top, base } = spec;
  const faults = spec.faults || [];
  for (const f of faults) {
    if (!['i', 'j'].includes(f.axis)) throw new Error('fault axis must be i or j');
    const n = f.axis === 'i' ? ni : nj;
    if (!Number.isInteger(f.index) || f.index < 1 || f.index > n - 1) throw new Error(`fault index ${f.index} out of range 1..${n - 1}`);
    const dip = f.dip || 0;
    if (!(dip >= 0 && dip <= 80)) throw new Error('fault dip must be 0..80 degrees from vertical');
    if (f.dipDir !== undefined && f.dipDir !== 1 && f.dipDir !== -1) throw new Error('fault dipDir must be 1 or -1');
    if (f.tip !== undefined) { if (f.listric !== undefined) throw new Error('fault tip and listric cannot be combined'); if (!(f.tip && typeof f.tip.z === 'number' && typeof f.tip.full === 'number' && f.tip.full > f.tip.z)) throw new Error('fault tip needs numeric z < full'); }
    if (f.listric !== undefined && !(f.listric && typeof f.listric.detach === 'number')) throw new Error('fault listric needs a numeric detach depth');
  }
  const fr = Array.isArray(spec.layering) ? spec.layering : Array.from({ length: nk + 1 }, (_, k) => k / nk);
  if (fr.length !== nk + 1 || fr[0] !== 0 || fr[nk] !== 1 || fr.some((v, k) => k && v <= fr[k - 1])) throw new Error('layering must be increasing fractions from 0 to 1 with nk+1 entries');
  const coord = new Float32Array((ni + 1) * (nj + 1) * 6); let p = 0;
  const T = new Float64Array((ni + 1) * (nj + 1)), B = new Float64Array((ni + 1) * (nj + 1));
  for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) {
    const x = origin[0] + i * dx, y = origin[1] + j * dy;
    const zt = sampleSurface(top, x, y), zb = sampleSurface(base, x, y);
    T[j * (ni + 1) + i] = zt; B[j * (ni + 1) + i] = zb;
    coord.set([x, y, zt, x, y, zb], p); p += 6;
  }
  // per-fault helpers: cut position across the grid (in cell units) at unshifted depth z, and effective throw at z
  const fparam = faults.map((f) => {
    const dip = f.dip || 0, tan = Math.tan((dip * Math.PI) / 180), cell = f.axis === 'i' ? dx : dy;
    const across = f.axis === 'i' ? origin[0] : origin[1];
    const ymid = f.axis === 'i' ? origin[1] + (nj * dy) / 2 : origin[0] + (ni * dx) / 2; // trace midpoint for the default z0
    const z0 = f.z0 !== undefined ? f.z0 : (f.axis === 'i' ? sampleSurface(top, across + f.index * dx, ymid) : sampleSurface(top, ymid, across + f.index * dy));
    return { f, tan: tan / cell, dipDir: f.dipDir || 1, z0, listric: f.listric || null, tip: f.tip || null };
  });
  const cutPos = (fp, z) => fp.f.index + fp.dipDir * (z - fp.z0) * fp.tan; // in cell units along the across axis
  const throwEff = (fp, z) => {
    if (fp.tip) return fp.f.throw * Math.pow(Math.max(0, Math.min(1, (z - fp.tip.z) / (fp.tip.full - fp.tip.z))), fp.tip.p === undefined ? 1 : fp.tip.p);
    if (!fp.listric) return fp.f.throw;
    const t = Math.max(0, Math.min(1, (fp.listric.detach - z) / (fp.listric.detach - fp.z0)));
    return fp.f.throw * Math.pow(t, fp.listric.p === undefined ? 1 : fp.listric.p);
  };
  // offset of one cell corner: cell center across-position vs cut position at the corner's unshifted depth
  const cornerOff = (ci, cj, z) => {
    let a = 0;
    for (const fp of fparam) {
      const cpos = fp.f.axis === 'i' ? ci + 0.5 : cj + 0.5; // cell center in cell units
      if (cpos >= cutPos(fp, z)) a += throwEff(fp, z);
    }
    return a;
  };
  const zcorn = new Float32Array(8 * ni * nj * nk);
  for (let k = 0; k < nk; k++) for (let kk = 0; kk < 2; kk++) for (let j = 0; j < nj * 2; j++) for (let i = 0; i < ni * 2; i++) {
    const ci = i >> 1, ii = i & 1, cj = j >> 1, jj = j & 1; // cell column and corner side
    const pi = ci + ii, pj = cj + jj, pid = pj * (ni + 1) + pi;
    const zu = T[pid] + fr[k + kk] * (B[pid] - T[pid]); // unshifted corner depth
    const off = cornerOff(ci, cj, zu); // offset belongs to the cell, evaluated per corner so dip/listric vary with depth
    zcorn[((k * 2 + kk) * nj * 2 + j) * ni * 2 + i] = zu + off;
  }
  return { dims: [ni, nj, nk], coord, zcorn, actnum: new Uint8Array(ni * nj * nk).fill(1) };
}

function faceEdges(grid, i, j, k, side, dir) {
  // the shared face of a cell on `side` (0 low, 1 high) in direction dir: a quad between two pillars. Returns [top0, top1, bot0, bot1]: top and bottom depth at the face's two pillars (t = 0 and t = 1 along the face).
  const [ni, nj] = grid.dims, z = grid.zcorn, at = (ii, jj, kk) => z[((k * 2 + kk) * nj * 2 + (j * 2 + jj)) * ni * 2 + (i * 2 + ii)];
  return dir === 'i' ? [at(side, 0, 0), at(side, 1, 0), at(side, 0, 1), at(side, 1, 1)] : [at(0, side, 0), at(1, side, 0), at(0, side, 1), at(1, side, 1)];
}
// Exact overlap of two faces on the same pair of pillars: integral over t in [0,1] of max(0, min(botA,botB) - max(topA,topB)), all four edges linear in t.
// Result is the mean vertical overlap (length units), i.e. polygon area divided by the pillar spacing. 0 when the quads do not overlap.
export function faceOverlap(A, B) {
  const lin = (u, t) => u[0] + (u[1] - u[0]) * t, ts = [0, 1];
  const cross = (u, v) => { const d = (u[1] - u[0]) - (v[1] - v[0]); if (d === 0) return; const t = (v[0] - u[0]) / d; if (t > 0 && t < 1) ts.push(t); };
  const tA = [A[0], A[1]], bA = [A[2], A[3]], tB = [B[0], B[1]], bB = [B[2], B[3]]; cross(tA, tB); cross(bA, bB); ts.sort((x, y) => x - y);
  const f = (t) => Math.min(lin(bA, t), lin(bB, t)) - Math.max(lin(tA, t), lin(tB, t)); let area = 0;
  for (let q = 0; q + 1 < ts.length; q++) { const t0 = ts[q], t1 = ts[q + 1]; if (t1 <= t0) continue; const f0 = f(t0), f1 = f(t1); // f is linear on [t0,t1]
    if (f0 >= 0 && f1 >= 0) area += 0.5 * (f0 + f1) * (t1 - t0); else if (f0 > 0 || f1 > 0) { const tz = f0 > 0 ? f0 / (f0 - f1) : f1 / (f1 - f0); area += f0 > 0 ? 0.5 * f0 * tz * (t1 - t0) : 0.5 * f1 * tz * (t1 - t0); } }
  return area;
}

// Cell thickness helpers. A cell is "collapsed" (pinched out) when its thickness is below `tol` at ALL four pillars.
export function cellCollapsed(grid, i, j, k, tol) {
  const [ni, nj] = grid.dims, z = grid.zcorn, at = (ii, jj, kk) => z[((k * 2 + kk) * nj * 2 + (j * 2 + jj)) * ni * 2 + (i * 2 + ii)];
  for (let jj = 0; jj < 2; jj++) for (let ii = 0; ii < 2; ii++) if (at(ii, jj, 1) - at(ii, jj, 0) >= tol) return false;
  return true;
}
// Returns a copy of ACTNUM with collapsed cells set to 0 (Eclipse/OPM treat cells thinner than the PINCH threshold, default 0.001 m, as inactive).
export function pinchOutActnum(grid, tol = 0.001) {
  const [ni, nj, nk] = grid.dims, out = grid.actnum ? Uint8Array.from(grid.actnum) : new Uint8Array(ni * nj * nk).fill(1);
  for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) if (cellCollapsed(grid, i, j, k, tol)) out[(k * nj + j) * ni + i] = 0;
  return out;
}

// Face connections between laterally adjacent active cells by vertical overlap on the shared face.
// Returns {standard: n, nnc: [{a:[i,j,k], b:[i,j,k], overlap}], pinch?: [{a,b}]}; overlap is the exact mean vertical overlap of the two face quads (polygon area / pillar spacing, see faceOverlap), a proxy for area, NOT a transmissibility. A pair counts when overlap > tol (default 1e-4).
// opts: {pinchTol: cells collapsed below this thickness (all 4 pillars) count as inactive, and vertical pairs across collapsed layers are returned in `pinch` (OPM PINCH default 0.001)}.
export function faceConnections(grid, tol = 1e-4, opts = {}) {
  const [ni, nj, nk] = grid.dims; const nnc = []; let standard = 0; const pt = opts.pinchTol;
  const act = (i, j, k) => (!grid.actnum || grid.actnum[(k * nj + j) * ni + i]) && !(pt !== undefined && cellCollapsed(grid, i, j, k, pt));
  for (const dir of ['i', 'j']) {
    const maxI = dir === 'i' ? ni - 1 : ni, maxJ = dir === 'j' ? nj - 1 : nj;
    for (let j = 0; j < maxJ; j++) for (let i = 0; i < maxI; i++) {
      const i2 = dir === 'i' ? i + 1 : i, j2 = dir === 'j' ? j + 1 : j;
      for (let k = 0; k < nk; k++) { if (!act(i, j, k)) continue; const fa = faceEdges(grid, i, j, k, 1, dir);
        for (let k2 = 0; k2 < nk; k2++) { if (!act(i2, j2, k2)) continue; const ov = faceOverlap(fa, faceEdges(grid, i2, j2, k2, 0, dir));
          if (ov > tol) { if (k === k2) standard++; else nnc.push({ a: [i, j, k], b: [i2, j2, k2], overlap: ov }); } } }
    }
  }
  const res = { standard, nnc };
  if (pt !== undefined) { const pinch = []; for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) { let above = -1;
      for (let k = 0; k < nk; k++) { if (act(i, j, k)) { if (above >= 0 && k > above + 1) pinch.push({ a: [i, j, above], b: [i, j, k] }); above = k; } else if (!cellCollapsed(grid, i, j, k, pt)) above = -1; } } // an inactive cell that is not collapsed breaks the column
    res.pinch = pinch; }
  return res;
}

// ---- GRDECL ----
const fmtNum = (v) => (Number.isInteger(v) ? String(v) : Number(v.toPrecision(9)).toString());
const fmt = (a, per = 6) => { const out = []; for (let i = 0; i < a.length; i += per) out.push(Array.from(a.subarray(i, i + per), fmtNum).join(' ')); return out.join('\n'); };
const DEF_HEADER = 'Exported by Zeuglodon Modeler. Open Eclipse-style keywords; no simulator compatibility verified.';
// Streaming writer: yields string chunks of about `chunkValues` numbers each, so a huge grid never needs one giant string (V8 caps a string near 512M chars).
export function* writeGRDECLChunks(grid, props = {}, header = DEF_HEADER, chunkValues = 200000) {
  const [ni, nj, nk] = grid.dims; yield `-- ${header}\nMAPAXES\n 0 1 0 0 1 0 /\n\nSPECGRID\n ${ni} ${nj} ${nk} 1 F /\n\n`;
  const kw = function* (name, arr, per) { yield name + '\n'; for (let i = 0; i < arr.length; i += chunkValues) yield fmt(arr.subarray(i, Math.min(arr.length, i + chunkValues)), per) + '\n'; yield '/\n\n'; };
  yield* kw('COORD', grid.coord, 6); yield* kw('ZCORN', grid.zcorn, 6); if (grid.actnum) yield* kw('ACTNUM', grid.actnum, 20); for (const [name, arr] of Object.entries(props)) yield* kw(name, arr, 6);
}
// chunkValues is a multiple of both row widths (6 and 20 divide 200000? 200000/6 is not whole): rows may break at chunk edges, which GRDECL allows (free whitespace).
export function writeGRDECL(grid, props = {}, header = DEF_HEADER) { return Array.from(writeGRDECLChunks(grid, props, header)).join(''); }

// Incremental GRDECL parser: feed(stringChunk) any number of times (chunks may end anywhere), then finish(). Values go straight into typed arrays.
export function createGRDECLReader() {
  let carry = '', cur = null, dims = null, out = null; const kw = {};
  const alloc = (name) => { if (name === 'MAPAXES') return { a: new Float32Array(6), n: 0 }; const n = dims ? dims[0] * dims[1] * dims[2] : 0; const size = name === 'COORD' ? (dims[0] + 1) * (dims[1] + 1) * 6 : name === 'ZCORN' ? 8 * n : name === 'ACTNUM' ? n : name === 'MAPAXES' ? 6 : n;
    return { a: name === 'ACTNUM' ? new Uint8Array(size) : new Float32Array(size), n: 0 }; };
  const push = (name, v) => { const k = kw[name]; if (k.n === k.a.length) { const b = new k.a.constructor(Math.max(16, k.a.length * 2)); b.set(k.a); k.a = b; } k.a[k.n++] = v; };
  const run = (text) => { const re = /\S+/g; let m; while ((m = re.exec(text)) !== null) { const t = m[0];
      if (t === '/') { cur = null; continue; }
      if (cur === null) { if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(t)) throw new Error('unexpected token ' + t); cur = t.toUpperCase(); if (cur === 'SPECGRID') kw[cur] = { raw: [] }; else { if (cur !== 'MAPAXES' && !dims) throw new Error('SPECGRID missing'); kw[cur] = alloc(cur); } continue; }
      if (cur === 'SPECGRID') { kw.SPECGRID.raw.push(t); if (kw.SPECGRID.raw.length >= 3 && !dims) dims = kw.SPECGRID.raw.slice(0, 3).map(Number); continue; }
      const rep = /^(\d+)\*(.+)$/.exec(t); if (rep) { const v = +rep[2]; for (let q = 0; q < +rep[1]; q++) push(cur, v); } else push(cur, +t); } };
  return {
    feed(chunk) { const text = carry + chunk; const cut = text.lastIndexOf('\n'); if (cut < 0) { carry = text; return; } carry = text.slice(cut + 1); run(text.slice(0, cut + 1).replace(/--[^\n]*/g, '')); },
    finish() { if (carry) run(carry.replace(/--[^\n]*/g, '')); carry = ''; if (!kw.SPECGRID || !dims) throw new Error('SPECGRID missing'); const [ni, nj, nk] = dims; const g = (n) => (kw[n] ? kw[n].a.subarray(0, kw[n].n) : null);
      const grid = { dims: [ni, nj, nk], coord: g('COORD') || new Float32Array(0), zcorn: g('ZCORN') || new Float32Array(0), actnum: g('ACTNUM') };
      if (grid.coord.length !== (ni + 1) * (nj + 1) * 6) throw new Error('COORD length mismatch'); if (grid.zcorn.length !== 8 * ni * nj * nk) throw new Error('ZCORN length mismatch');
      const props = {}; for (const k of Object.keys(kw)) if (!['SPECGRID', 'COORD', 'ZCORN', 'ACTNUM', 'MAPAXES'].includes(k)) props[k] = Float32Array.from(g(k)); return { grid, props }; },
  };
}
export function readGRDECL(text) { const r = createGRDECLReader(); r.feed(text.endsWith('\n') ? text : text + '\n'); return r.finish(); }
