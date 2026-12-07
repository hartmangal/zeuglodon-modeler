# OPM verification (builder C, 2026-12-06)

Environment: pip --user opm 2026.10 and opm-simulators 2026.10 (python 3.10). Run `tools/opm-verify.sh [dir]`: builds the flat and ACTNUM sample decks, parses with the OPM parser, loads EclipseState, runs OPM Flow (BlackOilSimulator), and runs the SPE1CASE1 control (fetched from https://raw.githubusercontent.com/OPM/opm-tests/master/spe1/SPE1CASE1.DATA).

| Deck | Parse | Load | Run | Flow warnings/problems |
|---|---|---|---|---|
| SPE1CASE1 (control) | ok, 67 keywords | 10x10x3, 300 active | finished, 120 report steps | 1 / 0 |
| Flat sample (SAMPLE.DATA) | ok, 53 | 10x8x5, 400 active | finished, 3 report steps | 0 / 0 |
| ACTNUM sample (ACTNUM.DATA) | ok, 53 | 10x8x5, 339 active (of 400) | finished, 3 report steps | 0 / 0 |

ACTNUM sample: corner column i1-2 j1-2 all layers, layer 1 for i6-10, and cell (4,5,3) inactive. Flow results: first report step FOPT 500 sm3, P1 BHP 186.7 bar, I1 injects 600 sm3/d at BHP 216.6 bar.

Finding: Flow does not warn about COMPDAT in inactive cells. A test deck where well I1 sat only in inactive cells parsed, loaded and ran with 0 warnings and 0 problems, but I1 had BHP 0 and produced FOPT 272,621 vs 365,500 with I1 active. A range spanning an inactive cell is accepted and the inactive cell is skipped. So buildDeck now splits ranges into active runs and throws if a completion has no active cell, and checkDeck({actnum}) flags COMPDAT on inactive cells.

## Round 2: multi-well, multi-date schedule
`node tools/make-sample-deck.mjs DIR schedule` builds the ACTNUM grid with 4 wells (P1, P2, I1, I2) and 8 events on 6 dates (rate changes, shut, reopen, a reopen after a shut with a new rate, two events sharing one date). OPM 2026.10: parse ok (64 keywords), load ok (339 active), Flow finished, 8 report steps, 0 warnings, 0 problems. `tools/opm_check_schedule.py` compares Flow's WOPR/WWIR at the end of each interval with the state the events impose: all 32 well-interval values match (target rates within 1%, shut wells at 0). Not covered: BHP-limited switching, group controls, WELTARG-style changes.
The deck builder now allows several events on one date (one DATES record); an event on or before the start date is refused.
Also re-run after the Z factor (DAK), LGE and header changes: flat and ACTNUM decks still parse, load and run.

## Round 3: faulted grid with ACTNUM and fault NNCs
`node tools/make-faulted-deck.mjs DIR`: 12x8x6 corner-point grid from src/gridding.js (builder A's buildCornerPointGrid, not a separate faulted fixture), two crossing faults (i index 6 throw 25, j index 4 throw 15, so juxtaposition is not layer-on-layer), 8 inactive cells including cells next to the faults, wells on both sides. OPM 2026.10: parse ok, load ok (563 active), Flow finished, 0 warnings, 0 problems.
NNC check (`tools/opm_check_nnc.py`): OPM writes its own non-neighbour connections to the EGRID (NNC1/NNC2, 1-based global cell index). Flow found 155 pairs; faceConnections (gridding.js) predicted 155 pairs; the sets are identical (0 only in OPM, 0 only in ours). That checks which cells connect, not transmissibility values. Not checked: faults with dip or listric shape, j-axis only faults, grids with pinch-outs, NNC transmissibility and fault multipliers.

## Round 4: j-axis, dipping, listric, pinch-out, and builder A's fixture
All decks: OPM 2026.10 (pip opm), parse ok, load ok, Flow finished, 0 warnings, 0 problems. `node tools/make-faulted-deck.mjs DIR [base|jfault|dip|listric|pinch]`, then `tools/opm_run.py` and `tools/opm_check_nnc.py`.

| variant | OPM NNC | faceConnections | result |
|---|---|---|---|
| base (i+j) | 155 | 155 | identical |
| jfault (j axis, throw 35) | 57 | 57 | identical |
| dip (i 30 deg, j 20 deg) | 155 | 155 | identical |
| fixture from A (10x8x5, i + dipping j staircase, 24 inactive; `tools/make-fixture-deck.mjs`) | 96 | 96 | identical set |
| listric (i, throw 40, detach 2130) | 39 | 34 with the old edge-mean overlap, 39 with A's exact polygon overlap | identical after A's change |
| pinch (rows j>=6 zero thickness, ACTNUM left 1) | 39 | 33 old, 39 new with pinchTol 0.001 | identical after A's change |

All rows above use `faceConnections(grid, 1e-4, {pinchTol: 0.001})` from A's f3c gridding.js. Before it, OPM had 5 (listric) and 6 (pinch) extra pairs; OPM's TRANNNC for them was 0.29 (listric, all five) and 0.53 to 1.07 (pinch), i.e. real small face overlaps. The pinch case needs pinchTol, since Flow deactivates collapsed cells (432 active vs 576 by ACTNUM).
Not verified: transmissibility values vs A's areas, other grids.
