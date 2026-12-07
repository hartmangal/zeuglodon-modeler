# Data notice: F3 data and the scripts that read it

This repo contains no seismic or interpretation data files. The tools in tools/ read data you download yourself, and write their outputs outside the repo. Nothing derived from F3 is stored here. This repo ships no F3 data. The only data file under web/ is demo.geoproj.zip, which is synthetic.

Last checked: 2026-12-07 (all links and licence statements below).

## Datasets the scripts are written for

1. F3 Netherlands demo seismic (full cube, SEG-Y). Used by tools/f3-import.mjs, tools/f3-fullcube-surfaces.mjs and tools/f3-bench.mjs.
   - What it is: the F3 block demo data, North Sea, Netherlands: the dGB Earth Sciences OpendTect "F3 Demo 2023" project. The TerraNubis page lists "Original seismic: NAM" and "Original source: NLOG" and "Value added products: dGB Earth Sciences created the OpendTect project, computed derived attribute volumes and interpreted horizons." (https://terranubis.com/datainfo/F3-Demo-2023). NLOG (TNO's national subsurface data portal): https://www.nlog.nl/en/seismic-data. This NLOG link is the general seismic data page, not a page specific to the F3 block.
   - F3 can be obtained from the official TerraNubis page above. Header facts of the test copy used for the scripts: 651 x 951 traces, 462 samples at 4 ms, float32, UTM zone 31 / ED50.
   - Official source: the TerraNubis "F3 Demo 2023" package, https://terranubis.com/datainfo/F3-Demo-2023 (download link on that page: https://terranubis.com/download/F3_Demo_2023.zip/2; 7.6 GB uncompressed, 4.5 GB download). 
   - Licence: the TerraNubis page names the licence "Creative Commons 3.0" and links to https://creativecommons.org/licenses/by-sa/3.0/ (CC BY-SA 3.0). Taken from the page link; the licence deed text is not reproduced here. The same page also links a "TerraNubis Derivative Work License Agreement" (https://terranubis.com/downloads/Derivative-Work-Agreement-01112018.pdf, a form between a licensee and TerraNubis BV). It is an agreement for a party that creates derived work from the data and offers it on TerraNubis. We have not signed this agreement. It applies only to a party who signs it; if you plan to sell derived work via TerraNubis, see it and contact info@terranubis.com.
   - Acknowledgement requested by TerraNubis (verbatim from the page): "We thank dGB Earth Sciences for making the data available as an OpendTect project via their TerraNubis portal terranubis.com."

2. Two small F3 subvolumes (SEG-Y). Used by tools/f3-structural.mjs (the "dip-steered" and "similarity" files).
   - Source: github.com/equinor/segyio-notebooks (17.9 MB and 12.4 MB files); exact file paths are not recorded here. The repository's own licence is GNU LGPL v3.0 (GitHub licence field and LICENSE file). Its README (https://github.com/equinor/segyio-notebooks) says the Data folder holds "Two seismic volumes in SEGY format from the F3 dataset, offshore Netherlands, licensed CC-BY-SA: a similarity volume, and an amplitude volume (with dip steered median filter smoothing applied)". So the two subvolumes are CC BY-SA per that README (the CC version is not stated there), and the LGPL covers the repo's code. That the two files used by the script are these ones is not verified.

3. PZero F3 interpreted dataset (VTK .vtp: horizons and fault sticks). Used by tools/f3-interpreted.mjs through tools/vtp-import.mjs.
   - Source: github.com/gecos-lab/PZero_Seismicdata (folder final9/, 44 .vtp files read in the test).
   - Licence, as stated in the PZero README (https://github.com/gecos-lab/PZero_Seismicdata): the repository's GitHub licence field is Creative Commons Zero v1.0 Universal, but its README says: "F3 source data and adaptations, including the PZero interpretations, meshes and converted wells, retain CC BY-SA 3.0. Keep attribution, identify modifications and share adaptations under the same licence. The repository's CC0 licence covers its original code and documentation and does not replace the F3 data licence." So the interpretation data read by the scripts (.vtp) is CC BY-SA 3.0, not CC0. The README also says F3 seismic data originate from NAM through NLOG and thanks dGB Earth Sciences via TerraNubis.

## Licences: code vs data
- The code in this repo (including tools/ and the web app) is Copyright (c) 2026 Gal Hartman. All rights reserved; it is published for viewing and is not offered under an open-source licence. This does not apply to F3 data or files made from it: those stay under CC BY-SA 3.0 as above. The code is not a derivative of the data (it reads data the user supplies), so ShareAlike does not apply to the code. See LICENSE.
- F3-derived data stays under CC BY-SA 3.0 (and the licence of each dataset above). Using the scripts does not change the data's licence.
- Any file you create from F3 data with these scripts (derived horizons, grids, GRDECL, GeoProj projects) is an adaptation. Adaptations are treated as CC BY-SA 3.0: if you share them, credit dGB Earth Sciences and the F3 data providers, state the changes, and use the same licence. This is not legal advice.
- Attribution when sharing derived files: "F3 Netherlands demo data, dGB Earth Sciences (OpendTect), original seismic NAM via NLOG; TerraNubis; CC BY-SA 3.0." For PZero data: "gecos-lab/PZero_Seismicdata (F3 interpretations), CC BY-SA 3.0; original seismic NAM via NLOG; thanks to dGB Earth Sciences via TerraNubis."
- TerraNubis Open Seismic Repository policy (https://terranubis.com/osr) states each dataset is distributed under its own specified licence, free for personal use, with a contact for doubtful cases (info@terranubis.com).

## What the scripts change (modifications), read from their source
- tools/f3-import.mjs: reads SEG-Y headers and trace windows. Its picker produces a DERIVED surface: per trace, the position of an amplitude extremum in a time window (parabola refined). Holes are filled by repeated averaging of the four neighbours (fillNaN). Surfaces are labelled derived, not interpretations.
- tools/f3-structural.mjs: autotracks two horizons in the small subvolumes, smooths them with a median filter, finds a fault-line candidate from the similarity attribute (a data-derived candidate, not an interpretation), builds a corner-point grid, writes GRDECL and a GeoProj zip.
- tools/f3-fullcube-surfaces.mjs: cross-checks the time axis against the subvolume, then derives horizons over the full survey in a time window of 76 samples; writes raw float32 surface files.
- tools/f3-bench.mjs: builds corner-point grids from those derived surfaces (optionally refined) to measure time and memory. It forces a minimum thickness of 4 ms between surfaces (per the source).
- tools/vtp-import.mjs: reads .vtp files (points, lines). No change to the data.
- tools/f3-interpreted.mjs: rotates PZero points into a local frame along the strike of a chosen fault group (default 6 degrees, origin E620000 N6077000, EPSG:23031), negates z (the files store it negated) so z is ms TWT positive down, fits a plane to each fault, estimates throw from horizon jumps, removes the fault steps from the base surface, and resamples the horizon points onto a regular grid (default 50 m cells) with inverse-distance weighting (weight 1 / (d^2 + 25), search radius growing from 2 to 8 cells until at least 3 points are found; cells with fewer stay empty). Output: a corner-point grid with fault geometry, z in ms TWT, no velocity applied, so volumes from it are meaningless.

All outputs are in two-way time (ms TWT), not depth. They are test structures, not an interpretation of the field.

## Unverified items (summary)
The text of the CC BY-SA 3.0 licence deed (only the link target was checked); whether the TerraNubis Derivative Work License Agreement applies to a given use; whether the two subvolume files used by tools/f3-structural.mjs are the ones the segyio-notebooks README describes; an NLOG page specific to the F3 block.
