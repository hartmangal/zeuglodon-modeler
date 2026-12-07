import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { validateFolder } from '../tools/validate.mjs';
const here = path.dirname(new URL(import.meta.url).pathname);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-'));
const ex = path.join(tmp, 'ok.geoproj');
execFileSync('node', [path.join(here, '../tools/make-example.mjs'), ex]);
const mutate = (name, fn) => { const d = path.join(tmp, name); fs.cpSync(ex, d, { recursive: true }); const f = path.join(d, 'project.json'); const m = JSON.parse(fs.readFileSync(f)); fn(m, d); fs.writeFileSync(f, JSON.stringify(m)); return validateFolder(d); };
let r = validateFolder(ex);
assert.deepStrictEqual(r.errors, [], 'example must be valid'); assert.ok(r.warnings.some((w) => /unknown type/.test(w)));
r = mutate('dupid', (m) => { m.items[1].id = 'seis-1'; }); assert.ok(r.errors.some((e) => /duplicate id/.test(e)));
r = mutate('badref', (m) => { m.items[3].gridId = 'nope'; }); assert.ok(r.errors.some((e) => /unknown id/.test(e)));
r = mutate('wrongref', (m) => { m.items[3].gridId = 'hz-top'; }); assert.ok(r.errors.some((e) => /must reference a grid3d/.test(e)));
r = mutate('path', (m) => { m.items[0].array = '../evil.json'; }); assert.ok(r.errors.some((e) => /unsafe path/.test(e)));
r = mutate('size', (m, d) => { fs.appendFileSync(path.join(d, 'data/cube-amp.bin'), Buffer.from([1])); }); assert.ok(r.errors.some((e) => /size .* expected/.test(e)));
r = mutate('missing', (m, d) => { fs.rmSync(path.join(d, 'data/prop-poro.bin')); }); assert.ok(r.errors.some((e) => /missing data file/.test(e)));
r = mutate('major', (m) => { m.formatVersion = '2.0.0'; }); assert.ok(r.errors.some((e) => /major/.test(e)));
r = mutate('fmt', (m) => { m.format = 'x'; }); assert.ok(r.errors.length);
// draft4: geographic CRS in degrees
r = mutate('deg', (m) => { m.crs.xyUnit = 'deg'; }); assert.ok(!r.errors.some((e) => /xyUnit/.test(e)), 'xyUnit deg must be accepted');
r = mutate('deg-epsg', (m) => { m.crs = { kind: 'epsg', epsg: 3857, xyUnit: 'deg' }; }); assert.deepStrictEqual(r.errors, []); assert.ok(r.warnings.some((w) => /4326/.test(w)), 'deg with epsg other than 4326 must warn');
// draft4: nested array references are path-checked
r = mutate('points-path', (m) => { m.items.find((i) => i.id === 'hz-top').surface = { points: '../evil.json' }; }); assert.ok(r.errors.some((e) => /unsafe path/.test(e)), 'surface.points must be path-checked');
// draft4: ilxl horizon pick form
r = mutate('ilxl-bad', (m) => { m.items.find((i) => i.id === 'hz-top').surface = { ilxl: { z: 'data/hz-top.json' } }; }); assert.ok(r.errors.some((e) => /ilxl\.survey/.test(e)), 'ilxl without a full survey must fail');
r = mutate('ilxl-ok', (m) => { m.items.find((i) => i.id === 'hz-top').surface = { ilxl: { survey: { inlineRange: [1, 651, 1], xlineRange: [1, 951, 1], origin: [0, 0], inlineVector: [25, 0], xlineVector: [0, 25] }, z: 'data/hz-top.json', nodata: null } }; }); assert.deepStrictEqual(r.errors, [], 'valid ilxl horizon: ' + r.errors.join('; '));
console.log('all 14 validator tests passed');
