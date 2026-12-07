import assert from 'node:assert';
import * as WF from '../src/workflows.js';
import { loadProperty, loadGrid, readProject, writeZip } from '../src/geoproj.js';
// DOM-free workflow layer: build, property add, SGS, volumetrics, fluid tables, deck.
const p = WF.newProject('t');
const { grid, name } = WF.buildGridFromParams({ ni: 8, nj: 8, nk: 4, dx: 50, dy: 50, top: 1000, base: 1100, faults: '[{"axis":"i","index":4,"throw":10}]' });
assert.ok(/1 fault/.test(name));
assert.throws(() => WF.buildGridFromParams({ ni: 2, nj: 2, nk: 2, dx: 1, dy: 1, top: 5, base: 4 }), /base depth/);
assert.throws(() => WF.buildGridFromParams({ ni: 2, nj: 2, nk: 2, dx: 1, dy: 1, top: 1, base: 4, faults: '{}' }), /JSON array/);
const gid = WF.addGridItem(p, name, grid);
const model = { type: 'spherical', sill: 0.001, nugget: 0, ranges: [100, 100, 20], azimuth: 0 };
assert.throws(() => WF.runSgs(p, grid, { refText: '0.2', model, seed: 1 }), /at least 2/);
const r = WF.runSgs(p, grid, { refText: '0.1 0.2 0.3', model, seed: 3 });
assert.strictEqual(r.data.length, 8 * 8 * 4);
const pid = WF.addPropItem(p, 'PORO', gid, r.data, 'fraction');
assert.ok(loadProperty(p, pid).data.length === 256);
const v = WF.runInPlace(grid, { contact: 1050, fvf: 1.2, sw: 0.3, poro: loadProperty(p, pid).data, ntg: 1 });
assert.ok(v.inPlaceSm3 > 0 && v.ms >= 0);
const mc = WF.runMonteCarlo(grid, { contact: 1050, fvf: 1.2, sw: 0.3, poro: 0.2, ntg: 1 }, '{"contact":{"type":"uniform","min":1030,"max":1070}}', 40, 5);
assert.ok(mc.P90 < mc.P50 && mc.P50 < mc.P10);
assert.ok(Math.abs(mc.mmstb.P50 - mc.P50 * 6.28981 / 1e6) < 1e-12 && mc.mmstb.P90 < mc.mmstb.P10 && mc.mmstb.mean > 0);
assert.throws(() => WF.runInPlace(null, {}), /select a grid/);
const ft = WF.buildFluidTables({ fluid: { api: 35, gasGravity: 0.7, tempF: 180, rsi: 600 }, pMax: 5000, swof: { swc: 0.2, sorw: 0.2, krwe: 0.4, kroe: 0.9, nw: 2, no: 2, pe: 0.1, lambda: 2 }, sgof: { swc: 0.2, sorg: 0.15, sgc: 0.05, krge: 0.8, kroge: 0.9, ng: 2, nog: 2 } });
assert.ok(ft.swofRows > 3);
assert.throws(() => WF.buildDeckPackage(grid, null, {}), /fluid and relperm/);
assert.throws(() => WF.buildDeckPackage(grid, ft.pvt, { wells: [{ name: 'A', type: 'PROD', i: 99, j: 1, k1: 1, k2: 2, rate: 10 }] }), /outside the grid/);
const wells = [{ name: 'P1', type: 'PROD', i: 2, j: 2, k1: 1, k2: 4, rate: 100 }, { name: 'I1', type: 'INJ', i: 7, j: 7, k1: 1, k2: 4, rate: 100 }];
const d = WF.buildDeckPackage(grid, ft.pvt, { title: 'T', start: '2030-01-01', end: '2031-01-01', wells, permx: new Float32Array(256).fill(100), kvkh: 0.1, datum: 1000, pDatum: 200, owc: 1080, goc: 0, pref: 200, cr: 4e-5 });
assert.ok(d.deckText.includes('COMPDAT') && d.grdecl.includes('COORD') && Array.isArray(d.check.errors));
const surv = WF.parseSurvey('0 0 0\n100 0 0'); assert.strictEqual(surv.length, 2);
assert.throws(() => WF.parseSurvey('1 2'), /md,inc,azi/);
console.log('all workflows tests passed');

// reference case shown in the real-browser run: 12x10x5 grid, one i-fault (throw 15), 50 m cells, top 1000, base 1100, contact 1050, poro 0.2, sw 0.3, ntg 1, Bo 1.2
{
  const g2 = WF.buildGridFromParams({ ni: 12, nj: 10, nk: 5, dx: 50, dy: 50, top: 1000, base: 1100, faults: '[{"axis":"i","index":6,"throw":15}]' }).grid;
  const r = WF.runInPlace(g2, { contact: 1050, fvf: 1.2, sw: 0.3, poro: 0.2, ntg: 1 });
  assert.strictEqual(r.inPlaceMMstb.toFixed(3), '9.356');
  assert.ok(Math.abs(r.inPlaceMMstb - r.inPlaceSm3 * 6.28981 / 1e6) < 1e-12);
  const m = WF.runMonteCarlo(g2, { contact: 1050, fvf: 1.2, sw: 0.3, poro: 0.2, ntg: 1 }, { fvf: { type: 'fixed', value: 1.2 } }, 5, 1);
  assert.strictEqual(m.mmstb.P50.toFixed(3), '9.356'); // all realizations identical when nothing varies
  assert.ok(typeof WF.VISCOSITY_NOTE === 'string' && WF.VISCOSITY_NOTE.length > 10);
  console.log('reference case 9.356 MMstb ok');
}

// Independent unit check (not the engine constant): 1 US oil barrel = 42 US gallons, 1 US gallon = 3.785411784 L exactly
// (NIST SP 811 / 21 CFR 101.9), so 1 bbl = 0.158987294928 m3. Box 1000 x 1000 x 100 m fully below the contact (contact 1100, base 1100),
// poro 0.2, sw 0.3, ntg 1, Bo 1.0: HCPV = 1e8 * 0.2 * 0.7 = 1.4e7 m3, so STOIIP = 1.4e7 / 0.158987294928 / 1e6 MMstb (about 88.057).
{
  const box = WF.buildGridFromParams({ ni: 10, nj: 10, nk: 10, dx: 100, dy: 100, top: 1000, base: 1100 }).grid;
  const expected = 1.4e7 / (42 * 3.785411784e-3) / 1e6;
  const base = { contact: 1100, fvf: 1.0, sw: 0.3, poro: 0.2, ntg: 1 };
  const r = WF.runInPlace(box, base);
  assert.ok(Math.abs(r.hcpv - 1.4e7) < 1.4e7 * 1e-6, `hcpv ${r.hcpv}`);
  assert.ok(Math.abs(r.inPlaceMMstb - expected) / expected < 1e-6, `${r.inPlaceMMstb} vs ${expected}`);
  const m = WF.runMonteCarlo(box, base, { fvf: { type: 'fixed', value: 1.0 } }, 3, 1);
  assert.ok(Math.abs(m.mmstb.P50 - expected) / expected < 1e-6 && Math.abs(m.mmstb.mean - expected) / expected < 1e-6);
  console.log('independent unit check ok: ' + expected.toFixed(4) + ' MMstb');
}
