// GeoProj draft2 array store: chunking, lossless codecs (browser-native deflate), byte-shuffle filter, optional explicit lossy quantization, SHA-256 checksums, partial reads.
// Works in browsers and Node 20+. Uses CompressionStream / DecompressionStream and crypto.subtle only.
const TA = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array, int32: Int32Array, uint32: Uint32Array, float32: Float32Array, float64: Float64Array };
const SZ = { int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4, float32: 4, float64: 8 };
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export async function sha256(bytes) { return hex(await crypto.subtle.digest('SHA-256', bytes)); }
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
export const codecs = {
  none: { enc: async (b) => b, dec: async (b) => b },
  deflate: { enc: (b) => pipe(b, new CompressionStream('deflate-raw')), dec: (b) => pipe(b, new DecompressionStream('deflate-raw')) },
  gzip: { enc: (b) => pipe(b, new CompressionStream('gzip')), dec: (b) => pipe(b, new DecompressionStream('gzip')) },
};
export const supportedCodecs = () => Object.keys(codecs);
// zstd is NOT browser-native today; it is reserved in the spec and readers must refuse it with a clear error.

// ---- byte shuffle (lossless filter; groups byte k of every element, which makes floats compress much better) ----
export function shuffle(bytes, size) { if (size === 1) return bytes; const n = bytes.length / size, out = new Uint8Array(bytes.length); for (let i = 0; i < n; i++) for (let b = 0; b < size; b++) out[b * n + i] = bytes[i * size + b]; return out; }
export function unshuffle(bytes, size) { if (size === 1) return bytes; const n = bytes.length / size, out = new Uint8Array(bytes.length); for (let i = 0; i < n; i++) for (let b = 0; b < size; b++) out[i * size + b] = bytes[b * n + i]; return out; }

// ---- float16 (IEEE 754 binary16), round to nearest even ----
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
export function toHalf(v) { f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000, e = (x >>> 23) & 0xff, m = x & 0x7fffff;
  if (e === 255) return s | 0x7c00 | (m ? 0x200 : 0); if (e > 142) return s | 0x7c00; // overflow -> inf
  if (e < 103) return s; // underflow -> 0
  if (e < 113) { const mm = m | 0x800000, sh = 126 - e; let h = mm >> sh; const rem = mm & ((1 << sh) - 1), half = 1 << (sh - 1); if (rem > half || (rem === half && (h & 1))) h++; return s | h; }
  let h = ((e - 112) << 10) | (m >> 13); const rem = m & 0x1fff; if (rem > 0x1000 || (rem === 0x1000 && (h & 1))) h++; return s | h; }
export function fromHalf(h) { const s = (h & 0x8000) << 16, e = (h >> 10) & 31, m = h & 1023; let x;
  if (e === 0) { if (!m) x = s; else { let ee = 113, mm = m; while (!(mm & 0x400)) { mm <<= 1; ee--; } x = s | (ee << 23) | ((mm & 0x3ff) << 13); } } else if (e === 31) x = s | 0x7f800000 | (m << 13); else x = s | ((e + 112) << 23) | (m << 13);
  u32[0] = x >>> 0; return f32[0]; }

// ---- N-D helpers (rank 1..3, C order) ----
const pad3 = (a, fill = 1) => { const o = [...a]; while (o.length < 3) o.unshift(fill); return o; };
function chunkGrid(shape, chunks) { return shape.map((n, d) => Math.ceil(n / chunks[d])); }
function extractChunk(data, S, C, ci, cj, ck) { // S, C are rank-3 shape and chunk shape; returns typed array of the (possibly truncated) chunk
  const i0 = ci * C[0], j0 = cj * C[1], k0 = ck * C[2], ni = Math.min(C[0], S[0] - i0), nj = Math.min(C[1], S[1] - j0), nk = Math.min(C[2], S[2] - k0);
  const out = new data.constructor(ni * nj * nk); let o = 0;
  for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const base = ((i0 + i) * S[1] + (j0 + j)) * S[2] + k0; out.set(data.subarray(base, base + nk), o); o += nk; }
  return { out, ni, nj, nk, i0, j0, k0 };
}

