// Volumetrics panel: in-place volumes and Monte Carlo STOIIP.
import * as WF from '../src/workflows.js';
import { loadProperty, gridStats } from '../src/geoproj.js';
import { $, esc, num, int } from './util.js';
import { S } from './state.js';

// A value from a property dropdown when one is chosen, otherwise from a constant field.
const propOrConst = (selId, constId) => { const id = $(selId).value; return id ? loadProperty(S.project, id).data : num(constId); };
const volBase = () => ({ contact: num('v-owc'), fvf: num('v-bo'), sw: propOrConst('v-sw', 'v-swc'), poro: propOrConst('v-poro', 'v-poroc'), ntg: num('v-ntg') });

// Warn when the contact depth is above the whole grid (z is depth, positive down): every cell is then below it and volumes are zero.
const contactHint = () => {
  const c = num('v-owc'), { zMin, zMax } = gridStats(S.grid);
  return c < zMin ? `\nNOTE: contact depth ${c} is above the grid top (z ${zMin.toFixed(1)} to ${zMax.toFixed(1)}), so no cell is above the contact and volumes are zero. Set the contact inside the grid z range.` : '';
};

export function initVolumesPanel() {
  $('v-go').onclick = () => {
    try {
      const r = WF.runInPlace(S.grid, volBase());
      $('v-out').textContent = `GRV above contact ${r.grv.toExponential(4)} m3\npore volume ${r.pv.toExponential(4)} m3\nHCPV ${r.hcpv.toExponential(4)} m3\nSTOIIP ${r.inPlaceSm3.toExponential(4)} Sm3 = ${r.inPlaceMMstb.toFixed(3)} MMstb\n(${r.ms.toFixed(0)} ms)` + contactHint();
    } catch (e) { $('v-out').innerHTML = `<span class="err">${esc(e.message)}</span>`; }
  };
  $('v-mc').onclick = () => {
    try {
      const r = WF.runMonteCarlo(S.grid, volBase(), $('v-dists').value, int('v-n'), int('v-seed'));
      const mm = r.mmstb; // million stock tank barrels, computed by the engine
      $('v-out').textContent = `Monte Carlo STOIIP, ${r.n} realizations, seed ${r.seed} (${(r.ms / 1000).toFixed(1)} s)\nP90 ${r.P90.toExponential(4)} | P50 ${r.P50.toExponential(4)} | P10 ${r.P10.toExponential(4)} Sm3\nmean ${r.mean.toExponential(4)}  sd ${r.sd.toExponential(4)}\nmin ${r.min.toExponential(4)}  max ${r.max.toExponential(4)}\nP90/P50/P10 in MMstb: ${mm.P90.toFixed(3)} / ${mm.P50.toFixed(3)} / ${mm.P10.toFixed(3)}\n(exceedance convention: P90 is the value exceeded with 90% probability)` + contactHint();
    } catch (e) { $('v-out').innerHTML = `<span class="err">${esc(e.message)}</span>`; }
  };
}
