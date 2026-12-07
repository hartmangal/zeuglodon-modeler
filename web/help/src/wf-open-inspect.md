---
id: wf-open-inspect
title: Workflow: open an existing project and inspect it
type: workflow
app_version: 0.2.0-ui
keywords: open load inspect project quality
related: act-open-folder,act-open-zip,act-grid-select
controls: 
reviewed: 2026-12-07
---
Open a GeoProj project and check the grid.

Before you start: A GeoProj project folder or zip.

1. Open it (act-open-folder or act-open-zip).
2. Read **Project** and **Items**.
3. Pick a **Grid** and **Colour by** property.
4. Read **Grid quality** and **Validation** at the bottom of the side panel.

Expected result: Grid drawn, quality stats shown (bulk volume, negative thickness).

Common problems: **Validation** shows "WARN draft version, may change" for GeoProj draft projects; this is a warning, not a failure. Other messages list manifest problems. Unknown items are kept on export.
