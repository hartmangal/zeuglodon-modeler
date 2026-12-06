# GeoProj: shared project format, spec v1.0.0-draft4

Status: draft 4, 2026-12-06 (draft 3 plus: geographic coordinates in degrees, an inline/crossline pick form for horizons, and validator coverage of nested array references). Written for Gal Hartman's own apps (seismic viewer, reservoir modelling app, QI module, later ones). Open, versioned, documented. Nothing here is a Petrel, Eclipse or Intersect native format, and no compatibility with those products is claimed. Where an existing open format exists (SEG-Y, LAS, GeoTIFF, GRDECL, CSV, OBJ), items point to the file instead of reinventing it.

Name "GeoProj" is a placeholder.

## 1. Goals

1. One project, many apps. Each app reads what it understands and preserves what it does not (unknown items and unknown fields must be kept and written back unchanged).
2. Local-first. A project is a folder (or a zip of that folder). No server, no accounts. Browser apps use the File System Access API (folder) or file upload/download (zip).
3. Human-readable manifest, efficient binary data.
4. Versioned. Readers check `formatVersion`; minor versions add optional fields only.
5. Honest provenance: every item records where it came from and which app and version made it.

## 2. Layout

```
myproject.geoproj/            (or myproject.geoproj.zip containing the same tree)
  project.json                manifest (required, UTF-8 JSON)
  data/                       binary data written by GeoProj apps
    <id>.json                 array descriptor (see 4)
    <id>.bin                  raw little-endian typed array(s), or <id>.<chunk>.bin
  external/                   original open-format files kept as-is (SEG-Y, LAS, GeoTIFF, SHP, GRDECL)
  decks/                      exported simulator decks (text)
  reports/                    exported reports (csv, html, pdf)
```

Rules:
- Paths in the manifest are relative, use `/`, never start with `/` or contain `..`.
- IDs match `^[a-z][a-z0-9_-]{0,63}$` and are unique across the whole manifest.
- Large files are never required to be copied: an item may use `"storage": "linked"` with a `link.name` (file name) and optional `link.sha256`/`link.size`. Browsers cannot keep absolute paths, so the user re-selects the file and the app matches by name and size. Linked items are marked in the UI as such.

## 3. Manifest (project.json)

Top level fields:

| field | type | notes |
|---|---|---|
| `format` | const `"geoproj"` | |
| `formatVersion` | semver string | this spec: `1.0.0` |
| `project` | object | `name`, `description?`, `created`, `modified` (ISO 8601 UTC), `uuid` |
| `crs` | object | `kind`: `"epsg"` or `"local"`; `epsg?` integer; `wkt?`; `xyUnit`: `m`, `ft` or `deg`; `zUnit` per domain (see items) |
| `generator` | array | history of `{app, version, time}` that wrote the file |
| `items` | array | all data objects, each with `id`, `type`, `name`, see 5 |
| `views` | object? | per-app free-form UI state, keyed by app id. Other apps preserve it unchanged |
| `extensions` | object? | free-form, keys must be namespaced, e.g. `"org.hartmangal.resmodel"` |

Units: SI by default (m, s, Pa/kPa/bar as stated per field). Every numeric array item carries its own `unit` string. Time domain is `twt` in milliseconds (two-way time) unless `unit` says otherwise. Depth is positive down, `tvdss` meters unless `datum` says otherwise.

Coordinates: projected x (easting), y (northing). Geographic projects use `xyUnit: "deg"` with x = longitude, y = latitude in degrees (WGS84; write `kind: "epsg", epsg: 4326`). Inline/crossline geometry for seismic is stored in the item (see 5.1) as a 4-point affine or 3-point survey definition so any app can map ilxl <-> xy.

## 4. Array descriptor (data/<id>.json) and array storage

Two layouts. Layout A (draft1, still valid): one raw little-endian file, no codec. Layout B (draft2): chunked, optionally compressed, with a chunk index and checksums. Compressed arrays MUST use layout B.

```json
{
  "dtype": "float32", "shape": [nI, nX, nT], "order": "C", "endian": "little", "nodata": null, "unit": "amplitude",
  "chunks": [32, 32, 64],
  "codec": "deflate",
  "filters": ["shuffle"],
  "storedType": "float32",
  "quant": null,
  "chunkIndex": [ {"f": "<id>.chunks/0.0.0.bin", "bytes": 123456, "sha256": "..."} ],
  "files": ["<id>.chunks/0.0.0.bin"]
}
```

