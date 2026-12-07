// Wells panel: import LAS, compute the path from a survey, block a log curve onto the grid.
import * as WF from '../src/workflows.js';
import { $, esc, num, say } from './util.js';
import { S, ensureProject } from './state.js';
import { renderProject, addPropItem } from './project-ui.js';

function wellCurveOptions(w) {
  $('w-curve').innerHTML = w.las.curves.map((c, i) => i ? `<option value="${i}">${esc(c.mnemonic)}${c.unit ? ' (' + esc(c.unit) + ')' : ''}</option>` : '').join('');
}
function refreshWellInfo() {
  const w = S.wells.get($('w-sel').value);
  $('w-info').textContent = w ? `${w.las.data[0].length} samples, ${w.las.curves.length} curves${w.path ? ', path computed' : ''}` : 'no well';
  if (w) wellCurveOptions(w);
}

export function initWellsPanel() {
  $('w-las').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const text = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
    try {
      const { id, entry } = WF.importLas(ensureProject(), text, f.name);
      S.wells.set(id, entry);
      renderProject(); $('w-sel').value = id; refreshWellInfo();
    } catch (err) { $('w-info').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  };
  $('w-sel').onchange = () => {
    const id = $('w-sel').value;
    if (id && !S.wells.has(id)) { // well from a loaded project: parse its stored LAS
      try { S.wells.set(id, WF.wellFromProjectItem(S.project, id)); } catch (e) { $('w-info').innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
    }
    refreshWellInfo();
  };
  $('w-path').onclick = () => {
    say('w-pathmsg', '');
    const w = S.wells.get($('w-sel').value);
    try {
      w.path = WF.computeWellPath(w, S.grid, $('w-survey').value, num('w-x'), num('w-y'), num('w-z'));
      const p = w.path, last = p.md.length - 1;
      say('w-pathmsg', ` path: ${p.md.length} stations, TD ${p.md[last].toFixed(1)} MD / ${p.z[last].toFixed(1)} TVD at (${p.x[last].toFixed(1)}, ${p.y[last].toFixed(1)})`, 'ok');
    } catch (e) { say('w-pathmsg', ' ' + e.message, 'err'); }
  };
  $('w-block').onclick = () => {
    say('w-blockmsg', '');
    const w = S.wells.get($('w-sel').value);
    try {
      const r = WF.blockWellCurve(w, S.grid, +$('w-curve').value, $('w-method').value);
      addPropItem(r.name, S.grid.id, r.data, r.unit);
      say('w-blockmsg', ` ${r.count} cells blocked -> "${r.name}"`, 'ok');
    } catch (e) { say('w-blockmsg', ' ' + e.message, 'err'); }
  };
}
