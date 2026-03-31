'use strict';

/**
 * Per-search counters for theme noise guards (diagnostics).
 * reset() at start of doSearch; snapshot() merged into buildSearchResult / console logs.
 */
var byGuard = Object.create(null);
var bucketEarly = Object.create(null);

function reset() {
  byGuard = Object.create(null);
  bucketEarly = Object.create(null);
}

/** Called from isRelevant whenever a theme-specific noise guard runs. */
function recordGuardInvocation(guardName, dropped) {
  if (!byGuard[guardName]) byGuard[guardName] = { invoked: 0, dropped: 0 };
  byGuard[guardName].invoked++;
  if (dropped) byGuard[guardName].dropped++;
}

/** Bucket pool runs astrology / CoS guards before isRelevant when skipRelevance — count early drops only. */
function recordBucketEarly(themeKey, guardName) {
  var k = themeKey + '.' + guardName;
  bucketEarly[k] = (bucketEarly[k] || 0) + 1;
}

function snapshot() {
  return { noiseGuardByGuard: byGuard, noiseGuardBucketEarlyDrop: bucketEarly };
}

module.exports = {
  reset,
  recordGuardInvocation,
  recordBucketEarly,
  snapshot,
};
