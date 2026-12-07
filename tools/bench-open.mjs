import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openZip, openFolder, openProject } from '../src/lazyproject.js';
import { encodeArray } from '../src/arraystore.js'; import { writeZip, readZip } from '../src/geoproj.js';
const NI = 256, NJ = 256, NK = 400; const t0 = performance.now();
const cube = new Float32Array(NI * NJ * NK); let s = 12345; for (let i = 0; i < cube.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; cube[i] = Math.sin(i / 17) * 500 + (s / 4294967296 - 0.5) * 200; }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-')); const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
const out = { node: process.version, cube: [NI, NJ, NK], raw_MB: +(cube.byteLength / 1048576).toFixed(1), cases: [] };
for (const [label, chunks] of [['32x32x64', [32, 32, 64]], ['16x16x400', [16, 16, 400]]]) {
  const tw = performance.now(); const { desc, files: cf } = await encodeArray(cube, 'float32', [NI, NJ, NK], { chunks, dir: 'cube.chunks', codec: 'none' }); const twrite = performance.now() - tw;
  const files = new Map(); files.set('data/cube.json', new TextEncoder().encode(JSON.stringify(desc))); for (const [n, b] of cf) files.set('data/' + n, b);
  const now = new Date().toISOString(); files.set('project.json', new TextEncoder().encode(JSON.stringify({ format: 'geoproj', formatVersion: '1.0.0-draft3', project: { name: 'bench', uuid: 'u', created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, items: [{ id: 'cube', type: 'seismic3d', name: 'cube', array: 'data/cube.json' }] })));
  const zt = performance.now(); const zbytes = writeZip(files); const tzip = performance.now() - zt; const zp = path.join(tmp, label + '.zip'); fs.writeFileSync(zp, zbytes);
  const dir = path.join(tmp, label); for (const [n, b] of files) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), b); }
  const time = async (fn, n = 5) => { const r = []; for (let i = 0; i < n; i++) { const t = performance.now(); await fn(); r.push(performance.now() - t); } return +med(r).toFixed(1); };
  const r = { label, chunks: chunks.join('x'), n_chunks: cf.size, write_chunks_ms: Math.round(twrite), write_zip_ms: Math.round(tzip), zip_MB: +(zbytes.length / 1048576).toFixed(1) };
  r.open_zip_ms = await time(async () => { await openProject(await openZip(await fs.openAsBlob(zp))); });
  const folderMap = () => { const m = new Map(); (function w(d, pre) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? w(path.join(d, e.name), pre + e.name + '/') : m.set(pre + e.name, null); })(dir, ''); return m; };
  r.open_folder_ms = await time(async () => { const m = new Map(); for (const k of folderMap().keys()) m.set(k, await fs.openAsBlob(path.join(dir, k))); await openProject(openFolder(m)); });
  const pz = await openProject(await openZip(await fs.openAsBlob(zp)));
  r.inline_slice_ms = await time(() => pz.region('data/cube.json', [[128, 129], [0, NJ], [0, NK]])); r.xline_slice_ms = await time(() => pz.region('data/cube.json', [[0, NI], [128, 129], [0, NK]]));
  r.time_slice_ms = await time(() => pz.region('data/cube.json', [[0, NI], [0, NJ], [200, 201]])); r.trace_ms = await time(() => pz.region('data/cube.json', [[128, 129], [128, 129], [0, NK]]));
  r.sub_cube_100_ms = await time(() => pz.region('data/cube.json', [[100, 200], [100, 200], [100, 300]]), 3);
  r.sub_cube_100_noverify_ms = await time(() => pz.region('data/cube.json', [[100, 200], [100, 200], [100, 300]], { verify: false }), 3);
  r.inline_noverify_ms = await time(() => pz.region('data/cube.json', [[128, 129], [0, NJ], [0, NK]], { verify: false }));
  r.full_read_ms = await time(() => pz.region('data/cube.json', null), 1); r.verify_all_ms = await time(() => pz.verify('data/cube.json'), 1);
  const rz = performance.now(); await readZip(new Uint8Array(fs.readFileSync(zp))); r.old_nonlazy_full_open_ms = Math.round(performance.now() - rz);
  out.cases.push(r);
}
out.total_s = +((performance.now() - t0) / 1000).toFixed(1); console.log(JSON.stringify(out, null, 1));
