---
id: getting-started
title: Getting started
type: concept
app_version: 0.2.0-ui
keywords: start begin overview local privacy
related: act-demo,act-open-folder,wf-volumes
controls: getting-started
reviewed: 2026-12-07
---
Zeuglodon Modeler (resmodel) is a local reservoir modelling tool. All data stays in this browser tab. Nothing is uploaded.

Before you start: Serve the app folder locally (python3 -m http.server 8765) and open web/index.html.

1. Click **Load built-in demo project** to see a finished example, or **New empty project** to start clean.
2. Use the **Grid view** controls to look at the grid.
3. Open a panel (**Build grid**, **Wells**, **Property modelling (SGS)**, **Volumetrics**, **Fluid and relperm tables**, **Deck export (no simulation)**) to work.
4. Click **Export project as zip** to save.

Expected result: A project is loaded and the grid is drawn in the main view.

Common problems: Nothing happens on Help: the help file needs the app served over http, not opened as a plain file.
