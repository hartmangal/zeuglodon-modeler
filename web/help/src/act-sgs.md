---
id: act-sgs
title: Simulate a property (SGS)
type: action
app_version: 0.2.0-ui
keywords: sgs sequential gaussian simulation porosity variogram seed
related: wf-volumes
controls: act-sgs
reviewed: 2026-12-07
---
Fill the grid with a stochastic property.

Before you start: Grid selected.

1. Open **Property modelling (SGS)**.
2. Enter **reference values** (histogram) or choose **condition on** a blocked log.
3. Set **variogram** type, **sill**, **nugget**, **range X**, **range Y**, **range Z**, **azimuth**.
4. Set **seed** and **name**.
5. Click **Simulate property**.

Expected result: New property with the given name (default "PORO (SGS)"). The message next to the button shows the cell count and time. The property then appears under **Colour by** and in the **porosity** list of **Volumetrics**.

Common problems: Same seed gives the same result. Big grids take time.
