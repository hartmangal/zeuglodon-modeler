import assert from 'node:assert';
import { encodeArray, decodeArray, verifyChecksums, shuffle, unshuffle, toHalf, fromHalf, migrateManifest, supportedCodecs } from '../src/arraystore.js';
const near = (a, b, t, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
const shape = [37, 29, 53]; const N = 37 * 29 * 53; const data = Float32Array.from({ length: N }, (_, i) => Math.sin(i / 7) * 100 + (i % 13));
const get = (files) => (n) => files.get(n);
// lossless round trip for every codec/shuffle combo, odd shapes with truncated edge chunks
for (const codec of ['none', 'deflate', 'gzip']) for (const sh of [true, false]) {
  const { desc, files } = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32], codec, shuffle: sh });
  const back = await decodeArray(desc, get(files)); assert.deepStrictEqual(Buffer.from(back.buffer), Buffer.from(data.buffer), `${codec} ${sh}`);
  assert.deepStrictEqual(await verifyChecksums(desc, get(files)), []);
}
// all dtypes lossless
for (const dt of ['int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'float64']) { const T = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array, int32: Int32Array, uint32: Uint32Array, float64: Float64Array }[dt]; const a = new T(1000).map((_, i) => (i * 37) % 120 - (dt.startsWith('u') ? 0 : 60)); const { desc, files } = await encodeArray(a, dt, [10, 100], { chunks: [4, 30] }); const b = await decodeArray(desc, get(files)); assert.deepStrictEqual(Array.from(b), Array.from(a), dt); }
// rank 1 and 2
{ const a = Float32Array.from({ length: 1000 }, (_, i) => i); const { desc, files } = await encodeArray(a, 'float32', [1000], { chunks: [128] }); assert.deepStrictEqual(Array.from(await decodeArray(desc, get(files), [[100, 300]])), Array.from(a.slice(100, 300))); }
// partial reads equal slices of the original and touch only needed chunks
{ const { desc, files } = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32] }); let touched = new Set(); const g = (n) => { touched.add(n); return files.get(n); };
  const reg = [[5, 20], [3, 9], [10, 50]]; const part = await decodeArray(desc, g, reg); const exp = new Float32Array(15 * 6 * 40); let o = 0; for (let i = 5; i < 20; i++) for (let j = 3; j < 9; j++) for (let k = 10; k < 50; k++) exp[o++] = data[(i * 29 + j) * 53 + k];
  assert.deepStrictEqual(Buffer.from(part.buffer), Buffer.from(exp.buffer)); assert.strictEqual(touched.size, 2 * 1 * 2, 'chunks touched'); }
// corruption detection and missing chunk
{ const { desc, files } = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32] }); const k = [...files.keys()][3]; const bad = new Map(files); const c = bad.get(k).slice(); c[c.length >> 1] ^= 1; bad.set(k, c);
  assert.deepStrictEqual(await verifyChecksums(desc, get(bad)), [k + ' (sha256)']); await assert.rejects(() => decodeArray(desc, get(bad), null, { verify: true }), /checksum mismatch|incorrect|invalid|unexpected/i);
  const miss = new Map(files); miss.delete(k); await assert.rejects(() => decodeArray(desc, get(miss)), /missing chunk/); assert.ok((await verifyChecksums(desc, get(miss)))[0].includes('missing')); }
