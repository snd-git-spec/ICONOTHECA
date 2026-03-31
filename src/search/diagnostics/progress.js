'use strict';

const { sourceLabelFor, mergedSourceCountsForProgress } = require('../orchestration/source-selector');

/**
 * Query-start audit trail + optional onProgress payloads for doSearch.
 * @param {object} opts
 * @param {function|null|undefined} opts.onProgress
 * @param {number} opts.searchT0
 * @param {function(): object} opts.getBuckets
 * @param {unknown[]} opts.sourcesToQuery
 * @param {boolean} opts.allowWikiCats
 * @param {function(): number} opts.totalBuckets
 * @param {object} opts.THEMES — from config/themes (themeKey → { label })
 * @param {number} [opts.queryTermAuditMax]
 */
function createSearchProgress(opts) {
  var queryTermAudit = [];
  var max = opts.queryTermAuditMax != null ? opts.queryTermAuditMax : 260;
  var onProgress = opts.onProgress;
  var searchT0 = opts.searchT0;
  var getBuckets = opts.getBuckets;
  var sourcesToQuery = opts.sourcesToQuery;
  var allowWikiCats = opts.allowWikiCats;
  var totalBuckets = opts.totalBuckets;
  var THEMES = opts.THEMES;

  var _querySeq = 0;
  function nextQuerySeq() {
    return ++_querySeq;
  }

  function emitQueryStart(fn_, themeKey, termStr, querySeq) {
    if (queryTermAudit.length >= max) queryTermAudit.shift();
    queryTermAudit.push({
      source: sourceLabelFor(fn_),
      themeKey: themeKey || '',
      themeLabel: (themeKey && THEMES[themeKey] && THEMES[themeKey].label) ? THEMES[themeKey].label : (themeKey || ''),
      term: termStr != null && termStr !== '' ? String(termStr).slice(0, 160) : '',
      ms: Date.now() - searchT0,
      seq: querySeq,
    });
    if (!onProgress) return;
    var payload = {
      phase: 'query',
      stage: 'start',
      source: sourceLabelFor(fn_),
      querySeq: querySeq,
      elapsedMs: Date.now() - searchT0,
    };
    if (themeKey) {
      payload.theme = THEMES[themeKey] && THEMES[themeKey].label ? THEMES[themeKey].label : themeKey;
      payload.themeKey = themeKey;
      payload.term = termStr != null && termStr !== '' ? String(termStr) : '';
    }
    onProgress(payload);
  }

  function emitProgress(fn_, themeKey, termStr, added, querySeq) {
    if (!onProgress) return;
    var payload = {
      phase: 'query',
      stage: 'done',
      source: sourceLabelFor(fn_),
      added: added,
      total: totalBuckets(),
      sourceCounts: mergedSourceCountsForProgress(getBuckets(), sourcesToQuery, { allowWikiCats: allowWikiCats }),
      querySeq: querySeq,
      elapsedMs: Date.now() - searchT0,
    };
    if (themeKey) {
      payload.theme = THEMES[themeKey] && THEMES[themeKey].label ? THEMES[themeKey].label : themeKey;
      payload.themeKey = themeKey;
      payload.term = termStr != null && termStr !== '' ? String(termStr) : '';
    }
    onProgress(payload);
  }

  return {
    queryTermAudit: queryTermAudit,
    nextQuerySeq: nextQuerySeq,
    emitQueryStart: emitQueryStart,
    emitProgress: emitProgress,
  };
}

module.exports = { createSearchProgress };
