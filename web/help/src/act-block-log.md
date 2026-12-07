---
id: act-block-log
title: Block a log onto the grid
type: action
app_version: 0.2.0-ui
keywords: block upscale log grid arithmetic harmonic geometric majority
related: act-sgs
controls: act-block-log
reviewed: 2026-12-07
---
Average a log curve into grid cells along the well.

Before you start: Well path computed, grid selected.

1. Choose **curve**.
2. Choose **method**: arithmetic, harmonic, geometric, majority (use majority for facies codes).
3. Click **Block log to property**.

Expected result: A message such as "7 cells blocked" and a new property named "<curve> blocked (<well>)" that appears in **condition on** and **Colour by**.

Common problems: Zero cells blocked: the path may lie outside the grid.
