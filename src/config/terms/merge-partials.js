'use strict';
/**
 * Merge partial EXTENDED_TERMS objects. Duplicate theme keys concatenate arrays
 * (order preserved: earlier partials first).
 */
function mergeExtendedPartials(partials) {
  const out = {};
  for (const p of partials) {
    if (!p || typeof p !== 'object') continue;
    for (const key of Object.keys(p)) {
      const arr = p[key];
      if (!Array.isArray(arr)) continue;
      if (!out[key]) out[key] = [];
      out[key] = out[key].concat(arr);
    }
  }
  return out;
}

module.exports = { mergeExtendedPartials };