// unsupported codec is refused with a clear message
{ const { desc, files } = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32] }); await assert.rejects(() => decodeArray({ ...desc, codec: 'zstd' }, get(files)), /unsupported codec "zstd"/); await assert.rejects(() => encodeArray(data, 'float32', shape, { codec: 'zstd' }), /unsupported codec/); }
// shuffle and half-float
{ const b = Uint8Array.from({ length: 24 }, (_, i) => i); assert.deepStrictEqual(Array.from(unshuffle(shuffle(b, 4), 4)), Array.from(b)); }
for (const v of [0, 1, -1, 0.5, 65504, -65504, 6.1035e-5, 1e-7, 3.14159, 1234.5678]) { const h = fromHalf(toHalf(v)); if (Math.abs(v) >= 6.1035e-5) near(h, v, Math.abs(v) * 2 ** -11, 'half ' + v); else near(h, v, 2 ** -25, 'half sub ' + v); }
assert.strictEqual(fromHalf(toHalf(Infinity)), Infinity); assert.ok(Number.isNaN(fromHalf(toHalf(NaN)))); assert.strictEqual(toHalf(1), 0x3c00);
// explicit quantization respects its stated error bound, and NaN survives int16
{ const d2 = Float32Array.from(data); d2[10] = NaN; const { desc, files } = await encodeArray(d2, 'float32', shape, { chunks: [16, 16, 32], quant: { type: 'int16-linear' } }); const b = await decodeArray(desc, get(files)); let mx = 0; for (let i = 0; i < N; i++) { if (i === 10) { assert.ok(Number.isNaN(b[i])); continue; } mx = Math.max(mx, Math.abs(b[i] - d2[i])); } assert.ok(mx <= desc.quant.maxAbsError, `int16 err ${mx} > ${desc.quant.maxAbsError}`); assert.ok(desc.quant.explicitOptIn);
  const h = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32], quant: { type: 'float16' } }); const hb = await decodeArray(h.desc, get(h.files)); for (let i = 0; i < N; i++) assert.ok(Math.abs(hb[i] - data[i]) <= Math.abs(data[i]) * 2 ** -11 + 2 ** -25); 
  await assert.rejects(() => encodeArray(Float32Array.of(1e6, 2), 'float32', [2], { quant: { type: 'float16' } }), /overflow/); await assert.rejects(() => encodeArray(Int16Array.of(1), 'int16', [1], { quant: { type: 'float16' } }), /float32 only/); }
// bad region and size mismatch
{ const { desc, files } = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32] }); await assert.rejects(() => decodeArray(desc, get(files), [[0, 40], [0, 1], [0, 1]]), /out of range/); await assert.rejects(() => encodeArray(data.subarray(1), 'float32', shape), /does not match/); }
// migration
{ const m = { format: 'geoproj', formatVersion: '1.0.0-draft1', items: [] }; const r = migrateManifest(m); assert.strictEqual(r.manifest.formatVersion, '1.0.0-draft2'); assert.strictEqual(m.formatVersion, '1.0.0-draft1', 'input untouched'); assert.throws(() => migrateManifest({ formatVersion: '2.0.0' }), /major/); assert.ok(migrateManifest({ formatVersion: '1.3.0' }).changes[0].includes('newer')); }
assert.deepStrictEqual(supportedCodecs(), ['none', 'deflate', 'gzip']);
console.log('all arraystore tests passed');
// validator accepts a draft2 chunked item and rejects tampering
{
  const { validateManifest } = await import('../spec-geoproj/tools/validate-core.mjs');
  const { desc, files } = await encodeArray(data, 'float32', shape, { chunks: [16, 16, 32], dir: 'amp.chunks' });
  const fm = new Map([['data/amp.json', desc]]); for (const [n, b] of files) fm.set('data/' + n, b.length);
  const rfs = (p, so) => (so ? (fm.get(p) ?? null) : fm.get(p) ?? null);
  const man = { format: 'geoproj', formatVersion: '1.0.0-draft2', project: { name: 'x', uuid: 'u', created: 'c', modified: 'm' }, crs: { kind: 'local', xyUnit: 'm' }, items: [{ id: 'a1', type: 'seismic3d', name: 'A', array: 'data/amp.json' }] };
  assert.deepStrictEqual(validateManifest(man, (p, so) => (so ? fm.get(p) : fm.get(p))).errors, []);
  const d2 = { ...desc, chunkIndex: desc.chunkIndex.slice(1) }; fm.set('data/amp.json', d2); assert.ok(validateManifest(man, (p, so) => fm.get(p)).errors.some((e) => /chunkIndex has/.test(e)));
  fm.set('data/amp.json', { ...desc, codec: 'zstd' }); assert.ok(validateManifest(man, (p, so) => fm.get(p)).errors.some((e) => /unsupported codec/.test(e)));
  const e0 = { ...desc, chunkIndex: desc.chunkIndex.map((e, i) => (i ? e : { ...e, bytes: e.bytes + 1 })) }; fm.set('data/amp.json', e0); assert.ok(validateManifest(man, (p, so) => fm.get(p)).errors.some((e) => /recorded/.test(e)));
  console.log('validator draft2 checks passed');
}
