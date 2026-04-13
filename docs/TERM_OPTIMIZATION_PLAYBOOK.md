# Term optimization playbook

This document ties together the **policy layer**, **facet coverage**, **auditor**, **optimizer**, **build**, and **smoke checks** for Iconothica theme search terms.

## Pipeline overview

1. **Sources of truth (modular):** [`src/config/terms/per-theme/*.js`](../src/config/terms/per-theme/) and optional [`src/config/terms/per-theme-json/*.json`](../src/config/terms/per-theme-json/) (JSON overrides the JS list for that key). See [PER-THEME-TERMS.md](PER-THEME-TERMS.md).
2. **Merge:** `node build-themes.js` produces [`src/config/themes.js`](../src/config/themes.js) (CSV + anchors + extended terms).
3. **Audit:** `python tools/term_auditor.py` — relevance, noise, optional live probes, **policy columns** (`policy_blocked`, `template_glue_score`, …).
4. **Optimize:** `python tools/term_optimize.py` — variants, embeddings, optional probes, **policy penalties / blocks**, **facet-aware greedy selection** (see `tools/term_tools/policy.json`, `facets/seeds.json`).
5. **Regression:** `python tools/check_term_quality.py` — optional CI-style thresholds on block rate and mean template glue.
6. **Result diversity (optional):** `python tools/term_result_diversity_probe.py --themes key1,key2` — samples Europeana result **types** for a few queries per theme.
7. **Search smoke:** After `MUST_MATCH` or term changes, spot-check [singular-search-smoke-keys.md](singular-search-smoke-keys.md).

## Python environment (auditor / optimizer)

- Prefer **Python 3.10–3.12** with a project venv: `python3.12 -m venv .venv && .venv/bin/pip install -r tools/requirements-term-audit.txt` and `.venv/bin/python -m spacy download en_core_web_md`.
- Some macOS installs ship **Python 3.13** without compatible **torch** wheels for the pinned stack; use 3.12 if `pip install` fails.
- Run tools via `.venv/bin/python tools/term_auditor.py …` so CI and laptops match.

## Inventory and batch tiers

- After `node build-themes.js`, run `node scripts/audit-per-theme-term-counts.js --target=200 --csv=reports/theme-term-audit.csv`.
- See **[reports/PILOT_THEMES_AND_BATCHES.md](../reports/PILOT_THEMES_AND_BATCHES.md)** for tier definitions (P0–P3), pilot theme picks, and pointers to `reports/theme-group-risk-summary.txt`.
- **Per-theme JSON gotcha:** a file in `per-theme-json/<key>.json` **replaces** the entire `per-theme/<key>.js` array for that key (last writer in [`load-extended-terms.js`](../src/config/load-extended-terms.js)). Accidentally checking in a short optimizer preview can collapse a 500+ term list to dozens—verify merged `THEMES[key].terms.length` after any JSON add.

## Key files

| File | Purpose |
|------|---------|
| [`tools/term_tools/policy.json`](../tools/term_tools/policy.json) | Hard/soft blocks, pattern-family caps, facet weight |
| [`tools/term_tools/facets/seeds.json`](../tools/term_tools/facets/seeds.json) | Keyword buckets per variant profile for facet tagging |
| [`tools/term_tools/seed_libraries.json`](../tools/term_tools/seed_libraries.json) | Curated seed phrases by coarse CSV bucket (optional manual merge) |
| [`tools/term_tools/golden_examples.json`](../tools/term_tools/golden_examples.json) | Example good/bad strings for manual regression |
| [`tools/term_optimize.md`](../tools/term_optimize.md) | Optimizer CLI details |

## Authoritative per-theme lists

Some keys use **[`src/config/build-parts/authoritative-extended-keys.js`](../src/config/build-parts/authoritative-extended-keys.js)** so `build-themes.js` does **not** re-merge stale strings from the previous `themes.js` into that theme. Add a key there after a major cleanup of `terms/per-theme/*.js`. Current keys include `alchemy` and `alchemy_world`.

