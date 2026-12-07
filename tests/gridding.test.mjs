import assert from 'node:assert';
import { buildCornerPointGrid, faceConnections, writeGRDECL, readGRDECL, sampleSurface } from '../src/gridding.js';
import { gridStats } from '../src/geoproj.js';
const flat = (z) => ({ origin: [0, 0], dx: 1000, dy: 1000, nx: 2, ny: 2, z: new Float32Array([z, z, z, z]) });
const base = { origin: [0, 0], ni: 6, nj: 5, nk: 8, dx: 10, dy: 10, top: flat(1000), base: flat(1080) }; // dz = 10
// surface sampling: bilinear exact for a plane
const plane = { origin: [0, 0], dx: 10, dy: 10, nx: 3, ny: 3, z: Float32Array.from([0,1,2, 10,11,12, 20,21,22].map((v) => 100 + v)) };
assert.ok(Math.abs(sampleSurface(plane, 5, 15) - (100 + 0.5 + 15)) < 1e-4);
// unfaulted: volume and connections
let g = buildCornerPointGrid(base); let s = gridStats(g);
assert.ok(Math.abs(s.volume - 6 * 5 * 10 * 10 * 80) < 1e-3, 'volume ' + s.volume);
let c = faceConnections(g); assert.strictEqual(c.nnc.length, 0);
assert.strictEqual(c.standard, 8 * (5 * 5 + 6 * 4), 'standard connections');
// throw of exactly 2 layers on i fault at index 3: per face nk-2 NNC, 0 standard across the fault
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 20 }] }); c = faceConnections(g);
assert.strictEqual(c.nnc.length, (8 - 2) * 5, 'nnc 2-layer throw: ' + c.nnc.length);
// throw of half a layer: nk standard + (nk-1) NNC per face row
assert.ok(c.nnc.every((n) => n.b[2] - n.a[2] === -2), 'right block shifted down: right cell is 2 layers above the left partner');
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 5 }] }); c = faceConnections(g);
assert.strictEqual(c.nnc.length, 7 * 5, 'half-layer nnc'); 
assert.strictEqual(c.standard, 8 * (5 * 5 + 6 * 4) - 8 * 5 + 8 * 5 , 'standard count unchanged by half-layer throw');
// throw larger than the model: no connection across the fault
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'j', index: 2, throw: 200 }] }); c = faceConnections(g);
// j-faces total = ni*(nj-1)*nk = 6*4*8; fault row (j index 1->2 face) holds ni*nk=48 of them -> 144 remain; i-faces = (ni-1)*nj*nk = 5*5*8 = 200
assert.strictEqual(c.standard, 200 + 6 * 4 * 8 - 6 * 8, 'standard with fully offset fault');
// fault-induced bulk volume is unchanged by throw (cells just move)
assert.ok(Math.abs(gridStats(g).volume - 6 * 5 * 10 * 10 * 80) < 1e-2);
// errors
assert.throws(() => buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 0, throw: 1 }] }), /out of range/);
assert.throws(() => buildCornerPointGrid({ ...base, layering: [0, 0.5, 0.4, 1] }), /layering/);
// non-uniform layering: layer thickness fractions respected
g = buildCornerPointGrid({ ...base, nk: 2, layering: [0, 0.25, 1] }); const st = gridStats(g); assert.ok(Math.abs(st.volume - 6 * 5 * 100 * 80) < 1e-2);
// GRDECL round trip, with faults and a property, plus repeat syntax
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 20 }] });
const poro = Float32Array.from({ length: 6 * 5 * 8 }, (_, i) => 0.1 + (i % 7) / 100);
const txt = writeGRDECL(g, { PORO: poro }); const r = readGRDECL(txt);
assert.deepStrictEqual(r.grid.dims, g.dims); assert.deepStrictEqual(Array.from(r.grid.zcorn), Array.from(g.zcorn)); assert.deepStrictEqual(Array.from(r.grid.coord), Array.from(g.coord));
assert.ok(r.props.PORO.every((v, i) => Math.abs(v - poro[i]) < 1e-6)); assert.deepStrictEqual(Array.from(r.grid.actnum), Array.from(g.actnum));
assert.deepStrictEqual(Array.from(readGRDECL('SPECGRID\n1 1 1 1 F /\nCOORD\n4*0 2*1 4*1 2*1 4*0 2*1 4*1 2*1 /\nZCORN\n4*1 4*2 /\n').grid.zcorn), [1, 1, 1, 1, 2, 2, 2, 2]);
assert.throws(() => readGRDECL('SPECGRID\n2 1 1 1 F /\nCOORD\n1 2 /\nZCORN\n1 /'), /length/);
// ---- dipping and listric faults ----
// corner reader: kk 0=top 1=bottom, ii/jj corner sides
const zat = (g, ci, cj, k, kk, ii, jj) => g.zcorn[((k * 2 + kk) * g.dims[1] * 2 + (cj * 2 + jj)) * g.dims[0] * 2 + (ci * 2 + ii)];
// dipping fault, dipDir +1: cut position moves one column per layer (tan45=1, dz=10, dx=10)
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 50, dip: 45, dipDir: 1 }] });
assert.strictEqual(zat(g, 3, 2, 0, 0, 0, 0), 1050, 'dip: column 3 offset at top');
assert.strictEqual(zat(g, 3, 2, 1, 0, 0, 0), 1010, 'dip: cut has moved past column 3 one layer down');
assert.strictEqual(zat(g, 4, 2, 1, 0, 0, 0), 1060, 'dip: column 4 still offset at k=1');
assert.strictEqual(zat(g, 5, 2, 2, 0, 0, 0), 1070, 'dip: column 5 offset at k=2');
assert.strictEqual(zat(g, 5, 2, 3, 0, 0, 0), 1030, 'dip: cut past the whole grid at k=3, no offset');
// same fault dipping the other way widens the downthrown block with depth
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 50, dip: 45, dipDir: -1 }] });
assert.strictEqual(zat(g, 2, 2, 1, 0, 0, 0), 1060, 'dipDir -1: column 2 offset at k=1');
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 50, dip: 45, dipDir: 1 }] });
assert.strictEqual(zat(g, 2, 2, 1, 0, 0, 0), 1010, 'dipDir +1: column 2 not offset at k=1');
// listric: throw decays linearly to 0 at detachment depth 1060 (z0 defaults to top trace = 1000)
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 40, listric: { detach: 1060 } }] });
assert.strictEqual(zat(g, 3, 2, 0, 0, 0, 0), 1040, 'listric: full throw at top');
assert.strictEqual(zat(g, 3, 2, 3, 0, 0, 0), 1050, 'listric: half throw halfway down');
assert.strictEqual(zat(g, 3, 2, 6, 0, 0, 0), 1060, 'listric: no throw at detachment');
assert.strictEqual(zat(g, 2, 2, 0, 0, 0, 0), 1000, 'listric: upthrown side unmoved');
// listric with p=2: quarter throw halfway down
g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 40, listric: { detach: 1060, p: 2 } }] });
assert.strictEqual(zat(g, 3, 2, 3, 0, 0, 0), 1040, 'listric p=2');
// errors
assert.throws(() => buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 1, dip: 90 }] }), /dip must be/);
assert.throws(() => buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 1, dipDir: 2 }] }), /dipDir/);
assert.throws(() => buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 1, listric: {} }] }), /detach/);
console.log('all gridding tests passed');

