# Pilot curation (deep audit plan)

## Decisions

### `alchemy` — restore merged term pool (P0)

- **Issue:** [`src/config/terms/per-theme-json/alchemy.json`](../src/config/terms/per-theme-json/alchemy.json) (removed) **replaced** the full [`per-theme/alchemy.js`](../src/config/terms/per-theme/alchemy.js) list (~521 strings) with ~80 optimizer-style lines, dropping coverage below the 200-term standard.
- **Action:** Removed the JSON override so the authoritative extended list in `alchemy.js` merges correctly again (**521** merged terms after `build-themes.js`).
- **Do not** apply `term_optimize.py` wholesale output for this theme without review — dry-run selected only ~52 terms from 604 rows; that would gut the pool.

### `mamluk_art` — MUST_MATCH breadth (P1)

- **Issue:** Heuristic `riskScore` flagged the theme partly due to **one** MUST_MATCH token (`Mamluk`), which is brittle for sparse metadata.
- **Action:** Expanded [`must-match-overrides.js`](../src/config/build-parts/must-match-overrides.js) `mamluk_art` with additional catalog-style phrases (Bahri/Burji, media, regions). **17** tokens after build.

### `calima` — smoke / strict guard

- **Action:** No term list edits in this pilot (already has broad MUST_MATCH in overrides). Re-run Discover smoke when convenient per [`docs/singular-search-smoke-keys.md`](../docs/singular-search-smoke-keys.md).

## Tool outputs (reference)

| Artifact | Path |
|----------|------|
| Auditor (pilot slice) | `tools/_audit_pilot.csv` |
| Optimizer dry-run | `tools/optimized/_preview/` (not merged into `src/`) |
| Diversity probe | run logged in CI log; optional JSON from `term_result_diversity_probe.py` |

## Python environment

Use a **venv** with **Python 3.12** and `tools/requirements-term-audit.txt` (see [`docs/TERM_OPTIMIZATION_PLAYBOOK.md`](../docs/TERM_OPTIMIZATION_PLAYBOOK.md) update). macOS/Homebrew Python 3.13 may lack compatible `torch` wheels for pinned versions.
