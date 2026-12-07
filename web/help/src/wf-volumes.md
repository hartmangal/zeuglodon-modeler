---
id: wf-volumes
title: Workflow: from nothing to in-place volumes
type: workflow
app_version: 0.2.0-ui
keywords: volumes stoiip workflow end to end grid wells sgs
related: act-build-grid,act-las,act-block-log,act-sgs,act-vol-det,act-vol-mc
controls: 
reviewed: 2026-12-07
---
Build a grid, condition a property on well logs, and compute oil in place.

Before you start: Click **New empty project**.

1. Build the grid (topic act-build-grid).
2. Import a LAS file and compute the well path (act-las, act-wellpath).
3. Block a log onto the grid (act-block-log).
4. Run the property simulation, conditioned on the blocked log (act-sgs).
5. Open **Volumetrics** and pick the new property in **porosity** (otherwise the constant is used). Compute deterministic volumes (act-vol-det), then Monte Carlo (act-vol-mc).
6. Click **Export project as zip**.

Expected result: In-place volume and P90/P50/P10 in million stock tank barrels.

Common problems: If volumes are zero, check that the contact depth lies within the grid depth range.