// ---- streaming GRDECL (added with the F3 big-grid work) ----
{
  const { writeGRDECLChunks, createGRDECLReader } = await import('../src/gridding.js');
  const g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 5.5 }] }); const poro = Float32Array.from({ length: 6 * 5 * 8 }, (_, i) => 0.1 + (i % 7) * 0.013);
  const whole = writeGRDECL(g, { PORO: poro }); const chunks = Array.from(writeGRDECLChunks(g, { PORO: poro }, undefined, 37)).join('');
  const a = readGRDECL(whole), b = readGRDECL(chunks);
  for (const r of [a, b]) { assert.deepStrictEqual(r.grid.dims, g.dims); assert.ok(r.grid.zcorn.every((v, i) => v === Number(g.zcorn[i].toPrecision(9)) || Math.abs(v - g.zcorn[i]) < 1e-3), 'zcorn');
    assert.ok(r.grid.coord.every((v, i) => Math.abs(v - g.coord[i]) < 1e-3)); assert.ok(r.grid.actnum.every((v) => v === 1)); assert.ok(r.props.PORO.every((v, i) => Math.abs(v - poro[i]) < 1e-6)); }
  // arbitrary chunk splits (mid-token, mid-comment) give the same result as one feed
  for (const size of [1, 2, 3, 5, 11, 64, 1000]) { const rd = createGRDECLReader(); for (let i = 0; i < whole.length; i += size) rd.feed(whole.slice(i, i + size)); const r = rd.finish();
    assert.ok(r.grid.zcorn.length === g.zcorn.length && r.grid.zcorn.every((v, i) => v === a.grid.zcorn[i]), 'split ' + size); }
  // repeat counts, comments after values, MAPAXES before SPECGRID, keyword case
  const t = readGRDECL('-- c\nmapaxes\n0 1 0 0 1 0 /\nSPECGRID\n1 1 1 1 F /\nCOORD -- pillars\n0 0 0 0 0 5 1 0 0 1 0 5 0 1 0 0 1 5 1 1 0 1 1 5 /\nZCORN\n4*1 4*2 /\nACTNUM\n1 /\nPORO\n0.25 /\n');
  assert.deepStrictEqual(Array.from(t.grid.zcorn), [1, 1, 1, 1, 2, 2, 2, 2]); assert.strictEqual(t.grid.coord.length, 24); assert.strictEqual(t.props.PORO[0], 0.25);
  assert.throws(() => readGRDECL('ZCORN\n1 /\n'), /SPECGRID missing/); assert.throws(() => readGRDECL('SPECGRID\n1 1 1 1 F /\nCOORD\n1 /\nZCORN\n1 /\n'), /COORD length mismatch/);
  assert.throws(() => readGRDECL('1 2 3'), /unexpected token/);
}

