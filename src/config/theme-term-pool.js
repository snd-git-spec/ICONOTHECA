'use strict';
/**
 * Expanded term/anchor pools for a theme key: parent + all keys that MERGE_INTO into it
 * (transitive). Used so hidden children still contribute queries when the user picks the parent.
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

function expandedTermsForTheme(key) {
  const parts = [];
  if (THEMES[key] && THEMES[key].terms && THEMES[key].terms.length) {
    parts.push(THEMES[key].terms);
  }
  for (const c of mergedDescendantKeys(key)) {
    if (THEMES[c] && THEMES[c].terms && THEMES[c].terms.length) {
      parts.push(THEMES[c].terms);
    }
  }
  const merged = mergeDedupeStrings(parts);
  return merged.length ? merged : (key ? [key] : []);
}

function isMergeParent(key) {
  return mergedDescendantKeys(key).length > 0;
}

module.exports = {
  mergeRoot,
  mergedDescendantKeys,
  expandedAnchorsForTheme,
  expandedTermsForTheme,
  isMergeParent,
};
