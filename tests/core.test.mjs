import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { readProject, loadGrid, loadProperty, cellCorners, cellVolume, gridStats, writeZip, readZip, writeArray, crc32 } from '../src/geoproj.js';
const here = path.dirname(new URL(import.meta.url).pathname);
function folderToMap(dir) { const m = new Map(); (function w(d, pre) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? w(path.join(d, e.name), pre + e.name + '/') : m.set(pre + e.name, new Uint8Array(fs.readFileSync(path.join(d, e.name)))); })(dir, ''); return m; }
// crc32 known value
assert.strictEqual(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
// example project
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-')); const ex = path.join(tmp, 'e.geoproj');
execFileSync('node', [path.join(here, '../spec-geoproj/tools/make-example.mjs'), ex]);
const files = folderToMap(ex); const pr = readProject(files);
assert.deepStrictEqual(pr.validation.errors, []);
// zip round trip
const z = writeZip(files); const back = await readZip(z);
assert.strictEqual(back.size, files.size);
for (const [k, v] of files) assert.deepStrictEqual(Buffer.from(back.get(k)), Buffer.from(v), k);
// deflate zip made by system zip tool, if available
try { execFileSync('zip', ['-qr', path.join(tmp, 'e.zip'), '.'], { cwd: ex }); const zb = await readZip(new Uint8Array(fs.readFileSync(path.join(tmp, 'e.zip')))); assert.strictEqual(zb.size, files.size); console.log('system-zip (deflate) read OK'); } catch (e) { if (e.code !== 'ENOENT' && !/spawn/.test(e.message)) throw e; console.log('system zip not available, deflate read untested'); }
// geometry: box grid with known volume
const ni = 4, nj = 3, nk = 2, dx = 10, dy = 20, dz = 5;
const coord = new Float32Array((ni + 1) * (nj + 1) * 6); let p = 0;
for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) { coord.set([i * dx, j * dy, 1000, i * dx, j * dy, 1000 + nk * dz], p); p += 6; }
const zcorn = new Float32Array(8 * ni * nj * nk);
for (let k = 0; k < nk; k++) for (let kk = 0; kk < 2; kk++) for (let j = 0; j < nj * 2; j++) for (let i = 0; i < ni * 2; i++) zcorn[((k * 2 + kk) * nj * 2 + j) * ni * 2 + i] = 1000 + (k + kk) * dz;
const grid = { dims: [ni, nj, nk], coord, zcorn, actnum: null };
const s = gridStats(grid);
assert.ok(Math.abs(s.volume - ni * nj * nk * dx * dy * dz) < 1e-6, 'box volume ' + s.volume);
assert.strictEqual(s.cellsWithNegativeThickness, 0);
const c = cellCorners(grid, 2, 1, 1); assert.deepStrictEqual([c[0], c[1], c[2]], [20, 20, 1005]); assert.deepStrictEqual([c[21], c[22], c[23]], [30, 40, 1010]);
// sheared (parallelepiped) pillars keep volume
for (let q = 0; q < coord.length; q += 6) { coord[q + 3] += 7; }
assert.ok(Math.abs(gridStats(grid).volume - ni * nj * nk * dx * dy * dz) < 1e-3, 'sheared volume');
// inverted layer detection
const bad = { ...grid, zcorn: zcorn.slice() }; for (let n = 0; n < 8; n++) bad.zcorn[n] = 1100; assert.ok(gridStats(bad).cellsWithNegativeThickness > 0);
// example grid loads
const g = loadGrid(pr, 'grid-1'); assert.deepStrictEqual(g.dims, [3, 3, 2]); assert.strictEqual(loadProperty(pr, 'poro-1').data.length, 18);
console.log('all core tests passed');
