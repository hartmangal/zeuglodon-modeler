---
id: act-deck
title: Build a simulator deck
type: action
app_version: 0.2.0-ui
keywords: deck data eclipse wells owc goc datum permeability kvkh
related: wf-deck
controls: act-deck
reviewed: 2026-12-07
---
Assemble an Eclipse-style deck.

Before you start: Grid selected, tables computed.

1. Open **Deck export (no simulation)**.
2. Set title, start, end, datum, pressure, OWC, GOC, rock settings.
3. Choose permeability and kv/kh.
4. Edit **Wells JSON** (i, j, k1, k2 are 1-based; type PROD or INJ).
5. Click **Build deck**.

Expected result: Message "deck built (N lines)", the checker result ("no errors" when clean), and the two download buttons become enabled.

Common problems: The app never runs a simulation.
