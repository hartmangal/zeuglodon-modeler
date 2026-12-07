// Panels that create model data: build a corner-point grid, run sequential Gaussian simulation.
import * as WF from '../src/workflows.js';
import { $, num, int, say } from './util.js';
import { S } from './state.js';
import { addGridItem, addPropItem } from './project-ui.js';

export function initGridPanels() {
  // ---- build grid ----
  $('b-go').onclick = () => {
    say('b-msg', '');
    try {
      const t0 = performance.now();
      const { grid, name } = WF.buildGridFromParams({ ni: int('b-ni'), nj: int('b-nj'), nk: int('b-nk'), dx: num('b-dx'), dy: num('b-dy'), top: num('b-top'), base: num('b-base'), faults: $('b-faults').value });
      addGridItem(name, grid);
      say('b-msg', ` built in ${(performance.now() - t0).toFixed(0)} ms`, 'ok');
    } catch (e) { say('b-msg', ' ' + e.message, 'err'); }
  };

  // ---- SGS property ----
  $('g-go').onclick = () => {
    say('g-msg', '');
    try {
      const grid = S.grid;
      const model = { type: $('g-type').value, sill: num('g-sill'), nugget: num('g-nug'), ranges: [num('g-rx'), num('g-ry'), num('g-rz')], azimuth: num('g-az') };
      const r = WF.runSgs(S.project, grid, { conditionId: $('g-cond').value, refText: $('g-ref').value, model, seed: int('g-seed') });
      const name = $('g-name').value.trim() || 'SGS property';
      addPropItem(name, grid.id, r.data, 'fraction');
      say('g-msg', ` ${grid.dims[0] * grid.dims[1] * grid.dims[2]} cells${r.hardCount ? `, conditioned on ${r.hardCount} cells` : ''} in ${(r.ms / 1000).toFixed(2)} s -> "${name}"`, 'ok');
    } catch (e) { say('g-msg', ' ' + e.message, 'err'); }
  };
}
