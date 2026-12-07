// Full F3 cube: time-axis cross-check against the dip-steered subvolume, then derived horizons over the whole survey -> /tmp-style .f32 files.
// Usage: node tools/f3-fullcube-surfaces.mjs FULL.segy DIP_SUB.sgy OUTDIR
import fs from 'node:fs';
import { openSegy, scanSurvey, readWindow, trackHorizon, fillNaN } from './f3-import.mjs';
const [fullP, subP, outDir] = process.argv.slice(2); const T = () => process.hrtime.bigint(); const t0 = T(); const ms = (a) => Number(T() - a) / 1e6;
const sg = openSegy(fullP), sv = scanSurvey(sg); console.log('full', { ns: sg.ns, ntr: sg.ntr, nI: sv.nInline, nX: sv.nXline, delayMs: sv.delayMs, scanMs: ms(t0) });
const step = sg.dtUs / 1000, t1 = 1600, s1 = Math.round((t1 - sv.delayMs) / step), s2 = s1 + 51;
// cross-check: same traces in the full cube (raw) vs the dip-steered subvolume at the same inline/xline/time. Search lag -6..6 samples, report best lag and correlation.
const sgs = openSegy(subP), svs = scanSurvey(sgs); const ws = readWindow(sgs, svs, 0, 40, 0, 40);
const i0 = svs.inlineRange[0] - sv.inlineRange[0], j0 = svs.xlineRange[0] - sv.xlineRange[0]; const wf = readWindow(sg, sv, i0, i0 + 40, j0, j0 + 40, s1 - 8, s2 + 8);
let best = null; for (let lag = -6; lag <= 6; lag++) { let sxy = 0, sxx = 0, syy = 0; for (let t = 0; t < 1600; t++) for (let k = 0; k < 51; k++) { const a = ws.data[t * 51 + k], b = wf.data[t * 67 + 8 + k + lag]; sxy += a * b; sxx += a * a; syy += b * b; } const c = sxy / Math.sqrt(sxx * syy); if (!best || c > best.c) best = { lag, c }; }
console.log('time-axis cross-check vs subvolume (dip-steered median vs raw; expect lag 0, corr well above 0):', best, 'header-derived first sample', s1);
// horizons over the whole survey in a 76-sample window (1596..1900 ms)
const w0 = s1 - 4, w1 = w0 + 76; const tr = T(); const win = readWindow(sg, sv, 0, sv.nInline, 0, sv.nXline, w0, w1); console.log('window read', win.dims, 'ms', ms(tr).toFixed(0), 'rss MB', (process.memoryUsage().rss / 1e6) | 0);
const startMs = sv.delayMs + w0 * step; fs.mkdirSync(outDir, { recursive: true });
const strongest = (t, a, b, sgn) => { let bs = -1, bv = -Infinity; for (let k = a; k <= b; k++) { const v = sgn * win.data[t * 76 + k]; if (v > bv && v >= sgn * win.data[t * 76 + k - 1] && v >= sgn * win.data[t * 76 + k + 1]) { bv = v; bs = k; } } return bs; };
const ct = (svs.inlineRange[0] + 100 - sv.inlineRange[0]) * sv.nXline + (svs.xlineRange[0] + 100 - sv.xlineRange[0]); const ci = Math.floor(ct / sv.nXline), cj = ct % sv.nXline;
for (const [name, seed, mode] of [['A', [ci, cj, strongest(ct, 5, 12, -1)], 'trough'], ['B', [ci, cj, strongest(ct, 30, 36, 1)], 'peak']]) { console.log(name, 'seed', seed); const tt = T(); const r = trackHorizon(win, { startMs, stepMs: step, seed, mode, halfWin: 3, minFrac: 0.1 }); const nan = r.z.filter(Number.isNaN).length; fillNaN(r.z, sv.nInline, sv.nXline);
  fs.writeFileSync(`${outDir}/hz${name}.f32`, Buffer.from(r.z.buffer)); console.log(name, 'tracked', r.tracked, 'of', r.z.length, 'untracked filled', nan, 'ms', ms(tt).toFixed(0), 'z range', Math.min(...r.z.slice(0, 5000)).toFixed(0), 'seedAmp', r.seedAmp.toFixed(0)); }
fs.writeFileSync(outDir + '/survey.json', JSON.stringify({ nInline: sv.nInline, nXline: sv.nXline, dx: sv.xlineSpacing_m, dy: sv.inlineSpacing_m, startMs }));
console.log('total s', ms(t0) / 1000);
