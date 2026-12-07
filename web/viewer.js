// 3D corner-point grid viewer: painter's-algorithm canvas drawing plus mouse/keyboard camera.
import { cellCorners } from '../src/geoproj.js';
import { $, esc } from './util.js';
import { col } from './colormap.js';
import { S } from './state.js';

const FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]; // corner indices

function gridBounds(grid, c) {
  const [ni, nj, nk] = grid.dims;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    cellCorners(grid, i, j, k, c);
    for (let q = 0; q < 8; q++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], c[q * 3 + a]); mx[a] = Math.max(mx[a], c[q * 3 + a]); }
  }
  return { mn, mx };
}

function valueRange(prop, nk) {
  if (!prop) return [0, Math.max(1, nk - 1)];
  let vmin = Infinity, vmax = -Infinity;
  for (const v of prop.data) { if (!Number.isFinite(v)) continue; if (v < vmin) vmin = v; if (v > vmax) vmax = v; }
  if (!Number.isFinite(vmin) || vmin === vmax) { vmin = 0; vmax = 1; }
  return [vmin, vmax];
}

function drawLegend(prop, vmin, vmax, nk) {
  const row = (t, label) => `<div><span style="display:inline-block;width:24px;height:12px;background:rgb(${col(t)});border:1px solid #000"></span> ${label}</div>`;
  const rows = [];
  if (prop) {
    for (let q = 0; q <= 4; q++) { const t = q / 4; rows.push(row(t, (vmin + t * (vmax - vmin)).toPrecision(4))); }
  } else {
    // layer index: label real layers only, each swatch uses that layer's own color (all layers up to 8, else 5 spread over the range)
    const last = Math.max(1, nk - 1);
    const ks = nk <= 8 ? [...Array(nk).keys()] : [0, 1, 2, 3, 4].map((q) => Math.round(q * (nk - 1) / 4));
    for (const k of ks) rows.push(row(k / last, k));
  }
  $('legend').innerHTML = `<b>${prop ? esc(prop.name) + (prop.unit ? ' [' + esc(prop.unit) + ']' : '') : 'Layer index (0 = top)'}</b>` + rows.reverse().join('');
}

export function draw() {
  const { grid, prop, view } = S;
  const cv = $('cv'), dpr = devicePixelRatio || 1;
  cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
  $('legend').innerHTML = '';
  if (!grid) { g.fillStyle = '#555'; g.fillText('Load or build a project containing a corner-point grid.', 20, 30); return; }

  const [ni, nj, nk] = grid.dims, ve = $('vert').checked ? 5 : 1, layer = +$('layer').value;
  const c = new Float64Array(24);
  const { mn, mx } = gridBounds(grid, c);
  const ctr = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const span = Math.max(mx[0] - mn[0], mx[1] - mn[1], (mx[2] - mn[2]) * ve, 1e-9);
  const cx = Math.cos(view.rx), sx = Math.sin(view.rx), cz = Math.cos(view.rz), sz = Math.sin(view.rz);
  const W = cv.clientWidth, H = cv.clientHeight, sc = 0.6 * Math.min(W, H) / span * view.zoom;
  // world -> screen [x, y, depth]
  const proj = (x, y, z) => {
    x -= ctr[0]; y -= ctr[1]; z = (z - ctr[2]) * ve;
    const x1 = x * cz - y * sz, y1 = x * sz + y * cz;
    const y2 = y1 * cx - (-z) * sx, d = y1 * sx + (-z) * cx;
    return [W / 2 + x1 * sc, H / 2 - y2 * sc, d];
  };

  const [vmin, vmax] = valueRange(prop, nk);
  const polys = [];
  for (let k = 0; k < nk; k++) {
    if (layer && k !== layer - 1) continue;
    for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
      const idx = (k * nj + j) * ni + i;
      if (grid.actnum && !grid.actnum[idx]) continue;
      cellCorners(grid, i, j, k, c);
      const pts = [];
      for (let q = 0; q < 8; q++) pts.push(proj(c[q * 3], c[q * 3 + 1], c[q * 3 + 2]));
      const v = prop ? prop.data[idx] : k;
      const rgb = Number.isFinite(v) ? col((v - vmin) / (vmax - vmin)) : [180, 180, 180];
      for (const f of FACES) { const p = f.map((q) => pts[q]); polys.push({ p, d: (p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4, rgb }); }
    }
  }
  polys.sort((a, b) => a.d - b.d);

  g.lineJoin = 'round';
  for (const { p, rgb } of polys) {
    g.beginPath(); g.moveTo(p[0][0], p[0][1]);
    for (let q = 1; q < 4; q++) g.lineTo(p[q][0], p[q][1]);
    g.closePath(); g.fillStyle = `rgb(${rgb})`; g.fill();
    if ($('edges').checked) { g.strokeStyle = '#000a'; g.lineWidth = 0.7; g.stroke(); }
  }
  // axes
  const o = proj(mn[0], mn[1], mx[2]);
  for (const [lab, x, y, z] of [['X (east)', mx[0], mn[1], mx[2]], ['Y (north)', mn[0], mx[1], mx[2]], ['Z (depth)', mn[0], mn[1], mn[2]]]) {
    const e = proj(x, y, z);
    g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(o[0], o[1]); g.lineTo(e[0], e[1]); g.stroke();
    // push the label outward along the axis so it sits beyond the grid, with a white halo for contrast
    const dx = e[0] - o[0], dy = e[1] - o[1], len = Math.hypot(dx, dy) || 1;
    const isZ = lab.startsWith('Z'); // the Z axis end lies on the grid, so its label goes at the bottom end, below the model
    const lx = isZ ? o[0] : e[0] + (dx / len) * 6, ly = isZ ? o[1] + 6 : e[1] + (dy / len) * 6;
    g.font = '12px system-ui'; g.textAlign = isZ ? 'center' : dx < 0 ? 'right' : 'left'; g.textBaseline = isZ || dy >= 0 ? 'top' : 'bottom';
    g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(lab, lx, ly);
    g.fillStyle = '#000'; g.fillText(lab, lx, ly);
  }
  drawLegend(prop, vmin, vmax, nk);
}

// Camera controls: drag to rotate, wheel to zoom, arrow keys and +/- from the keyboard.
export function initViewer() {
  const cv = $('cv'), view = S.view; let drag = null;
  for (const id of ['edges', 'vert']) $(id).onchange = draw;
  $('layer').oninput = () => { $('layerv').textContent = +$('layer').value ? 'layer ' + $('layer').value : 'all'; draw(); };
  cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = (e) => {
    if (!drag) return;
    view.rz += (e.clientX - drag[0]) * 0.01;
    view.rx = Math.max(-1.55, Math.min(0, view.rx + (e.clientY - drag[1]) * 0.01));
    drag = [e.clientX, e.clientY]; draw();
  };
  cv.onpointerup = () => { drag = null; };
  cv.onwheel = (e) => { e.preventDefault(); view.zoom *= e.deltaY < 0 ? 1.1 : 1 / 1.1; draw(); };
  cv.onkeydown = (e) => {
    const k = e.key;
    if (k === 'ArrowLeft') view.rz -= 0.1;
    else if (k === 'ArrowRight') view.rz += 0.1;
    else if (k === 'ArrowUp') view.rx = Math.max(-1.55, view.rx - 0.1);
    else if (k === 'ArrowDown') view.rx = Math.min(0, view.rx + 0.1);
    else if (k === '+' || k === '=') view.zoom *= 1.1;
    else if (k === '-') view.zoom /= 1.1;
    else return;
    e.preventDefault(); draw();
  };
  addEventListener('resize', draw);
}
