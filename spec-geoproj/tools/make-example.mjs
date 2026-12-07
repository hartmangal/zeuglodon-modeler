// Writes a small synthetic example project (random-free, deterministic) to examples/synthetic.geoproj
import fs from 'node:fs'; import path from 'node:path';
const out = process.argv[2] || new URL('../examples/synthetic.geoproj', import.meta.url).pathname;
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'data'), { recursive: true });
function writeArr(id, dtype, shape, data, extra = {}) {
  const T = { float32: Float32Array, uint8: Uint8Array, int32: Int32Array }[dtype];
  const a = Float32Array === T ? new Float32Array(data) : new T(data);
  fs.writeFileSync(path.join(out, 'data', id + '.bin'), Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  fs.writeFileSync(path.join(out, 'data', id + '.json'), JSON.stringify({ dtype, shape, order: 'C', endian: 'little', nodata: null, files: [id + '.bin'], compression: 'none', ...extra }, null, 2));
}
const nx = 8, ny = 6;
writeArr('hz-top', 'float32', [ny, nx], Array.from({ length: nx * ny }, (_, k) => 1500 + (k % nx) * 3 + Math.floor(k / nx) * 2), { unit: 'm' });
writeArr('cube-amp', 'float32', [4, 4, 16], Array.from({ length: 256 }, (_, k) => Math.sin(k / 3)), { unit: 'amplitude' });
const ni = 3, nj = 3, nk = 2;
const coord = [], zcorn = [];
for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) coord.push(i * 100, j * 100, 1500, i * 100, j * 100, 1600);
for (let n = 0; n < 8 * ni * nj * nk; n++) zcorn.push(1500 + 25 * (n % 5));
writeArr('grid-coord', 'float32', [(ni + 1) * (nj + 1), 6], coord);
writeArr('grid-zcorn', 'float32', [8 * ni * nj * nk], zcorn, { unit: 'm' });
writeArr('grid-actnum', 'uint8', [ni * nj * nk], new Array(ni * nj * nk).fill(1));
writeArr('prop-poro', 'float32', [ni * nj * nk], new Array(ni * nj * nk).fill(0.2), { unit: 'fraction' });
const now = '2026-12-06T08:30:00Z';
const m = {
  format: 'geoproj', formatVersion: '1.0.0-draft1',
  project: { name: 'Synthetic example', uuid: '00000000-0000-4000-8000-000000000001', created: now, modified: now },
  crs: { kind: 'local', xyUnit: 'm' },
  generator: [{ app: 'make-example', version: '0', time: now }],
  items: [
    { id: 'seis-1', type: 'seismic3d', name: 'Synthetic cube', storage: 'embedded', domain: 'time',
      survey: { inlineRange: [1, 4, 1], xlineRange: [1, 4, 1], origin: [0, 0], inlineVector: [0, 25], xlineVector: [25, 0] },
      samples: { start: 0, step: 4, count: 16, unit: 'ms' }, array: 'data/cube-amp.json' },
    { id: 'hz-top', type: 'horizon', name: 'Top reservoir', storage: 'embedded', domain: 'depth',
      surface: { grid: { origin: [0, 0], dx: 25, dy: 25, nx, ny }, z: 'data/hz-top.json' }, pick: { method: 'import' } },
    { id: 'grid-1', type: 'grid3d', name: 'Tiny grid', storage: 'embedded', kind: 'cornerpoint', dims: [ni, nj, nk],
      coord: { array: 'data/grid-coord.json' }, zcorn: { array: 'data/grid-zcorn.json' }, actnum: { array: 'data/grid-actnum.json' } },
    { id: 'poro-1', type: 'property', name: 'PORO', storage: 'embedded', gridId: 'grid-1', kind: 'continuous', unit: 'fraction', array: 'data/prop-poro.json' },
    { id: 'future-1', type: 'x-future-thing', name: 'Unknown type kept', storage: 'embedded' }
  ],
  extensions: { 'org.example.test': { note: 'unknown extension kept' } }
};
fs.writeFileSync(path.join(out, 'project.json'), JSON.stringify(m, null, 2));
console.log('wrote', out);