## Pilot batch (`alchemy_world`)

- [`src/config/terms/per-theme/alchemy_world.js`](../src/config/terms/per-theme/alchemy_world.js) is in **[`authoritative-extended-keys.js`](../src/config/build-parts/authoritative-extended-keys.js)** so old merged strings are not resurrected.
- List was rebuilt with **`term_optimize.py`** (offline: embeddings + `policy.json` + cluster caps). Recommended flags that balance **API-style variants** (illustration/engraving tails) against **duplicate storms**: `--max-variants-per-source 2`, `--cluster-threshold 0.90`, `--max-per-cluster 4`, `--top-source-terms 80`, `--max-output-terms` set to your target list size (e.g. 145–250). Preview output: `tools/optimized/_preview_<key>/`.
- No `per-theme-json/alchemy_world.json` override (JSON would replace the JS list for that key).

## Systematic batch (repeat per theme)

1. **Snapshot** (merged CSV + anchors + extended terms):  
   `node tools/export_themes_json.js > tools/themes_snapshot.json`
2. **Auditor** (optional slice):  
   `python tools/term_auditor.py --snapshot-json tools/themes_snapshot.json --themes <key> --include-per-theme-files --output-csv tools/_audit_<key>.csv`
3. **Optimize (dry-run first):** see [`term_optimize.md`](../tools/term_optimize.md). Convenience script:  
   `./tools/run_term_optimize_theme.sh <key>`
4. **Review** `tools/optimized/_preview_<key>/audit_before_after.csv` — if too many near-duplicate “illustration/engraving” stacks, lower `--max-variants-per-source` or raise `--cluster-threshold`.
5. **Merge** the `terms` array into `src/config/terms/per-theme/<key>.js` (or `--emit-per-theme-json-dir` if you prefer JSON). Add `<key>` to **`authoritative-extended-keys.js`** when replacing a bloated list wholesale; remove stale **`per-theme-json/<key>.json`** if it would override good JS.
6. **Build + regression:**  
   `node build-themes.js`  
   `node tools/export_themes_json.js > tools/themes_snapshot.json`  
   `python tools/check_term_quality.py --snapshot-json tools/themes_snapshot.json --themes <key>`
7. **Search smoke** if `MUST_MATCH` or strict behaviour: [singular-search-smoke-keys.md](singular-search-smoke-keys.md).

## Met vs Europeana probes

The Met collection API may return **HTTP 403** under automation or rate limits. When that happens, treat live optimization and audit bands as **Europeana-led** until access is stable. See the docstring in [`tools/term_tools/api_probes.py`](../tools/term_tools/api_probes.py).

## Tuning workflow

1. Run the auditor on a slice (`--themes`, `--max-terms-per-theme`).
2. Sort CSV by `template_glue_score` or filter `policy_blocked`.
3. Adjust `policy.json` (substrings, family regex caps, `facet_coverage_weight`).
4. Re-run `term_optimize` (dry-run first), inspect `audit_before_after.csv`.
5. Emit `per-theme-json` if satisfied; run `build-themes.js`; run smoke keys.

## MUST_MATCH and strict buckets

Themes listed in [singular-search-smoke-keys.md](singular-search-smoke-keys.md) (e.g. `calima`, `bactrian`) may need [`must-match-overrides.js`](../src/config/build-parts/must-match-overrides.js) updates when term lists change materially.

## Scaling beyond the pilot

- Process **batches** by CSV section or by descending `riskScore` / `gapTo200` from `reports/theme-term-audit.csv` (see [reports/PILOT_THEMES_AND_BATCHES.md](../reports/PILOT_THEMES_AND_BATCHES.md)).
- Prefer **small PRs** per section or tier so `must-match-overrides.js` and smoke keys stay reviewable.
- Optional pilot notes and decisions: [reports/CURATE_PILOT_NOTES.md](../reports/CURATE_PILOT_NOTES.md).
