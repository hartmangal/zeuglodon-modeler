// usage: node tools/make-sample-deck.mjs [outdir] [actnum]   ('actnum': same case on a grid with inactive cells: a corner column, a pinched top layer on the east side, one isolated cell) ; 'schedule' = ACTNUM grid + 4 wells + 8 events on 6 dates (also writes expect.json for tools/opm_check_schedule.py)
import fs from 'node:fs'; import { buildDeck } from '../src/deck.js'; import { buildCornerPointGrid } from '../src/gridding.js'; import { writeGRDECL } from '../src/gridding.js'; import { blackOilTables, toMetric, swofTable, sgofTable } from '../src/dynamic.js'; import { permArrays } from '../src/deck.js';
const out = process.argv[2] || '/tmp/deckcheck'; const SCHED = process.argv[3] === 'schedule', ACT = process.argv[3] === 'actnum' || SCHED; fs.mkdirSync(out, { recursive: true });
const flat = (z) => ({ origin: [0, 0], dx: 1000, dy: 1000, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
const grid = buildCornerPointGrid({ origin: [0, 0], ni: 10, nj: 8, nk: 5, dx: 100, dy: 100, top: flat(2000), base: flat(2050), faults: [{ axis: 'i', index: 5, throw: 10 }] });
if (ACT) { const ix = (i, j, k) => (k * 8 + j) * 10 + i; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) for (let k = 0; k < 5; k++) grid.actnum[ix(i, j, k)] = 0; for (let i = 5; i < 10; i++) for (let j = 0; j < 8; j++) grid.actnum[ix(i, j, 0)] = 0; grid.actnum[ix(3, 4, 2)] = 0; }
const n = 400, poro = new Float32Array(n).fill(0.2), perm = permArrays(new Float32Array(n).fill(150), 0.1);
fs.writeFileSync(out + '/GRID.GRDECL', writeGRDECL(grid, { PORO: poro, NTG: new Float32Array(n).fill(1), ...perm }));
const fl = { api: 35, gasGravity: 0.75, tempF: 180, rsi: 500 }; const m = toMetric(blackOilTables(fl, { pMax: 6000 }));
const rel = { swc: 0.2, sorw: 0.25, krwe: 0.4, kroe: 0.9, nw: 2.5, no: 2, pe: 0.1, lambda: 2 };
const sim = { title: 'Sample', units: 'METRIC', start: '2027-01-01', end: '2030-01-01', phases: ['OIL', 'WATER', 'GAS'], dissolvedGas: true, grid, rock: { pref: 250, cr: 4.5e-5 }, eq: { datum: 2000, pDatum: 200, owc: 2045, goc: ACT ? null : 1990 },
  tables: { swof: swofTable(rel, 15), sgof: sgofTable({ swc: 0.2, sorg: 0.15, sgc: 0.05, krge: 0.7, kroge: 0.9, ng: 2, nog: 2.5 }, 15), pvto: m.pvto, pvdg: m.pvdg, pvtw: m.pvtw, density: m.density },
  wells: [{ name: 'P1', type: 'PROD', i: 4, j: 5, completions: [{ i: ACT ? 4 : 4, j: ACT ? 5 : 5, k1: 1, k2: 5 }], control: { mode: 'ORAT', value: 500, bhpMin: 100 } }, { name: 'I1', type: 'INJ', fluid: 'WATER', i: 9, j: 2, completions: [{ i: 9, j: 2, k1: ACT ? 1 : 3, k2: 5 }], control: { mode: 'RATE', value: 600, bhpMax: 400 } }],
  events: [{ date: '2028-01-01', action: 'control', well: 'P1', mode: 'ORAT', value: 300, bhpMin: 120 }, { date: '2029-01-01', action: 'shut', well: 'I1' }] };
if (SCHED) { sim.end = '2029-01-01'; sim.wells = [
  { name: 'P1', type: 'PROD', i: 4, j: 5, completions: [{ i: 4, j: 5, k1: 1, k2: 5 }], control: { mode: 'ORAT', value: 300, bhpMin: 100 } },
  { name: 'P2', type: 'PROD', i: 7, j: 6, completions: [{ i: 7, j: 6, k1: 2, k2: 5 }], control: { mode: 'ORAT', value: 200, bhpMin: 100 } },
  { name: 'I1', type: 'INJ', fluid: 'WATER', i: 9, j: 2, completions: [{ i: 9, j: 2, k1: 2, k2: 5 }], control: { mode: 'RATE', value: 350, bhpMax: 400 } },
  { name: 'I2', type: 'INJ', fluid: 'WATER', i: 3, j: 8, completions: [{ i: 3, j: 8, k1: 1, k2: 5 }], control: { mode: 'RATE', value: 250, bhpMax: 400 } }];
  sim.events = [{ date: '2027-04-01', action: 'control', well: 'P2', mode: 'ORAT', value: 120, bhpMin: 100 }, { date: '2027-07-01', action: 'shut', well: 'P1' }, { date: '2027-07-01', action: 'control', well: 'I1', mode: 'RATE', value: 200, bhpMax: 400 },
    { date: '2027-10-01', action: 'shut', well: 'I2' }, { date: '2028-01-01', action: 'open', well: 'P1' }, { date: '2028-04-01', action: 'control', well: 'P1', mode: 'ORAT', value: 150, bhpMin: 100 }, { date: '2028-07-01', action: 'shut', well: 'I1' }, { date: '2028-10-01', action: 'open', well: 'I2' }];
  // expected state per interval, derived from the events (the checker compares OPM's summary with this)
  const st = Object.fromEntries(sim.wells.map((w) => [w.name, { open: true, target: w.control.value, type: w.type }])), iv = [], dates = [...new Set(sim.events.map((e) => e.date))], clone = () => JSON.parse(JSON.stringify(st));
  iv.push({ from: sim.start, state: clone() }); for (const d of dates) { for (const e of sim.events.filter((x) => x.date === d)) { if (e.action === 'shut') st[e.well].open = false; if (e.action === 'open') st[e.well].open = true; if (e.action === 'control') st[e.well].target = e.value; } iv.push({ from: d, state: clone() }); }
  fs.writeFileSync(out + '/expect.json', JSON.stringify({ start: sim.start, end: sim.end, intervals: iv }, null, 1)); }
fs.writeFileSync(out + (SCHED ? '/SCHEDULE.DATA' : ACT ? '/ACTNUM.DATA' : '/SAMPLE.DATA'), buildDeck(sim)); console.log('wrote', out);
