---
id: act-vol-mc
title: Monte Carlo volumes
type: action
app_version: 0.2.0-ui
keywords: monte carlo p90 p50 p10 uncertainty distributions
related: act-vol-det
controls: act-vol-mc
reviewed: 2026-12-07
---
Volume range from uncertain inputs.

Before you start: Deterministic inputs set.

1. Set **realizations** and **seed**.
2. Edit **Distributions JSON** (keys contact, fvf, swMult, poroMult, ntgMult).
3. Click **Run Monte Carlo**.

Expected result: P90, P50, P10 in million stock tank barrels.

Common problems: P90 is the exceedance value: 90% of outcomes are higher.
