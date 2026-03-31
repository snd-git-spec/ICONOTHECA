# Theme term counts (working standard)

## Definitions

- **Per-file count:** number of strings in `src/config/terms/per-theme/<key>.js` (`module.exports = [ ... ]`).
- **Merged count:** `THEMES[key].terms.length` in `src/config/themes.js` after `node build-themes.js`. This unions CSV rows, per-theme JS, `terms-extended.js`, optional `per-theme-json/*.json`, and theme anchors — it is the list **search uses** for `randTerm` (beyond the first anchor draw).

## Target

- **Goal:** each theme should have **at least 200 merged terms** for broad API coverage, unless explicitly exempt (narrow or experimental themes).
- Track progress with the audit script and the `gapTo200` column in the CSV report.

## Filling every per-theme file to ≥200 strings

The repo includes **`scripts/fill-per-theme-min-200.js`**, which:

1. Reads merged `THEMES[key].terms` from **`src/config/themes.js`** (run **`node build-themes.js`** first).
2. Writes that list into **`src/config/terms/per-theme/<key>.js`** (so files stay aligned with CSV + anchors + previous merge).
3. If merged still has fewer than 200 unique strings, **appends** deduped museum/archive-style phrases until the file has at least 200.

```bash
node build-themes.js
node scripts/fill-per-theme-min-200.js
node build-themes.js
```

Padding phrases are generic on purpose; prefer replacing them over time with **collection-specific** names and object types. Narrow themes may rely more heavily on generated lines until you curate them.

## Audit

```bash
node build-themes.js
node scripts/audit-per-theme-term-counts.js --target=200 --csv=reports/theme-term-audit.csv
```

Options:

| Flag | Default | Meaning |
|------|---------|--------|
| `--target=N` | `200` | Gap column = `max(0, N - mergedTerms)` |
| `--min=N` | `20` | “Sparse” listing threshold for per-file only |
| `--csv=path` | `reports/theme-term-audit.csv` | CSV output path |
| `--no-merged` | off | Skip loading `themes.js` (per-file counts only) |

## Backfill workflow

1. Sort `reports/theme-term-audit.csv` by `gapTo200` descending (or filter by `group`).
2. Expand `src/config/terms/per-theme/<key>.js` with distinct, museum-relevant phrases.
3. Re-run `build-themes.js` and the audit until `mergedTerms >= 200` or the theme is marked exempt.
4. Check [src/config/build-parts/must-match-overrides.js](../src/config/build-parts/must-match-overrides.js) so new lines stay relevant for `isRelevant()`.
