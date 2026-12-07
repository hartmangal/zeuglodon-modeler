# ResModel module interfaces (A/B contract)

## Split (approved by Gal, Dec 7): engine vs viewer
- **Engine (builder A):** src/, spec-geoproj/, tools/, tests/, docs/interfaces.md. No DOM anywhere in src/ (checked by grep for document/window/canvas). Only Blob/Response/stream and Node 20+ APIs.
- **Viewer and workflows (builder B):** web/index.html, web/app.js. app.js contains display and form glue only: it reads form fields, calls src/workflows.js, shows results.
- **The seam is src/workflows.js** (below). The viewer must not import other engine modules for modelling; reading helpers (loadGrid, loadProperty, cellCorners, gridStats, readProject, writeZip, readZip, touch, writeGRDECL, validateManifest) are allowed. A viewer need that the seam cannot meet is requested from A, not worked around.
- Both sides run ./run-tests.sh. The UI check is tools/ui-smoke.mjs (jsdom, dev only).

## src/workflows.js (the viewer-facing API, no DOM, throws Error(message) on bad input)
- `newProject(name)`, `addGridItem(project, name, grid) -> id`, `addPropItem(project, name, gridId, data, unit, kind?) -> id`, `uid(prefix)`, `APP`, `VER`.
- `buildGridFromParams({ni,nj,nk,dx,dy,top,base,faults?}) -> {grid, name}` (faults: array or JSON text).
- Wells: `importLas(project, text, fileName) -> {id, entry}`, `wellFromProjectItem(project, id)`, `parseSurvey(text)`, `computeWellPath(well, grid, surveyText, x0, y0, z0) -> path`, `blockWellCurve(well, grid, curveIdx, method) -> {data, count, name, unit}`.
- `runSgs(project, grid, {conditionId?, refText, model, seed}) -> {data, hardCount, ms}`.
- `runInPlace(grid, {contact,fvf,sw,poro,ntg}) -> volumetrics result incl. inPlaceMMstb + ms`; `VISCOSITY_NOTE` is re-exported from workflows.js; `runMonteCarlo(grid, base, dists (object or JSON text), n, seed) -> monteCarlo result + {mmstb:{P90,P50,P10,mean,min,max} (million stock tank barrels, oil), ms}`; the viewer must not convert units itself.
- `buildFluidTables({fluid, pMax, swof, sgof}) -> {pvt, raw, metric, swofRows, sgofRows}`.
- `validateDeckWells(wells, dims)`, `buildDeckPackage(grid, pvt, {title,start,end,wells,permx,kvkh,datum,pDatum,owc,goc,pref,cr}) -> {deckText, check, grdecl}`.
- Tests: tests/workflows.test.mjs.


Owners: builder A (engine) and builder B (viewer). A and B code against these signatures. A change here needs agreement from both A and B before either side merges. The test suite (`./run-tests.sh`) is the executable contract: a delivery passes the whole suite or it is not merged.

## Data contract
GeoProj draft4 (`spec-geoproj/spec/SPEC.md`). Grid: `{dims:[ni,nj,nk], coord:Float32Array((ni+1)*(nj+1)*6), zcorn:Float32Array(8*ni*nj*nk), actnum:Uint8Array|null}` in Eclipse COORD/ZCORN order (z positive down). Property: typed array length ni*nj*nk, cell index `(k*nj + j)*ni + i`. Well path: `{md, x, y, z}` Float64Array each.

## Engine modules by area (all owned by builder A): gridding (src/gridding.js, tests/gridding.test.mjs, tools/make-demo.mjs)
- `buildCornerPointGrid(spec) -> grid`. spec: `{origin:[x,y], dx, dy, ni, nj, nk, top, base, faults?, layering?}`; surfaces `{origin, dx, dy, nx, ny, z:Float32Array}`; faults `[{axis:'i'|'j', index, throw, dip?, dipDir?, listric?{detach,p?}, z0?}]`.
- `faceConnections(grid, tol?) -> {standard, nnc:[{a:[i,j,k], b:[i,j,k], overlap}]}` (overlap is a length, not a transmissibility).
- `writeGRDECL(grid, props?, header?) -> string`; `readGRDECL(text) -> {grid, props}`.
- `sampleSurface(surface, x, y) -> z`.

## Engine modules by area (all owned by builder A): dynamic model and deck (src/dynamic.js, src/deck.js, their tests, tools/make-sample-deck.mjs, tools/opm_parse.py)
- `blackOilTables(fluid, opts?) -> {warnings, pbInitial, pvto, pvdg, pvtw, densityLbFt3}` (field units); `toMetric(t) -> {pvto, pvdg, pvtw, density}`.
- `swofTable(params, n?) -> rows`, `sgofTable(params, n?) -> rows`.
- `buildDeck(sim) -> string`; sim shape documented at the top of deck.js. `checkDeck(text, {dims?, zRange?}?) -> {errors, warnings}` (structural checker, NOT an Eclipse parser).
- `completionsFromPath(grid, path, topMd, baseMd, step?)`, `permArrays(permx, kvkh)`.

## Engine modules by area (all owned by builder A): everything else, including
- src/geoproj.js: `readProject`, `readArray`, `writeArray`, `cellCorners`, `cellVolume`, `gridStats`, `loadGrid`, `loadProperty`, `writeZip`, `readZip`, `touch`.
- src/geostats.js: `sgs(centres, hard, {model, seed?, nmax?, radius?, reference?, secondary?, mask?})`, `sis(...)`, `krigeAt`, `experimentalVariogram`, `cellCentres`; variogram model `{type:'spherical'|'exponential'|'gaussian', sill, nugget, ranges:[rx,ry,rz], azimuth?}`; hard data `[{cell, value}]`.
- src/wells.js: `parseLAS`, `minimumCurvature(survey, x0, y0, z0) -> path`, `pathAt(path, md)`, `locateCell(grid, x, y, z)`, `blockLog(grid, path, {md, values}, method) -> Map(cellIndex -> {value, thickness, n})`.
- src/volumetrics.js: `prepareCells(grid)`, `inPlace(cells, params)`, `monteCarlo(cells, base, dists, n, seed)` (P90/P50/P10 on the exceedance convention).
- src/arraystore.js, src/lazyproject.js, web/, spec-geoproj/, run-tests.sh.

## Rules
1. Strict file ownership. A bug in a file you do not own is reported, not fixed.
2. No new dependencies, anywhere. Node 20+ and browser-native APIs only.
3. Honest reporting: verified (how) vs not verified, actual start/finish times in ET with zone label.
4. The app never runs a simulation; decks are verified externally with OPM (never bundled).
