import assert from 'node:assert';
import { buildDeck, checkDeck, completionsFromPath, permArrays, activeCompletions } from '../src/deck.js';
import { buildCornerPointGrid } from '../src/gridding.js';
import { minimumCurvature } from '../src/wells.js';
import { blackOilTables, toMetric, swofTable, sgofTable } from '../src/dynamic.js';
const flat = (z) => ({ origin: [0, 0], dx: 1000, dy: 1000, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
const grid = buildCornerPointGrid({ origin: [0, 0], ni: 10, nj: 8, nk: 5, dx: 100, dy: 100, top: flat(2000), base: flat(2050) });
const fl = { api: 35, gasGravity: 0.75, tempF: 180, rsi: 500 }; const m = toMetric(blackOilTables(fl, { pMax: 6000 }));
const rel = { swc: 0.2, sorw: 0.25, krwe: 0.4, kroe: 0.9, nw: 2.5, no: 2, pe: 0.1, lambda: 2 };
const tables = { swof: swofTable(rel, 15), sgof: sgofTable({ swc: 0.2, sorg: 0.15, sgc: 0.05, krge: 0.7, kroge: 0.9, ng: 2, nog: 2.5 }, 15), pvto: m.pvto, pvdg: m.pvdg, pvtw: m.pvtw, density: m.density };
// completions from a vertical well path in column (i=3,j=4) from md 2000..2050 -> k1..k2 merged to 1..5
const path = minimumCurvature([[2000, 0, 0], [2050, 0, 0]], 350, 450, 2000); path.md.set([2000, 2050]);
const comp = completionsFromPath(grid, { md: path.md, x: path.x, y: path.y, z: path.z }, 2000, 2049.9, 0.5); assert.deepStrictEqual(comp, [{ i: 4, j: 5, k1: 1, k2: 5 }]);
const sim = { title: 'Test case', units: 'METRIC', start: '2027-01-01', end: '2030-01-01', phases: ['OIL', 'WATER', 'GAS'], dissolvedGas: true, grid, tables, rock: { pref: 250, cr: 4.5e-5 }, eq: { datum: 2000, pDatum: 200, owc: 2045, goc: 1990, pcowAtOWC: 0 },
  wells: [{ name: 'P1', type: 'PROD', i: 4, j: 5, completions: comp, control: { mode: 'ORAT', value: 500, bhpMin: 100 } }, { name: 'I1', type: 'INJ', fluid: 'WATER', i: 9, j: 2, completions: [{ i: 9, j: 2, k1: 3, k2: 5 }], control: { mode: 'RATE', value: 600, bhpMax: 400 } }],
  events: [{ date: '2028-01-01', action: 'control', well: 'P1', mode: 'ORAT', value: 300, bhpMin: 120 }, { date: '2029-01-01', action: 'shut', well: 'I1' }] };
const deck = buildDeck(sim); const r = checkDeck(deck, { dims: grid.dims, zRange: [2000, 2050] }); assert.deepStrictEqual(r.errors, [], r.errors.join('\n')); assert.ok(['RUNSPEC', 'GRID', 'PROPS', 'SOLUTION', 'SUMMARY', 'SCHEDULE', 'END'].every((k) => r.keywords.includes(k)));
assert.ok(deck.includes("'P1' 4 5 1 5 OPEN") && deck.includes('DIMENS\n 10 8 5 /') && deck.includes('01 JAN') === false && deck.includes('1 JAN 2027') && deck.includes('1 JAN 2028')); assert.ok(!/Not run in any simulator/i.test('x') && deck.includes('This tool never runs a simulation') && deck.includes('-- NOTE: Oil viscosity (Beggs-Robinson) is an order-of-magnitude'));
// the checker catches broken decks
const bad = (fn) => checkDeck(fn(deck), { dims: grid.dims }).errors; 
assert.ok(bad((d) => d.replace('DIMENS\n 10 8 5 /', 'DIMENS\n 10 8 6 /')).some((e) => /does not match/.test(e)));
assert.ok(bad((d) => d.replace("'P1' 4 5 1 5", "'P1' 40 5 1 5")).some((e) => /outside grid/.test(e)));
assert.ok(bad((d) => d.replace("'I1' 9 2 3 5", "'X9' 9 2 3 5")).some((e) => /not in WELSPECS|unknown well/.test(e)));
assert.ok(bad((d) => d.replace('1 JAN 2028', '1 JAN 2026')).some((e) => /not after/.test(e)));
assert.ok(bad((d) => d.replace('\nEND', '')).some((e) => /END missing/.test(e)));
assert.ok(bad((d) => d.replace('\nSUMMARY\n', '\nSUMMARY\n\nSUMMARY\n')).some((e) => /sections must appear/.test(e)));
{ const sw = tables.swof.map((x, i) => (i === 5 ? { ...x, krw: 0 } : x)); assert.ok(checkDeck(buildDeck({ ...sim, tables: { ...tables, swof: sw } }), { dims: grid.dims }).errors.some((e) => /krw not non-decreasing/.test(e))); }
{ const pv = tables.pvdg.map((x, i) => (i === 3 ? { ...x, bg: 1 } : x)); assert.ok(checkDeck(buildDeck({ ...sim, tables: { ...tables, pvdg: pv } }), { dims: grid.dims }).errors.some((e) => /Bg not non-increasing/.test(e))); }
assert.ok(bad((d) => d.replace("1 JAN 2027 /", "1 JAN 2027")).length > 0);
// builder input errors
assert.throws(() => buildDeck({ ...sim, events: [{ date: '2026-06-01', action: 'shut', well: 'I1' }] }), /must be after/); assert.throws(() => buildDeck({ ...sim, events: [{ date: '2028-01-01', action: 'shut', well: 'ZZ' }] }), /unknown well/); assert.throws(() => buildDeck({ ...sim, end: '2026-01-01' }), /end date/); assert.throws(() => buildDeck({ ...sim, start: '2027-13-01' }), /bad month/);
const pa = permArrays(Float32Array.of(100, 200), 0.1); assert.deepStrictEqual(Array.from(pa.PERMZ), [10, 20].map(Math.fround));
console.log('all deck tests passed');
// GOC above the grid top is clamped by the builder and flagged by the checker if present in a hand-edited deck
assert.ok(buildDeck(sim).includes('2000 200 2045 0 2000 0 0 0 0 /'), 'goc clamped to grid top'); assert.ok(checkDeck(buildDeck(sim).replace('2000 200 2045 0 2000', '2000 200 2045 0 1990'), { zRange: [2000, 2050] }).errors.some((e) => /GOC/.test(e)));
console.log('goc checks passed');
// ---- ACTNUM (inactive cells) ----
{ {
  const g = { ...grid, actnum: new Uint8Array(grid.dims[0] * grid.dims[1] * grid.dims[2]).fill(1) }; const ix = (i, j, k) => ((k - 1) * 8 + (j - 1)) * 10 + (i - 1);
  g.actnum[ix(4, 5, 3)] = 0; for (let k = 1; k <= 5; k++) g.actnum[ix(1, 1, k)] = 0; g.actnum[ix(9, 2, 1)] = 0;
  // range spanning an inactive cell is split into active runs
  assert.deepStrictEqual(activeCompletions(g, 'P1', [{ i: 4, j: 5, k1: 1, k2: 5 }]).map((c) => [c.k1, c.k2]), [[1, 2], [4, 5]]);
  // trailing inactive cell trimmed
  assert.deepStrictEqual(activeCompletions(g, 'I1', [{ i: 9, j: 2, k1: 1, k2: 5 }]).map((c) => [c.k1, c.k2]), [[2, 5]]);
  // a completion with no active cell is refused (Flow 2026.10 would drop it silently); out-of-grid is refused too
  assert.throws(() => activeCompletions(g, 'X', [{ i: 1, j: 1, k1: 1, k2: 5 }]), /entirely in inactive/); assert.throws(() => activeCompletions(g, 'X', [{ i: 11, j: 1, k1: 1, k2: 1 }]), /outside the grid/);
  const s2 = { ...sim, grid: g, eq: { ...sim.eq, goc: null }, wells: [{ ...sim.wells[0], completions: [{ i: 4, j: 5, k1: 1, k2: 5 }] }, sim.wells[1]], events: [] }; const d2 = buildDeck(s2);
  assert.ok(d2.includes("'P1' 4 5 1 2 OPEN") && d2.includes("'P1' 4 5 4 5 OPEN") && !d2.includes("'P1' 4 5 1 5"), 'ranges split'); assert.ok(d2.includes('WELLDIMS\n 2 4 1 2 /'), 'WELLDIMS item 2 = max active connections per well');
  const act = Array.from(g.actnum); assert.deepStrictEqual(checkDeck(d2, { dims: g.dims, actnum: g.actnum }).errors, []);
  assert.ok(checkDeck(d2.replace("'P1' 4 5 4 5", "'P1' 4 5 3 5"), { dims: g.dims, actnum: g.actnum }).errors.some((e) => /inactive/.test(e)), 'checker flags a COMPDAT cell with ACTNUM 0');
  assert.ok(buildDeck({ ...s2, grid: { ...g, actnum: g.actnum.map((v, n) => (n < 400 && Math.floor(n / 80) === 0 ? 0 : v)) } }).includes('2000 200 2045 0 2010'), 'no gas cap: GOC defaults to the top of the ACTIVE cells (layer 1 inactive, so 2010)');
  console.log('actnum deck tests passed'); } }
// ---- multi-date schedule: several events on one date share one DATES record; shut/open/control order preserved ----
{ const ev = [{ date: '2028-01-01', action: 'control', well: 'P1', mode: 'ORAT', value: 300, bhpMin: 120 }, { date: '2028-01-01', action: 'shut', well: 'I1' }, { date: '2028-06-01', action: 'open', well: 'I1' }, { date: '2029-01-01', action: 'shut', well: 'P1' }];
  const d = buildDeck({ ...sim, events: ev }); assert.strictEqual((d.match(/^DATES$/gm) || []).length, 4, 'start-after dates: 2028-01-01, 2028-06-01, 2029-01-01, end 2030-01-01'); assert.ok(d.indexOf('WELOPEN\n \'I1\' SHUT') > d.indexOf('1 JAN 2028') && d.indexOf("'I1' OPEN") > d.indexOf('1 JUN 2028'));
  assert.deepStrictEqual(checkDeck(d, { dims: grid.dims, zRange: [2000, 2050] }).errors, []);
  assert.throws(() => buildDeck({ ...sim, events: [{ date: '2028-06-01', action: 'shut', well: 'I1' }, { date: '2028-01-01', action: 'shut', well: 'P1' }].reverse().concat([{ date: '2027-01-01', action: 'shut', well: 'P1' }]) }), /must be after/, 'event on the start date is refused');
  console.log('schedule deck tests passed'); }
// ---- faulted + ACTNUM grid: deck builds and passes the structural checker; NNC prediction is stable (155 pairs; OPM 2026.10 reported the same 155, see docs/opm-verification.md) ----
{ const { faceConnections, buildCornerPointGrid } = await import('../src/gridding.js'); const surf = (z) => ({ origin: [0, 0], dx: 1200, dy: 800, nx: 2, ny: 2, z: new Float32Array(z) });
  const g = buildCornerPointGrid({ origin: [0, 0], ni: 12, nj: 8, nk: 6, dx: 100, dy: 100, top: surf([2000, 2000, 2040, 2040]), base: surf([2060, 2060, 2100, 2100]), faults: [{ axis: 'i', index: 6, throw: 25 }, { axis: 'j', index: 4, throw: 15 }] });
  const ix = (i, j, k) => (k * 8 + j) * 12 + i; for (let k = 0; k < 6; k++) g.actnum[ix(0, 0, k)] = 0; for (const [i, j, k] of [[5, 2, 2], [6, 2, 3], [6, 6, 1], [5, 6, 4], [2, 3, 0], [8, 3, 5], [9, 4, 2]]) g.actnum[ix(i, j, k)] = 0;
  assert.strictEqual(faceConnections(g).nnc.length, 155); const s3 = { ...sim, grid: g, eq: { datum: 2000, pDatum: 200, owc: 2085, goc: null }, wells: [{ ...sim.wells[0], i: 10, j: 6, completions: [{ i: 10, j: 6, k1: 1, k2: 6 }] }, { ...sim.wells[1], i: 3, j: 2, completions: [{ i: 3, j: 2, k1: 1, k2: 6 }] }], events: [] };
  const d3 = buildDeck(s3); assert.deepStrictEqual(checkDeck(d3, { dims: g.dims, actnum: g.actnum }).errors, []); assert.ok(/Zeuglodon Modeler/.test(d3) && !/ResModel/.test(d3)); console.log('faulted deck tests passed'); }
{ // round 4: every faulted variant builds a deck; NNC counts pinned to what OPM 2026.10 reported (external check: tools/opm-verify.sh).
  const { execFileSync } = await import('node:child_process'); const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-'));
  for (const v of ['base', 'jfault', 'dip', 'listric', 'pinch']) { const d = path.join(root, v); execFileSync('node', ['tools/make-faulted-deck.mjs', d, v], { stdio: 'pipe' });
    const deck = fs.readFileSync(d + '/FAULTED.DATA', 'utf8'); assert.ok(/COMPDAT/.test(deck) && /Zeuglodon Modeler/.test(deck) && !/ResModel/.test(deck), v); assert.ok(fs.existsSync(d + '/GRID.GRDECL') && fs.existsSync(d + '/nnc-expected.json'), v); }
  for (const [v, n] of Object.entries({ base: 155, jfault: 57, dip: 155, listric: 39, pinch: 39 })) assert.strictEqual(JSON.parse(fs.readFileSync(root + '/' + v + '/nnc-expected.json', 'utf8')).nnc.length, n, v);
  console.log('faulted variant deck tests passed'); }