// opts: {chunks:[...], codec:'none'|'deflate'|'gzip', shuffle:true|false, quant:null|{type:'int16-linear'}|{type:'float16'}, checksum:true}
// Returns {desc, files: Map(name -> bytes)} where file names are relative to the descriptor directory.
export async function encodeArray(typed, dtype, shape, opts = {}) {
  const codec = opts.codec ?? 'none', S = pad3(shape), C = pad3(opts.chunks ?? shape.map((n) => Math.min(n, 64)));
  if (!codecs[codec]) throw new Error('unsupported codec ' + codec);
  if (!(dtype in TA)) throw new Error('bad dtype');
  if (typed.length !== shape.reduce((a, b) => a * b, 1)) throw new Error('data length does not match shape');
  let q = null, storedType = dtype;
  if (opts.quant) {
    if (dtype !== 'float32') throw new Error('quantization applies to float32 only');
    if (opts.quant.type === 'int16-linear') { let mn = Infinity, mx = -Infinity; for (const v of typed) if (Number.isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v; } if (!Number.isFinite(mn)) { mn = 0; mx = 0; }
      const scale = mx > mn ? (mx - mn) / 65534 : 1; q = { type: 'int16-linear', offset: (mx + mn) / 2, scale, maxAbsError: scale / 2 + (Math.max(Math.abs(mn), Math.abs(mx)) * 6e-8), nanCode: -32768, explicitOptIn: true }; storedType = 'int16'; }
    else if (opts.quant.type === 'float16') { q = { type: 'float16', maxRelError: 2 ** -11, maxAbsErrorBelow: 2 ** -25, rangeAbsMax: 65504, explicitOptIn: true }; storedType = 'uint16'; }
    else throw new Error('unknown quantization ' + opts.quant.type);
    if (q.type === 'int16-linear' && typed.some((v) => Number.isNaN(v))) q.hasNaN = true;
  }
  // store representation
  let rep = typed;
  if (q?.type === 'int16-linear') { rep = new Int16Array(typed.length); for (let i = 0; i < typed.length; i++) { const v = typed[i]; rep[i] = Number.isNaN(v) ? -32768 : Math.max(-32767, Math.min(32767, Math.round((v - q.offset) / q.scale))); } }
  else if (q?.type === 'float16') { rep = new Uint16Array(typed.length); for (let i = 0; i < typed.length; i++) { if (Math.abs(typed[i]) > 65504) throw new Error('float16 overflow: |value| > 65504 (not silently clipped)'); rep[i] = toHalf(typed[i]); } }
  const size = SZ[storedType], G = chunkGrid(S, C), files = new Map(), index = [];
  const dir = opts.dir ?? 'c'; if (!/^[A-Za-z0-9_.-]+$/.test(dir)) throw new Error('bad chunk dir');
  for (let ci = 0; ci < G[0]; ci++) for (let cj = 0; cj < G[1]; cj++) for (let ck = 0; ck < G[2]; ck++) {
    const ch = extractChunk(rep, S, C, ci, cj, ck); let b = new Uint8Array(ch.out.buffer, ch.out.byteOffset, ch.out.byteLength);
    if ((opts.shuffle ?? codec !== 'none')) b = shuffle(b, size); const enc = await codecs[codec].enc(b);
    const name = `${dir}/${ci}.${cj}.${ck}.bin`; files.set(name, enc);
    index.push({ f: name, bytes: enc.length, ...(opts.checksum === false ? {} : { sha256: await sha256(enc) }) });
  }
  const desc = { dtype, shape, order: 'C', endian: 'little', nodata: null, chunks: C.slice(3 - shape.length), codec, compression: codec, filters: (opts.shuffle ?? codec !== 'none') && size > 1 ? ['shuffle'] : [], storedType, ...(q ? { quant: q } : {}), chunkIndex: index, files: index.map((x) => x.f) };
  return { desc, files };
}

