// SEG-Y structural reader for the F3 data (survey geometry, trace region reads, derived horizons) -> GeoProj shapes.
// Node only (uses fs). Format-tolerant: textual header EBCDIC or ASCII, big or little endian binary header, sample formats 1,2,3,5,8,
// configurable trace-header byte locations (1-based SEG-Y byte numbers), variable ns taken from the binary header (fixed-length traces).
// Nothing here is an interpretation: pickEvent() produces a DERIVED surface (amplitude extremum in a window), labelled as such.
import fs from 'node:fs';

export const DEFAULT_LOC = { inline: 189, xline: 193, x: 181, y: 185, scalco: 71, delay: 109 };
const EBCDIC = 'abcdefghi'; // only used for the decision "is this EBCDIC"; decode via a table below
const ebc = new Uint8Array(256).fill(0x3f);
{
  const t = (s, start) => { for (let i = 0; i < s.length; i++) ebc[start + i] = s.charCodeAt(i); };
  t(' ', 0x40); t('.<(+|&', 0x4b); t('!$*);', 0x5a); t('-/', 0x60); t(',%_>?', 0x6b); t('`:#@\'="', 0x79);
  t('abcdefghi', 0x81); t('jklmnopqr', 0x91); t('stuvwxyz', 0xa2); t('ABCDEFGHI', 0xc1); t('JKLMNOPQR', 0xd1); t('STUVWXYZ', 0xe2); t('0123456789', 0xf0);
}
export function decodeText(buf) {
  let asc = 0; for (let i = 0; i < Math.min(buf.length, 400); i++) { const b = buf[i]; if (b === 0x20 || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39)) asc++; }
  const isAscii = asc > 160; let s = '';
  for (let i = 0; i < buf.length; i++) s += isAscii ? String.fromCharCode(buf[i]) : String.fromCharCode(ebc[buf[i]]);
  const lines = []; for (let i = 0; i < s.length; i += 80) lines.push(s.slice(i, i + 80).trimEnd());
  return { encoding: isAscii ? 'ascii' : 'ebcdic', lines };
}
const BYTES = { 1: 4, 2: 4, 3: 2, 5: 4, 8: 1 };
export function ibm2ieee(u32) { if (u32 === 0) return 0; const s = u32 >>> 31 ? -1 : 1, e = (u32 >>> 24) & 0x7f, f = (u32 & 0xffffff) / 16777216; return s * f * Math.pow(16, e - 64); }

export function openSegy(path, loc = {}) {
  const L = { ...DEFAULT_LOC, ...loc }; const fd = fs.openSync(path, 'r'); const size = fs.fstatSync(fd).size;
  const head = Buffer.alloc(3600); fs.readSync(fd, head, 0, 3600, 0);
  const text = decodeText(head.subarray(0, 3200)); const bh = Buffer.from(head.subarray(3200));
  const plaus = (le) => { const fmt = le ? bh.readUInt16LE(24) : bh.readUInt16BE(24), ns = le ? bh.readUInt16LE(20) : bh.readUInt16BE(20), dt = le ? bh.readUInt16LE(16) : bh.readUInt16BE(16); return BYTES[fmt] && ns > 0 && ns < 32768 && dt > 0 ? 1 : 0; };
  const le = !plaus(false) && !!plaus(true); const r16 = (o) => (le ? bh.readUInt16LE(o) : bh.readUInt16BE(o));
  const fmt = r16(24), ns = r16(20), dt = r16(16); if (!BYTES[fmt]) throw new Error('unsupported or unreadable sample format ' + fmt);
  const extTH = (le ? bh.readInt16LE(304) : bh.readInt16BE(304)); // extended textual headers count (-1 = unknown); skipped only if >0
  const dataStart = 3600 + (extTH > 0 ? extTH * 3200 : 0); const trBytes = 240 + ns * BYTES[fmt];
  const ntr = Math.floor((size - dataStart) / trBytes);
  const hdrBuf = Buffer.alloc(240);
  const rd = (b, o, w = 4) => (w === 4 ? (le ? b.readInt32LE(o) : b.readInt32BE(o)) : (le ? b.readInt16LE(o) : b.readInt16BE(o)));
  const traceHeader = (n) => { fs.readSync(fd, hdrBuf, 0, 240, dataStart + n * trBytes); const sc = rd(hdrBuf, L.scalco - 1, 2); const f = sc > 0 ? sc : sc < 0 ? 1 / -sc : 1;
    return { inline: rd(hdrBuf, L.inline - 1), xline: rd(hdrBuf, L.xline - 1), x: rd(hdrBuf, L.x - 1) * f, y: rd(hdrBuf, L.y - 1) * f, delay: rd(hdrBuf, L.delay - 1, 2), scalco: sc }; };
  const tbuf = Buffer.alloc(ns * BYTES[fmt]);
  const readTrace = (n, out = new Float32Array(ns)) => { fs.readSync(fd, tbuf, 0, tbuf.length, dataStart + n * trBytes + 240);
    for (let s = 0; s < ns; s++) { const o = s * BYTES[fmt];
      out[s] = fmt === 5 ? (le ? tbuf.readFloatLE(o) : tbuf.readFloatBE(o)) : fmt === 1 ? ibm2ieee(le ? tbuf.readUInt32LE(o) : tbuf.readUInt32BE(o)) : fmt === 2 ? (le ? tbuf.readInt32LE(o) : tbuf.readInt32BE(o))
        : fmt === 3 ? (le ? tbuf.readInt16LE(o) : tbuf.readInt16BE(o)) : tbuf.readInt8(o); }
    return out; };
  return { fd, path, size, text, littleEndian: le, format: fmt, ns, dtUs: dt, dataStart, traceBytes: trBytes, ntr, leftover: (size - dataStart) - ntr * trBytes, loc: L, traceHeader, readTrace, close: () => fs.closeSync(fd) };
}

