// GeoProj reader/writer core. Works in browsers and Node 20+. No dependencies.
import { validateManifest } from '../spec-geoproj/tools/validate-core.mjs';

const TA = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array, int32: Int32Array, uint32: Uint32Array, float32: Float32Array, float64: Float64Array };

// files: Map<string path, Uint8Array>
export function readProject(files) {
  const mb = files.get('project.json');
  if (!mb) throw new Error('project.json not found');
  const manifest = JSON.parse(new TextDecoder().decode(mb));
  const rfs = (p, sizeOnly) => {
    const f = files.get(p);
    if (!f) return null;
    return sizeOnly ? f.byteLength : JSON.parse(new TextDecoder().decode(f));
  };
  const v = validateManifest(manifest, rfs);
  return { manifest, files, validation: v };
}

export function readArray(files, descPath) {
  const d = JSON.parse(new TextDecoder().decode(files.get(descPath)));
  const dir = descPath.split('/').slice(0, -1).join('/');
  const T = TA[d.dtype];
  const parts = d.files.map((f) => files.get(dir + '/' + f));
  if (parts.some((p) => !p)) throw new Error('missing data file for ' + descPath);
  const total = parts.reduce((a, p) => a + p.byteLength, 0);
  const buf = new ArrayBuffer(total);
  let off = 0;
  for (const p of parts) { new Uint8Array(buf, off, p.byteLength).set(p); off += p.byteLength; }
  return { data: new T(buf), desc: d };
}

export function writeArray(files, id, dtype, shape, typed, extra = {}) {
  files.set(`data/${id}.bin`, new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength).slice());
  files.set(`data/${id}.json`, new TextEncoder().encode(JSON.stringify({ dtype, shape, order: 'C', endian: 'little', nodata: null, files: [id + '.bin'], compression: 'none', ...extra }, null, 2)));
  return `data/${id}.json`;
}

// ---- corner-point geometry (Eclipse COORD/ZCORN ordering) ----
export function cellCorners(grid, i, j, k, out = new Float64Array(24)) {
  const [ni, nj] = grid.dims;
  const { coord, zcorn } = grid;
  let n = 0;
  // corner order: bottom/top layer kk=0,1 ; jj ; ii
  for (let kk = 0; kk < 2; kk++) for (let jj = 0; jj < 2; jj++) for (let ii = 0; ii < 2; ii++) {
    const z = zcorn[((k * 2 + kk) * nj * 2 + (j * 2 + jj)) * ni * 2 + (i * 2 + ii)];
    const p = ((j + jj) * (ni + 1) + (i + ii)) * 6;
    const zt = coord[p + 2], zb = coord[p + 5];
    const t = zb === zt ? 0 : (z - zt) / (zb - zt);
    out[n++] = coord[p] + t * (coord[p + 3] - coord[p]);
    out[n++] = coord[p + 1] + t * (coord[p + 4] - coord[p + 1]);
    out[n++] = z;
  }
  return out;
}

export function loadGrid(project, gridId) {
  const it = project.manifest.items.find((x) => x.id === gridId && x.type === 'grid3d');
  if (!it) throw new Error('grid not found: ' + gridId);
  if (it.kind !== 'cornerpoint') throw new Error('only cornerpoint grids supported in stage 0');
  const f = project.files;
  const grid = { id: it.id, name: it.name, dims: it.dims, coord: readArray(f, it.coord.array).data, zcorn: readArray(f, it.zcorn.array).data,
    actnum: it.actnum ? readArray(f, it.actnum.array).data : null };
  const [ni, nj, nk] = it.dims;
  if (grid.coord.length !== (ni + 1) * (nj + 1) * 6) throw new Error('COORD size mismatch');
  if (grid.zcorn.length !== 8 * ni * nj * nk) throw new Error('ZCORN size mismatch');
  if (grid.actnum && grid.actnum.length !== ni * nj * nk) throw new Error('ACTNUM size mismatch');
  return grid;
}

