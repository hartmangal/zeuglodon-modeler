---
id: wf-deck
title: Workflow: from grid to simulator deck
type: workflow
app_version: 0.2.0-ui
keywords: deck eclipse opm simulation export workflow
related: act-build-grid,act-pvt,act-deck
controls: 
reviewed: 2026-12-07
---
Produce an Eclipse-style deck and GRDECL to run in an external simulator.

Before you start: A grid exists (built or loaded) and is selected.

1. Compute fluid and relperm tables (act-pvt).
2. Fill deck settings and wells (act-deck) and click **Build deck**.
3. Read the checker messages.
4. Click **Download .DATA** and **Download GRID.GRDECL**.
5. Run the deck in your simulator. The app does not run simulations.

Expected result: Two files you can load in a simulator.

Common problems: Checker errors list what to fix. The checker is a structural check, not a full Eclipse parser.