// ---- SEG-Y reader (tools/f3-import.mjs): synthetic files with closed-form content ----
{
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const { openSegy, scanSurvey, readWindow, trackHorizon, pickEvent, fillNaN, ibm2ieee, decodeText, horizonItemIlxl } = await import('../tools/f3-import.mjs');
  assert.strictEqual(ibm2ieee(0x42640000), 100); assert.strictEqual(ibm2ieee(0xc276a000), -118.625); assert.strictEqual(ibm2ieee(0), 0);
  // synthetic survey: 7 inlines (50..56) x 9 xlines (200..208), 40 samples at 2 ms, delay 100 ms, rotated 30 degrees, coordinate scalar -10, step 12.5 m
  const NI = 7, NX = 9, NS = 40, DT = 2000, DELAY = 100, rot = Math.PI / 6, sp = 12.5, X0 = 500000, Y0 = 6000000;
  const evTime = (i, j) => 140 + 3 * i - 2 * j; // ms of a trough reflector, dipping in both directions: sample (t-delay)/dt = 20 + 1.5 i - j  (half sample offsets test the parabola)
  const mkSegy = ({ le = false, fmtCode = 5, ebcdic = true, locs = { inline: 189, xline: 193, x: 181, y: 185 } } = {}) => {
    const tb = fmtCode === 3 ? 2 : fmtCode === 8 ? 1 : 4; const buf = Buffer.alloc(3600 + NI * NX * (240 + NS * tb)); const w16 = (o, v) => (le ? buf.writeUInt16LE(v, o) : buf.writeUInt16BE(v, o)), w16s = (o, v) => (le ? buf.writeInt16LE(v, o) : buf.writeInt16BE(v, o)), w32 = (o, v) => (le ? buf.writeInt32LE(v, o) : buf.writeInt32BE(v, o));
    const txt = 'C 1 SYNTHETIC TEST SURVEY'.padEnd(80); for (let i = 0; i < 3200; i++) buf[i] = ebcdic ? 0x40 : 0x20; for (let i = 0; i < txt.length; i++) buf[i] = ebcdic ? (txt[i] === ' ' ? 0x40 : txt[i] === 'C' ? 0xc3 : txt[i] === '1' ? 0xf1 : 0x40) : txt.charCodeAt(i);
    w16(3216, DT); w16(3220, NS); w16(3224, fmtCode); let p = 3600;
    for (let i = 0; i < NI; i++) for (let j = 0; j < NX; j++) { w32(p + locs.inline - 1, 50 + i); w32(p + locs.xline - 1, 200 + j); const x = X0 + sp * (i * -Math.sin(rot) * 0 + (i * Math.cos(rot + Math.PI / 2)) + j * Math.cos(rot)), y = Y0 + sp * (i * Math.sin(rot + Math.PI / 2) + j * Math.sin(rot));
      w16s(p + 70, -10); w32(p + locs.x - 1, Math.round(x * 10)); w32(p + locs.y - 1, Math.round(y * 10)); w16s(p + 108, DELAY); w16(p + 114, NS);
      for (let s = 0; s < NS; s++) { const t = DELAY + s * 2, d = t - evTime(i, j); const v = -Math.exp(-(d * d) / 18) * 1000; const o = p + 240 + s * tb;
        if (fmtCode === 5) (le ? buf.writeFloatLE(v, o) : buf.writeFloatBE(v, o)); else if (fmtCode === 3) (le ? buf.writeInt16LE(Math.round(v), o) : buf.writeInt16BE(Math.round(v), o)); else if (fmtCode === 2) (le ? buf.writeInt32LE(Math.round(v), o) : buf.writeInt32BE(Math.round(v), o)); else if (fmtCode === 8) buf.writeInt8(Math.round(v / 10), o); }
      p += 240 + NS * tb; }
    return buf; };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'segy-')); let k = 0;
  for (const cfg of [{}, { le: true }, { ebcdic: false }, { fmtCode: 3 }, { fmtCode: 2 }, { locs: { inline: 9, xline: 21, x: 73, y: 77 } }]) {
    const f = path.join(dir, `t${k++}.sgy`); fs.writeFileSync(f, mkSegy(cfg)); const sg = openSegy(f, cfg.locs || {}); const sv = scanSurvey(sg);
    assert.strictEqual(sg.ns, NS); assert.strictEqual(sg.ntr, NI * NX); assert.strictEqual(sg.leftover, 0); assert.strictEqual(sg.littleEndian, !!cfg.le); assert.strictEqual(sg.text.encoding, cfg.ebcdic === false ? 'ascii' : 'ebcdic');
    assert.deepStrictEqual(sv.inlineRange, [50, 56, 1]); assert.deepStrictEqual(sv.xlineRange, [200, 208, 1]); assert.ok(sv.rectangularSorted); assert.strictEqual(sv.delayMs, DELAY);
    assert.ok(Math.abs(sv.inlineSpacing_m - sp) < 0.01 && Math.abs(sv.xlineSpacing_m - sp) < 0.01, 'spacing ' + sv.inlineSpacing_m); assert.ok(sv.affineMaxResidual_m < 0.06, 'affine residual (coordinates rounded to 0.1 m): ' + sv.affineMaxResidual_m);
    assert.ok(Math.abs(sv.xlineVector[0] - sp * Math.cos(rot)) < 0.01 && Math.abs(sv.xlineVector[1] - sp * Math.sin(rot)) < 0.01);
    const w = readWindow(sg, sv, 0, NI, 0, NX); assert.deepStrictEqual(w.dims, [NI, NX, NS]);
    if (!cfg.fmtCode) { // float32: tracker recovers the dipping trough to well under a sample (parabola on a gaussian pulse)
      const r = trackHorizon(w, { startMs: DELAY, stepMs: 2, seed: [3, 4, Math.round((evTime(3, 4) - DELAY) / 2)], mode: 'trough', halfWin: 3 }); assert.strictEqual(r.tracked, NI * NX);
      let me = 0; for (let i = 0; i < NI; i++) for (let j = 0; j < NX; j++) me = Math.max(me, Math.abs(r.z[i * NX + j] - evTime(i, j))); assert.ok(me < 0.25, 'tracked max error ms ' + me); }
    sg.close();
  }
  // sub-window read matches the same traces of the full read
  { const sg = openSegy(path.join(dir, 't0.sgy')), sv = scanSurvey(sg); const full = readWindow(sg, sv, 0, NI, 0, NX), sub = readWindow(sg, sv, 2, 5, 3, 7, 10, 20); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) for (let s = 0; s < 10; s++) assert.strictEqual(sub.data[(i * 4 + j) * 10 + s], full.data[((i + 2) * NX + (j + 3)) * NS + s + 10]); sg.close(); }
  // unsupported format code and truncated file
  { const b = mkSegy(); b.writeUInt16BE(9, 3224); fs.writeFileSync(path.join(dir, 'bad.sgy'), b); assert.throws(() => openSegy(path.join(dir, 'bad.sgy')), /format/); const tr = mkSegy().subarray(0, mkSegy().length - 50); fs.writeFileSync(path.join(dir, 'trunc.sgy'), tr); const sg = openSegy(path.join(dir, 'trunc.sgy')); assert.strictEqual(sg.ntr, NI * NX - 1); assert.ok(sg.leftover > 0); sg.close(); }
  // fillNaN: plane stays a plane in the interior, throws when nothing is valid; item shape
  { const z = Float32Array.from({ length: 25 }, (_, t) => 10 + 2 * ((t / 5) | 0) + (t % 5)); const o = Float32Array.from(z); o[12] = NaN; const f = fillNaN(o, 5, 5); assert.strictEqual(f.filled, 1); assert.ok(Math.abs(o[12] - z[12]) < 1e-5); assert.throws(() => fillNaN(new Float32Array(4).fill(NaN), 2, 2), /no valid/);
    const it = horizonItemIlxl('h', 'n', { inlineRange: [50, 56, 1], xlineRange: [200, 208, 1], origin: [0, 0], inlineVector: [0, 12.5], xlineVector: [12.5, 0] }, [1, 2], [3, 4]); assert.deepStrictEqual(it.surface.ilxl.survey.inlineRange, [51, 53, 1]); assert.deepStrictEqual(it.surface.ilxl.survey.xlineRange, [202, 205, 1]); assert.deepStrictEqual(it.surface.ilxl.survey.origin, [25, 12.5]); }
  fs.rmSync(dir, { recursive: true });
}
console.log('segy + streaming grdecl tests passed');

