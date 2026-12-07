# Zeuglodon Modeler (repo name: resmodel)

Local-first reservoir modelling app. Static files only, no server, no uploads, no dependencies.

Run: `cd resmodel && python3 -m http.server 8765` then open http://localhost:8765/web/index.html (add `?demo=1` to auto-load the demo).
Test: `./run-tests.sh` (Node 20+). A headless UI smoke test lives outside the repo (needs jsdom, dev-only).

## What it does now

- GeoProj project open/save (folder or zip, stored or deflate), validation report, zip export with unknown items kept. Spec: spec-geoproj/spec/SPEC.md.
- Corner-point grid view (rotate/zoom, viridis palette, numeric legend, layer filter), grid quality stats (bulk volume, negative thickness), GRDECL export.
- Build grid: flat top/base depths, axis-aligned faults with throw; dipping faults (dip 0..80 deg from vertical, staircase-in-ZCORN approximation) and listric faults (throw decaying to a detachment depth).
- Wells: LAS 2.0 import, deviation survey (minimum curvature), log blocking onto the grid (arithmetic/harmonic/geometric/majority).
- Property modelling: sequential Gaussian simulation with variogram model and reference histogram.
- Volumetrics: deterministic in-place volumes above a contact, plus Monte Carlo (P90/P50/P10).
- Fluid and relperm tables: public correlations only (Standing, Vasquez-Beggs, Beggs-Robinson, Hall-Yarborough, Lee-Gonzalez-Eakin); Corey/LET relperm; SWOF/SGOF.
- Deck export: Eclipse-style RUNSPEC..SCHEDULE deck + GRDECL include, with a structural checker. No simulation is run in the app; decks were verified externally with OPM Flow (see docs/).

## Honest limits

- PVT correlations are textbook equations; not validated against lab data or published tables.
- The deck checker is our own structural check, not an Eclipse parser.
- Dipping faults are a depth-varying staircase cut, not a true inclined fault surface. Listric faults are a parametric throw-decay model.
- Big-grid and browser timings: see docs/bench-*.json (measured in this environment, 2 vCPU / 2 GB sandbox).

## Licence

Copyright (c) 2026 Gal Hartman. All rights reserved. See LICENSE. F3 data and files made from it are covered by NOTICE-F3.md.
