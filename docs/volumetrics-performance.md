# Volumetrics at scale

Measured on a 2 vCPU sandbox, flat-box corner-point grid, one zone, per-cell poro/sw/ntg arrays, Monte Carlo with contact, FVF and poro multiplier varied.

| cells | prepareCells | one inPlace | Monte Carlo, before | Monte Carlo, after |
|---|---|---|---|---|
| 13,500 | 24 ms | 3 ms | 50 runs 178 ms | 50 runs 31 ms |
| 500,000 | 222 ms | 15 ms | 200 runs 62.4 s | 200 runs 1.6 s |
| 2,048,000 | 681 ms | 51 ms | not run | 100 runs 3.0 s |

Cause of the old cost: each realization copied the three property arrays through Float32Array.from with a callback. Multipliers are now applied inline in inPlace (swMult, poroMult, ntgMult), with the same clamps (poro 0..0.6, sw and ntg 0..1). Percentiles agree with the old path to about 1e-8 relative (the old path rounded to Float32); tests/volumetrics.test.mjs checks 1e-6.

Limits: a flat box has an easy geometry; faulted grids change prepareCells time, not the Monte Carlo loop. Cost per realization is linear in cell count. The contact fill is the stated mean-depth approximation.
