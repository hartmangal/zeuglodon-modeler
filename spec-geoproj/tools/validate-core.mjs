// GeoProj validator core (browser and Node safe, no dependencies).

const DT = { int8:1, uint8:1, int16:2, uint16:2, int32:4, uint32:4, float32:4, float64:8 };
const KNOWN = new Set(['seismic3d','seismic2d','attribute','horizon','fault','velocity','well','culture','grid3d','property','variogram','volumetrics','simcase','interpretation']);
const ID_RE = /^[a-z][a-z0-9_-]{0,63}$/;
const SUPPORTED_MAJOR = 1;
const CODECS = new Set(['none', 'deflate', 'gzip']); // 'zstd' is reserved in the spec: readers must refuse it

export function validateManifest(m, readFileSize) {
  const errors = [], warnings = [];
  const err = (s) => errors.push(s), warn = (s) => warnings.push(s);
  if (!m || typeof m !== 'object') return { errors: ['manifest is not an object'], warnings };
  if (m.format !== 'geoproj') err('format must be "geoproj"');
  const vm = /^(\d+)\.(\d+)\.(\d+)(-draft\d+)?$/.exec(m.formatVersion || '');
  if (!vm) err('formatVersion missing or not semver');
  else {
    if (+vm[1] !== SUPPORTED_MAJOR) err(`unsupported major version ${vm[1]}`);
    if (vm[4]) warn('draft version, may change');
    if (m.formatVersion === '1.0.0-draft1') warn('older draft1 file: readable, can be migrated to draft2 on save');
  }
  for (const k of ['name','uuid','created','modified']) if (!m.project || typeof m.project[k] !== 'string') err(`project.${k} missing`);
  if (!m.crs || !['epsg','local'].includes(m.crs.kind)) err('crs.kind must be epsg or local');
  else {
    if (m.crs.kind === 'epsg' && !Number.isInteger(m.crs.epsg)) err('crs.epsg integer required when kind is epsg');
    if (!['m','ft','deg'].includes(m.crs.xyUnit)) err('crs.xyUnit must be m, ft or deg');
    else if (m.crs.xyUnit === 'deg' && m.crs.kind === 'epsg' && m.crs.epsg !== 4326) warn(`crs.xyUnit deg means geographic lon/lat in degrees (WGS84); epsg is ${m.crs.epsg}, expected 4326`);
  }
  if (!Array.isArray(m.items)) { err('items must be an array'); return { errors, warnings }; }
  const ids = new Map();
  for (const it of m.items) {
    if (!it || typeof it !== 'object') { err('item is not an object'); continue; }
    if (!ID_RE.test(it.id || '')) err(`bad id: ${JSON.stringify(it.id)}`);
    else if (ids.has(it.id)) err(`duplicate id: ${it.id}`);
    else ids.set(it.id, it);
    if (typeof it.type !== 'string') err(`item ${it.id}: type missing`);
    else if (!KNOWN.has(it.type)) warn(`item ${it.id}: unknown type "${it.type}" (preserved, unsupported)`);
    if (typeof it.name !== 'string') err(`item ${it.id}: name missing`);
    if (it.storage && !['embedded','linked','external'].includes(it.storage)) err(`item ${it.id}: bad storage`);
  }
  const unsafe = (p) => typeof p !== 'string' || p.startsWith('/') || p.includes('\\') || p.split('/').includes('..');
  const refsTo = (it, field, type) => {
    const v = it[field];
    if (v === undefined) return;
    const t = ids.get(v);
    if (!t) err(`item ${it.id}: ${field} -> unknown id "${v}"`);
    else if (type && t.type !== type) err(`item ${it.id}: ${field} must reference a ${type}, got ${t.type}`);
  };
  for (const it of m.items) {
    if (it.type === 'property' || it.type === 'volumetrics' || it.type === 'simcase') refsTo(it, 'gridId', 'grid3d');
    if (it.type === 'attribute') refsTo(it, 'baseId');
    if (it.type === 'well' && Array.isArray(it.tops))
      for (const t of it.tops) if (t.horizonId !== undefined && ids.get(t.horizonId)?.type !== 'horizon') err(`well ${it.id}: top "${t.name}" horizonId invalid`);
    if (it.type === 'simcase' && Array.isArray(it.wells))
      for (const w of it.wells) if (w.wellId !== undefined && ids.get(w.wellId)?.type !== 'well') err(`simcase ${it.id}: wellId "${w.wellId}" is not a well`);
    if (it.type === 'horizon' && it.surface && it.surface.ilxl !== undefined) { // draft4 il/xl pick form
      const il = it.surface.ilxl, sv = il.survey || {};
      const r3 = (r) => Array.isArray(r) && r.length === 3 && r.every((v) => Number.isFinite(v));
      const v2 = (r) => Array.isArray(r) && r.length === 2 && r.every((v) => Number.isFinite(v));
      if (!r3(sv.inlineRange) || !r3(sv.xlineRange) || !v2(sv.origin) || !v2(sv.inlineVector) || !v2(sv.xlineVector)) err(`item ${it.id}: surface.ilxl.survey needs inlineRange/xlineRange [min,max,step], origin [x,y], inlineVector/xlineVector [dx,dy]`);
      if (!il.z) err(`item ${it.id}: surface.ilxl.z (arrayRef float32 [nInline, nXline]) missing`);
    }
    // data paths
    const paths = [];
    (function walk(o) {
      if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
        // draft4: also the named array-reference fields used by item schemas (surface.points/z, fault sticks/mesh arrays, well deviation/checkshots, ...)
        if ((k === 'array' || k === 'path' || k === 'deck' || k === 'ref' || k === 'points' || k === 'sticks' || k === 'vertices' || k === 'triangles' || k === 'offsets' || k === 'z' || k === 'confidence' || k === 'deviation' || k === 'checkshots' || k === 'xyz') && typeof v === 'string') paths.push(v);
        else walk(v);
      }
    })(it);
    for (const p of paths) {
      if (unsafe(p)) { err(`item ${it.id}: unsafe path "${p}"`); continue; }
      if (p.startsWith('data/') && p.endsWith('.json') && readFileSize) {
        const r = readFileSize(p);
        if (!r) err(`item ${it.id}: descriptor missing ${p}`);
        else validateDescriptor(p, r, err, readFileSize);
      }
    }
  }
  return { errors, warnings };
}

