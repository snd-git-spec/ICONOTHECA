# One file per theme (search terms)

See also **`scripts/README-split-tools.md`** (export / JSON dump / legacy tools).

Each UI theme key has **one module**:

`src/config/terms/per-theme/<themeKey>.js`

```js
'use strict';
module.exports = [
  'search phrase one',
  'search phrase two',
];
```

- **Edit** that file, then run **`node build-themes.js`**.
- **`terms-extended.js`** is intentionally empty (`EXTENDED_TERMS: {}`); all extended lists live under `per-theme/`.
- Optional JSON overrides (same key): `src/config/terms/per-theme-json/<themeKey>.json` (array of strings), applied **after** the `.js` module.

## Other pieces (not per-theme files)

| What | Where |
|------|--------|
| CSV baseline terms + section/label | `THE ICONOTHECA — Thematic Parameters & Search Terms.csv` |
| First-round anchor phrases | `src/config/build-parts/anchor-overrides.js` |
| Relevance (`MUST_MATCH`) | `src/config/build-parts/must-match-overrides.js` |
| Merged themes output (generated) | `src/config/themes.js` |

The build **merges** (deduped): `per-theme/*.js` → previous `themes.js` terms → CSV → **anchor phrases**, so short CSV rows still get anchor strings as extra search terms.

## Audit term counts

```bash
node scripts/audit-per-theme-term-counts.js
```

Lists themes with fewer than N terms after a dry merge (see script header).

## Automation and policy

Bulk term optimization, `policy.json`, facet coverage, auditor columns, and smoke workflow are documented in **[TERM_OPTIMIZATION_PLAYBOOK.md](TERM_OPTIMIZATION_PLAYBOOK.md)**.
