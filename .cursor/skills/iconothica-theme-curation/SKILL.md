---
name: iconothica-theme-curation
description: Curates Iconothica search terms—merged term targets, audits, padding removal, Python term auditor/optimizer playbook, MUST_MATCH alignment, and authoritative-extended-keys. Use when expanding terms, gap to 200, policy.json, facet coverage, mechanical padding, theme-term-audit CSV, bulk term optimization, or noise after term changes.
disable-model-invocation: true
---

# Iconothica theme term curation

## Always run the build after term edits

```bash
node build-themes.js
```

Baseline layout: **[docs/PER-THEME-TERMS.md](../../../docs/PER-THEME-TERMS.md)**.

## Count targets and audits

- **Working standard:** merged `THEMES[key].terms.length` goals and audit flags — **[docs/theme-term-standard.md](../../../docs/theme-term-standard.md)**.
- **Node audit** (requires fresh `themes.js`):

  ```bash
  node build-themes.js
  node scripts/audit-per-theme-term-counts.js --target=200 --csv=reports/theme-term-audit.csv
  ```

- **Backfill / min-200 helper** (see script header in repo):

  ```bash
  node build-themes.js
  node scripts/fill-per-theme-min-200.js
  node build-themes.js
  ```

- **Strip mechanical padding** when replacing generic filler lines: `node scripts/strip-mechanical-padding-terms.js` (read script header for flags).

## Relevance and noise

- Broadening terms often requires tightening **`src/config/build-parts/must-match-overrides.js`** so `isRelevant()` still rejects off-theme hits.
- After `MUST_MATCH` or strict-bucket changes, spot-check **[docs/singular-search-smoke-keys.md](../../../docs/singular-search-smoke-keys.md)**.

## Python playbook (policy, facets, optimizer)

Full pipeline (auditor → optimizer → regression): **[docs/TERM_OPTIMIZATION_PLAYBOOK.md](../../../docs/TERM_OPTIMIZATION_PLAYBOOK.md)**.

Key gotcha from that doc: **`per-theme-json/<key>.json` replaces** the entire `per-theme/<key>.js` list for that key—verify merged `THEMES[key].terms.length` after any JSON add.

## Wholesale list replacement

When rebuilding a theme list so old merged strings must not resurrect, add the key to **`src/config/build-parts/authoritative-extended-keys.js`** (see playbook “Authoritative per-theme lists”).

## Batches and risk tiers

**[reports/PILOT_THEMES_AND_BATCHES.md](../../../reports/PILOT_THEMES_AND_BATCHES.md)** — tier picks and `theme-group-risk-summary` pointers.

Prefer **small PRs** per section so `must-match-overrides.js` and smoke keys stay reviewable.