// ---- F3 structural helpers (tools/f3-structural.mjs): closed-form checks ----
{
  const { medianFilter, faultColumnCandidate, stepAcross } = await import('../tools/f3-structural.mjs');
  const ni = 30, nj = 60, f = 31, J = 7.5; // plane dipping 0.3 ms per column, step J across column f
  const z = Float32Array.from({ length: ni * nj }, (_, t) => 1000 + 0.3 * (t % nj) + 0.1 * ((t / nj) | 0) + ((t % nj) >= f ? J : 0));
  const st = stepAcross(z, ni, nj, f, 0, ni); assert.ok(Math.abs(st.step - J) < 0.3 * 4 - 0.3 * 4 + 1.5, 'step ' + st.step); // 4-col means across the cut carry 0.3*4 of regional dip, removed by the regional term
  assert.ok(Math.abs(st.step - (J + 0.3 * 0)) < 1.3, 'step estimate within 1.3 ms of the true throw, got ' + st.step);
  // flat surface with a spike: median filter removes isolated outliers and keeps a plane exactly
  const pl = Float32Array.from({ length: 15 * 15 }, (_, t) => 5 + 2 * (t % 15) + 3 * ((t / 15) | 0)); const sp = Float32Array.from(pl); sp[7 * 15 + 7] += 500; const mf = medianFilter(sp, 15, 15, 2); assert.ok(Math.abs(mf[7 * 15 + 7] - pl[7 * 15 + 7]) <= 3, "spike removed to within one plane step (the spike replaces the centre value, so the median shifts by half a rank)"); assert.ok(medianFilter(pl, 15, 15, 2).every((v, t) => { const i = (t / 15) | 0, j = t % 15; return i < 2 || j < 2 || i > 12 || j > 12 || Math.abs(v - pl[t]) < 1e-4; }));
  // similarity volume with a low-similarity column at 33: candidate found there, and only inside the allowed search window
  const ns = 3, nj2 = 50, ni2 = 10, sim = new Float32Array(ni2 * nj2 * ns).fill(0.9); for (let i = 0; i < ni2; i++) for (let s = 0; s < ns; s++) { sim[(i * nj2 + 33) * ns + s] = 0.3; sim[(i * nj2 + 12) * ns + s] = 0.1; }
  assert.strictEqual(faultColumnCandidate(sim, ni2, nj2, ns, 0, ni2, 20, 42).column, 33); assert.strictEqual(faultColumnCandidate(sim, ni2, nj2, ns, 0, ni2, 8).column, 12);
}
console.log('f3 helper tests passed');

