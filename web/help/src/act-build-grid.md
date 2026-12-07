---
id: act-build-grid
title: Build a grid with faults
type: action
app_version: 0.2.0-ui
keywords: build grid faults throw dip listric ni nj nk dx dy depth
related: wf-volumes
controls: act-build-grid
reviewed: 2026-12-07
---
Create a corner-point grid with flat top and base and optional faults.

Before you start: A project (new or loaded).

1. Open **Build grid**.
2. Set **ni**, **nj**, **nk** (cell counts), **dx** and **dy** (m).
3. Set **top depth** and **base depth** (m, positive down).
4. Optional: edit the faults list. Each fault has axis "i" or "j", index, throw; optional dip 0 to 80 and dipDir 1 or -1; optional listric {detach, p}.
5. Click **Build grid**.

Expected result: New grid added and drawn; the message shows the build time and **Grid quality** shows cell count and bulk volume.

Common problems: Message next to the button explains bad input. Invalid JSON in the faults box shows the JSON parser error, for example "Unexpected token". Dipping faults are an approximation (staircase), listric faults are a parametric throw decay.
