# Deep audit — priority queue, pilot themes, batch tiers

Generated as part of the theme-term deep audit plan. Re-run after `node build-themes.js` and `node scripts/audit-per-theme-term-counts.js --target=200 --csv=reports/theme-term-audit.csv`.

## Batch tiers (process order)

| Tier | Criteria | Action |
|------|----------|--------|
| **P0** | Merged terms &lt; 200, or largest `gapTo200` | Fix merge/source-of-truth first (often `per-theme-json` overriding a large `per-theme/*.js`). |
| **P1** | `riskScore` ≥ 65 and low `mm` (MUST_MATCH token count) | `term_auditor.py` + expand MUST_MATCH via `must-match-overrides.js` if needed; curator pass. |
| **P2** | High average risk by CSV section (see `theme-group-risk-summary.txt`) | Batch by section: RITUAL & EPHEMERA, PRINTS & GRAPHICS, MANUSCRIPTS & BOOKS, … |
| **P3** | Remaining themes | Periodic `term_optimize.py` dry-run + spot checks. |

## Pilot themes (end-to-end template)

| Theme | Role | Rationale |
|-------|------|-----------|
| **`alchemy`** | Coverage / merge hygiene | Only theme with merged &lt; 200: `per-theme-json/alchemy.json` was replacing ~521 `per-theme` strings with ~80. Removing the JSON override restores full list + CSV + anchors. |
| **`calima`** | Strict smoke / MUST_MATCH | Listed in `docs/singular-search-smoke-keys.md` (strict bucket guard). Validate terms + noise guards after any bulk edit; minimal additive changes only. |
| **`mamluk_art`** | High automation risk | Top `riskScore` (low MUST_MATCH breadth in heuristic). Good test for `term_auditor.py` + policy columns. |

## Artifacts

- `reports/theme-term-audit.csv` — full sortable list (`gapTo200`, `riskScore`, `mergedTerms`, `mmCount`).
- `reports/theme-audit-top-gaps.md` — snapshot of high-risk rows.
- `reports/theme-group-risk-summary.txt` — section averages for batching.