function validateDescriptor(p, d, err, size) {
  if (!(d.dtype in DT)) return err(`${p}: bad dtype`);
  if (!Array.isArray(d.shape) || !d.shape.every((n) => Number.isInteger(n) && n > 0)) return err(`${p}: bad shape`);
  if (d.order !== 'C') err(`${p}: order must be "C"`);
  if (d.endian !== 'little') err(`${p}: endian must be "little"`);
  const codec = d.codec || d.compression || 'none';
  if (!CODECS.has(codec)) err(`${p}: unsupported codec "${codec}"`);
  if (!Array.isArray(d.files) || !d.files.length) return err(`${p}: files missing`);
  const dir = p.split('/').slice(0, -1).join('/');
  const NAME = /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)?$/;
  let total = 0, missing = false;
  for (const f of d.files) {
    if (typeof f !== 'string' || !NAME.test(f) || f.includes('..')) return err(`${p}: unsafe file name`);
    const s = size(`${dir}/${f}`, true);
    if (s == null) { err(`${p}: missing data file ${f}`); missing = true; } else total += s;
  }
  if (d.chunkIndex) { // draft2 chunked layout
    if (!Array.isArray(d.chunks) || d.chunks.length !== d.shape.length) err(`${p}: chunks must have the same rank as shape`);
    else {
      const nChunks = d.shape.reduce((a, n, i) => a * Math.ceil(n / d.chunks[i]), 1);
      if (d.chunkIndex.length !== nChunks) err(`${p}: chunkIndex has ${d.chunkIndex.length} entries, expected ${nChunks}`);
    }
    d.chunkIndex.forEach((e, n) => { if (d.files[n] !== e.f) err(`${p}: chunkIndex[${n}] does not match files[${n}]`); const s = size(`${dir}/${e.f}`, true); if (s != null && e.bytes !== s) err(`${p}: chunk ${e.f} size ${s} != recorded ${e.bytes}`); });
    if (d.quant && !d.quant.explicitOptIn) err(`${p}: lossy quantization without explicitOptIn`);
    return;
  }
  if (codec !== 'none') return err(`${p}: compressed arrays must be chunked (chunkIndex missing)`);
  const expected = d.shape.reduce((a, b) => a * b, 1) * DT[d.dtype];
  if (!missing && !d.chunks && total !== expected) err(`${p}: size ${total} != expected ${expected}`);
}