// Scan trace headers (all, or every `stride`-th) -> geometry. Assumes traces sorted by inline then xline (checked; falls back to a lookup table).
export function scanSurvey(sg, { maxTraces = Infinity } = {}) {
  let ilMin = Infinity, ilMax = -Infinity, xlMin = Infinity, xlMax = -Infinity, delay = null, delayVaries = false;
  const n = Math.min(sg.ntr, maxTraces); const hs = new Array(n);
  const il = new Int32Array(n), xl = new Int32Array(n), X = new Float64Array(n), Y = new Float64Array(n);
  for (let t = 0; t < n; t++) { const h = sg.traceHeader(t); il[t] = h.inline; xl[t] = h.xline; X[t] = h.x; Y[t] = h.y;
    if (h.inline < ilMin) ilMin = h.inline; if (h.inline > ilMax) ilMax = h.inline; if (h.xline < xlMin) xlMin = h.xline; if (h.xline > xlMax) xlMax = h.xline;
    if (delay === null) delay = h.delay; else if (h.delay !== delay) delayVaries = true; }
  const steps = (a) => { const s = new Set(a); const v = [...s].sort((p, q) => p - q); let g = 0; const gcd = (p, q) => (q ? gcd(q, p % q) : p); for (let i = 1; i < v.length; i++) g = gcd(g, v[i] - v[i - 1]); return { distinct: v.length, step: g || 1 }; };
  const si = steps(il), sx = steps(xl);
  const nI = Math.floor((ilMax - ilMin) / si.step) + 1, nX = Math.floor((xlMax - xlMin) / sx.step) + 1;
  // least squares affine (il,xl)->(x,y), robust to null-filled corners only if their coordinates are real (reported via residual)
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bx = [0, 0, 0], by = [0, 0, 0]; const stride = Math.max(1, Math.floor(n / 20000));
  for (let t = 0; t < n; t += stride) { const v = [1, (il[t] - ilMin) / si.step, (xl[t] - xlMin) / sx.step];
    for (let p = 0; p < 3; p++) { for (let q = 0; q < 3; q++) A[p][q] += v[p] * v[q]; bx[p] += v[p] * X[t]; by[p] += v[p] * Y[t]; } }
  const solve = (b) => { const M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; } } return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]]; };
  const cx = solve(bx), cy = solve(by); let maxRes = 0;
  for (let t = 0; t < n; t += stride) { const a = (il[t] - ilMin) / si.step, b = (xl[t] - xlMin) / sx.step; maxRes = Math.max(maxRes, Math.hypot(cx[0] + cx[1] * a + cx[2] * b - X[t], cy[0] + cy[1] * a + cy[2] * b - Y[t])); }
  // sortedness: trace index of (i,j) is (i*nX+j) if rectangular and sorted
  let rectSorted = n === nI * nX; if (rectSorted) for (let t = 0; t < n; t += Math.max(1, Math.floor(n / 5000))) { if (il[t] !== ilMin + si.step * Math.floor(t / nX) || xl[t] !== xlMin + sx.step * (t % nX)) { rectSorted = false; break; } }
  return { ntr: n, inlineRange: [ilMin, ilMax, si.step], xlineRange: [xlMin, xlMax, sx.step], nInline: nI, nXline: nX, rectangularSorted: rectSorted,
    origin: [cx[0], cy[0]], inlineVector: [cx[1], cy[1]], xlineVector: [cx[2], cy[2]], affineMaxResidual_m: maxRes,
    inlineSpacing_m: Math.hypot(cx[1], cy[1]), xlineSpacing_m: Math.hypot(cx[2], cy[2]), inlineAzimuthDeg: (Math.atan2(cx[1], cy[1]) * 180) / Math.PI,
    xBounds: [Math.min(...[X[0], X[n - 1]]), Math.max(...[X[0], X[n - 1]])], delayMs: delay, delayVaries,
    lookup: rectSorted ? null : { il, xl } };
}

