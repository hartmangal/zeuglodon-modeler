// Fluid/relperm tables and Eclipse-style deck export.
import * as WF from '../src/workflows.js';
import { loadProperty } from '../src/geoproj.js';
import { $, esc, num, say, dl } from './util.js';
import { S } from './state.js';

let deckText = null, deckGrdecl = null; // last successfully built deck, offered for download

function initFluid() {
  $('f-go').onclick = () => {
    say('f-msg', '');
    try {
      const r = WF.buildFluidTables({ fluid: { api: num('f-api'), gasGravity: num('f-gg'), tempF: num('f-t'), rsi: num('f-rs') }, pMax: num('f-pmax'),
        swof: { swc: num('f-swc'), sorw: num('f-sorw'), krwe: num('f-krwe'), kroe: num('f-kroe'), nw: num('f-nw'), no: num('f-no'), pe: num('f-pe'), lambda: num('f-lam') },
        sgof: { swc: num('f-swc'), sorg: num('f-sorg'), sgc: num('f-sgc'), krge: num('f-krge'), kroge: num('f-kroge'), ng: num('f-ng'), nog: num('f-nog') } });
      const m = r.metric, raw = r.raw; S.pvt = r.pvt;
      const pb = raw.pbInitial;
      $('f-out').textContent = `bubble point ${pb.toFixed(0)} psia = ${(pb * 0.0689476).toFixed(1)} bar\nPVTO: ${m.pvto.length} Rs nodes, PVDG: ${m.pvdg.length} rows, SWOF/SGOF: ${r.swofRows} rows each\ndensities (kg/m3): oil ${m.density.oil.toFixed(1)}, water ${m.density.water.toFixed(1)}, gas ${m.density.gas.toFixed(2)}\nBo at bubble point ${m.pvto[m.pvto.length - 1].bo.toFixed(3)}`;
      say('f-msg', ' tables ready for deck export', 'ok');
      if (raw.warnings.length) $('f-out').textContent += '\nwarnings: ' + raw.warnings.join('; ');
      $('f-out').textContent += '\nNOTE: ' + WF.VISCOSITY_NOTE;
    } catch (e) { S.pvt = null; say('f-msg', ' ' + e.message, 'err'); $('f-out').textContent = ''; }
  };
}

function initDeck() {
  $('d-go').onclick = () => {
    say('d-msg', ''); deckText = deckGrdecl = null; $('d-dldata').disabled = $('d-dlgrid').disabled = true;
    try {
      const { grid } = S;
      if (!grid) throw new Error('select a grid first');
      if (!S.pvt) throw new Error('compute the fluid and relperm tables first (panel above)');
      const wells = JSON.parse($('d-wells').value);
      const n = grid.dims[0] * grid.dims[1] * grid.dims[2], permSel = $('d-perm').value;
      const permx = permSel ? loadProperty(S.project, permSel).data : new Float32Array(n).fill(num('d-permc'));
      const r = WF.buildDeckPackage(grid, S.pvt, { title: $('d-title').value, start: $('d-start').value.trim(), end: $('d-end').value.trim(), wells, permx, kvkh: num('d-kvkh'), datum: num('d-datum'), pDatum: num('d-p'), owc: num('d-owc'), goc: num('d-goc'), pref: num('d-pref'), cr: num('d-cr') });
      deckText = r.deckText; deckGrdecl = r.grdecl; const check = r.check;
      $('d-out').innerHTML = (check.errors.length ? check.errors.map((e) => `<span class="err">ERROR ${esc(e)}</span>`).join('\n') : '<span class="ok">structural check: no errors (our own checker, not an Eclipse parser)</span>')
        + (check.warnings.length ? '\n' + check.warnings.map((w) => `<span class="warn">WARN ${esc(w)}</span>`).join('\n') : '');
      if (!check.errors.length) { $('d-dldata').disabled = $('d-dlgrid').disabled = false; say('d-msg', ` deck built (${deckText.split('\n').length} lines)`, 'ok'); }
    } catch (e) {
      // the default wells JSON is sized for the demo grid; point first-time users at the fix
      const hint = /outside the grid/i.test(e.message) && S.grid ? ` (grid is ${S.grid.dims.join(' x ')} cells: well i, j, k1 and k2 must fit inside it, edit the wells JSON above)` : '';
      say('d-msg', ' ' + e.message + hint, 'err'); $('d-out').textContent = '';
    }
  };
  $('d-dldata').onclick = () => deckText && dl(($('d-title').value.trim().replace(/[^\w-]+/g, '_') || 'CASE') + '.DATA', deckText);
  $('d-dlgrid').onclick = () => deckGrdecl && dl('GRID.GRDECL', deckGrdecl);
}

export function initSimulationPanels() { initFluid(); initDeck(); }