function decodeChunkBytes(desc, bytes) { return bytes; }
async function readChunk(desc, getFile, entry, check) {
  const raw = await getFile(entry.f); if (!raw) throw new Error('missing chunk ' + entry.f);
  if (check && entry.sha256 && (await sha256(raw)) !== entry.sha256) throw new Error('checksum mismatch in ' + entry.f);
  if (!codecs[desc.codec]) throw new Error(`unsupported codec "${desc.codec}" (supported: ${supportedCodecs().join(', ')})`);
  let b = await codecs[desc.codec].dec(raw); const st = desc.storedType || desc.dtype;
  if (desc.filters?.includes('shuffle')) b = unshuffle(b, SZ[st]);
  return new TA[st](b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
function dequant(desc, arr) {
  const q = desc.quant; if (!q) return arr; const out = new Float32Array(arr.length);
  if (q.type === 'int16-linear') for (let i = 0; i < arr.length; i++) out[i] = arr[i] === q.nanCode ? NaN : q.offset + arr[i] * q.scale; else if (q.type === 'float16') for (let i = 0; i < arr.length; i++) out[i] = fromHalf(arr[i]); else throw new Error('unknown quantization');
  return out;
}

// region: optional [[i0,i1],[j0,j1],[k0,k1]] half-open ranges per axis (rank of the array); returns the region as a dense array in C order. Only needed chunks are fetched and decoded.
export async function decodeArray(desc, getFile, region = null, { verify = false } = {}) {
  const rank = desc.shape.length, S = pad3(desc.shape), C = pad3(desc.chunks), G = chunkGrid(S, C);
  const R = pad3(region ?? desc.shape.map((n) => [0, n]), 0).map((r, d) => (r === 0 || (Array.isArray(r) === false) ? [0, S[d]] : r));
  for (let d = 0; d < 3; d++) if (R[d][0] < 0 || R[d][1] > S[d] || R[d][0] >= R[d][1]) throw new Error('region out of range on axis ' + d);
  const rs = R.map((r) => r[1] - r[0]), st = desc.storedType || desc.dtype; const Out = desc.quant ? Float32Array : TA[desc.dtype]; const out = new Out(rs[0] * rs[1] * rs[2]);
  const c0 = R.map((r, d) => Math.floor(r[0] / C[d])), c1 = R.map((r, d) => Math.floor((r[1] - 1) / C[d]));
  for (let ci = c0[0]; ci <= c1[0]; ci++) for (let cj = c0[1]; cj <= c1[1]; cj++) for (let ck = c0[2]; ck <= c1[2]; ck++) {
    const entry = desc.chunkIndex[(ci * G[1] + cj) * G[2] + ck]; let arr = dequant(desc, await readChunk(desc, getFile, entry, verify));
    const i0 = ci * C[0], j0 = cj * C[1], k0 = ck * C[2], ni = Math.min(C[0], S[0] - i0), nj = Math.min(C[1], S[1] - j0), nk = Math.min(C[2], S[2] - k0);
    if (arr.length !== ni * nj * nk) throw new Error('chunk size mismatch in ' + entry.f);
    for (let i = Math.max(i0, R[0][0]); i < Math.min(i0 + ni, R[0][1]); i++) for (let j = Math.max(j0, R[1][0]); j < Math.min(j0 + nj, R[1][1]); j++) {
      const ks = Math.max(k0, R[2][0]), ke = Math.min(k0 + nk, R[2][1]); const src = ((i - i0) * nj + (j - j0)) * nk + (ks - k0);
      out.set(arr.subarray(src, src + (ke - ks)), ((i - R[0][0]) * rs[1] + (j - R[1][0])) * rs[2] + (ks - R[2][0])); }
  }
  return out;
}

// verify every chunk checksum without decoding
export async function verifyChecksums(desc, getFile) { const bad = []; for (const e of desc.chunkIndex) { const raw = await getFile(e.f); if (!raw) { bad.push(e.f + ' (missing)'); continue; } if (e.bytes !== raw.length) bad.push(e.f + ' (size)'); else if (e.sha256 && (await sha256(raw)) !== e.sha256) bad.push(e.f + ' (sha256)'); } return bad; }

// ---- version migration ----
export const CURRENT_VERSION = '1.0.0-draft2';
// Pure function: returns {manifest, changes[]}. Never touches data files. Callers write the result only on explicit user save, after keeping the original.
export function migrateManifest(m) {
  const changes = []; const out = JSON.parse(JSON.stringify(m)); const v = /^(\d+)\.(\d+)\.(\d+)(?:-draft(\d+))?$/.exec(out.formatVersion || '');
  if (!v) throw new Error('unreadable formatVersion'); if (+v[1] !== 1) throw new Error(`cannot migrate major version ${v[1]}: no migration path`);
  if (out.formatVersion === '1.0.0-draft1') { out.formatVersion = '1.0.0-draft2'; changes.push('formatVersion 1.0.0-draft1 -> 1.0.0-draft2 (draft2 is a superset: unchunked uncompressed arrays stay valid)'); }
  else if (out.formatVersion !== CURRENT_VERSION) changes.push(`version ${out.formatVersion} is newer or unknown: left unchanged, unknown features are preserved but may not be understood`);
  return { manifest: out, changes };
}