### 4.1 Chunking
- `chunks` has the same rank as `shape`. The chunk grid is `ceil(shape/chunks)` per axis. Edge chunks are truncated (not padded).
- Default for working data: `codec: "none"`, no shuffle, chunked (see section 9 for the speed budget). Compression is for archive and export only.
- Chunk files are named `<dir>/<i>.<j>.<k>.bin` (indexes along the chunk grid, rank padded with leading 1s to three), stored in C order of the chunk grid in `chunkIndex` and `files`. `<dir>` is `<id>.chunks` and relative to the descriptor's folder.
- Inside a chunk, data is C order over the truncated chunk shape.
- Readers fetch only chunks that intersect a requested region (partial read). Guideline: aim for 0.25 to 4 MB per chunk before compression. Guidance on shape, from measurement below: chunks elongated in the time axis (e.g. 16x16xNT) read traces and inline/crossline slices fastest; cube-shaped chunks (32x32x64) are the balanced default; chunks short in time (64x64x32) favour time slices. Pick by the dominant access pattern.

### 4.2 Codecs (lossless)
- `none`, `deflate` (raw DEFLATE, RFC 1951, via the browser-native `CompressionStream("deflate-raw")`), `gzip` (RFC 1952). These three are required for readers.
- `zstd` is RESERVED. It is not browser-native today, so it is not required or written by this draft; a reader that meets it must stop with a clear "unsupported codec" error and never guess. Adding it later is a minor version change.
- `filters`: `["shuffle"]` is a lossless byte-shuffle applied before the codec (byte k of every element grouped together). Order on write: quantize (if any) -> shuffle -> codec. On read: reverse.
- Compression level is not exposed by the browser API, so it is not a spec parameter. The zip container (when used) should store these files uncompressed ("stored"), to avoid double compression.

### 4.3 Checksums and integrity
- Every chunk entry carries `bytes` (stored size) and `sha256` (hex, of the stored bytes, after codec). Checksums are written by default (cost paid once at write) and may be omitted only by explicit choice.
- Readers do NOT verify `sha256` on open or on ordinary reads (measured: it about doubles slice read time). Verification runs on demand (a "Verify project" action, after import or copy, before archiving) or when a reader is asked to read with `verify: true`. A mismatch is an error naming the chunk, never silent. A verify pass over all chunks without decoding is provided.
- The validator checks `chunkIndex` length against the chunk grid, entry/file agreement and recorded sizes. Cryptographic checks are separate because they need async hashing.
- Atomic write rule stands: data files first, `project.json` last.

### 4.4 Lossy quantization (explicit opt-in only)
Lossless is the default and the only mode applied automatically. An app MUST NOT quantize unless the user chose it for that array, and MUST show the stated error bound. The descriptor records it: `quant.explicitOptIn: true`; a descriptor with `quant` but without `explicitOptIn` is invalid.
- `int16-linear`: `value = offset + scale * q`, q in int16, NaN stored as -32768. `scale = (max-min)/65534` of the whole array. Stated bound: `maxAbsError = scale/2` (plus float32 rounding). Measured against the bound below. `storedType` is `int16`.
- `float16`: IEEE binary16, round-to-nearest-even. Stated bound: relative error <= 2^-11 for |x| >= 6.1e-5, absolute <= 2^-25 below that. Values above 65504 are an error on write (never clipped silently). `storedType` is `uint16` holding the bit patterns.
- Quantization applies to float32 data only in this draft. Decoded arrays are float32.
- Do not use lossy storage for horizons, velocities, grid COORD/ZCORN, well data or properties used for volumetrics unless the user explicitly accepts the bound for that item.

## 5. Item types

Every item has: `id`, `type`, `name`, `source?` (`{origin, importedFrom?, importedAt?, notes?}`), `storage` (`"embedded"` | `"linked"` | `"external"`), plus type fields. `external` means the original open-format file lives in `external/` and is parsed by the app.

### 5.1 `seismic3d`
`domain`: `time|depth`; `survey`: `{inlineRange:[min,max,step], xlineRange:[min,max,step], origin:[x,y], inlineVector:[dx,dy], xlineVector:[dx,dy]}` (xy step per inline/xline increment); `samples`: `{start, step, count, unit}`; `array` descriptor path (shape `[nInline, nXline, nSamples]`) or `external` SEG-Y with `segy:{revision, byteLocations:{inline, xline, x, y}, endian, sampleFormat}`; `amplitude`: `{unit?, polarity?}`, `stats?`: `{min,max,mean,rms,p01,p99}`.

