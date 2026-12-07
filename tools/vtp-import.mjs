// Minimal VTK XML PolyData (.vtp) reader. Node (uses zlib). Handles format ascii/binary/appended, encoding raw/base64, compressor none/zlib, header_type UInt32/UInt64.
// Returns {points:Float64Array(n*3), lines:{offsets,connectivity}|null, polys:{offsets,connectivity}|null, pointData:{}, cellData:{}, fieldData:{}, attrs}.
import zlib from 'node:zlib';
const TYPES = { Float32: [Float32Array, 4], Float64: [Float64Array, 8], Int8: [Int8Array, 1], UInt8: [Uint8Array, 1], Int16: [Int16Array, 2], UInt16: [Uint16Array, 2], Int32: [Int32Array, 4], UInt32: [Uint32Array, 4], Int64: [BigInt64Array, 8], UInt64: [BigUint64Array, 8] };
export function parseVTP(buf) {
  const text0 = buf.toString('latin1'); const aIdx = text0.indexOf('<AppendedData'); const head = aIdx >= 0 ? text0.slice(0, aIdx) : text0;
  const root = /<VTKFile([^>]*)>/.exec(head)?.[1] || ''; const at = (s, n) => new RegExp(`${n}="([^"]*)"`).exec(s)?.[1];
  if (at(root, 'type') !== 'PolyData') throw new Error('not a PolyData VTK file'); const le = (at(root, 'byte_order') || 'LittleEndian') === 'LittleEndian'; if (!le) throw new Error('big-endian VTP not supported');
  const hdrW = at(root, 'header_type') === 'UInt64' ? 8 : 4, compressor = at(root, 'compressor');
  let appStart = -1, appBase64 = false; if (aIdx >= 0) { const m = /<AppendedData[^>]*encoding="(\w+)"[^>]*>\s*_/.exec(text0.slice(aIdx, aIdx + 200)); if (!m) throw new Error('AppendedData not found'); appBase64 = m[1] === 'base64'; appStart = aIdx + m[0].length; }
  const offs = [...head.matchAll(/offset="(\d+)"/g)].map((m) => +m[1]);
  const rdH = (b, o) => (hdrW === 8 ? Number(b.readBigUInt64LE(o)) : b.readUInt32LE(o));
  const inflateBlocks = (b, o) => { if (!compressor) { const n = rdH(b, o); return b.subarray(o + hdrW, o + hdrW + n); } if (!/ZLib/i.test(compressor)) throw new Error('unsupported compressor ' + compressor);
    const nb = rdH(b, o), bs = rdH(b, o + hdrW), last = rdH(b, o + 2 * hdrW); const sizes = []; for (let i = 0; i < nb; i++) sizes.push(rdH(b, o + (3 + i) * hdrW)); let p = o + (3 + nb) * hdrW; const parts = [];
    for (const s of sizes) { parts.push(zlib.inflateSync(b.subarray(p, p + s))); p += s; } return Buffer.concat(parts); };
  const mk = (type, bytes) => { const [T, w] = TYPES[type] || (() => { throw new Error('unsupported type ' + type); })(); const ab = new ArrayBuffer(bytes.length - (bytes.length % w)); new Uint8Array(ab).set(bytes.subarray(0, ab.byteLength)); return new T(ab); };
  const readArr = (tag) => { const type = at(tag, 'type'), fmt = at(tag, 'format') || 'ascii'; const nc = +(at(tag, 'NumberOfComponents') || 1);
    if (fmt === 'appended') { const off = +at(tag, 'offset'); let b; if (appBase64) { const nx = offs.filter((q) => q > off).sort((x, y) => x - y)[0]; const endChar = nx !== undefined ? appStart + nx : text0.lastIndexOf('</AppendedData>'); const enc = text0.slice(appStart + off, endChar).replace(/\s+/g, ''); // header and data blocks are base64-encoded separately
          if (!compressor) { const hb = Buffer.from(enc.slice(0, 4 * Math.ceil(hdrW / 3)), 'base64'); const n = rdH(hb, 0); const dl = 4 * Math.ceil(n / 3); b = Buffer.from(enc.slice(4 * Math.ceil(hdrW / 3), 4 * Math.ceil(hdrW / 3) + dl), 'base64'); }
          else { const nb = rdH(Buffer.from(enc.slice(0, 4 * Math.ceil(hdrW / 3)), 'base64'), 0); const hl = 4 * Math.ceil(((3 + nb) * hdrW) / 3); const hb = Buffer.from(enc.slice(0, hl), 'base64'); const dat = Buffer.from(enc.slice(hl), 'base64'); b = inflateBlocks(Buffer.concat([hb.subarray(0, (3 + nb) * hdrW), dat]), 0); } } else b = inflateBlocks(buf, appStart + off); return { type, nc, data: type === 'String' ? b : mk(type, b) }; }
    if (fmt === 'ascii') return null; return null; };
  const readInline = (tag, body) => { const type = at(tag, 'type'), fmt = at(tag, 'format') || 'ascii'; const nc = +(at(tag, 'NumberOfComponents') || 1);
    if (fmt === 'ascii') { const v = body.trim().split(/\s+/).filter(Boolean).map(Number); const [T] = TYPES[type]; return { type, nc, data: T === BigInt64Array || T === BigUint64Array ? T.from(v.map(BigInt)) : T.from(v) }; }
    if (fmt === 'binary') { const b = inflateBlocks(Buffer.from(body.trim(), 'base64'), 0); return { type, nc, data: mk(type, b) }; } return null; };
  // collect arrays by section
  const sections = {}; for (const sec of ['FieldData', 'PointData', 'CellData', 'Points', 'Lines', 'Polys', 'Verts']) { const m = new RegExp(`<${sec}>([\\s\\S]*?)</${sec}>`).exec(head); sections[sec] = {}; if (!m) continue;
    const re = /<(DataArray|Array)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g; let a; while ((a = re.exec(m[1])) !== null) { const tag = a[2]; const name = at(tag, 'Name') || '_'; const arr = (at(tag, 'format') === 'appended') ? readArr(tag) : readInline(tag, a[4] || ''); if (arr) { arr.ntuples = +(at(tag, 'NumberOfTuples') || 0); sections[sec][name] = arr; } } }
  const P = sections.Points; const pts = Object.values(P)[0]; const piece = /<Piece([^>]*)>/.exec(head)?.[1] || '';
  const topo = (s) => (s.offsets ? { offsets: Int32Array.from(s.offsets.data, Number), connectivity: Int32Array.from(s.connectivity.data, Number) } : null);
  const strings = {}; for (const [k, v] of Object.entries(sections.FieldData)) if (v.type === 'String') { // vtkStringArray appended payload: sequence of char codes with a NUL-less length-prefixed layout; best-effort decode of printable bytes
      strings[k] = v.data.toString('latin1').replace(/[^\x20-\x7e\n]/g, ' ').replace(/\s+/g, ' ').trim(); }
  const fieldData = {}; for (const [k, v] of Object.entries(sections.FieldData)) if (v.type !== 'String') fieldData[k] = v;
  return { nPoints: +at(piece, 'NumberOfPoints'), nLines: +at(piece, 'NumberOfLines'), points: Float64Array.from(pts.data), lines: topo(sections.Lines), polys: topo(sections.Polys), pointData: sections.PointData, cellData: sections.CellData, fieldData, strings };
}
