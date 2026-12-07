import { encodeArray, decodeArray } from '../src/arraystore.js';
import { mulberry32 } from '../src/volumetrics.js';
const NI = +process.argv[2] || 160, NJ = +process.argv[3] || 160, NK = +process.argv[4] || 256; const rnd = mulberry32(2026);
// seismic-like synthetic: dipping reflectivity layers + 25% independent noise, convolved with a 25 Hz-like Ricker (4 ms) along time. NOT real data.
const R = Float32Array.from({ length: NK + NI + NJ + 50 }, () => (rnd() - 0.5) * 2);
const w = Float32Array.from({ length: 21 }, (_, i) => { const t = (i - 10) * 0.004, a = Math.PI * 25 * t; return (1 - 2 * a * a) * Math.exp(-a * a); });
const cube = new Float32Array(NI * NJ * NK), tr = new Float32Array(NK + 20);
for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) { const sh = Math.floor(0.3 * i + 0.2 * j); for (let k = 0; k < NK + 20; k++) tr[k] = R[k + sh] + 0.25 * (rnd() - 0.5) * 2; const base = (i * NJ + j) * NK; for (let k = 0; k < NK; k++) { let s = 0; for (let q = 0; q < 21; q++) s += w[q] * tr[k + q]; cube[base + k] = s * 1000; } }
const velocity = Float32Array.from({ length: NI * NJ * NK }, (_, n) => { const k = n % NK, j = Math.floor(n / NK) % NJ; return 1500 + 3 * k + 0.5 * j; });
const mb = (n) => (n / 1048576).toFixed(2); const rows = [];
async function run(label, arr, opts, dtype = 'float32') {
  let t = performance.now(); const { desc, files } = await encodeArray(arr, dtype, [NI, NJ, NK], opts); const tw = performance.now() - t; let size = 0; for (const f of files.values()) size += f.length;
  t = performance.now(); const back = await decodeArray(desc, (n) => files.get(n)); const tr_ = performance.now() - t;
  let err = 0; if (opts.quant) for (let i = 0; i < arr.length; i++) err = Math.max(err, Math.abs(back[i] - arr[i])); else for (let i = 0; i < arr.length; i += 997) if (back[i] !== arr[i]) { err = -1; break; }
  const slice = async (reg) => { const t2 = performance.now(); await decodeArray(desc, (n) => files.get(n), reg); return +(performance.now() - t2).toFixed(1); };
  const il = await slice([[NI >> 1, (NI >> 1) + 1], [0, NJ], [0, NK]]), xl = await slice([[0, NI], [NJ >> 1, (NJ >> 1) + 1], [0, NK]]), ts = await slice([[0, NI], [0, NJ], [NK >> 1, (NK >> 1) + 1]]), trace = await slice([[3, 4], [5, 6], [0, NK]]);
  rows.push({ label, raw_MB: +mb(arr.byteLength), stored_MB: +mb(size), ratio: +(arr.byteLength / size).toFixed(2), write_ms: Math.round(tw), full_read_ms: Math.round(tr_), il_slice_ms: il, xl_slice_ms: xl, time_slice_ms: ts, trace_ms: trace, chunks: files.size, maxerr: err === 0 ? 'bit-exact (sampled 1/997)' : err === -1 ? 'MISMATCH' : err.toPrecision(3), stated_bound: desc.quant ? (desc.quant.maxAbsError ?? desc.quant.maxRelError + ' rel') : '-' });
}
const AMP = cube.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
for (const [name, ch] of [['32x32x64', [32, 32, 64]], ['16x16x256', [16, 16, NK]], ['64x64x32', [64, 64, 32]]]) {
  await run(`seismic f32 none ${name}`, cube, { chunks: ch.map((c, d) => Math.min(c, [NI, NJ, NK][d])), codec: 'none', shuffle: false });
  await run(`seismic f32 deflate ${name}`, cube, { chunks: ch.map((c, d) => Math.min(c, [NI, NJ, NK][d])), codec: 'deflate', shuffle: false });
  await run(`seismic f32 shuffle+deflate ${name}`, cube, { chunks: ch.map((c, d) => Math.min(c, [NI, NJ, NK][d])), codec: 'deflate', shuffle: true });
}
const ch = [32, 32, 64].map((c, d) => Math.min(c, [NI, NJ, NK][d]));
await run('seismic int16-linear shuffle+deflate 32x32x64 (LOSSY opt-in)', cube, { chunks: ch, quant: { type: 'int16-linear' } });
await run('seismic float16 shuffle+deflate 32x32x64 (LOSSY opt-in)', cube, { chunks: ch, quant: { type: 'float16' } });
await run('velocity f32 shuffle+deflate 32x32x64 (smooth)', velocity, { chunks: ch });
await run('velocity f32 deflate no shuffle (smooth)', velocity, { chunks: ch, shuffle: false });
console.log(JSON.stringify({ node: process.version, cube: [NI, NJ, NK], amplitude_max: AMP, rows }, null, 1));