// ---- fault tip (throw grows with depth), added with the interpreted-F3 pass ----
{
  // top 1000, base 1080, 8 layers of 10: tip at 1020, full at 1060, throw 40 -> throw at corner depth z (unshifted) = 40*clamp((z-1020)/40)
  const g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 40, tip: { z: 1020, full: 1060 } }] });
  const zc = (i, k, kk) => g.zcorn[((k * 2 + kk) * base.nj * 2 + 0) * base.ni * 2 + i * 2]; // j=0, left corner of cell column i
  for (let k = 0; k < 8; k++) for (const kk of [0, 1]) { const z = 1000 + 10 * (k + kk), expect = 40 * Math.max(0, Math.min(1, (z - 1020) / 40)); assert.ok(Math.abs(zc(3, k, kk) - (z + expect)) < 1e-3, `tip throw at z=${z}: ${zc(3, k, kk) - z} vs ${expect}`); assert.ok(Math.abs(zc(2, k, kk) - z) < 1e-3, 'upthrown side unmoved'); }
  assert.throws(() => buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 4, tip: { z: 1060, full: 1020 } }] }), /tip needs/);
  assert.throws(() => buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 4, tip: { z: 1, full: 2 }, listric: { detach: 1100 } }] }), /cannot be combined/);
  assert.ok(writeGRDECL(g).startsWith('-- Exported by Zeuglodon Modeler.'), 'GRDECL header names the product');
}
console.log('fault tip tests passed');