// Read a window of the cube into Float32Array [ni, nj, nSamp] for inline/xline index ranges (0-based, end exclusive) and sample range.
export function readWindow(sg, sv, i0, i1, j0, j1, s0 = 0, s1 = sg.ns) {
  if (!sv.rectangularSorted) throw new Error('readWindow needs a rectangular, inline-sorted survey');
  const ni = i1 - i0, nj = j1 - j0, nsw = s1 - s0, out = new Float32Array(ni * nj * nsw), tr = new Float32Array(sg.ns);
  for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { sg.readTrace((i0 + i) * sv.nXline + (j0 + j), tr); out.set(tr.subarray(s0, s1), (i * nj + j) * nsw); }
  return { data: out, dims: [ni, nj, nsw] };
}

// Derived horizon: per trace, the sample index (refined by parabola) of the extremum inside [w0,w1] samples, or the extremum nearest to a guide surface.
// mode 'peak' | 'trough' | 'zerocross-up'. Returns Float32Array [ni*nj] of TWT in ms (NaN where none). DERIVED, not an interpretation.
export function pickEvent(win, { startMs, stepMs, mode = 'trough', guide = null, halfWindowSamples = 6, w0 = 0, w1 = null } = {}) {
  const [ni, nj, ns] = win.dims; const z = new Float32Array(ni * nj).fill(NaN); const hi = w1 === null ? ns - 1 : w1;
  for (let t = 0; t < ni * nj; t++) { const base = t * ns; let a = w0, b = hi;
    if (guide) { if (Number.isNaN(guide[t])) continue; const g = Math.round((guide[t] - startMs) / stepMs); a = Math.max(1, g - halfWindowSamples); b = Math.min(ns - 2, g + halfWindowSamples); }
    let best = -1, bv = mode === 'peak' ? -Infinity : Infinity;
    for (let s = Math.max(1, a); s <= Math.min(ns - 2, b); s++) { const v = win.data[base + s]; if (mode === 'peak' ? v > bv && v >= win.data[base + s - 1] && v >= win.data[base + s + 1] : v < bv && v <= win.data[base + s - 1] && v <= win.data[base + s + 1]) { bv = v; best = s; } }
    if (best < 0) continue; const y0 = win.data[base + best - 1], y1 = win.data[base + best], y2 = win.data[base + best + 1], den = y0 - 2 * y1 + y2;
    const off = den !== 0 ? (0.5 * (y0 - y2)) / den : 0; z[t] = startMs + (best + Math.max(-1, Math.min(1, off))) * stepMs; }
  return z;
}

// Fill NaN by repeated 4-neighbour averaging (reported count); needed because grids cannot take NaN.
export function fillNaN(z, ni, nj, maxIter = 200) { let n = 0; for (let t = 0; t < z.length; t++) if (Number.isNaN(z[t])) n++; const filled = n; if (n === z.length) throw new Error('surface has no valid picks');
  for (let it = 0; it < maxIter && n > 0; it++) { const c = Float32Array.from(z); for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const t = i * nj + j; if (!Number.isNaN(z[t])) continue; let s = 0, m = 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a >= 0 && a < ni && b >= 0 && b < nj && !Number.isNaN(c[a * nj + b])) { s += c[a * nj + b]; m++; } } if (m) { z[t] = s / m; n--; } } }
  return { filled }; }

