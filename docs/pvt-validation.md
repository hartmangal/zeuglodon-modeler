# PVT validation against published reference points (builder C, 2026-12-06)

Correlations in src/dynamic.js are public correlations, not lab data. Reference points below are pinned in tests/dynamic.test.mjs. Deviations are shown as found.

| Check | Ours | Reference | Deviation | Test tolerance |
|---|---|---|---|---|
| Standing Pb, 37.9 API, gg 0.804, Rs 769, 120 F | 2316.1 psia | 2316 psia (Standing as computed in PetroWiki Example 6.1) | +0.006% | 0.1% |
| Standing Pb vs measured Pb, same oil | 2316 | 2479 psia measured | -6.6% | 8% |
| Standing Bob, same oil | 1.3994 | 1.410 (Standing, PetroWiki) | -0.75% | 1% |
| Standing Bob vs measured | 1.3994 | 1.398 measured | +0.1% | 1% |
| Standing Pb, 350 scf/STB, gg 0.75, 30 API, 200 F | 1890 psia | 1930 psia (Lyons, chart reading, Fig 1.2) | -2.0% | 3% |
| Beggs-Robinson dead oil mu, same oil at 120 F | 4.06 cp | 1.67 cp measured | +143% | pinned at 4.06 (OFF, see below) |
| Live-oil mu (our saturated formula) fed the measured dead mu 1.67 | 0.434 cp | 0.401 cp measured | +8% | 10% |
| Hall-Yarborough Z, Tpr 1.7 and 2.0, Ppr 0.5 to 6.5 | | digitised Standing-Katz chart | max 0.63% | 1% |
| Hall-Yarborough Z, Tpr 1.1 | | same | up to +11.1% (Ppr 1.5) | 12% |
| Hall-Yarborough Z, Tpr 1.05 | | same | up to +22.5% (Ppr 1.5) | 23% |

Findings
- Standing Rs/Pb/Bo are faithful to the published equations and match the published worked example. Against lab data the error is the correlation's own (Pb -6.6% on this oil).
- Beggs-Robinson dead-oil viscosity is implemented as published (same equation as the Restec form with a1 = 7.816432) but over-predicts badly for this 37.9 API oil at 120 F (4.06 cp vs 1.67 measured). Treat dead and live oil viscosity as order of magnitude only; replace with lab data. The saturated-viscosity formula itself is fine when given a measured dead viscosity.
- Hall-Yarborough Z is within 1% of the chart for Tpr >= 1.7 and wrong by 11 to 22% near Tpr 1.05 to 1.1. blackOilTables now warns when the gas Tpr is below 1.2.
- Vasquez-Beggs co and Lee-Gonzalez-Eakin viscosity: the formulas match the published forms (bauercalc.com for co; courses.ems.psu.edu/png520/m19_p4.html for LGE). No published numeric example was found, so only range and sign tests exist. NOT numerically verified. Vasquez-Beggs co also normally uses gas gravity corrected to 100 psig separator pressure; we use the raw value.
- The PetroWiki example's Standing Bob of 1.410 differs from our 1.3994 by 0.75%. The cause is not established (the page shows its equations as images); it may be a different gas gravity or oil density input.

Sources
- https://onepetro.org/spe/general-information/1296/Calculating-PVT-properties (Table 6.12 inputs, Standing 2316 psia and 1.410, measured 2479 psia, 1.398, 1.67 cp, 0.401 cp)
- https://epdf.tips/working-guide-to-reservoir-engineering.html (Lyons, 1930 psia chart example)
- https://f0nzie.github.io/zFactor/articles/Hall-Yarborough.html (chart values and HY results; our HY reproduces their z.correlation matrix to 4 digits)
- http://www.pvtsar.restec.com/posts/resources/pvt-correlations/11-dead-oil-viscosity/ (Beggs-Robinson coefficients)

## Round 2 (2026-12-06)
- Z factor is now Dranchuk-Abou-Kassem (zDAK), Hall-Yarborough kept as zHallYarborough for comparison. Deviation from the digitised Standing-Katz chart (same 28 points): Tpr 2.0 max 0.50%, Tpr 1.7 max 0.94%, Tpr 1.1 max +4.97%, Tpr 1.05 max +12.8% (Ppr 1.5 and 2.5). Hall-Yarborough was 0.43 / 0.63 / 11.1 / 22.5%. Near-critical error is reduced, not removed; the Tpr < 1.2 warning stays (text now says up to 13%).
- Oil viscosity: blackOilTables returns `notes: [VISCOSITY_NOTE]`, and every deck carries the same text as a `-- NOTE:` comment.
- Cross-check of Beggs-Robinson, Standing Rs and Vasquez-Beggs co against Jansen, Nodal Analysis of Oil and Gas Production Systems, answers 2.9 to 2.11 (https://onepetro.org/books/book/45/chapter/12283514/Answers-to-Questions): 910 kg/m3 oil, 76 C, Pb 19.5 MPa, p 22 MPa. B-R dead oil 7.03 cp vs printed 7.0 (0.5%); Standing Rs 106.89 vs 106.65 sm3/sm3 (0.2%); B-R live oil 1.14 vs printed 1.1 cp (two digits printed); Vasquez-Beggs co 1.716e-9 vs printed 1.71e-9 1/Pa (0.4%). Caveats: gas gravity taken as density / 1.2255 kg/m3 (my assumption); the co result matches only with Rs 106.6 sm3/sm3, not the 90.5 shown in the printed substitution (looks like a typo in the source). The B-R dead-oil formula is therefore right here, and the +143% error in the PetroWiki case is the correlation's behaviour for that oil, not an implementation bug.
- Vasquez-Beggs SI coefficients (-2541, 27.8, 31.0, -959, 1784e3/rho) are the field coefficients converted; numerators agree within 1% (test).
- Lee-Gonzalez-Eakin: no published numeric example could be reproduced (the Petroskills example 2 results are in an image behind a bot challenge, not fetched; Jansen's gas example uses Dempsey, not LGE; doi 10.2118/1340-pa not retrievable). Found instead that the code used the rounded textbook coefficients (K 9.4/0.02/209/19, X 3.5/986/0.01, Y 2.4-0.2X), which are 3 to 4% below the original-fit coefficients printed in SPE 75721 (Londono), eqs 5 to 7 (K 9.379/0.01607/209.2/19.26, X 3.448/986.4/0.01009, Y 2.447-0.2224X): -2.9% at 0.72 gg 140 F 2000 psia, -4.2% at 0.75 gg 180 F 4000 psia. The code now uses the original-fit set. Source: https://blasingame.engr.tamu.edu/0_TAB_Public/TAB_Publications/SPE_075721_(Londono)_Gas_Density_y_Viscosity.pdf . Still not numerically verified against lab data.
