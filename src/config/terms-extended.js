'use strict';
/**
 * Stub only — real lists are modular (one file per theme button / CSV key):
 *
 *   src/config/terms/per-theme/<themeKey>.js
 *   → module.exports = [ 'search phrase', … ];
 *
 * Optional last-step override:
 *   src/config/terms/per-theme-json/<themeKey>.json  (JSON array, replaces JS for that key)
 *
 * Loader: src/config/load-extended-terms.js
 * Docs: docs/PER-THEME-TERMS.md · scripts/README-split-tools.md
 * Audit: node scripts/audit-per-theme-term-counts.js
 * Rebuild: node build-themes.js
 */
module.exports = { EXTENDED_TERMS: {} };