export function loadProperty(project, propId) {
  const it = project.manifest.items.find((x) => x.id === propId && x.type === 'property');
  if (!it) throw new Error('property not found: ' + propId);
  return { id: it.id, name: it.name, unit: it.unit, kind: it.kind, codes: it.codes, data: readArray(project.files, it.array).data };
}

// Cell volume by decomposing the hexahedron into 6 tetrahedra around the main diagonal (exact for planar faces, approximate otherwise).
export function cellVolume(c) {
  const P = (n) => [c[n * 3], c[n * 3 + 1], c[n * 3 + 2]];
  const tet = (a, b, cc, d) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [cc[0] - a[0], cc[1] - a[1], cc[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    return (u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6;
  };
  // corners: 0..3 first layer (ii,jj): 0=(0,0) 1=(1,0) 2=(0,1) 3=(1,1); 4..7 second layer.
  const [p0, p1, p2, p3, p4, p5, p6, p7] = [0, 1, 2, 3, 4, 5, 6, 7].map(P);
  const v = tet(p0, p1, p3, p7) + tet(p0, p3, p2, p7) + tet(p0, p2, p6, p7) + tet(p0, p6, p4, p7) + tet(p0, p4, p5, p7) + tet(p0, p5, p1, p7);
  return Math.abs(v);
}

export function gridStats(grid) {
  const [ni, nj, nk] = grid.dims;
  let active = 0, vol = 0, neg = 0, c = new Float64Array(24);
  let minZ = Infinity, maxZ = -Infinity;
  for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const idx = (k * nj + j) * ni + i;
    if (grid.actnum && !grid.actnum[idx]) continue;
    active++;
    cellCorners(grid, i, j, k, c);
    // thickness check: second layer must not be above the first (z positive down)
    for (let q = 0; q < 4; q++) if (c[(q + 4) * 3 + 2] < c[q * 3 + 2]) { neg++; break; }
    vol += cellVolume(c);
    for (let q = 0; q < 8; q++) { minZ = Math.min(minZ, c[q * 3 + 2]); maxZ = Math.max(maxZ, c[q * 3 + 2]); }
  }
  return { cells: ni * nj * nk, active, volume: vol, cellsWithNegativeThickness: neg, zMin: minZ, zMax: maxZ };
}

// ---- zip (stored, no compression) writer and reader ----
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function writeZip(files) {
  const enc = new TextEncoder(); const chunks = []; const central = []; let offset = 0;
  const names = [...files.keys()].sort((a, b) => (a === 'project.json' ? 1 : b === 'project.json' ? -1 : a < b ? -1 : 1)); // manifest last
  for (const name of names) {
    const data = files.get(name); const nb = enc.encode(name); const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), nb, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, nb.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), nb);
    offset += 30 + nb.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, names.length, true); e.setUint16(10, names.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of all) { out.set(b, o); o += b.length; }
  return out;
}

export async function readZip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const files = new Map(); const dec = new TextDecoder();
  for (let q = 0; q < n; q++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central directory');
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(lo + 26, true), lxl = dv.getUint16(lo + 28, true);
    const start = lo + 30 + lnl + lxl; let data = buf.subarray(start, start + csize);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (method !== 0) throw new Error('unsupported zip method ' + method);
    if (crc32(data) !== crc) throw new Error('CRC mismatch: ' + name);
    if (!name.endsWith('/')) files.set(name.replace(/^\.?\//, ''), data.slice());
    p += 46 + nl + xl + cl;
  }
  // allow a single top folder wrapper
  if (!files.has('project.json')) {
    const tops = new Set([...files.keys()].map((k) => k.split('/')[0]));
    if (tops.size === 1) { const pre = [...tops][0] + '/'; const m2 = new Map(); for (const [k, v] of files) m2.set(k.startsWith(pre) ? k.slice(pre.length) : k, v); return m2; }
  }
  return files;
}

export function touch(manifest, app, version) {
  manifest.project.modified = new Date().toISOString();
  (manifest.generator ||= []).push({ app, version, time: manifest.project.modified });
}
