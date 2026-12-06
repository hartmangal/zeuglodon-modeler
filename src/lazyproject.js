// Fast, lazy project access (draft3): open reads only the manifest (and the zip central directory), chunks are read on demand, nothing is verified on open.
import { validateManifest } from '../spec-geoproj/tools/validate-core.mjs';
import { decodeArray, verifyChecksums } from './arraystore.js';
import { crc32 } from './geoproj.js';
const dec = new TextDecoder();
const u8 = async (blob) => new Uint8Array(await blob.arrayBuffer());

// Zip (stored or deflate, no zip64): reads the central directory only. Limits: < 4 GiB archive, < 65535 entries. Larger projects use a folder.
export async function openZip(blob) {
  const tailLen = Math.min(blob.size, 65557), tail = await u8(blob.slice(blob.size - tailLen)); const dv = new DataView(tail.buffer);
  let e = tail.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip file (no end-of-central-directory)');
  const n = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
  if (n === 0xffff || cdOff === 0xffffffff) throw new Error('zip64 archives are not supported: use a project folder for projects over 4 GiB');
  const cd = await u8(blob.slice(cdOff, cdOff + cdSize)), cv = new DataView(cd.buffer), entries = new Map(); let p = 0;
  for (let q = 0; q < n; q++) { if (cv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central directory'); const method = cv.getUint16(p + 10, true), crc = cv.getUint32(p + 16, true), csize = cv.getUint32(p + 20, true), usize = cv.getUint32(p + 24, true), nl = cv.getUint16(p + 28, true), xl = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true), off = cv.getUint32(p + 42, true);
    const name = dec.decode(cd.subarray(p + 46, p + 46 + nl)); if (!name.endsWith('/')) entries.set(name, { method, crc, csize, usize, off }); p += 46 + nl + xl + cl; }
  const top = new Set([...entries.keys()].map((k) => k.split('/')[0])); const prefix = !entries.has('project.json') && top.size === 1 ? [...top][0] + '/' : ''; // allow one wrapper folder
  const key = (name) => prefix + name;
  return { kind: 'zip', has: (name) => entries.has(key(name)), size: (name) => entries.get(key(name))?.usize ?? null, names: () => [...entries.keys()].map((k) => k.slice(prefix.length)),
    async read(name, { verify = false } = {}) { const en = entries.get(key(name)); if (!en) return null; const lh = new DataView(await blob.slice(en.off, en.off + 30).arrayBuffer()); const start = en.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      let data = await u8(blob.slice(start, start + en.csize)); if (en.method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); else if (en.method !== 0) throw new Error('unsupported zip method ' + en.method);
      if (verify && crc32(data) !== en.crc) throw new Error('zip CRC mismatch: ' + name); return data; } };
}

// Folder: entries is Map<relative path, File|Blob> (e.g. from webkitdirectory or a directory handle walk)
export function openFolder(entries) { return { kind: 'folder', has: (n) => entries.has(n), size: (n) => entries.get(n)?.size ?? null, names: () => [...entries.keys()], async read(n) { const f = entries.get(n); return f ? u8(f) : null; } }; }

// Open = read project.json only, then validate manifest cheaply against sizes (no data is read).
export async function openProject(src) {
  const mb = await src.read('project.json'); if (!mb) throw new Error('project.json not found'); const manifest = JSON.parse(dec.decode(mb));
  const descCache = new Map(); const descs = new Map();
  // descriptors are tiny: read the ones the manifest references so the validator can check chunk indexes and sizes
  const paths = new Set(); (function walk(o) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 'array' || k === 'path' || k === 'ref') && typeof v === 'string' && v.startsWith('data/') && v.endsWith('.json')) paths.add(v); else walk(v); } })(manifest.items || []);
  for (const pth of paths) { const b = await src.read(pth); if (b) descs.set(pth, JSON.parse(dec.decode(b))); }
  const validation = validateManifest(manifest, (pth, sizeOnly) => (sizeOnly ? src.size(pth) : descs.get(pth) ?? null));
  return { manifest, src, validation, descs, async region(descPath, region, opts) { const d = descs.get(descPath) ?? JSON.parse(dec.decode(await src.read(descPath))); const dir = descPath.split('/').slice(0, -1).join('/'); return decodeArray(d, (f) => src.read(dir + '/' + f), region, opts); },
    async verify(descPath) { const d = descs.get(descPath); const dir = descPath.split('/').slice(0, -1).join('/'); const cache = new Map(); for (const e of d.chunkIndex) cache.set(e.f, await src.read(dir + '/' + e.f)); return verifyChecksums(d, (f) => cache.get(f)); } };
}
