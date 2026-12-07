// usage: node tools/make-fixture-deck.mjs FIXTURE_DIR OUTDIR
// Builds FAULTED.DATA around a GRDECL from another builder (read-only use) and writes nnc-expected.json from that fixture's expected_nnc.json (0-based [i,j,k] -> 1-based global indices) for tools/opm_check_nnc.py.
import fs from 'node:fs'; import { buildDeck } from '../src/deck.js'; import { readGRDECL } from '../src/gridding.js'; import { blackOilTables, toMetric, swofTable, sgofTable } from '../src/dynamic.js';
const [fx, out] = [process.argv[2], process.argv[3] || '/tmp/f_fixture']; fs.mkdirSync(out, { recursive: true });
const { grid } = readGRDECL(fs.readFileSync(fx + '/fault_actnum.grdecl', 'utf8')); const [ni, nj, nk] = grid.dims;
const exp = JSON.parse(fs.readFileSync(fx + '/expected_nnc.json', 'utf8')); const ix = (i, j, k) => (k * nj + j) * ni + i;
const pairs = exp.nnc.map((p) => [ix(...p.a) + 1, ix(...p.b) + 1].sort((x, y) => x - y));
fs.writeFileSync(out + '/nnc-expected.json', JSON.stringify({ variant: 'fixture', nnc: pairs }));
const act = (i, j, k) => grid.actnum[ix(i, j, k)]; const col = (i, j) => { for (let k = 0; k < nk; k++) if (!act(i, j, k)) return null; return [1, nk]; };
const m = toMetric(blackOilTables({ api: 35, gasGravity: 0.75, tempF: 180, rsi: 500 }, { pMax: 6000 })), rel = { swc: 0.2, sorw: 0.25, krwe: 0.4, kroe: 0.9, nw: 2.5, no: 2, pe: 0.1, lambda: 2 };
const n = ni * nj * nk; fs.writeFileSync(out + '/GRID.GRDECL', fs.readFileSync(fx + '/fault_actnum.grdecl', 'utf8') + ['NTG', 'PERMX', 'PERMY', 'PERMZ'].map((k) => k + '\n' + new Array(n).fill(k === 'NTG' ? 1 : k === 'PERMZ' ? 15 : 150).join(' ') + '\n/\n').join('\n')); // fixture only has PORO; the copy gets constant NTG and PERM so Flow can run (fixture file itself is untouched)
const props = readGRDECL(fs.readFileSync(fx + '/fault_actnum.grdecl', 'utf8')).props;
const sim = { title: 'Fixture', units: 'METRIC', start: '2027-01-01', end: '2029-01-01', phases: ['OIL', 'WATER', 'GAS'], dissolvedGas: true, grid, rock: { pref: 150, cr: 4.5e-5 }, eq: { datum: 1500, pDatum: 160, owc: 1580, goc: null },
  tables: { swof: swofTable(rel, 15), sgof: sgofTable({ swc: 0.2, sorg: 0.15, sgc: 0.05, krge: 0.7, kroge: 0.9, ng: 2, nog: 2.5 }, 15), pvto: m.pvto, pvdg: m.pvdg, pvtw: m.pvtw, density: m.density },
  props: { PORO: props.PORO },
  wells: [{ name: 'P1', type: 'PROD', i: 9, j: 6, completions: [{ i: 9, j: 6, k1: 1, k2: nk }], control: { mode: 'ORAT', value: 200, bhpMin: 60 } }, { name: 'I1', type: 'INJ', fluid: 'WATER', i: 2, j: 2, completions: [{ i: 2, j: 2, k1: 1, k2: nk }], control: { mode: 'RATE', value: 250, bhpMax: 300 } }], events: [] };
fs.writeFileSync(out + '/FAULTED.DATA', buildDeck(sim)); console.log('wrote', out, 'expected pairs', pairs.length, 'inactive', grid.actnum.reduce((a, v) => a + (v ? 0 : 1), 0));
