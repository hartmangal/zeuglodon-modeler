// Grid size benchmark on derived F3 surfaces. Child mode: node tools/f3-bench.mjs SURFDIR refine nk [grdecl]
// Parent mode: node tools/f3-bench.mjs SURFDIR sweep  (spawns one child per size so an out-of-memory kill is observable)
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
import { buildCornerPointGrid, writeGRDECLChunks, createGRDECLReader } from '../src/gridding.js';
const [dir, a, b, c] = process.argv.slice(2);
if (a === 'sweep') { const plans = JSON.parse(b || '[[1,10],[1,20],[1,40],[1,80],[2,20],[2,40]]'); for (const [r, nk] of plans) { const t = Date.now(); const p = spawnSync('node', [process.argv[1], dir, String(r), String(nk), c || ''], { encoding: 'utf8', maxBuffer: 1 << 24 });
  console.log(p.stdout.trim() || `[refine ${r} nk ${nk}] no output`); if (p.status !== 0) { console.log(`  child exit ${p.status} signal ${p.signal} after ${((Date.now() - t) / 1000).toFixed(1)} s: ${(p.stderr || '').split('\n').filter(Boolean).slice(0, 3).join(' | ')}`); } } process.exit(0); }
const refine = +a, nk = +b, doIO = c === 'grdecl'; const S = JSON.parse(fs.readFileSync(dir + '/survey.json')); const ld = (n) => { const bf = fs.readFileSync(`${dir}/hz${n}.f32`); return new Float32Array(bf.buffer, bf.byteOffset, bf.byteLength / 4); };
const mk = (z) => ({ origin: [0, 0], dx: S.dx, dy: S.dy, nx: S.nXline, ny: S.nInline, z }); const top = mk(ld('A')), base0 = ld('B'); const bz = Float32Array.from(base0); const tz = top.z; for (let t = 0; t < bz.length; t++) if (bz[t] - tz[t] < 4) bz[t] = tz[t] + 4;
const ni = (S.nXline - 1) * refine, nj = (S.nInline - 1) * refine, dx = S.dx / refine, dy = S.dy / refine; let peak = 0; const iv = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50);
const mb = (x) => (x / 1e6).toFixed(0); const t0 = process.hrtime.bigint(); const f = Math.max(1, Math.floor(ni / 2));
const G = buildCornerPointGrid({ origin: [0, 0], dx, dy, ni, nj, nk, top, base: mk(bz), faults: [{ axis: 'i', index: Math.round(0.58 * ni), throw: 8 }] });
const tb = Number(process.hrtime.bigint() - t0) / 1e6; peak = Math.max(peak, process.memoryUsage().rss); const cells = ni * nj * nk;
let line = `refine ${refine} dims ${ni}x${nj}x${nk} cells ${(cells / 1e6).toFixed(2)}M build ${(tb / 1000).toFixed(2)} s zcorn ${mb(G.zcorn.byteLength)} MB peakRSS ${mb(peak)} MB`;
if (doIO) { const file = `/tmp/bench-${refine}-${nk}.grdecl`; const t1 = process.hrtime.bigint(); const fd = fs.openSync(file, 'w'); for (const ch of writeGRDECLChunks(G)) fs.writeSync(fd, ch); fs.closeSync(fd); const tw = Number(process.hrtime.bigint() - t1) / 1e6; const size = fs.statSync(file).size;
  const t2 = process.hrtime.bigint(); const rd = createGRDECLReader(); const fr = fs.openSync(file, 'r'); const bf = Buffer.alloc(8 << 20); let n; while ((n = fs.readSync(fr, bf, 0, bf.length, null)) > 0) rd.feed(bf.latin1Slice(0, n)); fs.closeSync(fr); const r = rd.finish(); const trd = Number(process.hrtime.bigint() - t2) / 1e6; peak = Math.max(peak, process.memoryUsage().rss);
  let maxd = 0; for (let i = 0; i < G.zcorn.length; i += 97) maxd = Math.max(maxd, Math.abs(r.grid.zcorn[i] - G.zcorn[i]) / Math.max(1, Math.abs(G.zcorn[i]))); const same = r.grid.zcorn.length === G.zcorn.length && r.grid.coord.length === G.coord.length && r.grid.actnum.length === cells;
  line += ` | GRDECL ${mb(size)} MB write ${(tw / 1000).toFixed(1)} s read ${(trd / 1000).toFixed(1)} s lengths ok ${same} max rel zcorn diff (1 in 97) ${maxd.toExponential(1)} peakRSS ${mb(peak)} MB`; fs.unlinkSync(file); }
clearInterval(iv); console.log(line);
