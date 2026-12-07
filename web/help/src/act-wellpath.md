---
id: act-wellpath
title: Compute a well path
type: action
app_version: 0.2.0-ui
keywords: well path deviation survey minimum curvature md inclination azimuth
related: act-block-log
controls: act-wellpath
reviewed: 2026-12-07
---
Make a 3D path from a deviation survey.

Before you start: A well imported.

1. Paste survey rows md,incl,azi in **Deviation survey** (MD increasing).
2. Set **head X**, **head Y**, **KB depth**.
3. Click **Compute well path**.

Expected result: Path computed by minimum curvature.

Common problems: Message shows errors such as MD not increasing.
