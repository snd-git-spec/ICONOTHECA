'use strict';

const { expandedTermsForTheme } = require('../../config/theme-term-pool');
const { backendFamilyForFetcher } = require('../orchestration/source-selector');

function fnv1a32(str) {
  var h = 2166136261;
  var s = String(str);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Per-fetcher query string so concurrent APIs are not all identical (reduces duplicate hits across museums).
 * Stable for a given (runSalt, fetcherName, baseTerm, themeKey).
 */
function effectiveQueryTerm(themeKey, baseTerm, fetcherName, runSalt) {
  if (!themeKey || !fetcherName) return baseTerm;
  var base = baseTerm != null && baseTerm !== '' ? String(baseTerm) : '';
  if (!base) return baseTerm;
  var pool = expandedTermsForTheme(themeKey);
  if (!pool || pool.length < 2) return baseTerm;
  var family = backendFamilyForFetcher(fetcherName);
  // Museum/library APIs are much more brittle than Wikimedia-style search; keep them on the selected
  // broad term and only vary aggressively on the wider-text backends.
  if (
    family !== 'wikimedia' &&
    family !== 'openlibrary' &&
    family !== 'internetarchive' &&
    family !== 'europeana' &&
    family !== 'openverse'
  ) {
    return baseTerm;
  }
  var h = fnv1a32(String(runSalt) + '\0' + fetcherName + '\0' + themeKey + '\0' + base);
  var varyPct = family === 'wikimedia' ? 42 : 18;
  if ((h % 100) >= varyPct) return baseTerm;
  var shortlist = pool.filter(function(term) {
    var s = String(term || '').trim();
    if (!s) return false;
    if (s.length > 48) return false;
    var words = s.split(/\s+/).length;
    return words >= 1 && words <= 4;
  });
  var picks = shortlist.length ? shortlist : pool;
  var idx = (h >>> 8) % picks.length;
  var pick = picks[idx];
  var baseLow = base.toLowerCase();
  if (String(pick).toLowerCase() === baseLow) {
    pick = picks[(idx + 1 + ((h >>> 16) % Math.max(1, picks.length - 1))) % picks.length];
  }
  return pick != null ? pick : baseTerm;
}

module.exports = { effectiveQueryTerm, fnv1a32 };