### 5.2 `seismic2d`
`lines`: list of `{name, shotpoints:[...] , xy: array ref, samples}` or external SEG-Y with trace header locations.

### 5.3 `attribute`
Derived volume or map. `baseId` (the item it derives from), `method` (string, e.g. `rms`, `envelope`, `spec-decomp`), `params` (object), plus the same geometry as its base: either a `seismic3d`-like cube or a `surfaceAttr` map. `colormap?` hint only.

### 5.4 `horizon`
`domain`: time|depth; `surface`: one of three forms: a gridded xy surface `{grid:{origin:[x,y], dx, dy, nx, ny, rotation?}, z: arrayRef (float32 [ny,nx]), nodata}`; scattered xy points `{points: arrayRef float32 [n,3]}`; or picks in survey coordinates `{ilxl: {survey, z: arrayRef (float32 [nInline, nXline]), nodata}}` where `survey` is the same definition as in 5.1 (`inlineRange`, `xlineRange`, `origin`, `inlineVector`, `xlineVector`). The ilxl form keeps picks exactly where they were made (no snapping to an xy grid on import); every app maps ilxl <-> xy through the survey. `confidence?: arrayRef`; `faultPolygons?` list of fault ids it is cut by; `pick`: `{method: manual|autotrack|import, tracker?, seeds?}`; `stratigraphy?`: `{age?, unit?}`.

### 5.5 `fault`
`kind`: `sticks` (list of polylines `[[x,y,z],...]` as arrayRef `[n,3]` + `offsets` int32 array) or `mesh` (`vertices` float32 `[n,3]`, `triangles` uint32 `[m,3]`); `domain`; `dip?`, `throwSign?`; `sticksPerSection?` fields allowed; `likelihood?` ref to an attribute.

### 5.6 `velocity`
`kind`: `function1d` (arrays `time`, `vint`/`vavg`/`vrms`), `model2d`, `cube3d` (array [i,j,k], same survey as a seismic3d, `vtype`: `interval|average|rms`), `constant`. `timeDepth`: how conversion is done: `{method, datum, replacementVelocity?}`. A conversion is defined by this item, so every app converts the same way.

### 5.7 `well`
`uwi?`; `surface`: `{x,y,kb,elevationUnit}`; `deviation`: arrayRef `[n,3]` (MD, INC, AZI) or `xyz` with `method` (`mincurv`); `logs`: list of `{mnemonic, unit, depth: "md|tvdss", array or las ref}`; `tops`: list of `{name, md, horizonId?}`; `checkshots?`: arrayRef `[n,2]` (twt, tvd); `perforations?`: list of `{topMd, baseMd, date?}`; optional external LAS under `external/`.

### 5.8 `culture` (shapefile and vector data)
`geometry`: GeoJSON FeatureCollection (embedded in `data/<id>.geojson`) or external SHP set. CRS follows the project CRS unless `crs` is given.