// ilxl horizon item in GeoProj 5.4 form (picks in survey coordinates; array written by caller). z[ni*nj] ordered [inline][xline].
export function horizonItemIlxl(id, name, sv, window0, dims, extra = {}) {
  const [i0, j0] = window0; const [ni, nj] = dims;
  return { id, type: 'horizon', name, domain: 'time', pick: { method: 'import' }, ...extra,
    surface: { ilxl: { survey: { inlineRange: [sv.inlineRange[0] + i0 * sv.inlineRange[2], sv.inlineRange[0] + (i0 + ni - 1) * sv.inlineRange[2], sv.inlineRange[2]], xlineRange: [sv.xlineRange[0] + j0 * sv.xlineRange[2], sv.xlineRange[0] + (j0 + nj - 1) * sv.xlineRange[2], sv.xlineRange[2]],
      origin: [sv.origin[0] + sv.inlineVector[0] * i0 + sv.xlineVector[0] * j0, sv.origin[1] + sv.inlineVector[1] * i0 + sv.xlineVector[1] * j0], inlineVector: sv.inlineVector, xlineVector: sv.xlineVector }, nodata: -999.25 } } };
}

// Surface in survey-local metres for buildCornerPointGrid: x' = xline offset*dxl, y' = inline offset*dil (grid axes i = xline, j = inline).
// Cheap and rotation-free; the affine to world coordinates is kept in grid.source. z in ms TWT (or metres if converted by the caller).
export function localSurface(z, ni, nj, sv, zScale = 1) { const dx = sv.xlineSpacing_m * sv.xlineRange[2], dy = sv.inlineSpacing_m * sv.inlineRange[2]; const out = new Float32Array(ni * nj);
  // z is [inline][xline] = [ni][nj]; surface wants [y][x] = [inline][xline]: same layout.
  for (let t = 0; t < out.length; t++) out[t] = z[t] * zScale; return { origin: [0, 0], dx, dy, nx: nj, ny: ni, z: out }; }

// Seeded region-growing autotracker on a window [ni,nj,ns]. DERIVED horizon, not an interpretation: follows the same-polarity extremum within
// +-halfWin samples of an accepted neighbour, accepting only |amp| >= minFrac*|seed amp|. Returns {z (ms, NaN untracked), tracked, rejected}.
export function trackHorizon(win, { startMs, stepMs, seed, mode = 'trough', halfWin = 3, minFrac = 0.15 }) {
  const [ni, nj, ns] = win.dims, d = win.data, sgn = mode === 'peak' ? 1 : -1, z = new Float32Array(ni * nj).fill(NaN), zi = new Float32Array(ni * nj).fill(NaN);
  const ext = (t, g) => { let best = -1, bv = -Infinity; for (let s = Math.max(1, g - halfWin); s <= Math.min(ns - 2, g + halfWin); s++) { const v = sgn * d[t * ns + s]; if (v > bv && v >= sgn * d[t * ns + s - 1] && v >= sgn * d[t * ns + s + 1]) { bv = v; best = s; } } return best < 0 ? null : { s: best, v: bv }; };
  const [si, sj, ss] = seed, st = si * nj + sj, s0 = ext(st, ss); if (!s0 || s0.v <= 0) throw new Error('seed has no extremum of the requested polarity'); const thr = minFrac * s0.v;
  const refine = (t, s) => { const y0 = d[t * ns + s - 1], y1 = d[t * ns + s], y2 = d[t * ns + s + 1], den = y0 - 2 * y1 + y2; return s + (den !== 0 ? Math.max(-1, Math.min(1, 0.5 * (y0 - y2) / den)) : 0); };
  zi[st] = s0.s; z[st] = startMs + refine(st, s0.s) * stepMs; const q = [st]; let tracked = 1, rejected = 0;
  for (let h = 0; h < q.length; h++) { const t = q[h], i = (t / nj) | 0, j = t % nj;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (a < 0 || a >= ni || b < 0 || b >= nj) continue; const u = a * nj + b; if (!Number.isNaN(zi[u])) continue;
      const e = ext(u, Math.round(zi[t])); if (!e || e.v < thr) { rejected++; continue; } zi[u] = e.s; z[u] = startMs + refine(u, e.s) * stepMs; tracked++; q.push(u); } }
  return { z, tracked, rejected, seedAmp: s0.v };
}