// ---- touching pairs and pinch-outs (added after the OPM cross-check by builder C) ----
{
  const { pinchOutActnum, cellCollapsed } = await import('../src/gridding.js');
  // exact face overlap, closed form. Faces on one pair of pillars: A top (0,10) bottom (10,20); B top (5,5) bottom (15,15)
  const { faceOverlap } = await import('../src/gridding.js');
  assert.ok(Math.abs(faceOverlap([0, 0, 10, 10], [5, 5, 15, 15]) - 5) < 1e-12, 'parallel: 5');
  assert.strictEqual(faceOverlap([0, 0, 10, 10], [10, 10, 20, 20]), 0, 'touching: 0');
  assert.strictEqual(faceOverlap([0, 0, 10, 10], [11, 11, 20, 20]), 0, 'disjoint: 0');
  // twisted: A is the band 0..10 at t=0 and 10..20 at t=1 (top 0->10, bottom 10->20); B the fixed band 5..15. overlap(t) = min(bA,15)-max(tA,5): t<0.5: bA-5... integrate exactly
  { const A = [0, 10, 10, 20], B = [5, 5, 15, 15]; const f = (t) => Math.max(0, Math.min(10 + 10 * t, 15) - Math.max(10 * t, 5)); let n = 200000, s = 0; for (let q = 0; q < n; q++) s += f((q + 0.5) / n) / n; assert.ok(Math.abs(faceOverlap(A, B) - s) < 1e-6, 'twisted ' + faceOverlap(A, B) + ' vs ' + s); }
  // faces that only meet in a triangle: A top (0,0) bottom (10,0) (collapses to a point at t=1), B top (5,5) bottom (15,15) -> overlap(t) = max(0, min(10-10t,15) - max(0,5)) = max(0, 5-10t), area 5*0.5*0.5 = 1.25
  assert.ok(Math.abs(faceOverlap([0, 0, 10, 0], [5, 5, 15, 15]) - 1.25) < 1e-12, 'triangle 1.25');
  // a corner-touch on an ordinary fault grid never shows up: default faceConnections of the 2-layer throw grid keeps only overlap > 1e-4
  const g = buildCornerPointGrid({ ...base, faults: [{ axis: 'i', index: 3, throw: 40, listric: { detach: 1080 } }] }); const d = faceConnections(g);
  assert.ok(d.nnc.every((n) => n.overlap > 1e-4)); assert.ok(d.nnc.length > 0);
  // pinch-out: 3 layers (dz 10, 0, 10 in column i=2,j=1: layer 1 collapsed), flat model otherwise
  const flat3 = buildCornerPointGrid({ origin: [0, 0], dx: 10, dy: 10, ni: 4, nj: 3, nk: 3, top: flat(1000), base: flat(1030), layering: [0, 1 / 3, 2 / 3, 1] });
  const [ni3, nj3] = flat3.dims; const zc = (i, j, k, kk) => ((k * 2 + kk) * nj3 * 2 + j) * ni3 * 2 + i; // collapse layer 1 of cell column (2,1): set its bottom corners to its top
  for (const jj of [0, 1]) for (const ii of [0, 1]) { const top = flat3.zcorn[zc(2 * 2 + ii, 1 * 2 + jj, 1, 0)]; flat3.zcorn[zc(2 * 2 + ii, 1 * 2 + jj, 1, 1)] = top; flat3.zcorn[zc(2 * 2 + ii, 1 * 2 + jj, 2, 0)] = top; }
  assert.ok(cellCollapsed(flat3, 2, 1, 1, 0.001) && !cellCollapsed(flat3, 2, 1, 0, 0.001));
  const act = pinchOutActnum(flat3, 0.001); assert.strictEqual(act.reduce((a, b) => a + b, 0), 4 * 3 * 3 - 1, 'exactly one collapsed cell becomes inactive'); assert.strictEqual(act[(1 * 3 + 1) * 4 + 2], 0);
  const noPinch = faceConnections(flat3), withPinch = faceConnections(flat3, 1e-4, { pinchTol: 0.001 });
  assert.strictEqual(noPinch.pinch, undefined); assert.deepStrictEqual(withPinch.pinch, [{ a: [2, 1, 0], b: [2, 1, 2] }], 'one vertical pair across the collapsed layer');
  // the collapsed cell carried zero-area faces only: lateral standard count falls by the 4 neighbours (i-1, i+1, j-1, j+1) only if they had positive overlap with it; zero-thickness faces never count, so the count is unchanged
  assert.strictEqual(withPinch.standard, noPinch.standard); assert.strictEqual(withPinch.nnc.length, noPinch.nnc.length);
  // two collapsed layers in a row give one pair across both; a non-collapsed inactive cell in between breaks the pair
  const flat4 = buildCornerPointGrid({ origin: [0, 0], dx: 10, dy: 10, ni: 2, nj: 2, nk: 4, top: flat(1000), base: flat(1040) }); const [ni4, nj4] = flat4.dims; const z4 = (i, j, k, kk) => ((k * 2 + kk) * nj4 * 2 + j) * ni4 * 2 + i;
  for (const jj of [0, 1]) for (const ii of [0, 1]) { const top = flat4.zcorn[z4(ii, jj, 1, 0)]; for (const [k, kk] of [[1, 1], [2, 0], [2, 1], [3, 0]]) flat4.zcorn[z4(ii, jj, k, kk)] = top; }
  assert.deepStrictEqual(faceConnections(flat4, 1e-4, { pinchTol: 0.001 }).pinch.filter((p) => p.a[0] === 0 && p.a[1] === 0), [{ a: [0, 0, 0], b: [0, 0, 3] }]);
  flat4.actnum[(1 * 2 + 0) * 2 + 0] = 0; flat4.actnum[(0 * 2 + 0) * 2 + 0] = 1; // cell (0,0,1) is collapsed and set inactive: still bridged; now make layer 0 inactive (thick, inactive) and check no pair starts there
  flat4.actnum[(0 * 2 + 0) * 2 + 0] = 0; assert.strictEqual(faceConnections(flat4, 1e-4, { pinchTol: 0.001 }).pinch.filter((p) => p.a[0] === 0 && p.a[1] === 0).length, 0);
}
console.log('touching and pinch tests passed');