### 5.9 `grid3d` (reservoir model grid)
`kind`: `cornerpoint` | `regular`; `dims`: `[ni,nj,nk]`; for cornerpoint: `coord` (float32 `[(ni+1)*(nj+1), 6]` pillars top xyz, bottom xyz), `zcorn` (float32 `[8*ni*nj*nk]` in Eclipse ZCORN order), `actnum` (uint8 `[ni*nj*nk]`), `nnc?` (int32 `[n,2]` + float `transmult?`) for non-neighbour connections across faults; `units`; `zones?`: int array per cell; `segments?`: int array; `source`: framework item ids. For regular: origin, spacing, rotation. Compatible with the Eclipse GRDECL keywords COORD/ZCORN/ACTNUM (same ordering and meaning; documented in the app's exporter).

### 5.10 `property`
`gridId`, `name`, `kind`: `continuous|discrete`, `unit`, `array` (`float32|uint8|int16` `[ni*nj*nk]`), `codes?` for discrete (`{ "0": "shale", "1": "sand" }`), `realization?`: `{n, seed, method}`, `stats?`.

### 5.11 `variogram` / `geostat`
`property` name, `type`: spherical|exponential|gaussian, `nugget`, `sill`, `ranges:[major, minor, vertical]`, `azimuth`, `dip?`, `trend?`.

### 5.12 `volumetrics`
`gridId`, `contacts`: `{goc?, owc?, gwc?}` in tvdss, `fluidParams`: `{bo?, bg?, ...}`, `results`: `{byZone:[...], realizations?: arrayRef}`, `distributions?`: parameter definitions used for Monte Carlo, `seed`.

### 5.13 `simcase` (dynamic model definition, no simulation results)
`gridId`, `fluid` (`phases`, `pvt`: correlation name + parameters or tables with units), `rockFluid` (`krModel`: corey|let|table, parameters or tables, `regions` map), `rock` (compressibility, reference pressure), `initialization` (equilibrium regions: datum depth, datum pressure, contacts), `wells` (list: well id ref, completions with cell ijk or md range, controls), `schedule` (ordered list of dated events), `fieldManagement?` (groups, constraints, rules), `output` (summary vectors requested), `deck?`: relative path of the last exported deck + `deckDialect`. Results from a simulator, if added later, go in a separate `simresult` type and are not part of v1.0.

### 5.14 `interpretation`
Free container for interpretation notes: `{text, author?, links:[itemIds]}`.

## 6. Preservation rules for apps

1. Unknown item `type`: keep entire item and its data files; show as "unsupported item".
2. Unknown fields on known items: keep.
3. Do not change `id`s. Rename via `name`.
4. Write order: write data files first, then `project.json` last, via temp file + rename when the platform allows (a half-written project must not look valid).
5. Update `project.modified` and append to `generator`.
6. Never silently convert units or CRS. Convert only on explicit user action and record it in `source.notes`.

## 7. Validation

`tools/validate.mjs` (no dependencies) checks: manifest schema, unique ids, reference integrity (`baseId`, `gridId`, fault and horizon ids), path safety (including nested array references such as `surface.points`, `surface.z`, fault stick/mesh arrays and well `deviation`/`checkshots`), descriptor/file size consistency, `formatVersion` compatibility, and the shape of the horizon ilxl survey definition (5.4). `spec/project.schema.json` is JSON Schema (draft 2020-12) for the manifest and covers the common fields and enumerations; per-type fields are checked by the validator.

## 8. Versioning and migration

`major.minor.patch[-draftN]`.
- Patch: wording and clarifications. Minor: new optional fields, new item types, new codecs. Major: breaking.
- A reader accepts the same major. A higher minor than the reader knows is read with a warning: unknown items and fields are preserved on write-back. A different major is refused.
- Draft versions (`-draftN`) may change until `1.0.0`. draft1 -> draft2 is a pure superset: layout A arrays stay valid. draft3 -> draft4 is a pure superset: every valid draft3 file is a valid draft4 file.
- Migration is a pure function on the manifest (`migrateManifest`): it returns a new manifest and a list of changes, it never edits data files, and it never runs on open. It runs only on an explicit save by the user, and the original manifest is kept as `project.json.bak-<version>` in the project folder (or the zip's previous copy) until the user removes it.
- Migrations only go forward, and there is no silent downgrade. A file written by a newer minor version is opened read-write only if the app preserves unknown content.
- Every migration adds an entry to `generator` and a line in `project.migrations` (`{from, to, time, changes[]}`).
- Each release of this spec ships a conformance set: example projects (valid and deliberately invalid), the validator, and the tests that must pass.

## 9. Speed budget and defaults (draft3)

Principle: the format must never be what makes the work slow. Working data is stored for speed, archives for size.

Defaults:
1. Working data (what an app opens and edits): chunked, `codec: "none"`, no filters, SHA-256 written per chunk. Chunk size 0.25 to 4 MB.
2. Archive and export (user action, for example "Export compact archive"): `deflate` + `shuffle`, optional int16 only after the user opts in per array. Archive files are expected to be opened by first converting to working form, not worked on directly.
3. No encryption in the format. Chunk checksums are integrity checks only, not security. If encryption is wanted it belongs to the storage layer (disk or OS encryption, an encrypted container the user chooses), outside the file format, so it never affects chunk access.
4. Fast open: opening a project reads only `project.json`, the small array descriptors it references, and for a zip the central directory (found by reading the last 64 KiB and the directory itself). No data chunk is read, hashed or decoded on open. Chunks load lazily, per region. A zip used as a working container should be created with stored (uncompressed) entries. Zip limits: no zip64 (under 4 GiB, under 65535 entries); bigger projects use the folder form.
5. Verify on demand only (see 4.3). Validation on open is manifest-level (schema, ids, references, recorded sizes), not content-level.
6. Migration never runs on open (see 8).
7. Apps read by region: UI slices, traces and sub-volumes read only the chunks they need; whole-cube reads are an explicit action.

Speed budget (targets, with what was measured; Node 22, 2 vCPU sandbox, warm cache, one synthetic 256x256x400 float32 cube of 100 MB, median of 5 runs, NOT a browser and NOT a cold disk):
| operation | target | measured chunks 32x32x64 | measured chunks 16x16x400 |
|---|---|---|---|
| open project (zip, manifest + central directory + descriptor) | under 50 ms at any size | 1.9 ms | 1.5 ms |
| open project (folder, 448 / 256 files) | under 50 ms | 3.4 ms | 2.8 ms |
| one inline slice (256x400), no verify | under 50 ms | 16.9 ms | 7 ms |
| one inline slice, with verify | n/a (not default) | 34.9 ms | 17.1 ms |
| one crossline slice, with verify | n/a | 33.9 ms | 15.6 ms |
| one time slice (256x256), with verify | under 100 ms | 44.3 ms | 227.2 ms (misses the target: chunk shape favours traces) |
| one trace, with verify | under 10 ms | 3.9 ms | 0.8 ms |
| 100x100x200 sub-cube, no verify / with verify | under 100 ms | 33.8 / 66.8 ms | 22.7 / 42.6 ms |
| full cube read, no verify | not a target (explicit action) | 350.5 ms (about 285 MB/s) | 273.9 ms |
| verify every chunk (on demand) | not a target | 249.1 ms (about 401 MB/s) | 283.4 ms |
| old non-lazy open (read all into memory, draft1 reader) | for comparison | 381 ms | 436 ms |
| write 100 MB as raw chunks + SHA-256 / build zip | for information | 211 ms / 302 ms | 132 ms / 281 ms |

What this shows: lazy open took 1.5 to 3.4 ms, against about 380 to 440 ms for reading everything, and it does not grow with data size (only with the file or entry count, not tested above 448 files). Checksum verification doubled slice-read time, which is why it is off by default. Targets were met except the time slice on trace-oriented chunks, which is the chunk-shape trade-off in 4.1: pick the shape for the access pattern the user mostly has, or keep a second copy of the volume (a "time-slice friendly" re-chunked copy) for the other pattern. Estimated for a 1.15 GB F3-sized cube by linear scaling (NOT measured): full read about 3 to 4 s, verify all about 3 s; slices stay in tens of ms since they read only needed chunks.
Not measured: browser performance, cold disk or network drives, many thousands of chunks (folder open cost grows with file count), memory use, concurrent reads.

## 10. Compression benchmarks (measured 2026-12-06, draft2 data, for archive use)

Measured with `tools/bench.mjs` in Node v22 (not in a browser) on a 2-core Intel Xeon 2.6 GHz sandbox, one run each (no repeats, so timing noise is not quantified). Browser timings will differ, `CompressionStream` is native in both but not the same engine. Data is SYNTHETIC: a seismic-like cube 160 x 160 x 256 float32 (25 MB: dipping random reflectivity layers + 25% noise, 25 Hz Ricker wavelet) and a smooth velocity cube. Real seismic can compress differently, so the ratios below are NOT a prediction for F3 or any real survey.

| case | raw MB | stored MB | ratio | write ms | full read ms | inline slice ms | xline slice ms | time slice ms | 1 trace ms |
|---|---|---|---|---|---|---|---|---|---|
| seismic f32 none 32x32x64 | 25 | 25 | 1 | 57 | 60 | 6.5 | 7.6 | 14.3 | 1 |
| seismic f32 deflate 32x32x64 | 25 | 23.1 | 1.08 | 850 | 311 | 55.1 | 53.4 | 62.8 | 8.6 |
| seismic f32 shuffle+deflate 32x32x64 | 25 | 20.26 | 1.23 | 1080 | 232 | 47.7 | 42.8 | 61.9 | 8.9 |
| seismic f32 none 16x16x256 | 25 | 25 | 1 | 34 | 50 | 2.7 | 2.6 | 38.3 | 0.3 |
| seismic f32 deflate 16x16x256 | 25 | 23.12 | 1.08 | 772 | 256 | 20.2 | 22.2 | 225.7 | 2.5 |
| seismic f32 shuffle+deflate 16x16x256 | 25 | 20.4 | 1.23 | 1105 | 232 | 20.1 | 18.5 | 189 | 2.5 |
| seismic f32 none 64x64x32 | 25 | 25 | 1 | 50 | 60 | 10.3 | 10.3 | 4.9 | 4 |
| seismic f32 deflate 64x64x32 | 25 | 23.07 | 1.08 | 787 | 294 | 108.7 | 100.8 | 31.2 | 34.8 |
| seismic f32 shuffle+deflate 64x64x32 | 25 | 20.22 | 1.24 | 1050 | 222 | 67.6 | 71.9 | 25.9 | 32.5 |
| seismic int16-linear shuffle+deflate 32x32x64 (LOSSY opt-in) | 25 | 11.86 | 2.11 | 665 | 227 | 35.3 | 34.6 | 42 | 6.9 |
| seismic float16 shuffle+deflate 32x32x64 (LOSSY opt-in) | 25 | 9.91 | 2.52 | 535 | 186 | 29.1 | 28.7 | 37.1 | 6 |
| velocity f32 shuffle+deflate 32x32x64 (smooth) | 25 | 0.13 | 191.16 | 178 | 156 | 25.5 | 32.8 | 36.2 | 5.4 |
| velocity f32 deflate no shuffle (smooth) | 25 | 0.3 | 82.73 | 119 | 124 | 18 | 17 | 22.3 | 3.5 |

Lossy cases (opt-in): int16-linear measured max abs error 0.0544 vs stated bound 0.054592 (amplitude max 3761); float16 measured max abs error 1.00 at amplitude max 3761, stated relative bound 2^-11 = 4.9e-4 (that is up to about 1.84 absolute at the peak, so the measured value is inside the bound). All lossless rows were compared bit-exact on a 1-in-997 sample here, and fully bit-exact in the unit tests on smaller arrays.

What the numbers say, for this synthetic data only:
- Lossless deflate on noisy float32 seismic-like data gains little (ratio 1.08, about 1.23 with byte-shuffle). Shuffle always helped and cost little on read. Expect modest lossless gains on real noisy seismic as well (not measured, so unverified).
- Smooth data (the velocity cube) compresses 80 to 190 times, lossless.
- int16-linear gives about 2.1x and float16 about 2.5x with stated, measured bounds, but only as explicit opt-in.
- Compression makes writes slow (about 0.5 to 1.1 s per 25 MB here) and full reads 4x slower than uncompressed; partial reads of one chunk row stay in the tens of milliseconds. Uncompressed chunked storage was the fastest to read in every case.
- Chunk shape matters about 5 to 10x for slice reads: 16x16x256 chunks read inline/crossline slices and traces fastest; 64x64x32 reads time slices fastest and is slow on inlines.

Estimated sizes for F3 (from the public description, not measured on the real data): 651 inlines x 951 crosslines to 1.85 s TWT at 4 ms is about 463 samples, so 651 x 951 x 463 x 4 bytes = 1.15 GB as float32 (source: https://utpalsingh.in/explore/f3-seismic-cube/ ; dGB's OpendTect package is listed at 4.5 GB, https://openwelldata.org/datasets/f3/). At the synthetic ratios that would mean roughly 0.9 to 1.1 GB lossless, or 0.55 GB (int16) or 0.46 GB (float16) if the user opts in. Those F3 figures are extrapolations, not results. Time scaling: about 46x the data of the test cube, so by linear extrapolation about 50 s to write compressed and about 10 s for a full compressed read in Node; memory in a browser tab is the real limit, so the cube should be read by region, not whole. Not measured on the real cube.

## 11. What is not verified yet

- The real F3 cube and any other real data were not used. No browser timing yet (Node only). No repeat runs.
- Not checked against the seismic viewer's own project format or round-tripped by a second app.
- Speed numbers come from Node and a warm cache (section 9). zstd is not implemented (reserved). Cross-implementation test: chunks were written and read by the same code; an independent reader was tried once: Python 3 (zlib, hashlib, struct) decoded a small 10x9x20 test array (27 chunks, shuffle+deflate, sha256 checked) bit-exact. That is one small case only, not a full conformance suite.
- The migration function has unit tests only for draft1 -> draft2.
