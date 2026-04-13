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
 * @param {function(): object[]|null|undefined} [opts.attachStreamPeek] — optional rows to embed so the UI can paint before / without separate partial SSE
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

  function patchQueryAuditBySeq(seq, fields) {
    if (seq == null || !fields) return;
    for (var i = queryTermAudit.length - 1; i >= 0; i--) {
      if (queryTermAudit[i].seq === seq) {
        Object.assign(queryTermAudit[i], fields);
        return;
      }
    }
  }

  /**
   * @param {string} [originalTermOpt] — curator term before fetcher jitter (effective term is termStr)
   */
  function emitQueryStart(fn_, themeKey, termStr, querySeq, originalTermOpt) {
    if (queryTermAudit.length >= max) queryTermAudit.shift();
    var eff = termStr != null && termStr !== '' ? String(termStr).slice(0, 160) : '';
    var orig = originalTermOpt != null && originalTermOpt !== '' ? String(originalTermOpt).slice(0, 160) : '';
    queryTermAudit.push({
      source: sourceLabelFor(fn_),
      themeKey: themeKey || '',
      themeLabel: (themeKey && THEMES[themeKey] && THEMES[themeKey].label) ? THEMES[themeKey].label : (themeKey || ''),
      term: eff,
      originalTerm: orig || eff,
      termJittered: !!(orig && eff && orig !== eff),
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

  /**
   * @param {{ rawRows?: number }} [ingestMeta] — merged into queryTermAudit row for this seq
   */
  function emitProgress(fn_, themeKey, termStr, added, querySeq, ingestMeta) {
    if (ingestMeta && querySeq != null) {
      var patch = { poolAdds: added };
      if (ingestMeta.rawRows != null) {
        patch.apiRows = ingestMeta.rawRows;
        patch.rowsLostToPipeline =
          ingestMeta.rawRows != null && added != null
            ? Math.max(0, ingestMeta.rawRows - added)
            : undefined;
      }
      patchQueryAuditBySeq(querySeq, patch);
    }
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
    if (typeof opts.attachStreamPeek === 'function') {
      try {
        var peek = opts.attachStreamPeek();
        if (peek && peek.length) payload.streamPeek = peek;
      } catch (_e) {
        /* optional — never break progress */
      }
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
