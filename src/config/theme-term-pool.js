'use strict';
/**
 * Expanded term/anchor pools for a theme key: parent + all keys that MERGE_INTO into it
 * (transitive). Used so hidden children still contribute queries when the user picks the parent.
 *
 * Where the strings come from (same as the rest of search):
 * - **You edit** `src/config/terms/per-theme/<themeKey>.js` (and optional `per-theme-json/`, CSV) —
 *   see `docs/PER-THEME-TERMS.md`.
 * - **`node build-themes.js`** merges those into **generated** `./themes.js` (plus anchors, merge-into, etc.).
 * - **This module only reads** `require('./themes.js')` at runtime — there is no parallel term list.
 *   Mosaic/search/mosaic batch all draw from that same `THEMES` + `THEME_ANCHORS` data.
 */
const { MERGE_INTO } = require('./build-parts/merge-into.js');
const { THEME_ANCHORS, THEMES } = require('./themes.js');

/** @type {Map<string, string>} */
const _rootCache = new Map();

function mergeRoot(key) {
  if (!key) return key;
  const c = _rootCache.get(key);
  if (c !== undefined) return c;
  const seen = new Set();
  let x = key;
  while (MERGE_INTO[x] && !seen.has(x)) {
    seen.add(x);
    x = MERGE_INTO[x];
  }
  _rootCache.set(key, x);
  return x;
}

function mergedDescendantKeys(parent) {
  const out = [];
  for (const child of Object.keys(MERGE_INTO)) {
    if (child === parent) continue;
    if (mergeRoot(child) === parent) out.push(child);
  }
  return out;
}

function mergeDedupeStrings(arrays) {
  const seen = new Set();
  const out = [];
  for (const arr of arrays) {
    if (!arr) continue;
    for (const t of arr) {
      const s = String(t).trim();
      if (!s) continue;
      const k = s.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

function expandedAnchorsForTheme(key) {
  const parts = [];
  if (THEME_ANCHORS[key] && THEME_ANCHORS[key].length) parts.push(THEME_ANCHORS[key]);
  for (const c of mergedDescendantKeys(key)) {
    if (THEME_ANCHORS[c] && THEME_ANCHORS[c].length) parts.push(THEME_ANCHORS[c]);
  }
  return mergeDedupeStrings(parts);
}

function pushThemeTermArrays(themeKey, parts) {
  const raw = THEMES[themeKey];
  if (Array.isArray(raw) && raw.length) {
    parts.push(raw);
  } else if (raw && raw.terms && raw.terms.length) {
    parts.push(raw.terms);
  }
}

function expandedTermsForTheme(key) {
  const parts = [];
  pushThemeTermArrays(key, parts);
  for (const c of mergedDescendantKeys(key)) {
    pushThemeTermArrays(c, parts);
  }
  const merged = mergeDedupeStrings(parts);
  return merged.length ? merged : (key ? [String(key).replace(/_/g, ' ')] : []);
}

function isMergeParent(key) {
  return mergedDescendantKeys(key).length > 0;
}

/**
 * One theme’s search strings: expanded terms ∪ anchors, deduped (same merge search/mosaic use per key).
 */
function expandedTermsAndAnchorsMergedForTheme(key) {
  return mergeDedupeStrings([expandedTermsForTheme(key), expandedAnchorsForTheme(key)]);
}

/**
 * Lazy cache: deduped union of every distinct string from `expandedTermsAndAnchorsMergedForTheme(k)` for
 * all `k` in `THEMES` — i.e. the same vocabulary as `terms/per-theme/*` after build, not a separate pool.
 */
let _allExpandedTermsDedupedCache = null;

function getAllExpandedSearchTermsDeduped() {
  if (_allExpandedTermsDedupedCache && _allExpandedTermsDedupedCache.length) {
    return _allExpandedTermsDedupedCache;
  }
  const seen = Object.create(null);
  const out = [];
  const keys = Object.keys(THEMES);
  let ki;
  let ti;
  let pool;
  let tok;
  let klow;
  for (ki = 0; ki < keys.length; ki++) {
    pool = expandedTermsAndAnchorsMergedForTheme(keys[ki]);
    for (ti = 0; ti < pool.length; ti++) {
      tok = String(pool[ti] || '').trim();
      if (!tok) continue;
      klow = tok.toLowerCase();
      if (seen[klow]) continue;
      seen[klow] = true;
      out.push(tok);
    }
  }
  if (!out.length) out.push('art');
  _allExpandedTermsDedupedCache = out;
  return _allExpandedTermsDedupedCache;
}

module.exports = {
  mergeRoot,
  mergedDescendantKeys,
  expandedAnchorsForTheme,
  expandedTermsForTheme,
  isMergeParent,
  expandedTermsAndAnchorsMergedForTheme,
  getAllExpandedSearchTermsDeduped,
};
