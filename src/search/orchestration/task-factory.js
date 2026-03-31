'use strict';

const { fetchWikimedia, fetchRijks } = require('../../sources');
const { effectiveQueryTerm } = require('../terms/fetcher-term-jitter');
const { getDryCaps } = require('./search-policy');

/**
 * Factory for the per-query task closure used throughout doSearch P1/P2/LR/fill.
 * @param {object} d
 * @param {number} d.fetchN
 * @param {number} d.wikiTimedQueryCap
 * @param {boolean} d.singleArchive
 * @param {number} d.N
 * @param {boolean} d.bulkRecallMode
 * @param {boolean} d.sectionQuick
 * @param {boolean} d.ultraFocus
 * @param {function(): boolean} d.getDesperateMode
 * @param {function(): boolean} d.getRelaxMultiFill
 * @param {{ lateSaturationPhase: boolean }} d.wallBudget
 * @param {number} d.runSalt
 * @param {object} d.fetcherConsecutiveDryAdds — mutated in place (legacy / unused when fetcherThemeDryAdds set)
 * @param {object} [d.fetcherThemeDryAdds] — per `fnName + '::' + themeKey` consecutive zero-add streak (tight multi-archive)
 * @param {Record<string, boolean>|null} [d.fetcherScheduleOmit] — dry streak: omit fetcher from source ring until relax
 * @param {function} d.markFetcherAttempted
 * @param {function} d.timedQueryInstrumented
 * @param {function} d.bucketAdd
 * @param {function} d.totalBuckets
 * @param {function} d.emitQueryStart
 * @param {function} d.emitProgress
 * @param {function} d.nextQuerySeq
 * @param {object} d.fetcherRowsAccepted — mutated in place
 * @param {function|null|undefined} d.afterTask — optional hook: ({ fnName, themeKey, added }) => void
 */
