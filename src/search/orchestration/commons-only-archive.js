'use strict';

/**
 * Single-archive runs that only hit Wikimedia Commons (keyword, category, or MFA-deep) — metadata is
 * often too thin for MUST_MATCH / isRelevant() on every row; strict P1 starved the pool at 0 (user: pool 0 @ 15s).
 */
function isCommonsBackedOnlyArchive(singleArchive, sourcesToQuery) {
  if (!singleArchive || !sourcesToQuery || !sourcesToQuery.length) return false;
  return sourcesToQuery.every(function(fn) {
    var n = fn && fn.name;
    return n === 'fetchWikimedia' || n === 'fetchWikimediaCategory' || n === 'fetchMfa';
  });
}

module.exports = { isCommonsBackedOnlyArchive };
