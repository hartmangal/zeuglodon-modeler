# SGS performance (measured, Node 22, 2 vCPU / 2 GB sandbox)

Cost depends strongly on the ratio of variogram range to cell size, because each cell krigs from up to nmax neighbours found within the search radius.

| case | cells | ranges (m) vs cell 25 m | time |
|---|---|---|---|
| earlier bench (short ranges) | 50k | small | 8.8 s (best case) |
| 50x50x20, ranges 500/500/30 | 50k | 20 cells lateral | 36.2 s unconditional, 34.3 s with 3 hard cells |

Do not read 8.8 s as typical. Browser-tab timings are not measured. A 200k-cell run with 500 m ranges exceeded 118 s and was killed, so no number exists for it.
Hard-data check: values are stored as float32, so compare with a tolerance (1e-6), not strict equality.

## Neighbour search speedup (measured)
Buckets.nearest now scans bucket shells outward and stops once the nmax-th candidate is closer than the next shell. The bucket key hash was also replaced: the old XOR hash collided and could return duplicate neighbours. Verified: on 3000 random points and 300 queries (nmax 12) the new search returns identical neighbour lists to the old one once both use the fixed key. Same-seed SGS output hash matches old vs new (8000 cells).
Measured (2 vCPU sandbox, ranges 500/500/30, 25 m cells, one hard cell): 8000 cells 2.19 s before, 0.51 s after. 50000 cells 3.97 s after (before not re-run). Timings depend on range/cell ratio.