function createMakeTask(d) {
  return function makeTask(fn_, k_, term_, capMs, skipRel_, rowN, noJitter) {
    var n = rowN != null ? rowN : d.fetchN;
    var effectiveCap = (fn_ === fetchWikimedia) ? d.wikiTimedQueryCap : capMs;
    return function() {
      var apiTerm = term_;
      if (!noJitter && !d.singleArchive && d.N > 1 && term_ != null && term_ !== '') {
        apiTerm = effectiveQueryTerm(k_, String(term_), fn_.name, d.runSalt);
      }
      var fnName = fn_ && fn_.name;
      // Skip repeated HTTP when a fetcher already returned nothing several times (section + few-themes multi + bulk wide).
      var sectionTight = !d.bulkRecallMode && !d.singleArchive && d.N > 8
        && (d.ultraFocus || d.sectionQuick);
      var fewMultiTight = !d.bulkRecallMode && !d.singleArchive && d.N >= 3 && d.N <= 8;
      var tightDry = sectionTight || fewMultiTight;
      var bulkWideDry = d.bulkRecallMode && !d.singleArchive && d.N > 8;
      var caps = getDryCaps(d.riskPolicy, fnName);
      var dryCapWiki = tightDry ? caps.wiki : bulkWideDry ? 3 : caps.wiki;
      var dryCapOther = tightDry ? caps.other : bulkWideDry ? 2 : caps.other;
      var dryCap = (fnName === 'fetchWikimedia' || fnName === 'fetchWikimediaCategory') ? dryCapWiki : dryCapOther;
      // Count-critical section-wide runs should deprioritize dry sources via ring ordering, not skip them.
      // Hard skipping after a handful of misses is a direct cause of underfilled grids.
      var allowHardDrySkip = bulkWideDry || fewMultiTight;
      if (allowHardDrySkip && fnName
        && !d.getDesperateMode() && !d.getRelaxMultiFill()) {
        // Always enforce tight dry caps; late saturation no longer multiplies them.
        var dryCapEffective = dryCap;
        var themeDry = d.fetcherThemeDryAdds;
        var dryKey = themeDry ? (fnName + '::' + k_) : null;
        var dryCount = themeDry && dryKey != null ? (themeDry[dryKey] || 0) : (d.fetcherConsecutiveDryAdds[fnName] || 0);
        if (dryCount >= dryCapEffective) {
          d.markFetcherAttempted(fn_);
          if (!themeDry && d.fetcherScheduleOmit) d.fetcherScheduleOmit[fnName] = true;
          if (d.afterTask) d.afterTask({ fnName: fnName, themeKey: k_, added: 0 });
          return Promise.resolve();
        }
      }
      var qSeq = d.nextQuerySeq();
      d.emitQueryStart(fn_, k_, apiTerm != null ? apiTerm : '', qSeq);
      var args = (fn_ === fetchRijks) ? [apiTerm, n, k_] : [apiTerm, n];
      function runOnce(ms) {
        return d.timedQueryInstrumented(fn_, args, ms);
      }
      function bulkEmptyRetries(arr) {
        var a = Array.isArray(arr) ? arr : [];
        if (a.length || !d.bulkRecallMode || d.singleArchive) return Promise.resolve(a);
        return new Promise(function(r) { setTimeout(function() {
          r(runOnce(Math.min(effectiveCap + 16000, 180000)));
        }, 280); });
      }
      function bulkEmptyRetries2(arr) {
        var a = Array.isArray(arr) ? arr : [];
        if (a.length || !d.bulkRecallMode || d.singleArchive) return Promise.resolve(a);
        return new Promise(function(r) { setTimeout(function() {
          r(runOnce(Math.min(effectiveCap + 32000, 180000)));
        }, 450); });
      }
      function bulkEmptyRetries3(arr) {
        var a = Array.isArray(arr) ? arr : [];
        if (a.length || !d.bulkRecallMode || d.singleArchive) return Promise.resolve(a);
        return new Promise(function(r) { setTimeout(function() {
          r(runOnce(Math.min(effectiveCap + 48000, 180000)));
        }, 600); });
      }
      var first = runOnce(effectiveCap);
      var afterRetries = d.bulkRecallMode && !d.singleArchive
        ? first.then(bulkEmptyRetries).then(bulkEmptyRetries2).then(bulkEmptyRetries3)
        : first;
      return afterRetries.then(function(set) {
        var before = d.totalBuckets();
        // Always pass apiTerm: skipRelevance relaxes MUST_MATCH via token/glossary paths in
        // passesMultiArchiveRelevance — null here broke those paths for N=5–8 and skip-rel tasks.
        set.forEach(function(w){ d.bucketAdd(w, k_, apiTerm, skipRel_, fn_); });
        var added = d.totalBuckets() - before;
        if (fnName) {
          var tk = k_;
          var ftd = d.fetcherThemeDryAdds;
          var dk = ftd && tk != null ? (fnName + '::' + tk) : null;
          if (added > 0) {
            d.fetcherConsecutiveDryAdds[fnName] = 0;
            if (d.fetcherScheduleOmit) delete d.fetcherScheduleOmit[fnName];
            if (ftd && dk != null) ftd[dk] = 0;
          } else {
            d.fetcherConsecutiveDryAdds[fnName] = (d.fetcherConsecutiveDryAdds[fnName] || 0) + 1;
            if (ftd && dk != null) ftd[dk] = (ftd[dk] || 0) + 1;
          }
        }
        if (added > 0 && fn_.name) {
          d.fetcherRowsAccepted[fn_.name] = (d.fetcherRowsAccepted[fn_.name] || 0) + added;
        }
        if (d.afterTask) d.afterTask({ fnName: fnName, themeKey: k_, added: added });
        d.emitProgress(fn_, k_, apiTerm != null ? apiTerm : '', added, qSeq);
      });
    };
  };
}

module.exports = { createMakeTask };
